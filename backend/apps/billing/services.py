import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.common.exceptions import ConflictError
from apps.platform.models import get_setting

from .models import Payment, Subscription


def current_subscription(doctor):
    """The subscription covering 'now', else the most recent one (may be expired)."""
    now = timezone.now()
    qs = doctor.subscriptions.select_related("plan").exclude(status=Subscription.Status.CANCELLED)
    covering = qs.filter(starts_at__lte=now, ends_at__gte=now, status=Subscription.Status.ACTIVE).order_by("-ends_at").first()
    return covering or qs.order_by("-ends_at").first()


def latest_end(doctor):
    sub = (
        doctor.subscriptions.filter(status=Subscription.Status.ACTIVE).order_by("-ends_at").first()
    )
    return sub.ends_at if sub else None


def subscription_state(doctor, now=None):
    """Returns dict(status=none|active|grace|expired|paused, ends_at, plan, days_left)."""
    now = now or timezone.now()
    sub = current_subscription(doctor)
    if sub is None:
        return {"status": "none", "ends_at": None, "plan": None, "days_left": None, "grace_ends_at": None}
    grace_days = int(get_setting("grace_period_days") or 0)
    grace_end = sub.ends_at + timedelta(days=grace_days)
    if sub.status == Subscription.Status.PAUSED:
        status = "paused"
    elif sub.starts_at > now:
        status = "scheduled"
    elif sub.ends_at >= now and sub.status == Subscription.Status.ACTIVE:
        status = "active"
    elif grace_end >= now and sub.status in (Subscription.Status.ACTIVE, Subscription.Status.EXPIRED):
        status = "grace"
    else:
        status = "expired"
    return {
        "status": status,
        "ends_at": sub.ends_at,
        "grace_ends_at": grace_end,
        "plan": {"code": sub.plan.code, "name": sub.plan.name, "limits": sub.plan.limits},
        "days_left": max((sub.ends_at - now).days, 0) if sub.ends_at >= now else 0,
        "subscription_id": str(sub.id),
    }


def _receipt_no():
    return f"DV-{timezone.localtime().strftime('%Y%m')}-{secrets.token_hex(3).upper()}"


def grant_subscription(doctor, plan, actor=None, note="", days=None):
    """Create a subscription period stacked after any active one (manual renewal semantics)."""
    now = timezone.now()
    end = latest_end(doctor)
    start = end if end and end > now else now
    return Subscription.objects.create(
        doctor=doctor,
        plan=plan,
        starts_at=start,
        ends_at=start + timedelta(days=days or plan.duration_days),
        created_by=actor,
        note=note,
    )


@transaction.atomic
def approve_payment(payment_id, actor):
    """Idempotency-safe: a payment can activate at most one subscription."""
    payment = Payment.objects.select_for_update().select_related("doctor", "plan").get(pk=payment_id)
    if payment.status != Payment.Status.PENDING or payment.subscription_id:
        raise ConflictError(f"Payment is already {payment.get_status_display().lower()}.")
    sub = grant_subscription(payment.doctor, payment.plan, actor=actor, note=f"Payment {payment.id}")
    payment.status = Payment.Status.APPROVED
    payment.reviewed_by = actor
    payment.reviewed_at = timezone.now()
    payment.subscription = sub
    payment.receipt_no = _receipt_no()
    payment.save()
    return payment


@transaction.atomic
def reject_payment(payment_id, actor, reason):
    payment = Payment.objects.select_for_update().get(pk=payment_id)
    if payment.status != Payment.Status.PENDING:
        raise ConflictError(f"Payment is already {payment.get_status_display().lower()}.")
    payment.status = Payment.Status.REJECTED
    payment.rejection_reason = reason
    payment.reviewed_by = actor
    payment.reviewed_at = timezone.now()
    payment.save()
    return payment
