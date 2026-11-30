"""Messaging provider abstraction. Real SMS gateways plug in by implementing SMSProvider.send."""
import logging

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger("doctorvibe.messaging")


class SMSProvider:
    def send(self, phone: str, message: str) -> None:  # pragma: no cover - interface
        raise NotImplementedError


class ConsoleSMSProvider(SMSProvider):
    """Development only: writes messages to the server log. Never used in production settings."""

    def send(self, phone, message):
        logger.info("SMS to %s: %s", phone, message)


class NotConfiguredSMSProvider(SMSProvider):
    def send(self, phone, message):
        raise RuntimeError("No SMS provider configured. Set SMS_PROVIDER and its credentials.")


def get_sms_provider() -> SMSProvider:
    name = settings.SMS_PROVIDER
    if name == "console":
        if not settings.DEBUG and not settings.OTP_DEBUG_RETURN:
            return NotConfiguredSMSProvider()
        return ConsoleSMSProvider()
    return NotConfiguredSMSProvider()


def send_sms(phone, message):
    get_sms_provider().send(phone, message)


def send_email(to, subject, body):
    if to:
        send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [to], fail_silently=True)


def notify(user, kind, title, body="", email=False, **data):
    from .models import Notification

    n = Notification.objects.create(user=user, kind=kind, title=title, body=body, data=data)
    if email and user.email:
        send_email(user.email, title, body)
    return n
