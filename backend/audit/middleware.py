from __future__ import annotations

from django.http import HttpRequest, HttpResponse
from django.utils.deprecation import MiddlewareMixin

from .models import Outcome
from .services import log_event


class AccessAuditMiddleware(MiddlewareMixin):
    """Record authorization failures that happen below the middleware stack.

    Login failures and other sensitive events are logged explicitly by their
    views.  Those views set ``request._skip_access_audit = True`` to avoid
    duplicate entries.
    """

    def process_response(self, request: HttpRequest, response: HttpResponse) -> HttpResponse:
        try:
            if (
                request.path.startswith("/api/")
                and response.status_code in (401, 403)
                and not getattr(request, "_skip_access_audit", False)
            ):
                action = (
                    "auth.required" if response.status_code == 401 else "access.denied"
                )
                actor = getattr(request, "user", None)
                if not getattr(actor, "is_authenticated", False):
                    # DRF marks the underlying request anonymous when the
                    # authenticator raises (e.g. a CSRF failure).  The session
                    # still identifies the user, so attribute the denial
                    # correctly for the security audit trail.
                    from django.contrib.auth import get_user

                    actor = get_user(request)
                log_event(
                    action=action,
                    request=request,
                    actor=actor,
                    outcome=Outcome.DENIED,
                    metadata={
                        "path": request.path,
                        "method": request.method,
                        "status": response.status_code,
                    },
                )
        except Exception:
            # Audit must never break the response pipeline.
            pass
        return response
