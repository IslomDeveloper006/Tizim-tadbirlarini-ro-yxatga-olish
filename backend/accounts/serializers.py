from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .constants import ALL_ROLES
from .models import Role, UserSession

User = get_user_model()


class RoleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = ["code", "name", "description"]


class UserSerializer(serializers.ModelSerializer):
    roles = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()
    two_factor_enabled = serializers.SerializerMethodField()
    google_linked = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "roles",
            "permissions",
            "primary_role",
            "is_blocked",
            "two_factor_enabled",
            "google_linked",
            "date_joined",
        ]
        read_only_fields = fields

    def get_roles(self, obj) -> list[dict]:
        return [
            {"code": role.code, "name": role.name}
            for role in obj.roles.all().order_by("code")
        ]

    def get_permissions(self, obj) -> list[str]:
        return obj.permission_codes

    def get_two_factor_enabled(self, obj) -> bool:
        return bool(getattr(obj, "two_factor", None) and obj.two_factor.enabled)

    def get_google_linked(self, obj) -> bool:
        return bool(obj.google_sub)


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    full_name = serializers.CharField(max_length=150, min_length=2)
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirm = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_email(self, value: str) -> str:
        email = value.strip().lower()
        existing = User.objects.filter(email__iexact=email).first()
        # Allow re-register only when previous account was never verified (cleanup stale fake signups).
        if existing and existing.email_verified_at:
            raise serializers.ValidationError(
                "Bu email bilan akkaunt allaqachon mavjud. Kirish yoki parolni tiklashdan foydalaning."
            )
        self.context["existing_unverified"] = existing if existing and not existing.email_verified_at else None
        return email

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError({"password_confirm": "Parollar mos emas."})
        candidate = User(
            email=attrs["email"].strip().lower(), full_name=attrs["full_name"].strip()
        )
        try:
            validate_password(attrs["password"], candidate)
        except ValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class TwoFactorCodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=20)
    method = serializers.ChoiceField(choices=["totp", "backup"], default="totp")


class ProfileUpdateSerializer(serializers.ModelSerializer):
    """Only explicitly listed fields are writable (mass-assignment defence)."""

    class Meta:
        model = User
        fields = ["full_name"]
        extra_kwargs = {"full_name": {"min_length": 2, "max_length": 150}}


class UserSessionSerializer(serializers.ModelSerializer):
    current = serializers.SerializerMethodField()

    class Meta:
        model = UserSession
        fields = [
            "id",
            "ip",
            "user_agent",
            "created_at",
            "last_seen_at",
            "idle_expires_at",
            "absolute_expires_at",
            "current",
        ]

    def get_current(self, obj) -> bool:
        session = self.context.get("request")
        if not session:
            return False
        return session.session.get("auth_session_id") == obj.pk


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class PasswordResetConfirmSerializer(serializers.Serializer):
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password_confirm = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        if attrs["new_password"] != attrs["new_password_confirm"]:
            raise serializers.ValidationError(
                {"new_password_confirm": "Parollar mos emas."}
            )
        return attrs

class EmailVerifyConfirmSerializer(serializers.Serializer):
    token = serializers.CharField()

class EmailVerifyResendSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)



class TwoFactorSetupConfirmSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=6)


class DisableTwoFactorSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    code = serializers.CharField(max_length=20)


class AdminUserSerializer(serializers.ModelSerializer):
    roles = RoleSerializer(many=True, read_only=True)
    role_codes = serializers.SerializerMethodField()
    active_sessions = serializers.SerializerMethodField()
    google_linked = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "roles",
            "role_codes",
            "is_active",
            "is_blocked",
            "blocked_reason",
            "google_linked",
            "date_joined",
            "last_login",
            "active_sessions",
        ]

    def get_role_codes(self, obj) -> list[str]:
        return obj.role_codes

    def get_active_sessions(self, obj) -> int:
        return obj.sessions.filter(revoked_at__isnull=True).count()

    def get_google_linked(self, obj) -> bool:
        return bool(obj.google_sub)


class RoleAssignmentSerializer(serializers.Serializer):
    roles = serializers.ListField(
        child=serializers.ChoiceField(choices=ALL_ROLES), allow_empty=False
    )

    def validate_roles(self, value):
        return sorted(set(value))


class BlockUserSerializer(serializers.Serializer):
    blocked = serializers.BooleanField()
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
