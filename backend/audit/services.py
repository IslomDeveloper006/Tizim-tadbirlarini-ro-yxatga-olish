from __future__ import annotations

import hashlib
import json
import logging
from typing import Any

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from common.utils import client_ip, safe_metadata, user_agent

from .models import AuditChain, AuditLog, Outcome

logger = logging.getLogger("eventpass.security")


def _canonical(metadata: dict[str, Any]) -> str:
    return json.dumps(metadata, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def _calculate_hash(
    *,
    prev_hash: str,
    created_at,
    actor_id: int | None,
    action: str,
    target_type: str,
    target_id: str,
    outcome: str,
    ip: str | None,
    user_agent_value: str,
    metadata: dict[str, Any],
) -> str:
    material = "|".join(
        [
            prev_hash,
            created_at.isoformat(),
            str(actor_id or ""),
            action,
            target_type,
            target_id,
            outcome,
            ip or "",
            user_agent_value,
            _canonical(metadata),
        ]
    )
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def log_event(
    *,
    action: str,
    request=None,
    actor=None,
    target_type: str = "",
    target_id: str | int = "",
    outcome: str = Outcome.SUCCESS,
    metadata: dict[str, Any] | None = None,
) -> AuditLog | None:
    """Write an append-only, hash-chained audit entry.

    Failures to write the audit log are logged to the security file but never
    leak credentials or break the user's request.  Metadata is sanitized before
    it is stored, which enforces D2 even if a caller makes a mistake.
    """
    meta = safe_metadata(metadata or {})
    ip = client_ip(request) if request is not None else None
    ua = user_agent(request) if request is not None else ""
    actor_obj = actor if getattr(actor, "is_authenticated", False) else None
    actor_id = getattr(actor_obj, "pk", None)

    try:
        with transaction.atomic():
            state, _ = AuditChain.objects.get_or_create(
                pk=1, defaults={"last_hash": settings.AUDIT_CHAIN_GENESIS}
            )
            state = AuditChain.objects.select_for_update().get(pk=1)

            created_at = timezone.now()
            prev_hash = state.last_hash
            entry_hash = _calculate_hash(
                prev_hash=prev_hash,
                created_at=created_at,
                actor_id=actor_id,
                action=action,
                target_type=target_type,
                target_id=str(target_id or ""),
                outcome=outcome,
                ip=ip,
                user_agent_value=ua,
                metadata=meta,
            )
            entry = AuditLog.objects.create(
                created_at=created_at,
                actor=actor_obj,
                action=action,
                target_type=target_type,
                target_id=str(target_id or ""),
                outcome=outcome,
                ip=ip,
                user_agent=ua,
                metadata=meta,
                prev_hash=prev_hash,
                entry_hash=entry_hash,
            )
            state.last_hash = entry_hash
            state.save(update_fields=["last_hash", "updated_at"])
    except Exception:  # pragma: no cover - defensive safety net
        logger.exception(
            "AUDIT_WRITE_FAILED action=%s actor=%s outcome=%s",
            action,
            actor_id,
            outcome,
        )
        return None

    logger.info(
        "AUDIT action=%s outcome=%s actor=%s target=%s:%s ip=%s",
        action,
        outcome,
        actor_id,
        target_type,
        target_id,
        ip,
    )
    return entry


def verify_chain() -> tuple[bool, str]:
    """Recompute every entry hash and compare it with the chain anchor."""
    prev = settings.AUDIT_CHAIN_GENESIS
    for entry in AuditLog.objects.order_by("id").iterator():
        expected = _calculate_hash(
            prev_hash=prev,
            created_at=entry.created_at,
            actor_id=entry.actor_id,
            action=entry.action,
            target_type=entry.target_type,
            target_id=entry.target_id,
            outcome=entry.outcome,
            ip=entry.ip,
            user_agent_value=entry.user_agent,
            metadata=entry.metadata,
        )
        if entry.prev_hash != prev or entry.entry_hash != expected:
            return False, f"Zanjir buzilgan: audit id={entry.pk}"
        prev = entry.entry_hash
    state = AuditChain.objects.filter(pk=1).first()
    if state and state.last_hash != prev:
        return False, "Zanjir anchor'i oxirgi yozuv bilan mos emas"
    return True, "Audit zanjiri butun"
