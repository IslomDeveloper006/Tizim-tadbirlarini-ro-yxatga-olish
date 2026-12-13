from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from audit.models import Outcome
from audit.services import log_event
from common.crypto import decrypt_secret, encrypt_secret
from common.utils import sha256_hex

from .constants import ROLE_PARTICIPANT
from .models import OAuthState
from .services import ensure_role, pkce_pair, safe_compare, start_pending_2fa

logger = logging.getLogger("eventpass.security")
User = get_user_model()


class GoogleOAuthError(Exception):
    def __init__(self, reason: str, detail: str = ""):
        self.reason = reason
        self.detail = detail
        super().__init__(reason)


def google_configured() -> bool:
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)


def create_authorization_url(request) -> str:
    if not google_configured():
        raise GoogleOAuthError("not_configured", "Google OAuth client sozlanmagan")

    if not request.session.session_key:
        request.session.create()

    state = secrets.token_urlsafe(48)
    nonce = secrets.token_urlsafe(32)
    verifier, challenge = pkce_pair()
    OAuthState.objects.create(
        state_hash=sha256_hex(state),
        nonce_hash=sha256_hex(nonce),
        code_verifier_encrypted=encrypt_secret(verifier),
        browser_session_hash=sha256_hex(request.session.session_key or ""),
        expires_at=timezone.now()
        + timedelta(seconds=settings.GOOGLE_OAUTH_STATE_TTL_SECONDS),
        ip=request.META.get("REMOTE_ADDR"),
    )
    params = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "access_type": "online",
        "prompt": "select_account",
    }
    return f"{settings.GOOGLE_AUTHORIZATION_ENDPOINT}?{urlencode(params)}"


def consume_state(raw_state: str, session_key: str | None) -> OAuthState:
    """Validate state and mark it used exactly once (A6/T8)."""
    if not raw_state or len(raw_state) < 20:
        raise GoogleOAuthError("state_invalid")
    state_hash = sha256_hex(raw_state)
    now = timezone.now()
    with transaction.atomic():
        state = (
            OAuthState.objects.select_for_update()
            .filter(state_hash=state_hash)
            .first()
        )
        if not state or state.used_at is not None or state.expires_at <= now:
            raise GoogleOAuthError("state_invalid")
        if state.browser_session_hash:
            if not session_key or not safe_compare(
                sha256_hex(session_key), state.browser_session_hash
            ):
                raise GoogleOAuthError("state_invalid")
        state.used_at = now
        state.save(update_fields=["used_at"])
    return state


def exchange_code_for_tokens(code: str, verifier: str) -> dict:
    try:
        response = requests.post(
            settings.GOOGLE_TOKEN_ENDPOINT,
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uri": settings.GOOGLE_REDIRECT_URI,
                "grant_type": "authorization_code",
                "code_verifier": verifier,
            },
            headers={"Accept": "application/json"},
            timeout=10,
        )
        response.raise_for_status()
        payload = response.json()
    except (requests.RequestException, ValueError) as exc:
        logger.warning("GOOGLE_TOKEN_EXCHANGE_FAILED %s", type(exc).__name__)
        raise GoogleOAuthError("token_exchange_failed") from exc
    if not payload.get("id_token"):
        raise GoogleOAuthError("token_exchange_failed")
    return payload


def verify_google_id_token(raw_id_token: str, expected_nonce_hash: str) -> dict:
    """Server-side OIDC validation: signature, iss, aud, exp, nonce, email_verified."""
    try:
        claims = google_id_token.verify_oauth2_token(
            raw_id_token,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
        )
    except Exception as exc:  # google-auth raises several exception types
        logger.warning("GOOGLE_ID_TOKEN_INVALID %s", type(exc).__name__)
        raise GoogleOAuthError("id_token_invalid") from exc

    if claims.get("iss") not in settings.GOOGLE_ISSUERS:
        raise GoogleOAuthError("id_token_invalid")
    if claims.get("aud") != settings.GOOGLE_CLIENT_ID:
        raise GoogleOAuthError("id_token_invalid")
    nonce = claims.get("nonce")
    if not nonce or not safe_compare(sha256_hex(str(nonce)), expected_nonce_hash):
        raise GoogleOAuthError("nonce_invalid")
    if claims.get("email_verified") not in (True, "true"):
        raise GoogleOAuthError("email_unverified")
    if not claims.get("sub") or not claims.get("email"):
        raise GoogleOAuthError("id_token_invalid")
    return claims


