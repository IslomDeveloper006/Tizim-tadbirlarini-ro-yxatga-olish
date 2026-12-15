from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CheckInView,
    EventViewSet,
    MyRegistrationsView,
    RegistrationCancelView,
    RegistrationDetailView,
)

router = DefaultRouter()
router.register("events", EventViewSet, basename="event")

urlpatterns = [
    path("registrations/my/", MyRegistrationsView.as_view(), name="my-registrations"),
    path(
        "registrations/<uuid:registration_id>/",
        RegistrationDetailView.as_view(),
        name="registration-detail",
    ),
    path(
        "registrations/<uuid:registration_id>/cancel/",
        RegistrationCancelView.as_view(),
        name="registration-cancel",
    ),
    path("checkin/", CheckInView.as_view(), name="checkin"),
    path("", include(router.urls)),
]
