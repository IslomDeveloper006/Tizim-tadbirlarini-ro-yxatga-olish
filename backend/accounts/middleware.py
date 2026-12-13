from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.contrib.auth import logout
from django.http import JsonResponse
from django.utils import timezone
from django.utils.deprecation import MiddlewareMixin

from common.utils import sha256_hex

from .models import UserSession


class SessionTimeoutMiddleware(MiddlewareMixin):
    """Enforce idle timeout, absolute timeout and server-side revocation (B3/B4).

    Django's cookie expiry alone is not sufficient: the server-side session
    record is authoritative.  A revoked row immediately invalidates the cookie.
    """

    def process_request(self, request):
        session = getattr(request, "session", None)
        if session is None:
            return None
        session_id = session.get("auth_session_id")
        if not session_id:
            return None

        record = UserSession.objects.filter(pk=session_id).first()
        now = timezone.now()
        valid = (
            record is not None
            and record.revoked_at is None
            and record.absolute_expires_at > now
            and record.idle_expires_at > now
            and session.get("_auth_user_id") == str(record.user_id)
            and session.session_key
            and sha256_hex(session.session_key) == record.session_key_hash
        )
        if not valid:
            if record is not None and record.revoked_at is None:
                record.revoked_at = now
                record.revoked_reason = "expired_or_invalid"
                record.save(update_fields=["revoked_at", "revoked_reason"])
            logout(request)
            if request.path.startswith("/api/"):
                return JsonResponse(
                    {
                        "detail": "Sessiya tugagan yoki bekor qilingan. Qaytadan kiring.",
                        "code": "session_expired",
                    },
                    status=401,
                )
            return None

        # Sliding idle window, but never beyond the absolute deadline.
        if (now - record.last_seen_at).total_seconds() >= settings.SESSION_TOUCH_INTERVAL_SECONDS:
            record.last_seen_at = now
            record.idle_expires_at = min(
                now + timedelta(seconds=settings.SESSION_IDLE_TIMEOUT_SECONDS),
                record.absolute_expires_at,
            )
            record.save(update_fields=["last_seen_at", "idle_expires_at"])
        session.set_expiry(settings.SESSION_IDLE_TIMEOUT_SECONDS)
        return None
