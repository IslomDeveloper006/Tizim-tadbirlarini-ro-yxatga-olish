from __future__ import annotations

from rest_framework.exceptions import PermissionDenied


def can_view_event_registrations(user, event) -> bool:
    """Mandatory ABAC rule for variant 22.

    ruxsat = (rol = 'organizer') VA (event.organizer_id = user.id)
    Administrator is the only documented technical exception.
    """
    if user.has_role("admin"):
        return True
    return user.has_role("organizer") and event.organizer_id == user.pk


def ensure_event_manager(user, event) -> None:
    if not event.can_be_managed_by(user):
        raise PermissionDenied("Bu tadbir sizga tegishli emas.")
