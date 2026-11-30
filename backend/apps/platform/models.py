from django.conf import settings
from django.db import models

from apps.common.models import UUIDModel

# Defaults are used until an admin overrides a key. Keep values JSON-serialisable.
DEFAULT_SETTINGS = {
    "platform_name": "DoctorVibe",
    "support_phone": "",
    "support_email": "",
    "default_language": "en",
    "available_languages": ["en", "bn"],
    "allow_workspace_before_verification": False,
    "grace_period_days": 3,
    "expiry_reminder_days": [7, 3, 1, 0, -1],
    "maintenance_mode": False,
    "announcement": "",
    "manual_payment_instructions": {
        "bkash": "",
        "nagad": "",
        "rocket": "",
        "upay": "",
        "bank": "",
    },
    "enabled_payment_methods": ["bkash", "nagad", "rocket", "upay", "bank"],
    "best_value_plan_code": "",
    "faq": [],
    "terms_version": "2026-11",
    "privacy_version": "2026-11",
}

PUBLIC_KEYS = {
    "platform_name",
    "support_phone",
    "support_email",
    "default_language",
    "available_languages",
    "maintenance_mode",
    "announcement",
    "best_value_plan_code",
    "faq",
    "terms_version",
    "privacy_version",
    "enabled_payment_methods",
}


class PlatformSetting(models.Model):
    key = models.CharField(max_length=80, unique=True)
    value = models.JSONField()
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    def __str__(self):
        return self.key


def get_setting(key):
    row = PlatformSetting.objects.filter(key=key).first()
    return row.value if row else DEFAULT_SETTINGS.get(key)


def all_settings():
    data = dict(DEFAULT_SETTINGS)
    data.update({r.key: r.value for r in PlatformSetting.objects.all()})
    return data


class Notification(UUIDModel):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=40)
    title = models.CharField(max_length=200)
    body = models.TextField(blank=True)
    data = models.JSONField(default=dict, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "read_at"])]


class ContentPage(UUIDModel):
    """Admin-managed public content: terms, privacy, help articles, announcements."""

    slug = models.SlugField(unique=True)
    title = models.CharField(max_length=200)
    body = models.TextField()
    is_published = models.BooleanField(default=False)