def resolve_google_user(claims: dict, request) -> tuple[object, bool, bool]:
    """Return (user, created, linked). Linking only happens after verified email."""
    sub = str(claims["sub"])
    email = str(claims["email"]).strip().lower()
    name = (claims.get("name") or email.split("@")[0])[:150]
    sub_user = User.objects.filter(google_sub=sub).first()
    email_user = User.objects.filter(email__iexact=email).first()

    if sub_user and email_user and sub_user.pk != email_user.pk:
        raise GoogleOAuthError("account_conflict")

    if sub_user:
        if sub_user.is_blocked or not sub_user.is_active:
            raise GoogleOAuthError("account_blocked")
        if sub_user.google_email != email:
            sub_user.google_email = email
            sub_user.save(update_fields=["google_email"])
        return sub_user, False, False

    if email_user:
        if email_user.is_blocked or not email_user.is_active:
            raise GoogleOAuthError("account_blocked")
        # A7: only a Google-verified email may be linked to an existing account.
        if claims.get("email_verified") not in (True, "true"):
            raise GoogleOAuthError("email_unverified")
        email_user.google_sub = sub
        email_user.google_email = email
        email_user.google_linked_at = timezone.now()
        email_user.email_verified_at = email_user.email_verified_at or timezone.now()
        email_user.save(
            update_fields=[
                "google_sub",
                "google_email",
                "google_linked_at",
                "email_verified_at",
            ]
        )
        return email_user, False, True

    user = User.objects.create_user(
        email=email,
        password=None,
        full_name=name,
        google_sub=sub,
        google_email=email,
        google_linked_at=timezone.now(),
        email_verified_at=timezone.now(),
    )
    ensure_role(user, ROLE_PARTICIPANT)
    return user, True, True


def frontend_redirect(*, status: str, reason: str = "", twofa: bool = False) -> str:
    """Build a redirect to a fixed, allow-listed frontend route (T10)."""
    params = {"oauth": status}
    if reason:
        params["reason"] = reason
    if twofa:
        params["twofa"] = "1"
    return f"{settings.FRONTEND_URL}/auth/callback?{urlencode(params)}"


def handle_callback(request, *, raw_state: str, code: str, error: str = "") -> str:
    if error:
        return frontend_redirect(status="error", reason="access_denied")

    try:
        state = consume_state(raw_state, request.session.session_key)
        verifier = decrypt_secret(state.code_verifier_encrypted)
        tokens = exchange_code_for_tokens(code, verifier)
        claims = verify_google_id_token(tokens["id_token"], state.nonce_hash)
        user, created, linked = resolve_google_user(claims, request)
    except GoogleOAuthError as exc:
        if exc.reason in {"email_unverified", "account_conflict", "account_blocked"}:
            reason = exc.reason
        else:
            reason = "auth_failed"
        log_event(
            action="auth.google.failed",
            request=request,
            outcome=Outcome.DENIED,
            metadata={"reason": reason},
        )
        return frontend_redirect(status="error", reason=reason)
    except Exception:
        logger.exception("GOOGLE_CALLBACK_UNEXPECTED")
        log_event(
            action="auth.google.failed",
            request=request,
            outcome=Outcome.FAILURE,
            metadata={"reason": "unexpected_error"},
        )
        return frontend_redirect(status="error", reason="auth_failed")

    two_factor = getattr(user, "two_factor", None)
    if two_factor and two_factor.enabled:
        start_pending_2fa(request, user)
        log_event(
            action="auth.google.2fa_required",
            request=request,
            actor=user,
            outcome=Outcome.SUCCESS,
            metadata={"created": created, "linked": linked},
        )
        return frontend_redirect(status="2fa_required", twofa=True)

    from .services import establish_authenticated_session

    establish_authenticated_session(request, user)
    log_event(
        action="auth.google.login",
        request=request,
        actor=user,
        target_type="user",
        target_id=user.pk,
        outcome=Outcome.SUCCESS,
        metadata={"created": created, "linked": linked},
    )
    return frontend_redirect(status="success")
