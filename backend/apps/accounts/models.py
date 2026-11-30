import hashlib
import hmac
import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.utils import timezone

from apps.common.phone import normalize_bd_phone


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, phone, password=None, **extra):
        phone = normalize_bd_phone(phone)
        email = extra.pop("email", None) or None
        if email:
            email = self.normalize_email(email).lower()
        user = self.model(phone=phone, email=email, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, phone, password=None, **extra):
        extra.setdefault("role", User.Role.ADMIN)
        extra.setdefault("admin_level", User.AdminLevel.SUPER_ADMIN)
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        extra.setdefault("phone_verified_at", timezone.now())
        return self.create_user(phone, password, **extra)


class User(AbstractBaseUser, PermissionsMixin):
    class Role(models.TextChoices):
        DOCTOR = "doctor", "Doctor"
        STAFF = "staff", "Staff"
        ADMIN = "admin", "Platform admin"

    class AdminLevel(models.TextChoices):
        NONE = "", "None"
        SUPER_ADMIN = "super_admin", "Super admin"
        VERIFIER = "verifier", "Verification reviewer"
        FINANCE = "finance", "Finance"
        CATALOGUE = "catalogue", "Catalogue manager"
        SUPPORT = "support", "Support"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone = models.CharField(max_length=16, unique=True)
    email = models.EmailField(unique=True, null=True, blank=True)
    full_name = models.CharField(max_length=150)
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.DOCTOR)
    admin_level = models.CharField(max_length=20, choices=AdminLevel.choices, blank=True, default="")
    preferred_language = models.CharField(max_length=2, choices=[("en", "English"), ("bn", "Bangla")], default="en")
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    two_factor_enabled = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)  # Django admin site access only
    failed_login_count = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    last_login_ip = models.GenericIPAddressField(null=True, blank=True)
    date_joined = models.DateTimeField(default=timezone.now)

    objects = UserManager()
    USERNAME_FIELD = "phone"
    REQUIRED_FIELDS = ["full_name"]

    def __str__(self):
        return f"{self.full_name} ({self.phone})"

    @property
    def is_platform_admin(self):
        return self.role == self.Role.ADMIN and bool(self.admin_level) and self.is_active

    @property
    def requires_second_factor(self):
        return self.is_platform_admin or self.two_factor_enabled

    def is_locked(self):
        return bool(self.locked_until and self.locked_until > timezone.now())

    def register_failed_login(self):
        self.failed_login_count += 1
        if self.failed_login_count >= 5:
            self.locked_until = timezone.now() + timedelta(minutes=15)
            self.failed_login_count = 0
        self.save(update_fields=["failed_login_count", "locked_until"])

    def register_successful_login(self, ip=None):
        self.failed_login_count = 0
        self.locked_until = None
        self.last_login_ip = ip
        self.save(update_fields=["failed_login_count", "locked_until", "last_login_ip"])


def _hash_code(code: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), code.encode(), hashlib.sha256).hexdigest()


class OTPChallenge(models.Model):
    class Purpose(models.TextChoices):
        REGISTER = "register"
        LOGIN = "login"
        RESET = "reset"
        CHANGE_PHONE = "change_phone"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone = models.CharField(max_length=16, db_index=True)
    purpose = models.CharField(max_length=16, choices=Purpose.choices)
    code_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    verified_at = models.DateTimeField(null=True, blank=True)
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    @classmethod
    def issue(cls, phone, purpose):
        code = f"{secrets.randbelow(10**6):06d}"
        # Invalidate older open challenges for this phone/purpose.
        cls.objects.filter(phone=phone, purpose=purpose, consumed_at__isnull=True).update(consumed_at=timezone.now())
        challenge = cls.objects.create(
            phone=phone,
            purpose=purpose,
            code_hash=_hash_code(code),
            expires_at=timezone.now() + timedelta(seconds=settings.OTP_TTL_SECONDS),
        )
        return challenge, code

    def verify_code(self, code: str) -> tuple[bool, str]:
        if self.consumed_at:
            return False, "This code has already been used. Request a new one."
        if self.expires_at < timezone.now():
            return False, "This code has expired. Request a new one."
        if self.attempts >= settings.OTP_MAX_ATTEMPTS:
            return False, "Too many attempts. Request a new code."
        self.attempts += 1
        ok = hmac.compare_digest(self.code_hash, _hash_code(str(code).strip()))
        if ok:
            self.verified_at = timezone.now()
        self.save(update_fields=["attempts", "verified_at"])
        return ok, "" if ok else "Incorrect code."

    def consume(self):
        self.consumed_at = timezone.now()
        self.save(update_fields=["consumed_at"])
