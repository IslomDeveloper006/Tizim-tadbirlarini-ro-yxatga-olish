from __future__ import annotations

import json
import re
from datetime import timedelta
from unittest.mock import patch

import pyotp
from django.conf import settings
from django.contrib.sessions.backends.db import SessionStore
from django.core import mail
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.google import (
    GoogleOAuthError,
    create_authorization_url,
    frontend_redirect,
    resolve_google_user,
    verify_google_id_token,
)
from accounts.models import (
    BackupCode,
    LoginAttempt,
    PasswordResetToken,
    Role,
    TwoFactor,
    User,
    UserSession,
)
from common.testing import PASSWORD, BaseApiTestCase
from audit.models import AuditLog


class RegistrationAndPasswordTests(BaseApiTestCase):
    def test_register_hashes_argon2id_and_assigns_participant(self):
        token = self.csrf_token(self.client)
        response = self.client.post(
            "/api/auth/register/",
            {
                "email": "new@example.com",
                "full_name": "Yangi Foydalanuvchi",
                "password": "Unique!Passw0rd2026",
                "password_confirm": "Unique!Passw0rd2026",
            },
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 201, response.data)
        user = User.objects.get(email="new@example.com")
        self.assertTrue(user.password.startswith("argon2$argon2id$"))
        self.assertEqual(user.role_codes, ["participant"])

    def test_registration_outcome_fits_database_field(self):
        # SQLite does not enforce CharField max_length, PostgreSQL does. The
        # verbose "email_verification_requested" outcome used to overflow a
        # varchar(20) column and turn registration into a 500 on Render.
        field = LoginAttempt._meta.get_field("outcome")
        self.assertGreaterEqual(field.max_length, len("email_verification_requested"))

        token = self.csrf_token(self.client)
        response = self.client.post(
            "/api/auth/register/",
            {
                "email": "outcome@example.com",
                "full_name": "Outcome Test",
                "password": "Unique!Passw0rd2026",
                "password_confirm": "Unique!Passw0rd2026",
            },
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 201, response.data)
        attempt = LoginAttempt.objects.get(
            email="outcome@example.com",
            outcome="email_verification_requested",
        )
        self.assertLessEqual(len(attempt.outcome), field.max_length)

    @override_settings(
        EMAIL_BACKEND="common.email_backends.BrevoEmailBackend",
        BREVO_API_KEY="test-only-key",
        BREVO_SENDER_EMAIL="sender@example.com",
    )
    def test_registration_sends_verification_email_through_brevo_api(self):
        with patch("common.email_backends.urllib.request.urlopen") as urlopen:
            urlopen.return_value.__enter__.return_value.read.return_value = b"{}"
            token = self.csrf_token(self.client)
            response = self.client.post(
                "/api/auth/register/",
                {
                    "email": "brevo@example.com",
                    "full_name": "Brevo Test",
                    "password": "Unique!Passw0rd2026",
                    "password_confirm": "Unique!Passw0rd2026",
                },
                format="json",
                HTTP_X_CSRFTOKEN=token,
            )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(urlopen.call_count, 1)
        request = urlopen.call_args.args[0]
        payload = json.loads(request.data)
        self.assertIn("/verify-email?token=", payload["textContent"])

    def test_verification_link_is_printed_with_console_email_backend(self):
        import io
        from contextlib import redirect_stdout

        buffer = io.StringIO()
        with override_settings(
            EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend"
        ), redirect_stdout(buffer):
            token = self.csrf_token(self.client)
            response = self.client.post(
                "/api/auth/register/",
                {
                    "email": "console-link@example.com",
                    "full_name": "Console Link",
                    "password": "Unique!Passw0rd2026",
                    "password_confirm": "Unique!Passw0rd2026",
                },
                format="json",
                HTTP_X_CSRFTOKEN=token,
            )
        self.assertEqual(response.status_code, 201, response.data)
        printed = buffer.getvalue()
        self.assertIn("console-link@example.com", printed)
        self.assertIn("/verify-email?token=", printed)

    def test_password_policy_rejects_short_and_common_passwords(self):
        token = self.csrf_token(self.client)
        for password in ("Short1!", "password123"):
            response = self.client.post(
                "/api/auth/register/",
                {
                    "email": f"{password}@example.com",
                    "full_name": "Test User",
                    "password": password,
                    "password_confirm": password,
                },
                format="json",
                HTTP_X_CSRFTOKEN=token,
            )
            self.assertEqual(response.status_code, 400)
            self.assertIn("password", response.data)

    def test_login_and_me(self):
        user = self.create_user("p@example.com", ["participant"])
        self.authenticate_client(user)
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["email"], user.email)
        self.assertIn("event.read", response.data["permissions"])

    def test_bruteforce_locks_after_five_failures(self):
        user = self.create_user("bf@example.com", ["participant"])
        token = self.csrf_token(self.client)
        statuses = []
        for _ in range(5):
            response = self.client.post(
                "/api/auth/login/",
                {"email": user.email, "password": "wrong-password"},
                format="json",
                HTTP_X_CSRFTOKEN=token,
            )
            statuses.append(response.status_code)
        self.assertEqual(statuses, [401, 401, 401, 401, 429])
        response = self.client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 429)
        self.assertGreater(int(response["Retry-After"]), 0)
        self.assertTrue(AuditLog.objects.filter(action="auth.locked").exists())

    def test_mass_assignment_cannot_escalate_role(self):
        user = self.create_user("mass@example.com", ["participant"])
        self.authenticate_client(user)
        response = self.client.patch(
            "/api/auth/me/",
            {
                "full_name": "Mass Assignment",
                "role": "admin",
                "roles": ["admin"],
                "is_staff": True,
                "permissions": ["admin.users.manage"],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.role_codes, ["participant"])
        self.assertFalse(user.is_staff)
        self.assertEqual(response.data["full_name"], "Mass Assignment")


class TwoFactorTests(BaseApiTestCase):
    def _setup_2fa(self):
        user = self.create_user("twofa@example.com", ["participant"])
        self.authenticate_client(user)
        setup = self.client.post("/api/auth/2fa/setup/", {}, format="json")
        self.assertEqual(setup.status_code, 200, setup.data)
        secret = setup.data["secret"]
        code = pyotp.TOTP(secret).now()
        confirm = self.client.post(
            "/api/auth/2fa/confirm/", {"code": code}, format="json"
        )
        self.assertEqual(confirm.status_code, 200, confirm.data)
        self.assertEqual(len(confirm.data["backup_codes"]), 10)
        return user, secret, confirm.data["backup_codes"]

    def test_totp_login_and_replay_protection(self):
        user, secret, _ = self._setup_2fa()
        self.client.post("/api/auth/logout/", {}, format="json")
        login = self.client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
        )
        self.assertEqual(login.status_code, 200)
        self.assertTrue(login.data["twofa_required"])
        tf = TwoFactor.objects.get(user=user)
        next_code = pyotp.TOTP(secret).at((tf.last_used_counter + 1) * 30)
        verified = self.client.post(
            "/api/auth/2fa/verify/",
            {"code": next_code, "method": "totp"},
            format="json",
        )
        self.assertEqual(verified.status_code, 200, verified.data)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

        # Reusing the exact same code must fail (replay protection).
        self.client.post("/api/auth/logout/", {}, format="json")
        self.client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
        )
        replay = self.client.post(
            "/api/auth/2fa/verify/",
            {"code": next_code, "method": "totp"},
            format="json",
        )
        self.assertEqual(replay.status_code, 401)

    def test_backup_code_is_single_use(self):
        user, _, backup_codes = self._setup_2fa()
        self.client.post("/api/auth/logout/", {}, format="json")
        self.client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
        )
        response = self.client.post(
            "/api/auth/2fa/verify/",
            {"code": backup_codes[0], "method": "backup"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            BackupCode.objects.filter(user=user, used_at__isnull=False).count(), 1
        )
        self.client.post("/api/auth/logout/", {}, format="json")
        self.client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
        )
        replay = self.client.post(
            "/api/auth/2fa/verify/",
            {"code": backup_codes[0], "method": "backup"},
            format="json",
        )
        self.assertEqual(replay.status_code, 401)

    def test_disable_2fa_requires_password_and_code(self):
        user, secret, _ = self._setup_2fa()
        tf = TwoFactor.objects.get(user=user)
        next_code = pyotp.TOTP(secret).at((tf.last_used_counter + 1) * 30)
        response = self.client.post(
            "/api/auth/2fa/disable/",
            {"password": "wrong", "code": next_code},
            format="json",
        )
        self.assertEqual(response.status_code, 400)


