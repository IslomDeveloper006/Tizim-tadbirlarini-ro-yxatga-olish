from django.contrib import admin
from django.http import FileResponse, Http404, JsonResponse
from django.urls import include, path, re_path
from django.views.decorators.csrf import ensure_csrf_cookie
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularSwaggerView,
)
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny


@api_view(["GET"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def healthcheck(request):
    return JsonResponse({"status": "ok", "service": "eventpass"})


def spa(request):
    """Serve the built React application in single-origin deployments."""
    index = (
        __import__("pathlib").Path(__file__).resolve().parent.parent.parent
        / "frontend"
        / "dist"
        / "index.html"
    )
    if not index.exists():
        raise Http404("Frontend build not found. Run `npm run build` first.")
    response = FileResponse(index.open("rb"), content_type="text/html")
    response["Cache-Control"] = "no-store"
    return response


urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/health/", healthcheck, name="health"),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    path("api/auth/", include("accounts.urls")),
    path("api/", include("events.urls")),
    path("api/", include("audit.urls")),
    # Keep /assets and /static out of the SPA catch-all so missing/real static
    # files never return index.html with text/html.
    re_path(r"^(?!api/|django-admin/|static/|media/|assets/|favicon\.ico).*$", spa),
]
