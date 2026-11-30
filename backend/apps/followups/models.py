from django.db import models

from apps.common.models import UUIDModel


class FollowUp(UUIDModel):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="followups")
    patient = models.ForeignKey("patients.Patient", on_delete=models.CASCADE, related_name="followups")
    prescription = models.OneToOneField(
        "prescriptions.Prescription", null=True, blank=True, on_delete=models.SET_NULL, related_name="followup"
    )
    due_date = models.DateField(db_index=True)
    reason = models.CharField(max_length=200, blank=True)
    notes = models.TextField(blank=True)
    required_tests = models.CharField(max_length=300, blank=True)
    reminder_channel = models.CharField(max_length=8, default="none")  # none | sms | email
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    completed_encounter = models.ForeignKey(
        "prescriptions.Encounter", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["due_date"]
