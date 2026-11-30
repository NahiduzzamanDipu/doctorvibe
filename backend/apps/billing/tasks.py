from celery import shared_task
from django.utils import timezone

from apps.platform.models import get_setting
from apps.platform.providers import notify

from .models import Subscription


@shared_task
def subscription_expiry_sweep(now=None):
    """Mark ended subscriptions expired and send configured reminders.
    Never charges anyone and never deletes data."""
    now = now or timezone.now()
    today = timezone.localdate(now)
    reminder_days = get_setting("expiry_reminder_days") or []
    sent = 0
    for sub in Subscription.objects.filter(status=Subscription.Status.ACTIVE).select_related("doctor__user", "plan"):
        # Skip reminders if a later period is already stacked after this one.
        if sub.doctor.subscriptions.filter(status=Subscription.Status.ACTIVE, starts_at__gte=sub.ends_at).exists():
            continue
        days_left = (timezone.localdate(sub.ends_at) - today).days
        if days_left in reminder_days and days_left not in sub.reminders_sent:
            if days_left > 0:
                title = f"Your DoctorVibe subscription ends in {days_left} day{'s' if days_left != 1 else ''}"
            elif days_left == 0:
                title = "Your DoctorVibe subscription ends today"
            else:
                title = "Your DoctorVibe subscription has ended"
            notify(
                sub.doctor.user, "subscription.expiry", title,
                "Subscriptions never renew automatically. Renew from Subscription & Billing to keep creating "
                "prescriptions. Your records stay safe and readable.",
                email=True, ends_at=sub.ends_at.isoformat(),
            )
            sub.reminders_sent = [*sub.reminders_sent, days_left]
            sub.save(update_fields=["reminders_sent"])
            sent += 1
        if sub.ends_at < now:
            sub.status = Subscription.Status.EXPIRED
            sub.save(update_fields=["status"])
    return sent
