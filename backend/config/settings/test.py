from .base import *  # noqa: F401,F403

DEBUG = False
SECRET_KEY = "test-secret-key"
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
CELERY_TASK_ALWAYS_EAGER = True
OTP_DEBUG_RETURN = True
FIELD_ENCRYPTION_KEY = "test-derived"
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
REST_FRAMEWORK = {**REST_FRAMEWORK, "DEFAULT_THROTTLE_CLASSES": []}  # noqa: F405
import tempfile  # noqa: E402

MEDIA_ROOT = tempfile.mkdtemp(prefix="dv-test-media-")
