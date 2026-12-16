from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.models import Outcome
from audit.services import log_event
from common.pagination import StandardPagination
from common.utils import client_ip, user_agent
from common.crypto import decrypt_secret, encrypt_secret

from .constants import ROLE_ADMIN, ROLE_PARTICIPANT
from .google import (
    GoogleOAuthError,
    create_authorization_url,
    frontend_redirect,
    google_configured,
    handle_callback,
)
from .models import BackupCode, EmailVerificationToken, LoginAttempt, Role, TwoFactor, UserSession
from .permissions import HasRBACPermission
from .serializers import (
    AdminUserSerializer,
    BlockUserSerializer,
    DisableTwoFactorSerializer,
    EmailVerifyConfirmSerializer,
    EmailVerifyResendSerializer,
    LoginSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfileUpdateSerializer,
    RegisterSerializer,
    RoleAssignmentSerializer,
    RoleSerializer,
    TwoFactorCodeSerializer,
    TwoFactorSetupConfirmSerializer,
    UserSerializer,
    UserSessionSerializer,
)
from .services import (
    clear_login_failures,
    clear_pending_2fa,
    consume_backup_code,
    create_backup_codes,
    create_email_verification,
    create_password_reset,
    ensure_role,
    establish_authenticated_session,
    find_email_verification,
    find_password_reset,
    get_pending_user,
    lockout_remaining,
    record_login_attempt,
    revoke_all_sessions,
    revoke_session,
    start_pending_2fa,
)
from .two_factor import provisioning_uri, qr_data_uri, verify_totp

User = get_user_model()


def _skip_access_audit(request) -> None:
    request._skip_access_audit = True


def _user_payload(user) -> dict:
    return UserSerializer(user).data


def _locked_response(request, seconds: int, email: str, kind: str) -> Response:
    _skip_access_audit(request)
    record_login_attempt(
        email=email,
        ip=client_ip(request),
        kind=kind,
        outcome="locked",
        user_agent=user_agent(request),
    )
    log_event(
        action="auth.locked",
        request=request,
        actor=getattr(request, "user", None),
        outcome=Outcome.FAILURE,
        metadata={"kind": kind, "retry_after": seconds},
    )
    response = Response(
        {
            "detail": "Juda ko'p xato urinish. Iltimos, keyinroq qayta urinib ko'ring.",
            "code": "locked",
            "retry_after": seconds,
        },
        status=status.HTTP_429_TOO_MANY_REQUESTS,
    )
    response["Retry-After"] = str(seconds)
    return response


