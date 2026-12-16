from __future__ import annotations

from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.constants import ROLE_PARTICIPANT
from accounts.models import Role, User
from events.models import Event, EventStatus, Registration

PASSWORD = "Str0ng!Passw0rd2026"


class BaseApiTestCase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.role_participant = Role.objects.get(code="participant")
        cls.role_organizer = Role.objects.get(code="organizer")
        cls.role_volunteer = Role.objects.get(code="volunteer")
        cls.role_admin = Role.objects.get(code="admin")

    def create_user(self, email: str, role_codes: list[str], **extra) -> User:
        defaults = {
            "email_verified_at": extra.pop("email_verified_at", timezone.now()),
        }
        user = User.objects.create_user(
            email=email,
            password=PASSWORD,
            full_name=extra.pop("full_name", email.split("@")[0].title()),
            **defaults,
            **extra,
        )
        user.roles.set(Role.objects.filter(code__in=role_codes))
        return user

    def csrf_token(self, client) -> str:
        response = client.get("/api/auth/csrf/")
        return response.json()["csrfToken"]

    def authenticate_client(self, user, password: str = PASSWORD):
        self.client.credentials(HTTP_X_CSRFTOKEN=self.csrf_token(self.client))
        response = self.client.post(
            "/api/auth/login/", {"email": user.email, "password": password}, format="json"
        )
        assert response.status_code == 200, response.data
        token = (
            self.client.cookies.get("eventpass_csrftoken").value
            if self.client.cookies.get("eventpass_csrftoken")
            else self.csrf_token(self.client)
        )
        self.client.credentials(HTTP_X_CSRFTOKEN=token)
        return self.client

    def create_event(self, organizer, **overrides) -> Event:
        now = timezone.now()
        defaults = {
            "organizer": organizer,
            "title": "Test tadbiri",
            "description": "Tavsif",
            "venue": "Toshkent",
            "starts_at": now + timedelta(days=5),
            "ends_at": now + timedelta(days=5, hours=4),
            "status": EventStatus.PUBLISHED,
            "capacity": 10,
        }
        defaults.update(overrides)
        return Event.objects.create(**defaults)

    def register_for(self, event: Event, participant) -> Registration:
        return Registration.objects.create(event=event, participant=participant)


def make_participant(test: BaseApiTestCase, email="participant@example.com"):
    return test.create_user(email, [ROLE_PARTICIPANT])
