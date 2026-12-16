from __future__ import annotations

import base64
import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import login as django_login
from django.utils import timezone
from django.utils.crypto import constant_time_compare

from common.utils import sha256_hex

from .models import (
    BackupCode,
    EmailVerificationToken,
    LoginAttempt,
    PasswordResetToken,
    Role,
    User,
    UserSession,
)


def get_role(code: str) -> Role:
    role, _ = Role.objects.get_or_create(
        code=code,
        defaults={"name": code.title(), "description": ""},
    )
    return role


def ensure_role(user: User, code: str) -> None:
    user.roles.add(get_role(code))


def password_failure_window_start():
    return timezone.now() - timedelta(minutes=settings.LOGIN_FAILURE_WINDOW_MINUTES)


def login_failures(email: str, ip: str | None, kind: str) -> int:
    since = password_failure_window_start()
    return LoginAttempt.objects.filter(
        email__iexact=email,
        ip=ip,
        kind=kind,
        outcome="failure",
        created_at__gte=since,
    ).count()


def lockout_remaining(email: str, ip: str | None, kind: str) -> int:
    """Return seconds left in lockout, or 0 when not locked."""
    count = login_failures(email, ip, kind)
    threshold = {
        LoginAttempt.Kind.PASSWORD: settings.LOGIN_MAX_FAILURES,
        LoginAttempt.Kind.TOTP: settings.TWOFA_MAX_FAILURES,
        LoginAttempt.Kind.BACKUP: settings.TWOFA_MAX_FAILURES,
    }.get(kind, settings.LOGIN_MAX_FAILURES)
    if count < threshold:
        return 0
    last_failure = (
        LoginAttempt.objects.filter(
            email__iexact=email,
            ip=ip,
            kind=kind,
            outcome="failure",
            created_at__gte=password_failure_window_start(),
        )
        .order_by("-created_at")
        .first()
    )
    if not last_failure:
        return 0
    unlock_at = last_failure.created_at + timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)
    remaining = int((unlock_at - timezone.now()).total_seconds())
    return max(remaining, 0)


def record_login_attempt(
    *,
    email: str,
    ip: str | None,
    kind: str,
    outcome: str,
    user=None,
    user_agent: str = "",
) -> LoginAttempt:
    return LoginAttempt.objects.create(
        email=(email or "").strip().lower(),
        ip=ip,
        kind=kind,
        outcome=outcome,
        user=user,
        user_agent=user_agent[:300],
    )


def clear_login_failures(email: str, ip: str | None, kind: str) -> None:
    LoginAttempt.objects.filter(
        email__iexact=email, ip=ip, kind=kind, outcome="failure"
    ).delete()


def establish_authenticated_session(request, user: User) -> UserSession:
    """Rotate the session id and register the new server-side session.

    The previous session record (if any) is revoked.  This is the core defence
    against session fixation (T6/B2).
    """
    previous_id = request.session.get("auth_session_id")
    if previous_id:
        UserSession.objects.filter(pk=previous_id).update(
            revoked_at=timezone.now(), revoked_reason="replaced"
        )

    # django_login also cycles an existing session key; the explicit cycle is
    # intentionally kept so the invariant is obvious in code review.
    django_login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    request.session.cycle_key()

    now = timezone.now()
    idle_expires = now + timedelta(seconds=settings.SESSION_IDLE_TIMEOUT_SECONDS)
    absolute_expires = now + timedelta(seconds=settings.SESSION_ABSOLUTE_TIMEOUT_SECONDS)
    session_key_hash = sha256_hex(request.session.session_key or secrets.token_hex(32))
    record = UserSession.objects.create(
        user=user,
        session_key_hash=session_key_hash,
        ip=request.META.get("REMOTE_ADDR"),
        user_agent=(request.META.get("HTTP_USER_AGENT") or "")[:300],
        last_seen_at=now,
        idle_expires_at=idle_expires,
        absolute_expires_at=absolute_expires,
    )
    request.session["auth_session_id"] = record.pk
    request.session.pop("pending_user_id", None)
    request.session.pop("pending_at", None)
    request.session.set_expiry(settings.SESSION_IDLE_TIMEOUT_SECONDS)
    request.session.save()
    return record