@api_view(["GET"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def csrf_token_view(request):
    """Bootstrap the CSRF cookie for the SPA."""
    return Response({"csrfToken": get_token(request)})


def _send_verification_email(request, user: User) -> None:
    token, raw = create_email_verification(user, client_ip(request))
    verify_url = f"{settings.FRONTEND_URL}/verify-email?token={raw}"
    send_mail(
        "EventPass email tasdiqlash",
        (
            "Ro'yxatdan o'tishni yakunlash uchun emailingizni tasdiqlang. "
            f"Havola {settings.EMAIL_VERIFICATION_TOKEN_MINUTES} daqiqa amal qiladi.\n\n"
            f"{verify_url}\n\n"
            "Agar bu so'rovni siz yubormagan bo'lsangiz, xatni e'tiborsiz qoldiring."
        ),
        settings.DEFAULT_FROM_EMAIL,
        [user.email],
        fail_silently=False,
    )
    log_event(
        action="auth.email_verification.sent",
        request=request,
        actor=user,
        target_type="user",
        target_id=user.pk,
        outcome=Outcome.SUCCESS,
        metadata={"expires_minutes": settings.EMAIL_VERIFICATION_TOKEN_MINUTES},
    )


class RegisterView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=RegisterSerializer)
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        ip = client_ip(request)

        recent = LoginAttempt.objects.filter(
            email__iexact=data["email"],
            kind="password_reset",
            outcome="email_verification_requested",
            created_at__gte=timezone.now() - timedelta(hours=1),
        ).count()
        if recent >= 5:
            return Response(
                {"detail": "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring.", "code": "rate_limited"},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        with transaction.atomic():
            existing = serializer.context.get("existing_unverified")
            if existing:
                user = existing
                user.full_name = data["full_name"].strip()
                user.email = data["email"]
                user.is_active = True
                user.is_blocked = False
                user.set_password(data["password"])
                user.email_verified_at = None
                user.save(update_fields=["full_name", "email", "is_active", "is_blocked", "password", "email_verified_at"])
                ensure_role(user, ROLE_PARTICIPANT)
            else:
                user = User.objects.create_user(
                    email=data["email"],
                    password=data["password"],
                    full_name=data["full_name"].strip(),
                )
                ensure_role(user, ROLE_PARTICIPANT)

        record_login_attempt(
            email=user.email,
            ip=ip,
            kind="password_reset",
            outcome="email_verification_requested",
            user=user,
            user_agent=user_agent(request),
        )
        try:
            _send_verification_email(request, user)
        except Exception:
            log_event(
                action="auth.email_verification.send_failed",
                request=request,
                actor=user,
                target_type="user",
                target_id=user.pk,
                outcome=Outcome.FAILURE,
            )
            return Response(
                {
                    "detail": "Tasdiqlash xatini yuborib bo'lmadi. Email manzilini tekshiring yoki keyinroq urinib ko'ring.",
                    "code": "email_send_failed",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        log_event(
            action="auth.register",
            request=request,
            actor=user,
            target_type="user",
            target_id=user.pk,
            outcome=Outcome.SUCCESS,
            metadata={"email_verification": "required"},
        )
        return Response(
            {
                "detail": "Ro'yxatdan o'tish deyarli tugadi. Emailingizga tasdiqlash havolasi yuborildi.",
                "verification_required": True,
                "email": user.email,
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=LoginSerializer)
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        password = serializer.validated_data["password"]
        ip = client_ip(request)
        _skip_access_audit(request)

        remaining = lockout_remaining(email, ip, "password")
        if remaining:
            return _locked_response(request, remaining, email, "password")

        user = authenticate(request, username=email, password=password)
        if user is None:
            record_login_attempt(
                email=email,
                ip=ip,
                kind="password",
                outcome="failure",
                user_agent=user_agent(request),
            )
            log_event(
                action="auth.login.failed",
                request=request,
                outcome=Outcome.FAILURE,
                metadata={"email": email},
            )
            remaining = lockout_remaining(email, ip, "password")
            if remaining:
                return _locked_response(request, remaining, email, "password")
            return Response(
                {"detail": "Email yoki parol noto'g'ri.", "code": "invalid_credentials"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if user.is_blocked or not user.is_active:
            record_login_attempt(
                email=email,
                ip=ip,
                kind="password",
                outcome="blocked",
                user=user,
                user_agent=user_agent(request),
            )
            log_event(
                action="auth.login.blocked",
                request=request,
                actor=user,
                outcome=Outcome.DENIED,
            )
            return Response(
                {"detail": "Akkaunt faol emas.", "code": "account_blocked"},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not user.email_verified_at:
            record_login_attempt(
                email=email,
                ip=ip,
                kind="password",
                outcome="email_unverified",
                user=user,
                user_agent=user_agent(request),
            )
            log_event(
                action="auth.login.email_not_verified",
                request=request,
                actor=user,
                outcome=Outcome.DENIED,
            )
            return Response(
                {
                    "detail": "Email tasdiqlanmagan. Emailingizga yuborilgan tasdiqlash havolasini oching yoki yangi havola so'rang.",
                    "code": "email_not_verified",
                    "email": user.email,
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        clear_login_failures(email, ip, "password")
        record_login_attempt(
            email=email,
            ip=ip,
            kind="password",
            outcome="success",
            user=user,
            user_agent=user_agent(request),
        )
        user.last_login_ip = ip
        user.last_login = timezone.now()
        user.save(update_fields=["last_login_ip", "last_login"])

        two_factor = getattr(user, "two_factor", None)
        if two_factor and two_factor.enabled:
            start_pending_2fa(request, user)
            log_event(
                action="auth.login.2fa_required",
                request=request,
                actor=user,
                outcome=Outcome.SUCCESS,
            )
            return Response(
                {
                    "twofa_required": True,
                    "message": "TOTP kodini yoki zaxira kodni kiriting.",
                }
            )

        establish_authenticated_session(request, user)
        log_event(
            action="auth.login",
            request=request,
            actor=user,
            outcome=Outcome.SUCCESS,
            metadata={"method": "password"},
        )
        return Response(
            {
                "user": _user_payload(user),
                "csrfToken": get_token(request),
                "twofa_required": False,
            }
        )


class TwoFactorVerifyView(APIView):
    permission_classes = [AllowAny]
    @extend_schema(request=TwoFactorCodeSerializer)
    def post(self, request):
        _skip_access_audit(request)
        user = get_pending_user(request)
        if not user:
            clear_pending_2fa(request)
            return Response(
                {"detail": "2FA sessiyasi tugagan. Qaytadan kiring.", "code": "pending_expired"},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        serializer = TwoFactorCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        method = serializer.validated_data["method"]
        code = serializer.validated_data["code"].strip()
        ip = client_ip(request)
        kind = "backup" if method == "backup" else "totp"

        remaining = lockout_remaining(user.email, ip, kind)
        if remaining:
            return _locked_response(request, remaining, user.email, kind)

        two_factor = getattr(user, "two_factor", None)
        ok = False
        counter = None
        if not two_factor or not two_factor.enabled:
            clear_pending_2fa(request)
            return Response(
                {"detail": "2FA yoqilmagan.", "code": "twofa_disabled"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if method == "backup":
            ok = consume_backup_code(user, code)
        else:
            secret = decrypt_secret(two_factor.secret_encrypted)
            ok, counter = verify_totp(secret, code, two_factor.last_used_counter)

        if not ok:
            record_login_attempt(
                email=user.email,
                ip=ip,
                kind=kind,
                outcome="failure",
                user=user,
                user_agent=user_agent(request),
            )
            log_event(
                action="auth.2fa.failed",
                request=request,
                actor=user,
                outcome=Outcome.FAILURE,
                metadata={"method": method},
            )
            remaining = lockout_remaining(user.email, ip, kind)
            if remaining:
                clear_pending_2fa(request)
                return _locked_response(request, remaining, user.email, kind)
            return Response(
                {"detail": "Kod noto'g'ri yoki eskirgan.", "code": "invalid_code"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if counter is not None:
            two_factor.last_used_counter = counter
            two_factor.save(update_fields=["last_used_counter", "updated_at"])
        clear_login_failures(user.email, ip, kind)
        establish_authenticated_session(request, user)
        log_event(
            action="auth.2fa.verified",
            request=request,
            actor=user,
            outcome=Outcome.SUCCESS,
            metadata={"method": method},
        )
        return Response(
            {
                "user": _user_payload(user),
                "csrfToken": get_token(request),
                "twofa_required": False,
            }
        )


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_user_payload(request.user))

    @extend_schema(request=ProfileUpdateSerializer)
    def patch(self, request):
        serializer = ProfileUpdateSerializer(
            request.user, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        log_event(
            action="profile.updated",
            request=request,
            actor=request.user,
            target_type="user",
            target_id=request.user.pk,
        )
        return Response(_user_payload(request.user))


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        session_id = request.session.get("auth_session_id")
        if session_id:
            record = UserSession.objects.filter(pk=session_id, user=request.user).first()
            if record:
                revoke_session(record, "logout")
        log_event(
            action="auth.logout",
            request=request,
            actor=request.user,
            outcome=Outcome.SUCCESS,
        )
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class LogoutAllView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        count = revoke_all_sessions(request.user, "logout_all")
        log_event(
            action="auth.logout_all",
            request=request,
            actor=request.user,
            outcome=Outcome.SUCCESS,
            metadata={"revoked": count},
        )
        logout(request)
        return Response({"revoked": count})


class SessionListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sessions = UserSession.objects.filter(
            user=request.user,
            revoked_at__isnull=True,
            absolute_expires_at__gt=timezone.now(),
            idle_expires_at__gt=timezone.now(),
        )
        return Response(
            UserSessionSerializer(sessions, many=True, context={"request": request}).data
        )


class SessionRevokeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, session_id: int):
        record = get_object_or_404(UserSession, pk=session_id, user=request.user)
        if record.pk == request.session.get("auth_session_id"):
            return Response(
                {"detail": "Joriy sessiyani logout orqali yoping.", "code": "current_session"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        revoke_session(record, "revoked_by_user")
        log_event(
            action="auth.session.revoked",
            request=request,
            actor=request.user,
            target_type="session",
            target_id=record.pk,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(ensure_csrf_cookie, name="dispatch")
class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]
    @extend_schema(request=PasswordResetRequestSerializer)
    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        ip = client_ip(request)

        # Rate limit reset emails; the response remains identical to avoid
        # account enumeration.
        recent = LoginAttempt.objects.filter(
            email__iexact=email,
            kind="password_reset",
            outcome="requested",
            created_at__gte=timezone.now() - timedelta(hours=1),
        ).count()
        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user and recent < 3:
            record_login_attempt(
                email=email,
                ip=ip,
                kind="password_reset",
                outcome="requested",
                user=user,
                user_agent=user_agent(request),
            )
            token, raw = create_password_reset(user, ip)
            reset_url = f"{settings.FRONTEND_URL}/reset-password?token={raw}"
            try:
                send_mail(
                    "EventPass parolni tiklash",
                    (
                        "Parolni tiklash uchun quyidagi havolaga o'ting. "
                        f"Havola {settings.PASSWORD_RESET_TOKEN_MINUTES} daqiqa amal qiladi.\n\n"
                        f"{reset_url}\n\n"
                        "Agar bu so'rovni siz yubormagan bo'lsangiz, xatni e'tiborsiz qoldiring."
                    ),
                    settings.DEFAULT_FROM_EMAIL,
                    [user.email],
                    fail_silently=True,
                )
            except Exception:
                pass
            log_event(
                action="auth.password_reset.requested",
                request=request,
                actor=user,
                outcome=Outcome.SUCCESS,
                metadata={"expires_minutes": settings.PASSWORD_RESET_TOKEN_MINUTES},
            )
        else:
            log_event(
                action="auth.password_reset.requested",
                request=request,
                outcome=Outcome.FAILURE,
                metadata={"throttled": bool(user and recent >= 3), "exists": bool(user)},
            )

        # Always the same response, regardless of account existence (A10).
        return Response(
            {
                "detail": "Agar bunday email mavjud bo'lsa, tiklash havolasi yuborildi."
            },
            status=status.HTTP_202_ACCEPTED,
        )


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    @extend_schema(request=PasswordResetConfirmSerializer)
    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token = find_password_reset(serializer.validated_data["token"])
        if not token or not token.is_usable:
            return Response(
                {"detail": "Havola yaroqsiz yoki muddati tugagan.", "code": "invalid_token"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = token.user
        try:
            validate_password(serializer.validated_data["new_password"], user)
        except ValidationError as exc:
            return Response(
                {"new_password": list(exc.messages)}, status=status.HTTP_400_BAD_REQUEST
            )
        user.set_password(serializer.validated_data["new_password"])
        user.password_changed_at = timezone.now()
        updates = ["password", "password_changed_at"]
        if not user.email_verified_at:
            user.email_verified_at = timezone.now()
            updates.append("email_verified_at")
        user.save(update_fields=updates)
        token.used_at = timezone.now()
        token.save(update_fields=["used_at"])
        revoke_all_sessions(user, "password_reset")
        log_event(
            action="auth.password_reset.completed",
            request=request,
            actor=user,
            outcome=Outcome.SUCCESS,
        )
        return Response({"detail": "Parol yangilandi. Qaytadan kiring."})


@method_decorator(ensure_csrf_cookie, name="dispatch")
class EmailVerificationConfirmView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=EmailVerifyConfirmSerializer)
    def post(self, request):
        serializer = EmailVerifyConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token = find_email_verification(serializer.validated_data["token"])
        if not token or not token.is_usable:
            return Response(
                {"detail": "Tasdiqlash havolasi yaroqsiz yoki muddati tugagan.", "code": "invalid_token"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = token.user
        now = timezone.now()
        if not user.email_verified_at:
            user.email_verified_at = now
            user.save(update_fields=["email_verified_at"])
        token.used_at = now
        token.save(update_fields=["used_at"])
        EmailVerificationToken.objects.filter(user=user, used_at__isnull=True).exclude(pk=token.pk).update(used_at=now)
        log_event(
            action="auth.email_verified",
            request=request,
            actor=user,
            target_type="user",
            target_id=user.pk,
            outcome=Outcome.SUCCESS,
        )
        return Response({"detail": "Email tasdiqlandi. Endi tizimga kirishingiz mumkin.", "verified": True})


@method_decorator(ensure_csrf_cookie, name="dispatch")
class EmailVerificationResendView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=EmailVerifyResendSerializer)
    def post(self, request):
        serializer = EmailVerifyResendSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        user = User.objects.filter(email__iexact=email).first()
        # Generic response to avoid account enumeration.
        generic = {
            "detail": "Agar bu email tasdiqlanmagan bo'lsa, yangi tasdiqlash havolasi yuboriladi."
        }
        if not user or user.email_verified_at or user.is_blocked or not user.is_active:
            return Response(generic, status=status.HTTP_202_ACCEPTED)

        recent = LoginAttempt.objects.filter(
            email__iexact=email,
            kind="password_reset",
            outcome="email_verification_requested",
            created_at__gte=timezone.now() - timedelta(hours=1),
        ).count()
        if recent >= 5:
            return Response(generic, status=status.HTTP_202_ACCEPTED)

        record_login_attempt(
            email=email,
            ip=client_ip(request),
            kind="password_reset",
            outcome="email_verification_requested",
            user=user,
            user_agent=user_agent(request),
        )
        try:
            _send_verification_email(request, user)
        except Exception:
            log_event(
                action="auth.email_verification.send_failed",
                request=request,
                actor=user,
                target_type="user",
                target_id=user.pk,
                outcome=Outcome.FAILURE,
            )
        return Response(generic, status=status.HTTP_202_ACCEPTED)


class TwoFactorSetupView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        two_factor = getattr(request.user, "two_factor", None)
        if two_factor and two_factor.enabled:
            return Response(
                {"detail": "2FA allaqachon yoqilgan.", "code": "already_enabled"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        import pyotp

        secret = pyotp.random_base32()
        TwoFactor.objects.update_or_create(
            user=request.user,
            defaults={
                "secret_encrypted": encrypt_secret(secret),
                "enabled": False,
                "confirmed_at": None,
                "last_used_counter": None,
            },
        )
        uri = provisioning_uri(secret, request.user.email)
        log_event(
            action="auth.2fa.setup_started",
            request=request,
            actor=request.user,
            outcome=Outcome.SUCCESS,
        )
        return Response(
            {
                "secret": secret,
                "otpauth_uri": uri,
                "qr_data_uri": qr_data_uri(uri),
                "issuer": "EventPass UZ",
            }
        )


class TwoFactorConfirmView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=TwoFactorSetupConfirmSerializer)
    def post(self, request):
        serializer = TwoFactorSetupConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        two_factor = getattr(request.user, "two_factor", None)
        if not two_factor or two_factor.enabled:
            return Response(
                {"detail": "2FA sozlash boshlanmagan yoki allaqachon yoqilgan."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        secret = decrypt_secret(two_factor.secret_encrypted)
        ok, counter = verify_totp(secret, serializer.validated_data["code"])
        if not ok:
            return Response(
                {"detail": "TOTP kod noto'g'ri.", "code": "invalid_code"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        two_factor.enabled = True
        two_factor.confirmed_at = timezone.now()
        two_factor.last_used_counter = counter
        two_factor.save(
            update_fields=["enabled", "confirmed_at", "last_used_counter", "updated_at"]
        )
        codes = create_backup_codes(request.user)
        log_event(
            action="auth.2fa.enabled",
            request=request,
            actor=request.user,
            outcome=Outcome.SUCCESS,
        )
        return Response({"enabled": True, "backup_codes": codes})


class TwoFactorDisableView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=DisableTwoFactorSerializer)
    def post(self, request):
        serializer = DisableTwoFactorSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        if user.has_usable_password() and not user.check_password(
            serializer.validated_data["password"]
        ):
            return Response(
                {"detail": "Parol noto'g'ri.", "code": "invalid_password"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        two_factor = getattr(user, "two_factor", None)
        if not two_factor or not two_factor.enabled:
            return Response(
                {"detail": "2FA yoqilmagan."}, status=status.HTTP_400_BAD_REQUEST
            )
        code = serializer.validated_data["code"]
        secret = decrypt_secret(two_factor.secret_encrypted)
        ok, _ = verify_totp(secret, code)
        if not ok and not consume_backup_code(user, code):
            return Response(
                {"detail": "Kod noto'g'ri.", "code": "invalid_code"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        two_factor.enabled = False
        two_factor.confirmed_at = None
        two_factor.save(update_fields=["enabled", "confirmed_at", "updated_at"])
        BackupCode.objects.filter(user=user, used_at__isnull=True).delete()
        log_event(
            action="auth.2fa.disabled",
            request=request,
            actor=user,
            outcome=Outcome.SUCCESS,
        )
        return Response({"enabled": False})


class BackupCodesRegenerateView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=DisableTwoFactorSerializer)
    def post(self, request):
        serializer = DisableTwoFactorSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        if user.has_usable_password() and not user.check_password(
            serializer.validated_data["password"]
        ):
            return Response(
                {"detail": "Parol noto'g'ri."}, status=status.HTTP_400_BAD_REQUEST
            )
        two_factor = getattr(user, "two_factor", None)
        if not two_factor or not two_factor.enabled:
            return Response(
                {"detail": "2FA yoqilmagan."}, status=status.HTTP_400_BAD_REQUEST
            )
        secret = decrypt_secret(two_factor.secret_encrypted)
        ok, _ = verify_totp(secret, serializer.validated_data["code"])
        if not ok:
            return Response(
                {"detail": "TOTP kod noto'g'ri."}, status=status.HTTP_400_BAD_REQUEST
            )
        codes = create_backup_codes(user)
        log_event(
            action="auth.2fa.backup_regenerated",
            request=request,
            actor=user,
            outcome=Outcome.SUCCESS,
        )
        return Response({"backup_codes": codes})


class GoogleStartView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        _skip_access_audit(request)
        if not google_configured():
            return Response(
                {
                    "detail": "Google OAuth sozlanmagan. .env faylida GOOGLE_CLIENT_ID va GOOGLE_CLIENT_SECRET ni kiriting.",
                    "code": "not_configured",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        try:
            url = create_authorization_url(request)
        except GoogleOAuthError as exc:
            return Response(
                {"detail": "Google OAuth boshlanmadi.", "code": exc.reason},
                status=status.HTTP_400_BAD_REQUEST,
            )
        log_event(
            action="auth.google.started",
            request=request,
            outcome=Outcome.SUCCESS,
        )
        return Response({"authorization_url": url})


@require_GET
def google_callback_view(request):
    """OAuth redirect endpoint.

    It is a plain Django view because it must redirect the browser, not return
    an API JSON response.
    """
    error = request.GET.get("error", "")
    state = request.GET.get("state", "")
    code = request.GET.get("code", "")
    if not google_configured():
        return redirect(frontend_redirect(status="error", reason="not_configured"))
    if error:
        return redirect(frontend_redirect(status="error", reason="access_denied"))
    if not state or not code:
        return redirect(frontend_redirect(status="error", reason="state_invalid"))
    url = handle_callback(request, raw_state=state, code=code, error=error)
    return redirect(url)


class AdminUserViewSet(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.users.manage"

    def get(self, request, user_id: int | None = None):
        if user_id:
            user = get_object_or_404(User, pk=user_id)
            return Response(AdminUserSerializer(user, context={"request": request}).data)
        qs = User.objects.prefetch_related("roles").order_by("-date_joined")
        search = request.query_params.get("search", "").strip()
        role = request.query_params.get("role", "").strip()
        if search:
            qs = qs.filter(Q(email__icontains=search) | Q(full_name__icontains=search))
        if role:
            qs = qs.filter(roles__code=role)
        page = StandardPagination()
        page_data = page.paginate_queryset(qs, request, view=self)
        data = AdminUserSerializer(page_data, many=True, context={"request": request}).data
        return page.get_paginated_response(data)


class AdminRoleUpdateView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.users.manage"

    @extend_schema(request=RoleAssignmentSerializer)
    def put(self, request, user_id: int):
        target = get_object_or_404(User, pk=user_id)
        if target.pk == request.user.pk:
            log_event(
                action="admin.role_change.denied",
                request=request,
                actor=request.user,
                target_type="user",
                target_id=target.pk,
                outcome=Outcome.DENIED,
                metadata={"reason": "self_role_change"},
            )
            return Response(
                {"detail": "O'z rolingizni o'zgartira olmaysiz.", "code": "self_change_forbidden"},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = RoleAssignmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        codes = serializer.validated_data["roles"]
        roles = list(Role.objects.filter(code__in=codes))
        if len(roles) != len(codes):
            return Response(
                {"roles": "Noma'lum rol kodi."}, status=status.HTTP_400_BAD_REQUEST
            )
        if target.has_role(ROLE_ADMIN) and ROLE_ADMIN not in codes:
            remaining_admins = User.objects.filter(
                roles__code=ROLE_ADMIN, is_active=True
            ).exclude(pk=target.pk).count()
            if remaining_admins == 0:
                return Response(
                    {"roles": "Oxirgi admin rolini olib tashlab bo'lmaydi."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        old_codes = target.role_codes
        target.roles.set(roles)
        log_event(
            action="admin.role_changed",
            request=request,
            actor=request.user,
            target_type="user",
            target_id=target.pk,
            outcome=Outcome.SUCCESS,
            metadata={"old": old_codes, "new": target.role_codes},
        )
        return Response(AdminUserSerializer(target, context={"request": request}).data)


class AdminBlockUserView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.users.manage"

    @extend_schema(request=BlockUserSerializer)
    def post(self, request, user_id: int):
        target = get_object_or_404(User, pk=user_id)
        if target.pk == request.user.pk:
            log_event(
                action="admin.self_block.denied",
                request=request,
                actor=request.user,
                target_type="user",
                target_id=target.pk,
                outcome=Outcome.DENIED,
                metadata={"reason": "self_block"},
            )
            return Response(
                {"detail": "O'zingizni bloklay olmaysiz.", "code": "self_block_forbidden"},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = BlockUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        blocked = serializer.validated_data["blocked"]
        reason = serializer.validated_data.get("reason", "")
        if blocked:
            target.mark_blocked(reason)
            revoked = revoke_all_sessions(target, "user_blocked")
        else:
            target.unblock()
            revoked = 0
        log_event(
            action="admin.user_blocked" if blocked else "admin.user_unblocked",
            request=request,
            actor=request.user,
            target_type="user",
            target_id=target.pk,
            outcome=Outcome.SUCCESS,
            metadata={"reason": reason, "sessions_revoked": revoked},
        )
        return Response(AdminUserSerializer(target, context={"request": request}).data)


class AdminSessionListView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.users.manage"

    def get(self, request):
        qs = UserSession.objects.select_related("user").filter(
            revoked_at__isnull=True,
            absolute_expires_at__gt=timezone.now(),
            idle_expires_at__gt=timezone.now(),
        )
        user_id = request.query_params.get("user_id")
        if user_id:
            qs = qs.filter(user_id=user_id)
        page = StandardPagination()
        page_data = page.paginate_queryset(qs, request, view=self)
        data = UserSessionSerializer(page_data, many=True, context={"request": request}).data
        return page.get_paginated_response(data)


class AdminSessionRevokeView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.users.manage"

    def post(self, request, session_id: int):
        record = get_object_or_404(UserSession, pk=session_id)
        revoke_session(record, "revoked_by_admin")
        log_event(
            action="admin.session_revoked",
            request=request,
            actor=request.user,
            target_type="session",
            target_id=record.pk,
            metadata={"user_id": record.user_id},
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminRoleListView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.users.manage"

    def get(self, request):
        roles = Role.objects.prefetch_related("permissions").all()
        data = []
        for role in roles:
            item = RoleSerializer(role).data
            item["permissions"] = sorted(role.permissions.values_list("code", flat=True))
            data.append(item)
        return Response(data)


class AdminStatsView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.users.manage"

    def get(self, request):
        from events.models import Event, Registration

        return Response(
            {
                "users": User.objects.count(),
                "blocked_users": User.objects.filter(is_blocked=True).count(),
                "events": Event.objects.count(),
                "registrations": Registration.objects.count(),
                "active_sessions": UserSession.objects.filter(
                    revoked_at__isnull=True,
                    absolute_expires_at__gt=timezone.now(),
                ).count(),
            }
        )
