"""Plans, subscriptions and payments. Subscriptions NEVER auto-renew: there is no stored
payment token, no recurring mandate and no scheduled charge anywhere in this module."""
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.common.models import UUIDModel


class Plan(UUIDModel):
    class Period(models.TextChoices):
        MONTHLY = "monthly", "Monthly"
        HALF_YEARLY = "half_yearly", "Half-yearly"
        YEARLY = "yearly", "Yearly"

    code = models.SlugField(unique=True)
    name = models.CharField(max_length=80)
    name_bn = models.CharField(max_length=80, blank=True)
    description = models.TextField(blank=True)
    period = models.CharField(max_length=12, choices=Period.choices)
    duration_days = models.PositiveIntegerField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    promo_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    promo_starts_at = models.DateTimeField(null=True, blank=True)
    promo_ends_at = models.DateTimeField(null=True, blank=True)
    discount_label = models.CharField(max_length=60, blank=True)
    limits = models.JSONField(default=dict, blank=True, help_text="prescriptions_per_month, patients, chambers, assistants, storage_mb (null = unlimited)")
    features = models.JSONField(default=list, blank=True)
    support_level = models.CharField(max_length=40, blank=True)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "duration_days"]

    def __str__(self):
        return self.name

    def promo_active(self, now=None):
        now = now or timezone.now()
        if self.promo_price is None:
            return False
        if self.promo_starts_at and now < self.promo_starts_at:
            return False
        if self.promo_ends_at and now > self.promo_ends_at:
            return False
        return True

    def effective_price(self, now=None) -> Decimal:
        return self.promo_price if self.promo_active(now) else self.price


class Subscription(UUIDModel):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        PAUSED = "paused", "Paused"
        CANCELLED = "cancelled", "Cancelled"
        EXPIRED = "expired", "Expired"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="subscriptions")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="subscriptions")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE, db_index=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(db_index=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    note = models.CharField(max_length=300, blank=True)
    reminders_sent = models.JSONField(default=list, blank=True)
    auto_renew = False  # explicit, non-configurable product policy

    class Meta:
        ordering = ["-ends_at"]


class Payment(UUIDModel):
    class Method(models.TextChoices):
        BKASH = "bkash", "bKash"
        NAGAD = "nagad", "Nagad"
        ROCKET = "rocket", "Rocket"
        UPAY = "upay", "Upay"
        BANK = "bank", "Bank transfer"
        CARD = "card", "Card"
        GATEWAY = "gateway", "Payment gateway"

    class Provider(models.TextChoices):
        MANUAL = "manual", "Manual (admin confirmed)"
        SSLCOMMERZ = "sslcommerz", "SSLCommerz"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"
        PARTIALLY_REFUNDED = "partially_refunded", "Partially refunded"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.PROTECT, related_name="payments")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="payments")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="BDT")
    method = models.CharField(max_length=10, choices=Method.choices)
    provider = models.CharField(max_length=12, choices=Provider.choices, default=Provider.MANUAL)
    transaction_id = models.CharField(max_length=64, blank=True)
    sender_number = models.CharField(max_length=20, blank=True)
    proof = models.FileField(upload_to="payments/proofs/%Y/%m/", blank=True)
    proof_mime = models.CharField(max_length=40, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.CharField(max_length=300, blank=True)
    receipt_no = models.CharField(max_length=30, unique=True, null=True, blank=True)
    subscription = models.OneToOneField(Subscription, null=True, blank=True, on_delete=models.SET_NULL, related_name="payment")
    gateway_payload = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["method", "transaction_id"],
                condition=~Q(transaction_id=""),
                name="uniq_payment_method_trxid",
            )
        ]


class Refund(UUIDModel):
    class Status(models.TextChoices):
        REQUESTED = "requested", "Requested"
        PROCESSED = "processed", "Processed"
        DECLINED = "declined", "Declined"

    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name="refunds")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    reason = models.CharField(max_length=300)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.REQUESTED)
    reference = models.CharField(max_length=80, blank=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
