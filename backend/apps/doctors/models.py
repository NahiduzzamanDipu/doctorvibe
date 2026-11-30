from django.conf import settings
from django.db import models

from apps.common import crypto
from apps.common.models import TimeStampedModel, UUIDModel


class VerificationStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    SUBMITTED = "submitted", "Submitted"
    PENDING_REVIEW = "pending_review", "Pending review"
    IN_PROGRESS = "in_progress", "Verification in progress"
    VERIFIED = "verified", "Verified"
    REJECTED = "rejected", "Rejected"
    INFO_REQUIRED = "info_required", "Additional information required"
    SUSPENDED = "suspended", "Suspended"
    EXPIRED = "expired", "Expired"


AWAITING_STATUSES = {
    VerificationStatus.SUBMITTED,
    VerificationStatus.PENDING_REVIEW,
    VerificationStatus.IN_PROGRESS,
    VerificationStatus.INFO_REQUIRED,
}


class DoctorProfile(UUIDModel):
    class Category(models.TextChoices):
        GP = "gp", "General practitioner"
        SPECIALIST = "specialist", "Specialist"
        CONSULTANT = "consultant", "Consultant"
        DENTAL = "dental", "Dental surgeon"
        OTHER = "other", "Other"

    class PrimaryDegree(models.TextChoices):
        MBBS = "MBBS", "MBBS"
        BDS = "BDS", "BDS"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="doctor_profile")
    # Professional identity — three distinct concepts, never substituted for each other.
    bmdc_reg_no = models.CharField("BMDC registration number", max_length=20, blank=True, db_index=True)
    primary_degree = models.CharField(max_length=8, choices=PrimaryDegree.choices, blank=True)
    primary_degree_institution = models.CharField(max_length=200, blank=True)
    primary_degree_year = models.PositiveSmallIntegerField(null=True, blank=True)
    qualifications = models.CharField(max_length=300, blank=True, help_text="e.g. MBBS, FCPS (Medicine)")
    category = models.CharField(max_length=12, choices=Category.choices, blank=True)
    specialty = models.CharField(max_length=120, blank=True)
    designation = models.CharField(max_length=200, blank=True)
    workplace = models.CharField(max_length=200, blank=True)
    bio = models.TextField(blank=True)
    # NID: encrypted at rest; only last 4 digits and a keyed hash are stored in clear form.
    nid_encrypted = models.TextField(blank=True)
    nid_last4 = models.CharField(max_length=4, blank=True)
    nid_hash = models.CharField(max_length=64, blank=True, db_index=True)
    photo = models.ImageField(upload_to="doctors/photos/", blank=True)
    signature = models.ImageField(upload_to="doctors/signatures/", blank=True)

    verification_status = models.CharField(
        max_length=16, choices=VerificationStatus.choices, default=VerificationStatus.DRAFT, db_index=True
    )
    verification_submitted_at = models.DateTimeField(null=True, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    verification_note_to_doctor = models.TextField(blank=True)
    is_suspended = models.BooleanField(default=False)
    prescription_language = models.CharField(max_length=2, default="en")
    default_chamber = models.ForeignKey(
        "chambers.Chamber", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    terms_version = models.CharField(max_length=20, blank=True)
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    privacy_accepted_at = models.DateTimeField(null=True, blank=True)
    accuracy_confirmed_at = models.DateTimeField(null=True, blank=True)

    rx_sequence = models.PositiveIntegerField(default=0)
    patient_sequence = models.PositiveIntegerField(default=0)

    def __str__(self):
        return self.user.full_name

    @property
    def is_verified(self):
        return self.verification_status == VerificationStatus.VERIFIED

    def set_nid(self, nid: str):
        nid = "".join(ch for ch in (nid or "") if ch.isdigit())
        self.nid_encrypted = crypto.encrypt(nid)
        self.nid_last4 = nid[-4:]
        self.nid_hash = crypto.blind_index(nid)

    def get_nid(self) -> str:
        return crypto.decrypt(self.nid_encrypted)

    @property
    def nid_masked(self):
        return f"•••• •••• {self.nid_last4}" if self.nid_last4 else ""

    def profile_complete(self):
        return all([self.bmdc_reg_no, self.primary_degree, self.category, self.nid_last4])


class VerificationDocument(UUIDModel):
    class Kind(models.TextChoices):
        BMDC_CERTIFICATE = "bmdc_certificate", "BMDC registration certificate"
        DEGREE_CERTIFICATE = "degree_certificate", "MBBS/BDS degree certificate"
        NID_FRONT = "nid_front", "NID front"
        NID_BACK = "nid_back", "NID back"
        OTHER = "other", "Other"

    doctor = models.ForeignKey(DoctorProfile, on_delete=models.CASCADE, related_name="verification_documents")
    kind = models.CharField(max_length=24, choices=Kind.choices)
    file = models.FileField(upload_to="verification/%Y/%m/")
    mime = models.CharField(max_length=40)
    original_name = models.CharField(max_length=200, blank=True)
    size = models.PositiveIntegerField(default=0)


class VerificationEvent(TimeStampedModel):
    """Review history: every status transition and internal note."""

    doctor = models.ForeignKey(DoctorProfile, on_delete=models.CASCADE, related_name="verification_events")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    from_status = models.CharField(max_length=16, blank=True)
    to_status = models.CharField(max_length=16, blank=True)
    message_to_doctor = models.TextField(blank=True)
    internal_note = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]