class PasswordResetTests(BaseApiTestCase):
    def test_reset_token_is_single_use_and_revokes_sessions(self):
        user = self.create_user("reset@example.com", ["participant"])
        self.authenticate_client(user)
        response = self.client.post(
            "/api/auth/password-reset/request/",
            {"email": user.email},
            format="json",
        )
        self.assertEqual(response.status_code, 202)
        self.assertNotIn(user.email, str(response.data))
        self.assertEqual(len(mail.outbox), 1)
        match = re.search(r"token=([A-Za-z0-9_\-]+)", mail.outbox[0].body)
        self.assertIsNotNone(match)
        raw = match.group(1)
        confirm = self.client.post(
            "/api/auth/password-reset/confirm/",
            {
                "token": raw,
                "new_password": "NewUnique!2026",
                "new_password_confirm": "NewUnique!2026",
            },
            format="json",
        )
        self.assertEqual(confirm.status_code, 200, confirm.data)
        user.refresh_from_db()
        self.assertTrue(user.check_password("NewUnique!2026"))
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        again = self.client.post(
            "/api/auth/password-reset/confirm/",
            {
                "token": raw,
                "new_password": "Another!2026x",
                "new_password_confirm": "Another!2026x",
            },
            format="json",
        )
        self.assertEqual(again.status_code, 400)

    def test_reset_request_does_not_reveal_unknown_email(self):
        response = self.client.post(
            "/api/auth/password-reset/request/",
            {"email": "nobody@example.com"},
            format="json",
        )
        self.assertEqual(response.status_code, 202)
        self.assertEqual(len(mail.outbox), 0)
        self.assertNotIn("topilmadi", str(response.data).lower())

    def test_expired_reset_token_is_rejected(self):
        user = self.create_user("expired@example.com", ["participant"])
        reset = PasswordResetToken.objects.create(
            user=user,
            token_hash="a" * 64,
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        self.assertFalse(reset.is_usable)


class SessionSecurityTests(BaseApiTestCase):
    def test_session_id_rotates_on_login(self):
        user = self.create_user("fixation@example.com", ["participant"])
        store = SessionStore()
        store["attacker_fixed"] = "1"
        store.create()
        fixed_key = store.session_key
        self.client.cookies[settings.SESSION_COOKIE_NAME] = fixed_key
        token = self.csrf_token(self.client)
        response = self.client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)
        new_key = self.client.cookies[settings.SESSION_COOKIE_NAME].value
        self.assertNotEqual(fixed_key, new_key)

    @override_settings(SESSION_COOKIE_SECURE=True, CSRF_COOKIE_SECURE=True)
    def test_session_cookie_flags(self):
        user = self.create_user("cookie@example.com", ["participant"])
        token = self.csrf_token(self.client)
        response = self.client.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        cookie = response.cookies[settings.SESSION_COOKIE_NAME]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertTrue(cookie["secure"])

    def test_absolute_and_idle_timeouts_are_enforced(self):
        user = self.create_user("timeout@example.com", ["participant"])
        self.authenticate_client(user)
        record = UserSession.objects.get(user=user)
        record.idle_expires_at = timezone.now() - timedelta(seconds=1)
        record.save(update_fields=["idle_expires_at"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

        self.authenticate_client(user)
        record = UserSession.objects.filter(user=user, revoked_at__isnull=True).first()
        record.absolute_expires_at = timezone.now() - timedelta(seconds=1)
        record.save(update_fields=["absolute_expires_at"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_logout_invalidates_old_cookie(self):
        user = self.create_user("logout@example.com", ["participant"])
        self.authenticate_client(user)
        old_cookie = self.client.cookies[settings.SESSION_COOKIE_NAME].value
        self.client.post("/api/auth/logout/", {}, format="json")
        attacker = APIClient()
        attacker.cookies[settings.SESSION_COOKIE_NAME] = old_cookie
        self.assertEqual(attacker.get("/api/auth/me/").status_code, 401)

    def test_logout_all_revokes_other_devices(self):
        user = self.create_user("all@example.com", ["participant"])
        self.authenticate_client(user)
        second = APIClient()
        csrf = second.get("/api/auth/csrf/").json()["csrfToken"]
        second.credentials(HTTP_X_CSRFTOKEN=csrf)
        login = second.post(
            "/api/auth/login/",
            {"email": user.email, "password": PASSWORD},
            format="json",
        )
        self.assertEqual(login.status_code, 200)
        response = self.client.post("/api/auth/logout-all/", {}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(second.get("/api/auth/me/").status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)


@override_settings(
    GOOGLE_CLIENT_ID="test-client-id.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET="test-secret",
    GOOGLE_REDIRECT_URI="http://localhost:8000/api/auth/google/callback/",
)
class GoogleOAuthTests(BaseApiTestCase):
    def test_authorization_url_has_pkce_state_nonce_and_scopes(self):
        response = self.client.post("/api/auth/google/start/", {}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        url = response.data["authorization_url"]
        self.assertIn("code_challenge_method=S256", url)
        self.assertIn("code_challenge=", url)
        self.assertIn("state=", url)
        self.assertIn("nonce=", url)
        self.assertIn("scope=openid+email+profile", url)
        self.assertIn("redirect_uri=http%3A%2F%2Flocalhost%3A8000", url)

    def test_callback_rejects_missing_or_invalid_state(self):
        response = self.client.get(
            "/api/auth/google/callback/", {"state": "attacker", "code": "abc"}
        )
        self.assertEqual(response.status_code, 302)
        self.assertIn("oauth=error", response["Location"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    @patch("accounts.google.verify_google_id_token")
    @patch("accounts.google.exchange_code_for_tokens")
    def test_successful_google_callback_creates_session(
        self, exchange, verify
    ):
        exchange.return_value = {"id_token": "fake"}
        verify.return_value = {
            "sub": "google-sub-1",
            "email": "google@example.com",
            "email_verified": True,
            "name": "Google User",
        }
        start = self.client.post("/api/auth/google/start/", {}, format="json")
        from urllib.parse import parse_qs, urlparse

        query = parse_qs(urlparse(start.data["authorization_url"]).query)
        state = query["state"][0]
        callback = self.client.get(
            "/api/auth/google/callback/", {"state": state, "code": "code-1"}
        )
        self.assertEqual(callback.status_code, 302)
        self.assertIn("oauth=success", callback["Location"])
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.data["email"], "google@example.com")

    def test_verified_google_email_links_existing_account(self):
        user = self.create_user("link@example.com", ["participant"])
        claims = {
            "sub": "sub-link",
            "email": user.email,
            "email_verified": True,
            "name": "Link",
        }
        linked_user, created, linked = resolve_google_user(claims, None)
        self.assertEqual(linked_user.pk, user.pk)
        self.assertFalse(created)
        self.assertTrue(linked)
        user.refresh_from_db()
        self.assertEqual(user.google_sub, "sub-link")

    def test_unverified_email_cannot_link(self):
        self.create_user("unverified@example.com", ["participant"])
        claims = {
            "sub": "sub-x",
            "email": "unverified@example.com",
            "email_verified": False,
        }
        with self.assertRaises(GoogleOAuthError):
            resolve_google_user(claims, None)

    def test_fake_id_token_is_rejected(self):
        with patch(
            "accounts.google.google_id_token.verify_oauth2_token",
            side_effect=ValueError("bad signature"),
        ):
            with self.assertRaises(GoogleOAuthError):
                verify_google_id_token("tampered", "noncehash")

    def test_nonce_mismatch_is_rejected(self):
        expected = "0" * 64
        claims = {
            "iss": "https://accounts.google.com",
            "aud": "test-client-id.apps.googleusercontent.com",
            "nonce": "different-nonce",
            "email_verified": True,
            "email": "x@example.com",
            "sub": "sub",
        }
        with patch(
            "accounts.google.google_id_token.verify_oauth2_token",
            return_value=claims,
        ):
            with self.assertRaises(GoogleOAuthError):
                verify_google_id_token("token", expected)

    def test_redirect_is_fixed_to_frontend_origin(self):
        url = frontend_redirect(status="error", reason="state_invalid")
        self.assertTrue(url.startswith("http://localhost:5173/auth/callback"))
        response = self.client.get(
            "/api/auth/google/callback/",
            {
                "state": "bad",
                "code": "x",
                "next": "https://evil.example/steal",
            },
        )
        self.assertNotIn("evil.example", response["Location"])


class AdminPanelTests(BaseApiTestCase):
    def test_only_admin_can_list_users(self):
        participant = self.create_user("normal@example.com", ["participant"])
        self.authenticate_client(participant)
        response = self.client.get("/api/auth/admin/users/")
        self.assertEqual(response.status_code, 403)
        self.assertTrue(
            AuditLog.objects.filter(action="access.denied", actor=participant).exists()
        )

    def test_admin_can_change_roles_but_not_self(self):
        admin = self.create_user("admin@example.com", ["admin"])
        target = self.create_user("target@example.com", ["participant"])
        self.authenticate_client(admin)
        response = self.client.put(
            f"/api/auth/admin/users/{target.pk}/roles/",
            {"roles": ["organizer", "participant"]},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        target.refresh_from_db()
        self.assertEqual(target.role_codes, ["organizer", "participant"])
        self_attempt = self.client.put(
            f"/api/auth/admin/users/{admin.pk}/roles/",
            {"roles": ["admin", "organizer"]},
            format="json",
        )
        self.assertEqual(self_attempt.status_code, 403)

    def test_admin_cannot_block_self_and_attempt_is_audited(self):
        from audit.models import AuditLog

        admin = self.create_user("admin-self@example.com", ["admin"])
        self.authenticate_client(admin)
        response = self.client.post(
            f"/api/auth/admin/users/{admin.pk}/block/",
            {"blocked": True, "reason": "self"},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["code"], "self_block_forbidden")
        admin.refresh_from_db()
        self.assertFalse(admin.is_blocked)
        self.assertTrue(
            AuditLog.objects.filter(
                action="admin.self_block.denied", actor=admin
            ).exists()
        )

    def test_last_admin_cannot_be_demoted_by_non_admin_manager(self):
        # Defensive rule: an account that can manage users but is not an admin
        # cannot remove the final admin role.
        manager_role = Role.objects.create(code="user_manager", name="User manager")
        manager_role.permissions.add(*self.role_admin.permissions.all())
        manager = self.create_user("manager@example.com", [])
        manager.roles.add(manager_role)
        target = self.create_user("admin3@example.com", ["admin"])
        self.authenticate_client(manager)
        response = self.client.put(
            f"/api/auth/admin/users/{target.pk}/roles/",
            {"roles": ["participant"]},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_blocking_revokes_sessions_and_prevents_login(self):
        admin = self.create_user("admin4@example.com", ["admin"])
        target = self.create_user("blocked@example.com", ["participant"])
        target_client = APIClient()
        csrf = target_client.get("/api/auth/csrf/").json()["csrfToken"]
        target_client.credentials(HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(
            target_client.post(
                "/api/auth/login/",
                {"email": target.email, "password": PASSWORD},
                format="json",
            ).status_code,
            200,
        )
        self.authenticate_client(admin)
        response = self.client.post(
            f"/api/auth/admin/users/{target.pk}/block/",
            {"blocked": True, "reason": "Qoidabuzarlik"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        target.refresh_from_db()
        self.assertTrue(target.is_blocked)
        self.assertEqual(target_client.get("/api/auth/me/").status_code, 401)


@override_settings(
    EMAIL_BACKEND="common.email_backends.BrevoEmailBackend",
    BREVO_API_KEY="test-only-key",
    BREVO_SENDER_EMAIL="sender@example.com",
    BREVO_SENDER_NAME="EventPass",
    BREVO_API_URL="https://api.brevo.com/v3/smtp/email",
)
class BrevoEmailBackendTests(SimpleTestCase):
    def test_sends_email_as_json_over_https(self):
        from django.core import mail

        with patch("common.email_backends.urllib.request.urlopen") as urlopen:
            urlopen.return_value.__enter__.return_value.read.return_value = b"{}"
            sent = mail.send_mail(
                "Tasdiqlash",
                "Havola",
                "unused@example.com",
                ["user@example.com"],
                fail_silently=False,
            )

        self.assertEqual(sent, 1)
        args, kwargs = urlopen.call_args
        request = args[0]
        self.assertEqual(request.full_url, "https://api.brevo.com/v3/smtp/email")
        self.assertEqual(kwargs["timeout"], 10)
        self.assertEqual(request.get_header("X-api-key"), "test-only-key")
        payload = json.loads(request.data)
        self.assertEqual(payload["sender"], {"name": "EventPass", "email": "sender@example.com"})
        self.assertEqual(payload["to"], [{"email": "user@example.com"}])
        self.assertEqual(payload["subject"], "Tasdiqlash")
        self.assertEqual(payload["textContent"], "Havola")

    @override_settings(BREVO_API_KEY="")
    def test_missing_api_key_raises_instead_of_silently_dropping_email(self):
        from django.core import mail

        with self.assertRaises(RuntimeError):
            mail.send_mail(
                "Subject", "Body", "from@example.com", ["user@example.com"]
            )
