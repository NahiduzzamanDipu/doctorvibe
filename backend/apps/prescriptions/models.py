import hashlib
import json
import secrets

from django.conf import settings
from django.db import models

from apps.common.models import UUIDModel


class Encounter(UUIDModel):
    """One patient visit. Holds vitals and clinical notes; a prescription is issued from it."""

    class VisitType(models.TextChoices):
        NEW = "new", "New"
        FOLLOW_UP = "follow_up", "Follow-up"
        REPORT = "report", "Report review"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="encounters")
    patient = models.ForeignKey("patients.Patient", on_delete=models.CASCADE, related_name="encounters")
    chamber = models.ForeignKey("chambers.Chamber", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    appointment = models.ForeignKey("chambers.Appointment", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    visit_at = models.DateTimeField(db_index=True)
    visit_type = models.CharField(max_length=10, choices=VisitType.choices, default=VisitType.NEW)
    weight_kg = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)
    height_cm = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)
    bp_systolic = models.PositiveSmallIntegerField(null=True, blank=True)
    bp_diastolic = models.PositiveSmallIntegerField(null=True, blank=True)
    pulse = models.PositiveSmallIntegerField(null=True, blank=True)
    temperature_f = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    spo2 = models.PositiveSmallIntegerField(null=True, blank=True)
    respiratory_rate = models.PositiveSmallIntegerField(null=True, blank=True)
    chief_complaints = models.JSONField(default=list, blank=True)  # [{"text": "...", "duration": "3 days"}]
    history_present = models.TextField(blank=True)
    past_history = models.TextField(blank=True)
    drug_history = models.TextField(blank=True)
    allergy_history = models.TextField(blank=True)
    examination = models.TextField(blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-visit_at"]
        indexes = [models.Index(fields=["doctor", "patient", "-visit_at"])]


class PrescriptionDesign(UUIDModel):
    class Template(models.TextChoices):
        MINIMAL = "minimal", "Minimal Clinical"
        MODERN = "modern", "Modern Professional"
        CLASSIC = "classic", "Classic Medical"
        SPECIALIST = "specialist", "Specialist Premium"
        COMPACT = "compact", "Compact Chamber"
        PEDIATRIC = "pediatric", "Pediatric Friendly"
        CONSULTANT = "consultant", "Surgery / Consultant"
        WOMENS = "womens", "Women's Health"
        DENTAL = "dental", "Dental"
        CUSTOM = "custom", "Custom Layout"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="designs")
    chamber = models.ForeignKey("chambers.Chamber", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    name = models.CharField(max_length=80, default="My prescription")
    template = models.CharField(max_length=12, choices=Template.choices, default=Template.MODERN)
    is_default = models.BooleanField(default=False)
    page_size = models.CharField(max_length=8, default="A4")  # A4 | A5 | Letter | custom
    page_width_mm = models.PositiveSmallIntegerField(null=True, blank=True)
    page_height_mm = models.PositiveSmallIntegerField(null=True, blank=True)
    margin_top_mm = models.PositiveSmallIntegerField(default=12)
    margin_right_mm = models.PositiveSmallIntegerField(default=12)
    margin_bottom_mm = models.PositiveSmallIntegerField(default=12)
    margin_left_mm = models.PositiveSmallIntegerField(default=12)
    primary_color = models.CharField(max_length=7, default="#0F5C5C")
    accent_color = models.CharField(max_length=7, default="#3FB8A4")
    font_family = models.CharField(max_length=40, default="Inter")
    font_size_pt = models.DecimalField(max_digits=4, decimal_places=1, default=10.5)
    density = models.CharField(max_length=10, default="comfortable")  # compact | comfortable | spacious
    layout_columns = models.PositiveSmallIntegerField(default=2)  # 1 = stacked, 2 = clinical left / Rx right
    sections = models.JSONField(default=dict, blank=True)  # {"vitals": true, "examination": false, ...}
    header = models.JSONField(default=dict, blank=True)  # {"title_en", "title_bn", "lines_en": [...], "lines_bn": [...]}
    footer_text = models.CharField(max_length=300, blank=True)
    show_qr = models.BooleanField(default=True)
    qr_position = models.CharField(max_length=12, default="footer")  # header | footer
    show_signature = models.BooleanField(default=True)
    pad_mode = models.BooleanField(default=False, help_text="Pre-printed pad: hide header/footer and offset content")
    pad_offset_x_mm = models.SmallIntegerField(default=0)
    pad_offset_y_mm = models.SmallIntegerField(default=0)
    pad_header_height_mm = models.PositiveSmallIntegerField(default=40)
    pad_footer_height_mm = models.PositiveSmallIntegerField(default=20)
    logo = models.ImageField(upload_to="designs/logos/", blank=True)
    background = models.ImageField(upload_to="designs/backgrounds/", blank=True)


class Prescription(UUIDModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        FINALIZED = "finalized", "Finalized"
        VOID = "void", "Void"

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="prescriptions")
    patient = models.ForeignKey("patients.Patient", on_delete=models.CASCADE, related_name="prescriptions")
    encounter = models.OneToOneField(Encounter, on_delete=models.CASCADE, related_name="prescription")
    client_id = models.UUIDField(help_text="Client-generated id; makes offline sync idempotent")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT, db_index=True)
    version = models.PositiveIntegerField(default=1)
    language = models.CharField(max_length=2, default="en")
    diagnosis = models.JSONField(default=list, blank=True)  # ["Acute pharyngitis"]
    differential_diagnosis = models.JSONField(default=list, blank=True)
    investigations = models.JSONField(default=list, blank=True)  # [{"name": "CBC", "note": ""}]
    advice = models.TextField(blank=True)
    non_pharm = models.TextField(blank=True)
    follow_up_date = models.DateField(null=True, blank=True)
    follow_up_note = models.CharField(max_length=300, blank=True)
    design = models.ForeignKey(PrescriptionDesign, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    rx_number = models.CharField(max_length=24, blank=True, db_index=True)
    finalized_at = models.DateTimeField(null=True, blank=True)
    content_hash = models.CharField(max_length=64, blank=True)
    verify_code = models.CharField(max_length=16, unique=True, null=True, blank=True)
    void_reason = models.CharField(max_length=300, blank=True)
    source = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="copies")
    snapshot = models.JSONField(default=dict, blank=True, help_text="Frozen doctor/patient header data at finalization")
    sync_hash = models.CharField(max_length=64, blank=True, help_text="Hash of the last synced draft payload (idempotent retries)")

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["doctor", "client_id"], name="uniq_rx_client_id")]

    def canonical_content(self):
        e = self.encounter
        return {
            "rx_number": self.rx_number,
            "doctor": str(self.doctor_id),
            "patient": str(self.patient_id),
            "visit_at": e.visit_at.isoformat(),
            "vitals": [str(v) for v in (e.weight_kg, e.height_cm, e.bp_systolic, e.bp_diastolic, e.pulse, e.temperature_f, e.spo2)],
            "complaints": e.chief_complaints,
            "examination": e.examination,
            "diagnosis": self.diagnosis,
            "investigations": self.investigations,
            "advice": self.advice,
            "follow_up": [str(self.follow_up_date or ""), self.follow_up_note],
            "items": [
                [i.medicine_name, i.dose, i.frequency, i.duration, i.quantity, i.route, i.timing, i.instructions]
                for i in self.items.order_by("order")
            ],
            "finalized_at": self.finalized_at.isoformat() if self.finalized_at else "",
        }

    def compute_hash(self):
        payload = json.dumps(self.canonical_content(), sort_keys=True, ensure_ascii=False)
        return hashlib.sha256(f"{settings.SECRET_KEY}:{payload}".encode()).hexdigest()

    @staticmethod
    def new_verify_code():
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        return "".join(secrets.choice(alphabet) for _ in range(10))


