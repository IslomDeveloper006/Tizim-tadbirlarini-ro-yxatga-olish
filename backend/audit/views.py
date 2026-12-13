from drf_spectacular.utils import extend_schema
from rest_framework import mixins, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import HasRBACPermission

from .models import AuditLog
from .serializers import AuditLogSerializer
from .services import verify_chain


class AuditLogViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    """Read-only audit log. There is deliberately no update/delete endpoint."""

    serializer_class = AuditLogSerializer
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.audit.read"
    queryset = AuditLog.objects.select_related("actor")

    def get_queryset(self):
        qs = super().get_queryset()
        action = self.request.query_params.get("action")
        outcome = self.request.query_params.get("outcome")
        actor = self.request.query_params.get("actor")
        if action:
            qs = qs.filter(action__icontains=action[:100])
        if outcome in {"success", "failure", "denied"}:
            qs = qs.filter(outcome=outcome)
        if actor:
            qs = qs.filter(actor_id=actor)
        return qs


class AuditVerifyView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "admin.audit.read"

    @extend_schema(responses={200: None})
    def get(self, request):
        valid, message = verify_chain()
        return Response({"valid": valid, "message": message})
