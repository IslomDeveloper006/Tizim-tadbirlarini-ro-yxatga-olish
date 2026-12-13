from __future__ import annotations

import base64
import hashlib
import hmac
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone


class EventStatus(models.TextChoices):
    DRAFT = "draft", "Qoralama"
    PUBLISHED = "published", "E'lon qilingan"
    CANCELLED = "cancelled", "Bekor qilingan"
    COMPLETED = "completed", "Tugagan"


class Event(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organizer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="organized_events",
    )
    title = models.CharField(max_length=180)
    description = models.TextField(blank=True)
    venue = models.CharField(max_length=200)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    status = models.CharField(
        max_length=20, choices=EventStatus.choices, default=EventStatus.DRAFT
    )
    capacity = models.PositiveIntegerField(default=100)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["starts_at"]
        indexes = [
            models.Index(fields=["status", "starts_at"]),
            models.Index(fields=["organizer"]),
        ]
        verbose_name = "Tadbir"

    def __str__(self) -> str:
        return self.title

    def clean(self):
        if self.ends_at and self.starts_at and self.ends_at <= self.starts_at:
            raise ValidationError({"ends_at": "Tugash vaqti boshlanishdan keyin bo'lishi shart."})
        if self.capacity < 1:
            raise ValidationError({"capacity": "Sig'im kamida 1 bo'lishi kerak."})

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)

    def is_visible_to(self, user) -> bool:
        if user.has_role("admin"):
            return True
        if self.organizer_id == user.pk:
            return True
        return self.status == EventStatus.PUBLISHED

    def can_be_managed_by(self, user) -> bool:
        return user.has_role("admin") or self.organizer_id == user.pk

    def can_register(self, now=None) -> bool:
        now = now or timezone.now()
        return (
            self.status == EventStatus.PUBLISHED
            and self.starts_at > now
            and self.registration_count < self.capacity
        )

    @property
    def registration_count(self) -> int:
        return self.registrations.filter(
            status__in=[Registration.Status.REGISTERED, Registration.Status.CHECKED_IN]
        ).count()

    @property
    def is_full(self) -> bool:
        return self.registration_count >= self.capacity


class Registration(models.Model):
    class Status(models.TextChoices):
        REGISTERED = "registered", "Ro'yxatdan o'tgan"
        CANCELLED = "cancelled", "Bekor qilingan"
        CHECKED_IN = "checked_in", "Check-in qilingan"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="registrations")
    participant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="registrations",
    )
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.REGISTERED
    )
    registered_at = models.DateTimeField(default=timezone.now)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    checked_in_at = models.DateTimeField(null=True, blank=True)
    checked_in_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="performed_checkins",
    )

    class Meta:
        ordering = ["-registered_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "participant"], name="unique_event_participant"
            )
        ]
        indexes = [
            models.Index(fields=["event", "status"]),
            models.Index(fields=["participant", "status"]),
        ]
        verbose_name = "Ro'yxatdan o'tish"

    def __str__(self) -> str:
        return f"{self.participant_id}@{self.event_id}"

    @property
    def ticket_token(self) -> str:
        return make_ticket_token(self.pk)

    def cancel(self):
        self.status = self.Status.CANCELLED
        self.cancelled_at = timezone.now()
        self.save(update_fields=["status", "cancelled_at"])


def _ticket_signer() -> bytes:
    return settings.TICKET_SECRET.encode("utf-8")


def make_ticket_token(registration_id) -> str:
    payload = str(registration_id)
    signature = hmac.new(
        _ticket_signer(), payload.encode("utf-8"), hashlib.sha256
    ).digest()
    encoded = base64.urlsafe_b64encode(signature).rstrip(b"=").decode("ascii")
    return f"EVT1.{payload}.{encoded}"


def parse_ticket_token(token: str) -> uuid.UUID | None:
    """Validate the HMAC before touching the database. Returns registration id."""
    if not token or not isinstance(token, str):
        return None
    parts = token.strip().split(".")
    if len(parts) != 3 or parts[0] != "EVT1":
        return None
    try:
        registration_id = uuid.UUID(parts[1])
    except (ValueError, AttributeError):
        return None
    expected = make_ticket_token(registration_id).split(".")[2]
    if not hmac.compare_digest(expected, parts[2]):
        return None
    return registration_id
