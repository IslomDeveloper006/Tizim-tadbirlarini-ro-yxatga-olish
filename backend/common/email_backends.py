"""Email backends that work on hosts where SMTP ports are blocked.

Render's free tier blocks outbound SMTP (25/587/465). Brevo's REST API uses
HTTPS/443, which is allowed, and its free plan is enough for verification and
password-reset emails.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request

from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend


class BrevoEmailBackend(BaseEmailBackend):
    """Send Django EmailMessage objects through Brevo's HTTPS API."""

    def __init__(self, fail_silently=False, **kwargs):
        super().__init__(fail_silently=fail_silently, **kwargs)
        self.api_key = getattr(settings, "BREVO_API_KEY", "")
        self.sender_email = getattr(settings, "BREVO_SENDER_EMAIL", "") or self._default_sender()
        self.sender_name = getattr(settings, "BREVO_SENDER_NAME", "EventPass") or "EventPass"
        self.api_url = getattr(
            settings, "BREVO_API_URL", "https://api.brevo.com/v3/smtp/email"
        )
        self.timeout = getattr(settings, "EMAIL_TIMEOUT", 10)

    @staticmethod
    def _default_sender() -> str:
        """Extract an address from DEFAULT_FROM_EMAIL (e.g. 'Name <a@b.c>')."""
        from_email = getattr(settings, "DEFAULT_FROM_EMAIL", "") or ""
        if "<" in from_email and ">" in from_email:
            return from_email.split("<", 1)[1].split(">", 1)[0].strip()
        return from_email.strip()

    def send_messages(self, email_messages):
        if not email_messages:
            return 0
        if not self.api_key or not self.sender_email:
            raise RuntimeError("BREVO_API_KEY va BREVO_SENDER_EMAIL sozlanmagan")
        sent = 0
        for message in email_messages:
            if self._send_one(message):
                sent += 1
        return sent

    def _send_one(self, message) -> bool:
        recipients = [
            {"email": address}
            for address in [*message.to, *message.cc, *message.bcc]
        ]
        if not recipients:
            return False

        payload = {
            "sender": {"name": self.sender_name, "email": self.sender_email},
            "to": recipients,
            "subject": str(message.subject),
            "textContent": message.body or "",
        }
        html = next(
            (content for content, mimetype in message.alternatives if mimetype == "text/html"),
            None,
        )
        if html:
            payload["htmlContent"] = html

        request = urllib.request.Request(
            self.api_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "accept": "application/json",
                "content-type": "application/json",
                "X-API-KEY": self.api_key,
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                response.read()
            return True
        except urllib.error.HTTPError as exc:
            # Never include the API key or the raw response in logs.
            if self.fail_silently:
                return False
            raise OSError(f"Brevo API HTTP {exc.code}") from exc
        except Exception:
            if self.fail_silently:
                return False
            raise