def start_pending_2fa(request, user: User) -> None:
    request.session.cycle_key()
    request.session["pending_user_id"] = user.pk
    request.session["pending_at"] = timezone.now().isoformat()
    request.session.set_expiry(settings.PENDING_2FA_TIMEOUT_SECONDS)
    request.session.save()


def clear_pending_2fa(request) -> None:
    request.session.pop("pending_user_id", None)
    request.session.pop("pending_at", None)


def get_pending_user(request) -> User | None:
    raw_id = request.session.get("pending_user_id")
    raw_at = request.session.get("pending_at")
    if not raw_id or not raw_at:
        return None
    try:
        created = timezone.datetime.fromisoformat(raw_at)
        if timezone.is_naive(created):
            created = timezone.make_aware(created)
    except (TypeError, ValueError):
        clear_pending_2fa(request)
        return None
    if (timezone.now() - created).total_seconds() > settings.PENDING_2FA_TIMEOUT_SECONDS:
        clear_pending_2fa(request)
        return None
    return User.objects.filter(pk=raw_id, is_active=True, is_blocked=False).first()


def revoke_session(record: UserSession, reason: str = "logout") -> None:
    if record.revoked_at is None:
        record.revoked_at = timezone.now()
        record.revoked_reason = reason[:100]
        record.save(update_fields=["revoked_at", "revoked_reason"])


def revoke_all_sessions(user: User, reason: str = "logout_all", except_id: int | None = None) -> int:
    qs = UserSession.objects.filter(user=user, revoked_at__isnull=True)
    if except_id:
        qs = qs.exclude(pk=except_id)
    return qs.update(revoked_at=timezone.now(), revoked_reason=reason[:100])


def create_backup_codes(user: User, count: int = 10) -> list[str]:
    from django.contrib.auth.hashers import make_password

    BackupCode.objects.filter(user=user, used_at__isnull=True).delete()
    raw_codes = []
    for _ in range(count):
        raw = f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
        raw_codes.append(raw)
        BackupCode.objects.create(user=user, code_hash=make_password(raw))
    return raw_codes


def consume_backup_code(user: User, raw_code: str) -> bool:
    from django.contrib.auth.hashers import check_password

    code = (raw_code or "").strip().upper()
    if not code:
        return False
    for backup in BackupCode.objects.filter(user=user, used_at__isnull=True):
        if check_password(code, backup.code_hash):
            backup.used_at = timezone.now()
            backup.save(update_fields=["used_at"])
            return True
    return False


def hash_reset_token(raw_token: str) -> str:
    return sha256_hex(raw_token)


def create_password_reset(user: User, ip: str | None) -> tuple[PasswordResetToken, str]:
    PasswordResetToken.objects.filter(user=user, used_at__isnull=True).update(
        used_at=timezone.now()
    )
    raw = secrets.token_urlsafe(32)
    token = PasswordResetToken.objects.create(
        user=user,
        token_hash=hash_reset_token(raw),
        requested_ip=ip,
        expires_at=timezone.now()
        + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_MINUTES),
    )
    return token, raw


def find_password_reset(raw_token: str) -> PasswordResetToken | None:
    if not raw_token or len(raw_token) < 20:
        return None
    return (
        PasswordResetToken.objects.select_related("user")
        .filter(token_hash=hash_reset_token(raw_token))
        .first()
    )

def create_email_verification(user: User, ip: str | None) -> tuple[EmailVerificationToken, str]:
    EmailVerificationToken.objects.filter(user=user, used_at__isnull=True).update(
        used_at=timezone.now()
    )
    raw = secrets.token_urlsafe(32)
    token = EmailVerificationToken.objects.create(
        user=user,
        token_hash=sha256_hex(raw),
        requested_ip=ip,
        expires_at=timezone.now()
        + timedelta(minutes=settings.EMAIL_VERIFICATION_TOKEN_MINUTES),
    )
    return token, raw

def find_email_verification(raw_token: str) -> EmailVerificationToken | None:
    if not raw_token or len(raw_token) < 20:
        return None
    return (
        EmailVerificationToken.objects.select_related("user")
        .filter(token_hash=sha256_hex(raw_token))
        .first()
    )



def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def pkce_pair() -> tuple[str, str]:
    verifier = _b64url(secrets.token_bytes(48))
    challenge = _b64url(hashlib.sha256(verifier.encode("ascii")).digest())
    return verifier, challenge


def safe_compare(left: str, right: str) -> bool:
    return constant_time_compare(left, right)
