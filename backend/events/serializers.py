from __future__ import annotations

from django.utils import timezone
from rest_framework import serializers

from .models import Event, EventStatus, Registration


class EventSerializer(serializers.ModelSerializer):
    organizer_id = serializers.IntegerField(source="organizer.id", read_only=True)
    organizer_name = serializers.CharField(source="organizer.full_name", read_only=True)
    participant_count = serializers.SerializerMethodField()
    is_full = serializers.SerializerMethodField()
    can_manage = serializers.SerializerMethodField()
    my_registration_status = serializers.SerializerMethodField()
    my_registration_id = serializers.SerializerMethodField()

    class Meta:
        model = Event
        fields = [
            "id",
            "title",
            "description",
            "venue",
            "starts_at",
            "ends_at",
            "status",
            "capacity",
            "organizer_id",
            "organizer_name",
            "participant_count",
            "is_full",
            "can_manage",
            "my_registration_status",
            "my_registration_id",
            "created_at",
        ]
        read_only_fields = [
            "id",
            "organizer_id",
            "organizer_name",
            "participant_count",
            "is_full",
            "can_manage",
            "my_registration_status",
            "my_registration_id",
            "created_at",
        ]

    def validate(self, attrs):
        starts = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        ends = attrs.get("ends_at", getattr(self.instance, "ends_at", None))
        if starts and ends and ends <= starts:
            raise serializers.ValidationError(
                {"ends_at": "Tugash vaqti boshlanishdan keyin bo'lishi shart."}
            )
        capacity = attrs.get("capacity", getattr(self.instance, "capacity", 100))
        if capacity is not None and capacity < 1:
            raise serializers.ValidationError({"capacity": "Sig'im kamida 1 bo'lishi kerak."})
        return attrs

    def _my_registration(self, obj):
        if not self.context.get("include_registration"):
            return None
        regs = getattr(obj, "my_registrations", None)
        if regs is None:
            user = self.context.get("request").user
            return obj.registrations.filter(participant=user).first()
        return regs[0] if regs else None

    def get_participant_count(self, obj) -> int:
        annotated = getattr(obj, "participant_count_annotated", None)
        if annotated is not None:
            return annotated
        return obj.registration_count

    def get_is_full(self, obj) -> bool:
        return self.get_participant_count(obj) >= obj.capacity

    def get_can_manage(self, obj) -> bool:
        request = self.context.get("request")
        return bool(request and obj.can_be_managed_by(request.user))

    def get_my_registration_status(self, obj) -> str | None:
        reg = self._my_registration(obj)
        return reg.status if reg else None

    def get_my_registration_id(self, obj) -> str | None:
        reg = self._my_registration(obj)
        return str(reg.pk) if reg else None


class EventCreateSerializer(serializers.ModelSerializer):
    """Whitelisted fields only: organizer and counters cannot be mass-assigned."""

    class Meta:
        model = Event
        fields = [
            "title",
            "description",
            "venue",
            "starts_at",
            "ends_at",
            "status",
            "capacity",
        ]

    def validate_status(self, value):
        if value not in {EventStatus.DRAFT, EventStatus.PUBLISHED}:
            raise serializers.ValidationError(
                "Yangi tadbir faqat qoralama yoki e'lon qilingan bo'lishi mumkin."
            )
        return value

    def validate(self, attrs):
        if attrs["ends_at"] <= attrs["starts_at"]:
            raise serializers.ValidationError(
                {"ends_at": "Tugash vaqti boshlanishdan keyin bo'lishi shart."}
            )
        if attrs["starts_at"] <= timezone.now():
            raise serializers.ValidationError(
                {"starts_at": "Tadbir boshlanish vaqti kelajakda bo'lishi kerak."}
            )
        return attrs


class RegistrationSerializer(serializers.ModelSerializer):
    event_id = serializers.UUIDField(source="event.id", read_only=True)
    event_title = serializers.CharField(source="event.title", read_only=True)
    event_starts_at = serializers.DateTimeField(source="event.starts_at", read_only=True)
    event_venue = serializers.CharField(source="event.venue", read_only=True)
    ticket_token = serializers.CharField(read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = Registration
        fields = [
            "id",
            "event_id",
            "event_title",
            "event_starts_at",
            "event_venue",
            "status",
            "status_display",
            "ticket_token",
            "registered_at",
            "checked_in_at",
            "cancelled_at",
        ]


class OrganizerRegistrationSerializer(serializers.ModelSerializer):
    participant_name = serializers.CharField(source="participant.full_name", read_only=True)
    participant_email = serializers.EmailField(source="participant.email", read_only=True)
    checked_in_by_name = serializers.CharField(
        source="checked_in_by.full_name", read_only=True, default=None
    )
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = Registration
        fields = [
            "id",
            "participant_name",
            "participant_email",
            "status",
            "status_display",
            "registered_at",
            "checked_in_at",
            "checked_in_by_name",
        ]


class CheckInSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=200, trim_whitespace=True)


class CheckInResultSerializer(serializers.Serializer):
    status = serializers.CharField()
    participant_name = serializers.CharField()
    event_title = serializers.CharField()
    checked_in_at = serializers.DateTimeField(allow_null=True)
