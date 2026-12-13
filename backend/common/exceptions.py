from __future__ import annotations

from rest_framework.views import exception_handler


def audit_exception_handler(exc, context):
    """Return the standard DRF error envelope.

    Authorization failures are recorded by AccessAuditMiddleware after the
    response is produced, which keeps this handler small and avoids logging the
    same denial twice.
    """
    response = exception_handler(exc, context)
    if response is not None and isinstance(response.data, dict):
        # Keep a stable, user-friendly shape for the SPA.
        if "detail" in response.data:
            response.data.setdefault("code", getattr(exc, "default_code", "error"))
    return response
