from rest_framework.permissions import SAFE_METHODS, BasePermission

from .exceptions import WorkspaceLocked


def get_doctor(request):
    """The tenant for the current request. Staff support will resolve their employer here."""
    user = request.user
    if not user.is_authenticated:
        return None
    return getattr(user, "doctor_profile", None)


class IsDoctor(BasePermission):
    message = "A doctor account is required."

    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and request.user.role == "doctor" and get_doctor(request))


class DoctorWorkspace(IsDoctor):
    """Read access always (records are never locked away); writes need an active workspace."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        if request.method in SAFE_METHODS or getattr(view, "allow_write_when_locked", False):
            return True
        from apps.doctors.services import workspace_state

        if not workspace_state(get_doctor(request))["can_write"]:
            raise WorkspaceLocked()
        return True


class IsPlatformAdmin(BasePermission):
    """Admin access; views may set `admin_levels` to restrict to specific roles."""

    message = "Platform administrator access required."

    def has_permission(self, request, view):
        user = request.user
        if not (user.is_authenticated and user.is_platform_admin):
            return False
        if not request.session.get("second_factor_ok"):
            return False
        allowed = getattr(view, "admin_levels", None)
        return allowed is None or user.admin_level == "super_admin" or user.admin_level in allowed


class TenantQuerysetMixin:
    """Scopes every queryset to the requesting doctor. Never trust IDs from the client."""

    tenant_field = "doctor"

    def get_queryset(self):
        qs = super().get_queryset()
        return qs.filter(**{self.tenant_field: get_doctor(self.request)})

    def perform_create(self, serializer):
        serializer.save(**{self.tenant_field: get_doctor(self.request)})
