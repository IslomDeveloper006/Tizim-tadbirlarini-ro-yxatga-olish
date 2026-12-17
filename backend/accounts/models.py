from __future__ import annotations

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _normalize_email(self, email: str) -> str:
        email = self.normalize_email((email or "").strip()).lower()
        if not email:
            raise ValueError("Email kiritilishi shart")
        return email

    def create_user(self, email: str, password: str | None = None, **extra_fields):
        email = self._normalize_email(email)
        user = self.model(email=email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email: str, password: str, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_active", True)
        if not extra_fields.get("is_staff") or not extra_fields.get("is_superuser"):
            raise ValueError("Superuser is_staff=True va is_superuser=True bo'lishi shart")
        return self.create_user(email=email, password=password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    id = models.BigAutoField(primary_key=True)
    email = models.EmailField(unique=True, db_index=True)
    full_name = models.CharField(max_length=150)
    roles = models.ManyToManyField("accounts.Role", related_name="users", blank=True)

    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    is_blocked = models.BooleanField(default=False)
    blocked_at = models.DateTimeField(null=True, blank=True)
    blocked_reason = models.CharField(max_length=300, blank=True)

    google_sub = models.CharField(
        max_length=255, unique=True, null=True, blank=True, db_index=True
    )
    google_email = models.EmailField(blank=True)
    google_linked_at = models.DateTimeField(null=True, blank=True)
    email_verified_at = models.DateTimeField(null=True, blank=True)

    date_joined = models.DateTimeField(default=timezone.now)
    last_login_ip = models.GenericIPAddressField(null=True, blank=True)
    password_changed_at = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        ordering = ["-date_joined"]
        verbose_name = "Foydalanuvchi"

    def __str__(self) -> str:
        return f"{self.email} ({self.full_name})"

    def save(self, *args, **kwargs):
        self.email = (self.email or "").strip().lower()
        super().save(*args, **kwargs)

    def clean(self):
        super().clean()
        if not self.full_name.strip():
            raise ValidationError({"full_name": "To'liq ism kiritilishi shart"})

    @property
    def role_codes(self) -> list[str]:
        return sorted(self.roles.values_list("code", flat=True))

    @property
    def primary_role(self) -> str:
        priority = ["admin", "organizer", "volunteer", "participant"]
        codes = set(self.role_codes)
        for code in priority:
            if code in codes:
                return code
        return "participant"

    def has_role(self, *codes: str) -> bool:
        if not codes:
            return False
        return self.roles.filter(code__in=codes).exists()

    def has_perm_code(self, code: str) -> bool:
        if not self.is_authenticated or self.is_blocked or not self.is_active:
            return False
        return self.roles.filter(permissions__code=code).exists()

    @property
    def permission_codes(self) -> list[str]:
        return sorted(
            self.roles.filter(permissions__isnull=False)
            .values_list("permissions__code", flat=True)
            .distinct()
        )

    def mark_blocked(self, reason: str = ""):
        self.is_blocked = True
        self.blocked_at = timezone.now()
        self.blocked_reason = reason[:300]
        self.is_active = False
        self.save(update_fields=["is_blocked", "blocked_at", "blocked_reason", "is_active"])

    def unblock(self):
        self.is_blocked = False
        self.blocked_at = None
        self.blocked_reason = ""
        self.is_active = True
        self.save(update_fields=["is_blocked", "blocked_at", "blocked_reason", "is_active"])


class Role(models.Model):
    code = models.SlugField(max_length=50, unique=True)
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=300, blank=True)
    permissions = models.ManyToManyField(
        "accounts.RolePermission", related_name="roles", blank=True
    )

    class Meta:
        ordering = ["code"]
        verbose_name = "Rol"

    def __str__(self) -> str:
        return f"{self.name} ({self.code})"


class RolePermission(models.Model):
    code = models.SlugField(max_length=100, unique=True)
    name = models.CharField(max_length=150)
    resource = models.CharField(max_length=50)
    action = models.CharField(max_length=50)

    class Meta:
        ordering = ["code"]
        verbose_name = "Ruxsat"
        verbose_name_plural = "Ruxsatlar"

    def __str__(self) -> str:
        return self.code


class LoginAttempt(models.Model):
    class Kind(models.TextChoices):
        PASSWORD = "password", "Parol"
        TOTP = "totp", "TOTP"
        BACKUP = "backup", "Zaxira kod"
        PASSWORD_RESET = "password_reset", "Parol tiklash"

    email = models.EmailField(db_index=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    user = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="login_attempts"
    )
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.PASSWORD)
    # Some outcomes are verbose (e.g. "email_verification_requested" = 28 chars).
    # Keep this wider than every written value: SQLite ignores max_length, but
    # PostgreSQL enforces it and would otherwise raise DataError on register.
    outcome = models.CharField(max_length=64, db_index=True)
    user_agent = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["email", "ip", "kind", "created_at"])]


class UserSession(models.Model):
    id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sessions")
    session_key_hash = models.CharField(max_length=64, unique=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    last_seen_at = models.DateTimeField(default=timezone.now)
    idle_expires_at = models.DateTimeField()
    absolute_expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_reason = models.CharField(max_length=100, blank=True)

    class Meta:
        ordering = ["-last_seen_at"]
        indexes = [
            models.Index(fields=["user", "revoked_at"]),
            models.Index(fields=["session_key_hash"]),
        ]

    @property
    def is_active(self) -> bool:
        return self.revoked_at is None and self.absolute_expires_at > timezone.now()

    def __str__(self) -> str:
        return f"{self.user_id}:{self.session_key_hash[:10]}"


class TwoFactor(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="two_factor")
    secret_encrypted = models.TextField()
    enabled = models.BooleanField(default=False)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    last_used_counter = models.BigIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"2FA:{self.user_id}:{self.enabled}"


class BackupCode(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="backup_codes")
    code_hash = models.CharField(max_length=255)
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["created_at"]

    @property
    def is_used(self) -> bool:
        return self.used_at is not None


class OAuthState(models.Model):
    state_hash = models.CharField(max_length=64, unique=True)
    nonce_hash = models.CharField(max_length=64)
    code_verifier_encrypted = models.TextField()
    browser_session_hash = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["expires_at", "used_at"])]

    @property
    def is_usable(self) -> bool:
        return self.used_at is None and self.expires_at > timezone.now()


class PasswordResetToken(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="password_resets")
    token_hash = models.CharField(max_length=64, unique=True)
    requested_ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["expires_at", "used_at"])]

    @property
    def is_usable(self) -> bool:
        return self.used_at is None and self.expires_at > timezone.now()

class EmailVerificationToken(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="email_verifications")
    token_hash = models.CharField(max_length=64, unique=True)
    requested_ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["expires_at", "used_at"])]

    @property
    def is_usable(self) -> bool:
        return self.used_at is None and self.expires_at > timezone.now()

