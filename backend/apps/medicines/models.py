import re

from django.conf import settings
from django.db import models

from apps.common.models import UUIDModel


def norm(text: str) -> str:
    """Lower-case, collapse whitespace; used for dedupe keys and search text."""
    return re.sub(r"\s+", " ", (text or "").strip().lower())


def norm_strength(text: str) -> str:
    """'500 MG' / '500mg' / '500 mg.' -> '500 mg'; '10mg/5ml' -> '10 mg/5 ml'."""
    s = norm(text).replace(".", "") if not re.search(r"\d\.\d", text or "") else norm(text)
    s = re.sub(r"(\d)\s*(mg|mcg|µg|g|ml|iu|%|unit|units)\b", r"\1 \2", s)
    s = re.sub(r"\s*/\s*", "/", s)
    s = re.sub(r"/(\d)", r"/\1", s)
    return s.strip()


class NamedLookup(UUIDModel):
    name = models.CharField(max_length=200, unique=True)
    normalized = models.CharField(max_length=200, unique=True, editable=False)

    class Meta:
        abstract = True
        ordering = ["name"]

    def save(self, *args, **kwargs):
        self.name = re.sub(r"\s+", " ", self.name.strip())
        self.normalized = norm(self.name)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class Generic(NamedLookup):
    pass


class Manufacturer(NamedLookup):
    pass


class DosageForm(NamedLookup):
    abbreviation = models.CharField(max_length=12, blank=True, help_text="Prefix printed on Rx, e.g. Tab., Cap., Syp.")
    aliases = models.CharField(max_length=200, blank=True, help_text="Comma-separated search aliases, e.g. tab,tabs")


class MedicineGroup(NamedLookup):
    description = models.CharField(max_length=300, blank=True)


