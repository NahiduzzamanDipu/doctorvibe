from datetime import date

from django.db import models

from apps.common.models import SoftDeleteModel, UUIDModel
from apps.common.phone import display_phone


class Patient(UUIDModel, SoftDeleteModel):
    """Patients belong to exactly one doctor (tenant). The same phone number under two
    doctors is two separate records — records are never shared by phone match."""

    class Gender(models.TextChoices):
        MALE = "male", "Male"
        FEMALE = "female", "Female"
        OTHER = "other", "Other"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="patients")
    patient_code = models.CharField(max_length=16)
    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16, blank=True, db_index=True)
    alt_phone = models.CharField(max_length=16, blank=True)
    date_of_birth = models.DateField(null=True, blank=True)
    age_years = models.PositiveSmallIntegerField(null=True, blank=True)
    age_months = models.PositiveSmallIntegerField(null=True, blank=True)
    age_recorded_on = models.DateField(null=True, blank=True)
    gender = models.CharField(max_length=6, choices=Gender.choices, blank=True)
    address = models.CharField(max_length=300, blank=True)
    emergency_contact_name = models.CharField(max_length=150, blank=True)
    emergency_contact_phone = models.CharField(max_length=16, blank=True)
    blood_group = models.CharField(max_length=4, blank=True)
    past_history = models.TextField(blank=True, help_text="Chronic conditions / past medical history")
    notes = models.TextField(blank=True)
    sms_consent = models.BooleanField(default=False)

    class Meta:
        ordering = ["-updated_at"]
        constraints = [models.UniqueConstraint(fields=["doctor", "patient_code"], name="uniq_patient_code_per_doctor")]
        indexes = [models.Index(fields=["doctor", "phone"]), models.Index(fields=["doctor", "full_name"])]

    def __str__(self):
        return f"{self.full_name} ({self.patient_code})"

    @property
    def phone_display(self):
        return display_phone(self.phone)

    @property
    def age_display(self):
        today = date.today()
        if self.date_of_birth:
            dob = self.date_of_birth
            years = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
            if years < 2:
                months = (today.year - dob.year) * 12 + today.month - dob.month - (today.day < dob.day)
                return f"{months} m"
            return f"{years} y"
        if self.age_years is not None:
            years = self.age_years
            if self.age_recorded_on:
                years += today.year - self.age_recorded_on.year - (
                    (today.month, today.day) < (self.age_recorded_on.month, self.age_recorded_on.day)
                )
            if years == 0 and self.age_months:
                return f"{self.age_months} m"
            return f"{years} y"
        return ""


class Allergy(UUIDModel):
    class Severity(models.TextChoices):
        MILD = "mild", "Mild"
        MODERATE = "moderate", "Moderate"
        SEVERE = "severe", "Severe"
        UNKNOWN = "unknown", "Unknown"

    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="allergies")
    substance = models.CharField(max_length=150)
    reaction = models.CharField(max_length=200, blank=True)
    severity = models.CharField(max_length=10, choices=Severity.choices, default=Severity.UNKNOWN)


class PatientDocument(UUIDModel):
    class Category(models.TextChoices):
        LAB = "lab", "Lab report"
        IMAGING = "imaging", "Imaging report"
        PRESCRIPTION = "prescription", "Previous prescription"
        REFERRAL = "referral", "Referral"
        OTHER = "other", "Other"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="+")
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="documents")
    encounter = models.ForeignKey("prescriptions.Encounter", null=True, blank=True, on_delete=models.SET_NULL, related_name="documents")
    category = models.CharField(max_length=14, choices=Category.choices, default=Category.OTHER)
    title = models.CharField(max_length=150, blank=True)
    file = models.FileField(upload_to="patients/docs/%Y/%m/")
    mime = models.CharField(max_length=40)
    original_name = models.CharField(max_length=200, blank=True)
    size = models.PositiveIntegerField(default=0)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]
