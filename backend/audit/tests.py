from __future__ import annotations

import json

from django.test import override_settings

from audit.models import AuditLog, Outcome
from audit.services import log_event, verify_chain
from common.testing import BaseApiTestCase


class AuditLogTests(BaseApiTestCase):
    def test_metadata_is_sanitized(self):
        entry = log_event(
            action="test.secret",
            outcome=Outcome.SUCCESS,
            metadata={
                "password": "SuperSecret!",
                "token": "abc",
                "client_secret": "shh",
                "nested": {"authorization": "Bearer x", "safe": "ok"},
            },
        )
        self.assertIsNotNone(entry)
        self.assertEqual(entry.metadata["password"], "[REDACTED]")
        self.assertEqual(entry.metadata["token"], "[REDACTED]")
        self.assertEqual(entry.metadata["client_secret"], "[REDACTED]")
        self.assertEqual(entry.metadata["nested"]["authorization"], "[REDACTED]")
        self.assertEqual(entry.metadata["nested"]["safe"], "ok")
        self.assertNotIn("SuperSecret", json.dumps(entry.metadata))

    def test_hash_chain_detects_tampering(self):
        log_event(action="test.one")
        log_event(action="test.two")
        valid, _ = verify_chain()
        self.assertTrue(valid)
        first = AuditLog.objects.order_by("id").first()
        first.metadata = {"tampered": True}
        first.save(update_fields=["metadata"])
        valid, message = verify_chain()
        self.assertFalse(valid)
        self.assertIn("Zanjir", message)

    def test_audit_endpoint_is_admin_only_and_read_only(self):
        admin = self.create_user("auditadmin@example.com", ["admin"])
        participant = self.create_user("auditpart@example.com", ["participant"])
        log_event(action="test.endpoint")

        self.authenticate_client(participant)
        self.assertEqual(self.client.get("/api/audit/logs/").status_code, 403)

        self.authenticate_client(admin)
        listing = self.client.get("/api/audit/logs/")
        self.assertEqual(listing.status_code, 200)
        self.assertGreaterEqual(listing.data["count"], 1)
        first_id = listing.data["results"][0]["id"]
        self.assertEqual(
            self.client.patch(
                f"/api/audit/logs/{first_id}/", {"action": "changed"}, format="json"
            ).status_code,
            405,
        )
        verify = self.client.get("/api/audit/verify/")
        self.assertEqual(verify.status_code, 200)
        self.assertTrue(verify.data["valid"])
