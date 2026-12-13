from __future__ import annotations

from rest_framework.test import APIClient

from audit.models import AuditLog
from common.testing import PASSWORD, BaseApiTestCase


class CsrfProtectionTests(BaseApiTestCase):
    def test_login_without_csrf_token_is_rejected(self):
        user = self.create_user("csrf@example.com", ["participant"])
        client = APIClient(enforce_csrf_checks=True)
        response = client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("CSRF", str(response.data))

    def test_authenticated_role_change_without_csrf_is_rejected(self):
        admin = self.create_user("csrfadmin@example.com", ["admin"])
        target = self.create_user("csrftarget@example.com", ["participant"])
        client = APIClient(enforce_csrf_checks=True)
        csrf = client.get("/api/auth/csrf/").json()["csrfToken"]
        client.credentials(HTTP_X_CSRFTOKEN=csrf)
        login = client.post(
            "/api/auth/login/",
            {"email": admin.email, "password": PASSWORD},
            format="json",
        )
        self.assertEqual(login.status_code, 200, login.data)
        # CSRF token is rotated on login; deliberately omit the new one.
        client.credentials()
        response = client.put(
            f"/api/auth/admin/users/{target.pk}/roles/",
            {"roles": ["admin"]},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        target.refresh_from_db()
        self.assertEqual(target.role_codes, ["participant"])
        self.assertTrue(
            AuditLog.objects.filter(
                actor=admin, outcome="denied", action="access.denied"
            ).exists()
        )
