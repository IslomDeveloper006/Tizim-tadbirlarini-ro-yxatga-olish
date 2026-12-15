from __future__ import annotations

from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import HasRBACPermission
from audit.models import Outcome
from audit.services import log_event
from common.pagination import StandardPagination

from .models import Event, EventStatus, Registration, parse_ticket_token
from .permissions import can_view_event_registrations, ensure_event_manager
from .serializers import (
    CheckInResultSerializer,
    CheckInSerializer,
    EventCreateSerializer,
    EventSerializer,
    OrganizerRegistrationSerializer,
    RegistrationSerializer,
)


class EventViewSet(viewsets.ModelViewSet):
    serializer_class = EventSerializer
    lookup_field = "id"

    def get_permissions(self):
        mapping = {
            "list": "event.read",
            "retrieve": "event.read",
            "create": "event.create",
            "update": "event.update",
            "partial_update": "event.update",
            "destroy": "event.delete",
            "mine": "event.create",
            "registrations": "registration.read.event",
            "register": "registration.create",
        }
        self.required_permission = mapping.get(self.action)
        permissions = [IsAuthenticated]
        if self.required_permission:
            permissions.append(HasRBACPermission)
        return [permission() for permission in permissions]

    def get_queryset(self):
        user = self.request.user
        if not user.is_authenticated:
            return Event.objects.none()
        if user.has_role("admin"):
            qs = Event.objects.all()
        elif user.has_role("organizer"):
            qs = Event.objects.filter(
                Q(status=EventStatus.PUBLISHED) | Q(organizer=user)
            )
        else:
            qs = Event.objects.filter(status=EventStatus.PUBLISHED)
        qs = qs.select_related("organizer").order_by("-starts_at", "-created_at").annotate(
            participant_count_annotated=Count(
                "registrations",
                filter=Q(
                    registrations__status__in=[
                        Registration.Status.REGISTERED,
                        Registration.Status.CHECKED_IN,
                    ]
                ),
                distinct=True,
            )
        )
        if user.is_authenticated:
            qs = qs.prefetch_related(
                Prefetch(
                    "registrations",
                    queryset=Registration.objects.filter(participant=user),
                    to_attr="my_registrations",
                )
            )
        return qs

    def get_serializer_class(self):
        if self.action == "create":
            return EventCreateSerializer
        return EventSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["include_registration"] = self.action in {"list", "retrieve"}
        return context

    def create(self, request, *args, **kwargs):
        """Validate with the whitelisted create serializer, respond enriched."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        output = EventSerializer(
            serializer.instance, context=self.get_serializer_context()
        ).data
        return Response(output, status=status.HTTP_201_CREATED)

    def perform_create(self, serializer):
        event = serializer.save(organizer=self.request.user)
        log_event(
            action="event.created",
            request=self.request,
            actor=self.request.user,
            target_type="event",
            target_id=event.pk,
            outcome=Outcome.SUCCESS,
            metadata={"title": event.title, "status": event.status},
        )

    def perform_update(self, serializer):
        event = self.get_object()
        ensure_event_manager(self.request.user, event)
        before = {"title": event.title, "status": event.status, "capacity": event.capacity}
        event = serializer.save()
        log_event(
            action="event.updated",
            request=self.request,
            actor=self.request.user,
            target_type="event",
            target_id=event.pk,
            outcome=Outcome.SUCCESS,
            metadata={"before": before, "after": {"title": event.title, "status": event.status, "capacity": event.capacity}},
        )

    def perform_destroy(self, instance):
        ensure_event_manager(self.request.user, instance)
        event_id = instance.pk
        title = instance.title
        instance.delete()
        log_event(
            action="event.deleted",
            request=self.request,
            actor=self.request.user,
            target_type="event",
            target_id=event_id,
            outcome=Outcome.SUCCESS,
            metadata={"title": title},
        )

    @action(detail=False, methods=["get"], url_path="mine")
    def mine(self, request):
        qs = (
            Event.objects.filter(organizer=request.user)
            .select_related("organizer")
            .order_by("-starts_at", "-created_at")
            .annotate(
                participant_count_annotated=Count(
                    "registrations",
                    filter=Q(
                        registrations__status__in=[
                            Registration.Status.REGISTERED,
                            Registration.Status.CHECKED_IN,
                        ]
                    ),
                    distinct=True,
                )
            )
        )
        page = StandardPagination()
        page_data = page.paginate_queryset(qs, request, view=self)
        serializer = EventSerializer(
            page_data, many=True, context={"request": request, "include_registration": False}
        )
        return page.get_paginated_response(serializer.data)

    @action(detail=True, methods=["get"], url_path="registrations")
    def registrations(self, request, id=None):
        event = self.get_object()
        if not can_view_event_registrations(request.user, event):
            # Do not reveal whether the event exists to an organizer who does
            # not own it; DRF's PermissionDenied is audited by middleware.
            raise PermissionDenied(
                "Faqat o'z tadbiringiz ishtirokchilarini ko'rishingiz mumkin."
            )
        qs = event.registrations.select_related(
            "participant", "checked_in_by"
        ).order_by("-registered_at")
        page = StandardPagination()
        page_data = page.paginate_queryset(qs, request, view=self)
        data = OrganizerRegistrationSerializer(page_data, many=True).data
        log_event(
            action="event.participants_viewed",
            request=request,
            actor=request.user,
            target_type="event",
            target_id=event.pk,
            outcome=Outcome.SUCCESS,
            metadata={"count": len(data)},
        )
        return page.get_paginated_response(data)

    @action(detail=True, methods=["post"], url_path="register")
    def register(self, request, id=None):
        """Register the current participant. Object-level checks are inside the lock."""
        with transaction.atomic():
            event = get_object_or_404(Event.objects.select_for_update(), pk=id)
            if not event.is_visible_to(request.user):
                return Response(
                    {"detail": "Tadbir topilmadi."}, status=status.HTTP_404_NOT_FOUND
                )
            if event.organizer_id == request.user.pk:
                return Response(
                    {"detail": "O'z tadbiringizga ishtirokchi sifatida yozila olmaysiz."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            existing = Registration.objects.filter(
                event=event, participant=request.user
            ).first()
            if existing and existing.status in {
                Registration.Status.REGISTERED,
                Registration.Status.CHECKED_IN,
            }:
                return Response(
                    {"detail": "Siz allaqachon ro'yxatdan o'tgansiz.", "code": "already_registered"},
                    status=status.HTTP_409_CONFLICT,
                )
            if not event.can_register():
                reason = (
                    "Tadbir to'lgan."
                    if event.is_full
                    else "Ro'yxatdan o'tish yopilgan."
                )
                return Response(
                    {"detail": reason, "code": "registration_closed"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if existing:
                existing.status = Registration.Status.REGISTERED
                existing.registered_at = timezone.now()
                existing.cancelled_at = None
                existing.checked_in_at = None
                existing.checked_in_by = None
                existing.save(
                    update_fields=[
                        "status",
                        "registered_at",
                        "cancelled_at",
                        "checked_in_at",
                        "checked_in_by",
                    ]
                )
                registration = existing
            else:
                registration = Registration.objects.create(
                    event=event, participant=request.user
                )
        log_event(
            action="registration.created",
            request=request,
            actor=request.user,
            target_type="registration",
            target_id=registration.pk,
            outcome=Outcome.SUCCESS,
            metadata={"event_id": str(event.pk)},
        )
        return Response(
            RegistrationSerializer(registration).data, status=status.HTTP_201_CREATED
        )


class MyRegistrationsView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "registration.read.own"

    def get(self, request):
        qs = (
            Registration.objects.filter(participant=request.user)
            .select_related("event")
            .order_by("-registered_at")
        )
        page = StandardPagination()
        page_data = page.paginate_queryset(qs, request, view=self)
        return page.get_paginated_response(
            RegistrationSerializer(page_data, many=True).data
        )


class RegistrationDetailView(APIView):
    """Owner-scoped ticket lookup; avoids scanning paginated 'my' registrations."""

    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "registration.read.own"

    def get(self, request, registration_id):
        registration = get_object_or_404(
            Registration.objects.select_related("event"),
            pk=registration_id,
            participant=request.user,
        )
        return Response(RegistrationSerializer(registration).data)


class RegistrationCancelView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "registration.cancel.own"

    def post(self, request, registration_id):
        # Object-level ownership check prevents IDOR (T1).
        registration = get_object_or_404(
            Registration.objects.select_related("event"),
            pk=registration_id,
            participant=request.user,
        )
        if registration.status == Registration.Status.CHECKED_IN:
            return Response(
                {"detail": "Check-in qilingan chiptani bekor qilib bo'lmaydi."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if registration.status == Registration.Status.CANCELLED:
            return Response(
                {"detail": "Allaqachon bekor qilingan.", "code": "already_cancelled"},
                status=status.HTTP_409_CONFLICT,
            )
        if registration.event.starts_at <= timezone.now():
            return Response(
                {"detail": "Tadbir boshlanganidan keyin bekor qilib bo'lmaydi."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        registration.cancel()
        log_event(
            action="registration.cancelled",
            request=request,
            actor=request.user,
            target_type="registration",
            target_id=registration.pk,
            outcome=Outcome.SUCCESS,
        )
        return Response(RegistrationSerializer(registration).data)


class CheckInView(APIView):
    """Variant 22 unique task: a volunteer can only perform check-in."""

    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "checkin.perform"

    @extend_schema(request=CheckInSerializer, responses={200: CheckInResultSerializer})
    def post(self, request):
        if not request.user.has_role("volunteer"):
            log_event(
                action="checkin.denied",
                request=request,
                actor=request.user,
                outcome=Outcome.DENIED,
                metadata={"reason": "not_volunteer"},
            )
            return Response(
                {"detail": "Check-in faqat ko'ngilli roli uchun.", "code": "volunteer_only"},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = CheckInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token = serializer.validated_data["token"]
        registration_id = parse_ticket_token(token)
        if not registration_id:
            log_event(
                action="checkin.invalid_ticket",
                request=request,
                actor=request.user,
                outcome=Outcome.FAILURE,
                metadata={"reason": "bad_signature"},
            )
            return Response(
                {"detail": "Chipta yaroqsiz.", "code": "invalid_ticket"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            registration = (
                Registration.objects.select_for_update()
                .select_related("event", "participant")
                .filter(pk=registration_id)
                .first()
            )
            if not registration:
                return Response(
                    {"detail": "Chipta topilmadi.", "code": "not_found"},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if registration.event.status != EventStatus.PUBLISHED:
                return Response(
                    {"detail": "Tadbir check-in uchun faol emas."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if registration.status == Registration.Status.CANCELLED:
                return Response(
                    {"detail": "Chipta bekor qilingan.", "code": "cancelled"},
                    status=status.HTTP_409_CONFLICT,
                )
            if registration.status == Registration.Status.CHECKED_IN:
                return Response(
                    {
                        "detail": "Bu chipta allaqachon check-in qilingan.",
                        "code": "already_checked_in",
                        "checked_in_at": registration.checked_in_at,
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            registration.status = Registration.Status.CHECKED_IN
            registration.checked_in_at = timezone.now()
            registration.checked_in_by = request.user
            registration.save(
                update_fields=["status", "checked_in_at", "checked_in_by"]
            )

        log_event(
            action="checkin.performed",
            request=request,
            actor=request.user,
            target_type="registration",
            target_id=registration.pk,
            outcome=Outcome.SUCCESS,
            metadata={
                "event_id": str(registration.event_id),
                "participant_id": registration.participant_id,
            },
        )
        return Response(
            {
                "status": "checked_in",
                "participant_name": registration.participant.full_name,
                "event_title": registration.event.title,
                "checked_in_at": registration.checked_in_at,
            }
        )
