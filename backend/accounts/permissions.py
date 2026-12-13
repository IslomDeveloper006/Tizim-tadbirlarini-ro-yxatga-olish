from __future__ import annotations

from rest_framework.permissions import BasePermission


class HasRBACPermission(BasePermission):
    """Checks the permission code declared by the view.

    The global default is IsAuthenticated and every protected endpoint declares
    an explicit permission code.  Endpoints without a code are denied.
    """

    message = "Bu amal uchun ruxsat yo'q."

    def has_permission(self, request, view) -> bool:
        required = getattr(view, "required_permission", None)
        if callable(required):
            required = required()
        if isinstance(required, dict):
            required = required.get(request.method)
        if not required:
            return False
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.has_perm_code(str(required))
        )


class IsOwnerOrAdmin(BasePermission):
    """Object-level ownership check used by events and registrations."""

    owner_attr = "user"

    def has_object_permission(self, request, view, obj) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if user.has_role("admin"):
            return True
        owner = getattr(obj, self.owner_attr, None)
        return owner == user
