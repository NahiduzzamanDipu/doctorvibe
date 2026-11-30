from .base import *  # noqa: F401,F403
from .base import env, env_bool

DEBUG = True
SECRET_KEY = SECRET_KEY or "dev-insecure-secret-key-change-me"  # noqa: F405
# Dev without Redis: run Celery tasks inline unless explicitly disabled.
CELERY_TASK_ALWAYS_EAGER = env_bool("CELERY_TASK_ALWAYS_EAGER", True)
# Dev only: echo OTP codes in API responses so the flow can be tested without an SMS gateway.
OTP_DEBUG_RETURN = env_bool("OTP_DEBUG_RETURN", True)
FIELD_ENCRYPTION_KEY = env("FIELD_ENCRYPTION_KEY") or "dev-only-derived"