class Medicine(UUIDModel):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        INACTIVE = "inactive", "Inactive"
        ARCHIVED = "archived", "Archived"

    class DataQuality(models.TextChoices):
        VERIFIED = "verified", "Verified against official source"
        UNVERIFIED = "unverified", "Unverified"
        INCOMPLETE = "incomplete", "Incomplete"

    brand_name = models.CharField(max_length=200)
    generic = models.ForeignKey(Generic, null=True, blank=True, on_delete=models.SET_NULL, related_name="medicines")
    generic_text = models.CharField(max_length=300, blank=True, help_text="Full generic / combination as labelled")
    manufacturer = models.ForeignKey(Manufacturer, null=True, blank=True, on_delete=models.SET_NULL, related_name="medicines")
    strength = models.CharField(max_length=80, blank=True)
    dosage_form = models.ForeignKey(DosageForm, null=True, blank=True, on_delete=models.SET_NULL, related_name="medicines")
    route = models.CharField(max_length=40, blank=True)
    therapeutic_class = models.CharField(max_length=150, blank=True)
    groups = models.ManyToManyField(MedicineGroup, blank=True, related_name="medicines")
    pack_info = models.CharField(max_length=150, blank=True)
    country = models.CharField(max_length=2, default="BD")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE, db_index=True)
    keywords = models.CharField(max_length=300, blank=True)
    official_source = models.URLField(blank=True)
    data_quality = models.CharField(max_length=10, choices=DataQuality.choices, default=DataQuality.UNVERIFIED)
    import_source = models.CharField(max_length=120, blank=True)
    import_job = models.ForeignKey("medicines.ImportJob", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    owner = models.ForeignKey(
        "doctors.DoctorProfile", null=True, blank=True, on_delete=models.CASCADE, related_name="custom_medicines",
        help_text="Set for a doctor's private custom medicine; null for the shared catalogue.",
    )
    search_text = models.TextField(blank=True, editable=False)
    dedupe_key = models.CharField(max_length=400, db_index=True, editable=False)

    class Meta:
        ordering = ["brand_name"]
        indexes = [models.Index(fields=["status", "brand_name"])]

    def __str__(self):
        return self.display_name

    @property
    def display_name(self):
        prefix = self.dosage_form.abbreviation if self.dosage_form and self.dosage_form.abbreviation else ""
        return " ".join(p for p in [prefix, self.brand_name, self.strength] if p)

    @staticmethod
    def make_dedupe_key(brand, strength, form_name, manufacturer_name):
        return "|".join([norm(brand), norm_strength(strength), norm(form_name), norm(manufacturer_name)])

    def compute_dedupe_key(self):
        return self.make_dedupe_key(
            self.brand_name,
            self.strength,
            self.dosage_form.name if self.dosage_form else "",
            self.manufacturer.name if self.manufacturer else "",
        )

    def build_search_text(self, group_names=None):
        if group_names is None:
            group_names = list(self.groups.values_list("name", flat=True)) if self.pk else []
        form = self.dosage_form
        parts = [
            self.brand_name,
            self.generic.name if self.generic else "",
            self.generic_text,
            self.manufacturer.name if self.manufacturer else "",
            norm_strength(self.strength),
            self.strength.replace(" ", ""),
            form.name if form else "",
            form.abbreviation.rstrip(".") if form else "",
            form.aliases.replace(",", " ") if form else "",
            self.therapeutic_class,
            self.route,
            self.keywords,
            " ".join(group_names),
        ]
        return " " + norm(" ".join(p for p in parts if p)) + " "

    def save(self, *args, **kwargs):
        self.dedupe_key = self.compute_dedupe_key()
        self.search_text = self.build_search_text()
        super().save(*args, **kwargs)

    def refresh_search_text(self):
        Medicine.objects.filter(pk=self.pk).update(search_text=self.build_search_text())


class DoctorMedicinePreference(models.Model):
    """Favourites and usage counts power 'recent' and ranking for each doctor."""

    doctor = models.ForeignKey("doctors.DoctorProfile", on_delete=models.CASCADE, related_name="medicine_prefs")
    medicine = models.ForeignKey(Medicine, on_delete=models.CASCADE, related_name="+")
    is_favorite = models.BooleanField(default=False)
    use_count = models.PositiveIntegerField(default=0)
    last_used_at = models.DateTimeField(null=True, blank=True)
    default_dose = models.CharField(max_length=60, blank=True)
    default_frequency = models.CharField(max_length=60, blank=True)
    default_duration = models.CharField(max_length=60, blank=True)
    default_instructions = models.CharField(max_length=200, blank=True)

    class Meta:
        unique_together = [("doctor", "medicine")]


class ImportJob(UUIDModel):
    class Status(models.TextChoices):
        UPLOADED = "uploaded", "Uploaded"
        VALIDATING = "validating", "Validating"
        PREVIEW_READY = "preview_ready", "Preview ready"
        IMPORTING = "importing", "Importing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"
        ROLLED_BACK = "rolled_back", "Rolled back"

    class Mode(models.TextChoices):
        CREATE_ONLY = "create_only", "Create new records only"
        CREATE_AND_UPDATE = "create_and_update", "Create new and update matched records"

    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    file = models.FileField(upload_to="imports/%Y/%m/")
    original_name = models.CharField(max_length=200)
    source_label = models.CharField(max_length=120, blank=True, help_text="Where the data came from (recorded on each medicine)")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.UPLOADED, db_index=True)
    mode = models.CharField(max_length=20, choices=Mode.choices, default=Mode.CREATE_ONLY)
    column_mapping = models.JSONField(default=dict, blank=True)
    detected_columns = models.JSONField(default=list, blank=True)
    total_rows = models.PositiveIntegerField(default=0)
    processed_rows = models.PositiveIntegerField(default=0)
    create_count = models.PositiveIntegerField(default=0)
    update_count = models.PositiveIntegerField(default=0)
    unchanged_count = models.PositiveIntegerField(default=0)
    duplicate_in_file_count = models.PositiveIntegerField(default=0)
    error_count = models.PositiveIntegerField(default=0)
    warning_count = models.PositiveIntegerField(default=0)
    message = models.TextField(blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)


class ImportRow(models.Model):
    class Action(models.TextChoices):
        CREATE = "create", "Create"
        UPDATE = "update", "Update"
        UNCHANGED = "unchanged", "Unchanged"
        DUPLICATE_IN_FILE = "duplicate_in_file", "Duplicate within file"
        ERROR = "error", "Error"

    job = models.ForeignKey(ImportJob, on_delete=models.CASCADE, related_name="rows")
    row_no = models.PositiveIntegerField()
    data = models.JSONField()
    action = models.CharField(max_length=20, choices=Action.choices, db_index=True)
    errors = models.JSONField(default=list, blank=True)
    warnings = models.JSONField(default=list, blank=True)
    changes = models.JSONField(default=dict, blank=True)
    target = models.ForeignKey(Medicine, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    applied = models.BooleanField(default=False)
    previous_values = models.JSONField(default=dict, blank=True, help_text="Snapshot before update, for rollback")

    class Meta:
        ordering = ["row_no"]
        indexes = [models.Index(fields=["job", "action"])]
