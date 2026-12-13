"""Small cross-cutting helpers."""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
from typing import Any

from django.conf import settings
from django.http import HttpRequest


def client_ip(request: HttpRequest) -> str:
    """Return the client IP.

    X-Forwarded-For is only trusted when a proxy is explicitly configured.  For
    the local demo deployment we use REMOTE_ADDR, which cannot be spoofed by a
    browser.  This avoids trusting attacker-controlled headers.
    """
    remote = request.META.get("REMOTE_ADDR") or "0.0.0.0"
    try:
        return str(ipaddress.ip_address(remote))
    except ValueError:
        return remote[:64]


def user_agent(request: HttpRequest) -> str:
    return (request.META.get("HTTP_USER_AGENT") or "")[:300]


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def constant_time_equal(left: str, right: str) -> bool:
    return hmac.compare_digest(left.encode("utf-8"), right.encode("utf-8"))


def safe_metadata(value: Any) -> Any:
    """Remove anything that looks like a credential before audit persistence."""
    sensitive = (
        "password",
        "passwd",
        "token",
        "secret",
        "authorization",
        "cookie",
        "csrf",
        "code_verifier",
        "client_secret",
        "id_token",
        "access_token",
        "refresh_token",
    )
    if isinstance(value, dict):
        cleaned = {}
        for key, item in value.items():
            key_lower = str(key).lower()
            if any(marker in key_lower for marker in sensitive):
                cleaned[key] = "[REDACTED]"
            else:
                cleaned[key] = safe_metadata(item)
        return cleaned
    if isinstance(value, list):
        return [safe_metadata(item) for item in value[:50]]
    if isinstance(value, str):
        # Do not allow huge payloads into the audit table.
        return value[:1000]
    return value


def absolute_url(request: HttpRequest, path: str) -> str:
    base = settings.FRONTEND_URL
    return f"{base.rstrip('/')}/{path.lstrip('/')}"
