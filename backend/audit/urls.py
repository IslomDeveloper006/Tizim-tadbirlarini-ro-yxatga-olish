from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import AuditLogViewSet, AuditVerifyView

router = DefaultRouter()
router.register("audit/logs", AuditLogViewSet, basename="audit-log")

urlpatterns = [
    path("audit/verify/", AuditVerifyView.as_view(), name="audit-verify"),
    path("", include(router.urls)),
]