class PrescriptionItem(models.Model):
    prescription = models.ForeignKey(Prescription, on_delete=models.CASCADE, related_name="items")
    order = models.PositiveSmallIntegerField(default=0)
    medicine = models.ForeignKey("medicines.Medicine", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    medicine_name = models.CharField(max_length=250)  # snapshot as printed, e.g. "Tab. Napa 500 mg"
    generic_name = models.CharField(max_length=300, blank=True)
    dose = models.CharField(max_length=80, blank=True)
    frequency = models.CharField(max_length=80, blank=True)
    duration = models.CharField(max_length=80, blank=True)
    quantity = models.CharField(max_length=40, blank=True)
    route = models.CharField(max_length=40, blank=True)
    timing = models.CharField(max_length=40, blank=True)  # before meal / after meal / with meal
    instructions = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["order", "id"]


class RxTemplate(UUIDModel):
    """Doctor-saved reusable bundle (e.g. 'Viral fever adult'). Never applied automatically."""

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="rx_templates")
    name = models.CharField(max_length=100)
    diagnosis = models.JSONField(default=list, blank=True)
    items = models.JSONField(default=list, blank=True)
    investigations = models.JSONField(default=list, blank=True)
    advice = models.TextField(blank=True)
    use_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-use_count", "name"]


class PrescriptionShare(UUIDModel):
    prescription = models.ForeignKey(Prescription, on_delete=models.CASCADE, related_name="shares")
    token_hash = models.CharField(max_length=64, unique=True)
    channel = models.CharField(max_length=12, default="link")  # link | whatsapp | email | sms
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    access_count = models.PositiveIntegerField(default=0)
    last_accessed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    @staticmethod
    def hash_token(token: str) -> str:
        return hashlib.sha256(token.encode()).hexdigest()
