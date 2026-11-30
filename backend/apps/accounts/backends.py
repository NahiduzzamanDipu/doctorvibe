from django.contrib.auth.backends import ModelBackend

from apps.common.phone import InvalidPhone, normalize_bd_phone

from .models import User


class PhoneOrEmailBackend(ModelBackend):
    """Authenticate with a BD mobile number (any accepted format) or an email address."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        identifier = (username or kwargs.get("phone") or "").strip()
        if not identifier or not password:
            return None
        user = None
        if "@" in identifier:
            user = User.objects.filter(email__iexact=identifier).first()
        else:
            try:
                user = User.objects.filter(phone=normalize_bd_phone(identifier)).first()
            except InvalidPhone:
                return None
        if user is None:
            User().set_password(password)  # equalise timing
            return None
        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None
