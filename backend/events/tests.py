from __future__ import annotations

from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APIClient

from common.testing import PASSWORD, BaseApiTestCase
from events.models import Event, EventStatus, Registration, make_ticket_token


class EventAuthorizationTests(BaseApiTestCase):
    def setUp(self):
        self.organizer = self.create_user("org@example.com", ["organizer"])
        self.organizer2 = self.create_user("org2@example.com", ["organizer"])
        self.participant = self.create_user("part@example.com", ["participant"])
        self.participant2 = self.create_user("part2@example.com", ["participant"])
        self.volunteer = self.create_user("vol@example.com", ["volunteer"])
        self.admin = self.create_user("adm@example.com", ["admin"])
        self.event = self.create_event(self.organizer, title="Mening tadbirim")
        self.other_event = self.create_event(self.organizer2, title="Boshqa tadbir")

    def test_organizer_creates_event_and_cannot_mass_assign_owner(self):
        self.authenticate_client(self.organizer)
        now = timezone.now() + timedelta(days=10)
        response = self.client.post(
            "/api/events/",
            {
                "title": "Yangi tadbir",
                "description": "Desc",
                "venue": "X",
                "starts_at": now.isoformat(),
                "ends_at": (now + timedelta(hours=2)).isoformat(),
                "status": "published",
                "capacity": 20,
                "organizer": self.organizer2.pk,
                "participant_count": 999,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        event = Event.objects.get(pk=response.data["id"])
        self.assertEqual(event.organizer_id, self.organizer.pk)
        self.assertEqual(event.capacity, 20)

    def test_participant_cannot_create_event(self):
        self.authenticate_client(self.participant)
        response = self.client.post("/api/events/", {}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_horizontal_privilege_escalation_on_event_update(self):
        self.authenticate_client(self.organizer)
        response = self.client.patch(
            f"/api/events/{self.other_event.pk}/",
            {"title": "Hacked"},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.other_event.refresh_from_db()
        self.assertEqual(self.other_event.title, "Boshqa tadbir")

    def test_organizer_only_sees_own_event_participants_abac(self):
        self.register_for(self.event, self.participant)
        self.register_for(self.other_event, self.participant2)
        self.authenticate_client(self.organizer)
        own = self.client.get(f"/api/events/{self.event.pk}/registrations/")
        self.assertEqual(own.status_code, 200)
        self.assertEqual(own.data["count"], 1)
        foreign = self.client.get(
            f"/api/events/{self.other_event.pk}/registrations/"
        )
        self.assertEqual(foreign.status_code, 403)
        # The body must not leak the other organizer's participant data.
        self.assertNotIn("part2@example.com", str(foreign.data))

    def test_draft_of_another_organizer_is_hidden(self):
        draft = self.create_event(self.organizer2, status=EventStatus.DRAFT)
        self.authenticate_client(self.organizer)
        response = self.client.get(f"/api/events/{draft.pk}/")
        self.assertEqual(response.status_code, 404)
        own_draft = self.create_event(self.organizer, status=EventStatus.DRAFT)
        self.assertEqual(
            self.client.get(f"/api/events/{own_draft.pk}/").status_code, 200
        )

    def test_volunteer_cannot_read_participants(self):
        self.register_for(self.event, self.participant)
        self.authenticate_client(self.volunteer)
        response = self.client.get(f"/api/events/{self.event.pk}/registrations/")
        self.assertEqual(response.status_code, 403)
        # But volunteers can see the public event itself.
        self.assertEqual(
            self.client.get(f"/api/events/{self.event.pk}/").status_code, 200
        )


class RegistrationFlowTests(BaseApiTestCase):
    def setUp(self):
        self.organizer = self.create_user("org@example.com", ["organizer"])
        self.participant = self.create_user("part@example.com", ["participant"])
        self.participant2 = self.create_user("part2@example.com", ["participant"])
        self.event = self.create_event(self.organizer, capacity=1)

    def test_register_duplicate_capacity_and_ticket(self):
        self.authenticate_client(self.participant)
        response = self.client.post(f"/api/events/{self.event.pk}/register/")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(response.data["ticket_token"].startswith("EVT1."))
        registration_id = response.data["id"]
        self.assertEqual(
            self.client.post(f"/api/events/{self.event.pk}/register/").status_code,
            409,
        )
        mine = self.client.get("/api/registrations/my/")
        self.assertEqual(mine.status_code, 200)
        self.assertEqual(mine.data["count"], 1)

        second = self.create_user("cap@example.com", ["participant"])
        client2 = APIClient()
        csrf = client2.get("/api/auth/csrf/").json()["csrfToken"]
        client2.credentials(HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(
            client2.post(
                "/api/auth/login/",
                {"email": second.email, "password": PASSWORD},
                format="json",
            ).status_code,
            200,
        )
        full = client2.post(f"/api/events/{self.event.pk}/register/")
        self.assertEqual(full.status_code, 400)
        self.assertIn("to'lgan", full.data["detail"])

    def test_idor_cancel_other_users_registration(self):
        registration = self.register_for(self.event, self.participant2)
        self.authenticate_client(self.participant)
        response = self.client.post(
            f"/api/registrations/{registration.pk}/cancel/"
        )
        self.assertEqual(response.status_code, 404)
        registration.refresh_from_db()
        self.assertEqual(registration.status, Registration.Status.REGISTERED)

    def test_owner_can_fetch_registration_detail_without_list_truncation(self):
        registration = self.register_for(self.event, self.participant)
        self.authenticate_client(self.participant)
        response = self.client.get(f"/api/registrations/{registration.pk}/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(str(response.data["id"]), str(registration.pk))
        self.assertEqual(response.data["event_id"], str(self.event.pk))
        self.assertTrue(response.data["ticket_token"].startswith("EVT1."))

    def test_registration_detail_is_object_scoped(self):
        registration = self.register_for(self.event, self.participant2)
        self.authenticate_client(self.participant)
        response = self.client.get(f"/api/registrations/{registration.pk}/")
        self.assertEqual(response.status_code, 404)

    def test_cancel_own_registration(self):
        self.authenticate_client(self.participant)
        create = self.client.post(f"/api/events/{self.event.pk}/register/")
        reg_id = create.data["id"]
        response = self.client.post(f"/api/registrations/{reg_id}/cancel/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "cancelled")

    def test_event_counts_and_visibility(self):
        self.register_for(self.event, self.participant)
        self.authenticate_client(self.participant)
        detail = self.client.get(f"/api/events/{self.event.pk}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["participant_count"], 1)
        self.assertEqual(detail.data["my_registration_status"], "registered")
        self.assertFalse(detail.data["can_manage"])


class CheckInTests(BaseApiTestCase):
    def setUp(self):
        self.organizer = self.create_user("org@example.com", ["organizer"])
        self.organizer2 = self.create_user("org2@example.com", ["organizer"])
        self.participant = self.create_user("part@example.com", ["participant"])
        self.volunteer = self.create_user("vol@example.com", ["volunteer"])
        self.event = self.create_event(self.organizer)
        self.registration = self.register_for(self.event, self.participant)

    def test_volunteer_can_check_in_once(self):
        self.authenticate_client(self.volunteer)
        response = self.client.post(
            "/api/checkin/",
            {"token": self.registration.ticket_token},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.registration.refresh_from_db()
        self.assertEqual(self.registration.status, Registration.Status.CHECKED_IN)
        self.assertEqual(self.registration.checked_in_by, self.volunteer)
        again = self.client.post(
            "/api/checkin/",
            {"token": self.registration.ticket_token},
            format="json",
        )
        self.assertEqual(again.status_code, 409)

    def test_organizer_and_participant_cannot_check_in(self):
        for user in (self.organizer, self.participant):
            self.authenticate_client(user)
            response = self.client.post(
                "/api/checkin/",
                {"token": self.registration.ticket_token},
                format="json",
            )
            self.assertEqual(response.status_code, 403, user.email)

    def test_forged_ticket_is_rejected(self):
        self.authenticate_client(self.volunteer)
        forged = make_ticket_token(self.registration.pk)[:-4] + "aaaa"
        response = self.client.post(
            "/api/checkin/", {"token": forged}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.registration.refresh_from_db()
        self.assertEqual(self.registration.status, Registration.Status.REGISTERED)

    def test_cancelled_ticket_cannot_be_checked_in(self):
        self.registration.cancel()
        self.authenticate_client(self.volunteer)
        response = self.client.post(
            "/api/checkin/",
            {"token": self.registration.ticket_token},
            format="json",
        )
        self.assertEqual(response.status_code, 409)

    def test_organizer_cannot_check_in_other_event_participant(self):
        """Check-in is reserved for the volunteer role."""
        self.authenticate_client(self.organizer2)
        response = self.client.post(
            "/api/checkin/",
            {"token": self.registration.ticket_token},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("part@example.com", str(response.data))


class VariantRuleBypassTests(BaseApiTestCase):
    """T12: deliberate attempts to bypass variant 22's ABAC rule.

    Rule: an organizer may only see participants of events they organize, and
    only a volunteer may perform check-in.  Every bypass vector below must be
    rejected by the server even when valid UUIDs/IDs are known.
    """

    def setUp(self):
        self.victim_organizer = self.create_user("victim-org@example.com", ["organizer"])
        self.attacker = self.create_user("attacker-org@example.com", ["organizer"])
        self.victim_participant = self.create_user(
            "victim-part@example.com", ["participant"]
        )
        self.victim_event = self.create_event(
            self.victim_organizer, title="Boshqa tashkilotchi tadbiri"
        )
        self.attacker_event = self.create_event(
            self.attacker, title="Hujumchi tadbiri"
        )
        self.foreign_registration = self.register_for(
            self.victim_event, self.victim_participant
        )

    def test_direct_uuid_and_query_parameter_spoofing_are_rejected(self):
        self.authenticate_client(self.attacker)
        url = f"/api/events/{self.victim_event.pk}/registrations/"
        suffixes = (
            "",
            f"?organizer={self.attacker.pk}",
            f"?organizer_id={self.attacker.pk}",
            f"?event={self.attacker_event.pk}",
            "?role=admin",
            "?status=published",
        )
        for suffix in suffixes:
            response = self.client.get(url + suffix)
            self.assertEqual(response.status_code, 403, suffix)
            self.assertNotIn(self.victim_participant.email, str(response.data))

    def test_ownership_mass_assignment_on_update_is_rejected(self):
        self.authenticate_client(self.attacker)
        response = self.client.patch(
            f"/api/events/{self.victim_event.pk}/",
            {
                "organizer": self.attacker.pk,
                "organizer_id": self.attacker.pk,
                "title": "O'zgartirildi",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.victim_event.refresh_from_db()
        self.assertEqual(self.victim_event.organizer_id, self.victim_organizer.pk)
        self.assertEqual(self.victim_event.title, "Boshqa tashkilotchi tadbiri")

    def test_own_registrations_list_does_not_leak_foreign_participants(self):
        self.authenticate_client(self.attacker)
        # Organizers have no "read own ticket" permission: deny by default.
        response = self.client.get("/api/registrations/my/")
        self.assertEqual(response.status_code, 403)
        self.assertNotIn(self.victim_participant.email, str(response.data))
        mine = self.client.get("/api/events/mine/")
        ids = {row["id"] for row in mine.data["results"]}
        self.assertNotIn(str(self.victim_event.pk), ids)

    def test_create_with_spoofed_owner_still_uses_authenticated_user(self):
        self.authenticate_client(self.attacker)
        starts = timezone.now() + timedelta(days=7)
        response = self.client.post(
            "/api/events/",
            {
                "title": "Rollarni soxtalashtirish urinishi",
                "venue": "Toshkent",
                "starts_at": starts.isoformat(),
                "ends_at": (starts + timedelta(hours=2)).isoformat(),
                "status": "published",
                "capacity": 5,
                "organizer": self.victim_organizer.pk,
                "organizer_id": self.victim_organizer.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        created = Event.objects.get(pk=response.data["id"])
        self.assertEqual(created.organizer_id, self.attacker.pk)

    def test_full_admin_role_escalation_attempt_is_denied(self):
        participant = self.create_user("escalator@example.com", ["participant"])
        self.authenticate_client(participant)
        response = self.client.put(
            f"/api/auth/admin/users/{participant.pk}/roles/",
            {"roles": ["admin", "organizer"]},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        participant.refresh_from_db()
        self.assertEqual(participant.role_codes, ["participant"])

    def test_checkin_by_another_organizer_is_rejected(self):
        self.authenticate_client(self.attacker)
        response = self.client.post(
            "/api/checkin/",
            {"token": self.foreign_registration.ticket_token},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.foreign_registration.refresh_from_db()
        self.assertEqual(self.foreign_registration.status, Registration.Status.REGISTERED)

    def test_forged_ticket_for_foreign_registration_is_rejected(self):
        volunteer = self.create_user("bypass-vol@example.com", ["volunteer"])
        self.authenticate_client(volunteer)
        forged = make_ticket_token(self.foreign_registration.pk)[:-4] + "dead"
        response = self.client.post(
            "/api/checkin/", {"token": forged}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "invalid_ticket")
        self.foreign_registration.refresh_from_db()
        self.assertEqual(self.foreign_registration.status, Registration.Status.REGISTERED)

    def test_cancel_foreign_registration_is_rejected(self):
        self.authenticate_client(self.attacker)
        response = self.client.post(
            f"/api/registrations/{self.foreign_registration.pk}/cancel/"
        )
        # RBAC denies the action before an object is looked up.
        self.assertEqual(response.status_code, 403)
        self.foreign_registration.refresh_from_db()
        self.assertEqual(self.foreign_registration.status, Registration.Status.REGISTERED)

    def test_bypass_attempts_are_written_to_audit_log(self):
        from audit.models import AuditLog

        self.authenticate_client(self.attacker)
        self.client.get(f"/api/events/{self.victim_event.pk}/registrations/")
        denied = AuditLog.objects.filter(
            action="access.denied", actor=self.attacker
        )
        self.assertTrue(denied.exists())
        self.assertIn(
            str(self.victim_event.pk), denied.latest("id").metadata.get("path", "")
        )
