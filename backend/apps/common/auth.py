from rest_framework.authentication import SessionAuthentication


class CsrfSessionAuthentication(SessionAuthentication):
    """Session auth with CSRF enforced (DRF default behaviour, made explicit)."""

    def authenticate_header(self, request):
        # Returning a value makes DRF send 401 (not 403) for unauthenticated requests.
        return "Session"
