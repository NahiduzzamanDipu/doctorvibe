from django.conf import settings
from django.db import models

from apps.common.models import UUIDModel


class Chamber(UUIDModel):
    class Kind(models.TextChoices):
        CHAMBER = "chamber", "Private chamber"
        HOSPITAL = "hospital", "Hospital"
        CLINIC = "clinic", "Clinic / diagnostic centre"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="chambers")
    name = models.CharField(max_length=150)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.CHAMBER)
    address = models.CharField(max_length=300, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    consultation_fee = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    follow_up_fee = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    slot_minutes = models.PositiveSmallIntegerField(default=10)
    daily_limit = models.PositiveSmallIntegerField(null=True, blank=True)
    accepts_walk_in = models.BooleanField(default=True)
    notes = models.CharField(max_length=300, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class ChamberSchedule(models.Model):
    chamber = models.ForeignKey(Chamber, on_delete=models.CASCADE, related_name="schedules")
    weekday = models.PositiveSmallIntegerField(help_text="0=Monday … 6=Sunday")
    start_time = models.TimeField()
    end_time = models.TimeField()
    break_start = models.TimeField(null=True, blank=True)
    break_end = models.TimeField(null=True, blank=True)

    class Meta:
        ordering = ["weekday", "start_time"]


class ChamberClosure(models.Model):
    chamber = models.ForeignKey(Chamber, on_delete=models.CASCADE, related_name="closures")
    date = models.DateField()
    reason = models.CharField(max_length=150, blank=True)

    class Meta:
        unique_together = [("chamber", "date")]


class Appointment(UUIDModel):
    class Kind(models.TextChoices):
        WALK_IN = "walk_in", "Walk-in"
        APPOINTMENT = "appointment", "Appointment"

    class Status(models.TextChoices):
        BOOKED = "booked", "Booked"
        CONFIRMED = "confirmed", "Confirmed"
        WAITING = "waiting", "Waiting"
        IN_CONSULTATION = "in_consultation", "In consultation"
        COMPLETED = "completed", "Completed"
        NO_SHOW = "no_show", "No-show"
        CANCELLED = "cancelled", "Cancelled"

    class PaymentStatus(models.TextChoices):
        UNPAID = "unpaid", "Unpaid"
        PAID = "paid", "Paid"
        WAIVED = "waived", "Waived"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="appointments")
    chamber = models.ForeignKey(Chamber, on_delete=models.PROTECT, related_name="appointments")
    patient = models.ForeignKey("patients.Patient", on_delete=models.PROTECT, related_name="appointments")
    date = models.DateField(db_index=True)
    time = models.TimeField(null=True, blank=True)
    serial_no = models.PositiveSmallIntegerField()
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.APPOINTMENT)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.BOOKED, db_index=True)
    fee = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    payment_status = models.CharField(max_length=8, choices=PaymentStatus.choices, default=PaymentStatus.UNPAID)
    reason = models.CharField(max_length=200, blank=True)
    notes = models.CharField(max_length=300, blank=True)
    status_changed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["date", "serial_no"]
        constraints = [models.UniqueConstraint(fields=["chamber", "date", "serial_no"], name="uniq_serial_per_chamber_day")]
