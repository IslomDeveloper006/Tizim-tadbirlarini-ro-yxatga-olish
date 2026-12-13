from __future__ import annotations

from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import SAFE_METHODS


class CsrfSessionAuthentication(SessionAuthentication):
    """Session authentication with CSRF enforced for *all* unsafe requests.

    DRF's stock SessionAuthentication only runs its CSRF check when a user is
    already authenticated.  Login, registration, password reset and OAuth start
    are anonymous POSTs, so they would otherwise skip the check.  This class
    closes that gap (T11).
    """

    def authenticate(self, request):
        if request.method not in SAFE_METHODS:
            self.enforce_csrf(request)
        return super().authenticate(request)

    def authenticate_header(self, request):
        # Session authentication is cookie-based; declaring a scheme makes
        # DRF answer 401 (not 403) for unauthenticated requests (T4/T7).
        return "Session"
