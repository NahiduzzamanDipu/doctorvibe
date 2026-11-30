"""Bulk medicine import: parse -> validate/stage (preview) -> admin confirms -> apply -> optional rollback.

Nothing is written to the catalogue until an admin confirms a previewed job. Matched records are
only updated when the job mode is `create_and_update`; the preview shows exact create/update counts.
"""
import csv
import io
import re

from django.db import transaction
from django.utils import timezone

from .models import DosageForm, Generic, ImportJob, ImportRow, Manufacturer, Medicine, MedicineGroup, norm, norm_strength

CANONICAL_COLUMNS = [
    "brand_name",
    "generic",
    "manufacturer",
    "strength",
    "dosage_form",
    "route",
    "therapeutic_class",
    "groups",
    "pack_info",
    "keywords",
    "official_source",
    "data_quality",
    "status",
]
SYNONYMS = {
    "brand_name": {"brand", "brand name", "brand_name", "trade name", "name", "product", "product name"},
    "generic": {"generic", "generic name", "generic_name", "molecule", "composition", "generic combination"},
    "manufacturer": {"manufacturer", "company", "pharma", "pharmaceutical company", "company name", "mfr"},
    "strength": {"strength", "dose strength", "potency"},
    "dosage_form": {"dosage form", "dosage_form", "form", "formulation", "type"},
    "route": {"route"},
    "therapeutic_class": {"therapeutic class", "therapeutic_class", "class", "drug class"},
    "groups": {"groups", "group", "drug group", "medicine group", "category"},
    "pack_info": {"pack", "pack size", "pack_info", "package", "pack info"},
    "keywords": {"keywords", "synonyms", "search keywords", "aliases"},
    "official_source": {"official source", "official_source", "source url", "source"},
    "data_quality": {"data quality", "data_quality", "quality"},
    "status": {"status"},
}
MAX_LEN = {"brand_name": 200, "generic": 300, "manufacturer": 200, "strength": 80, "dosage_form": 200,
           "route": 40, "therapeutic_class": 150, "pack_info": 150, "keywords": 300, "official_source": 200}
UPDATABLE = ["generic_text", "route", "therapeutic_class", "pack_info", "keywords", "official_source", "data_quality", "status"]
CHUNK = 500


class ImportFileError(Exception):
    pass


def read_rows(f, filename):
    name = filename.lower()
    if name.endswith(".csv"):
        raw = f.read()
        text = raw.decode("utf-8-sig") if isinstance(raw, bytes) else raw
        reader = csv.reader(io.StringIO(text))
        rows = list(reader)
    elif name.endswith(".xlsx"):
        from openpyxl import load_workbook

        wb = load_workbook(f, read_only=True, data_only=True)
        ws = wb.worksheets[0]
        rows = [["" if c is None else str(c) for c in r] for r in ws.iter_rows(values_only=True)]
    else:
        raise ImportFileError("Only .csv and .xlsx files are supported.")
    rows = [r for r in rows if any(str(c).strip() for c in r)]
    if not rows:
        raise ImportFileError("The file is empty.")
    header, body = [str(h).strip() for h in rows[0]], rows[1:]
    return header, body


def auto_mapping(header):
    mapping = {}
    for idx, col in enumerate(header):
        key = norm(col).replace("-", " ")
        for canonical, names in SYNONYMS.items():
            if key in names and canonical not in mapping:
                mapping[canonical] = idx
    return mapping


def sample_csv():
    return ",".join(CANONICAL_COLUMNS) + "\n"


def _clean(v):
    return re.sub(r"\s+", " ", str(v or "").strip())


def _row_to_record(row, mapping):
    rec = {}
    for canonical, idx in mapping.items():
        rec[canonical] = _clean(row[idx]) if idx is not None and idx < len(row) else ""
    for c in CANONICAL_COLUMNS:
        rec.setdefault(c, "")
    return rec


def validate_record(rec):
    errors, warnings = [], []
    if not rec["brand_name"]:
        errors.append({"field": "brand_name", "message": "Brand name is required."})
    for field, limit in MAX_LEN.items():
        if len(rec.get(field, "")) > limit:
            errors.append({"field": field, "message": f"Longer than {limit} characters."})
    if rec["data_quality"] and rec["data_quality"].lower() not in {"verified", "unverified", "incomplete"}:
        errors.append({"field": "data_quality", "message": "Must be verified, unverified or incomplete."})
    if rec["status"] and rec["status"].lower() not in {"active", "inactive", "archived"}:
        errors.append({"field": "status", "message": "Must be active, inactive or archived."})
    if rec["official_source"] and not re.match(r"^https?://", rec["official_source"]):
        errors.append({"field": "official_source", "message": "Must be an http(s) URL."})
    if rec["data_quality"].lower() == "verified" and not rec["official_source"]:
        errors.append({"field": "data_quality", "message": "'verified' requires an official_source URL."})
    for field in ("generic", "manufacturer", "strength", "dosage_form"):
        if not rec[field]:
            warnings.append({"field": field, "message": "Missing — record will be marked incomplete."})
    return errors, warnings


def stage_job(job: ImportJob):
    """Parse the file and stage every row with its intended action. No catalogue writes."""
    job.status = ImportJob.Status.VALIDATING
    job.save(update_fields=["status"])
    job.rows.all().delete()
    try:
        with job.file.open("rb") as fh:
            header, body = read_rows(fh, job.original_name)
    except ImportFileError as e:
        job.status, job.message = ImportJob.Status.FAILED, str(e)
        job.save(update_fields=["status", "message"])
        return job
    except Exception:  # corrupt workbook etc.
        job.status, job.message = ImportJob.Status.FAILED, "The file could not be read. Check that it is a valid CSV or XLSX."
        job.save(update_fields=["status", "message"])
        return job

    job.detected_columns = header
    mapping = {k: int(v) for k, v in (job.column_mapping or {}).items() if v is not None and v != ""} or auto_mapping(header)
    job.column_mapping = mapping
    if "brand_name" not in mapping:
        job.status = ImportJob.Status.FAILED
        job.message = "No brand name column found. Map a column to 'brand_name' and re-validate."
        job.save()
        return job

    existing = {
        m.dedupe_key: m
        for m in Medicine.objects.filter(owner__isnull=True).only("id", "dedupe_key", *UPDATABLE)
    }
    seen = {}
    counts = dict.fromkeys(["create", "update", "unchanged", "duplicate_in_file", "error"], 0)
    warn_total = 0
    batch = []
    for i, row in enumerate(body, start=2):  # row 1 is the header
        rec = _row_to_record(row, mapping)
        errors, warnings = validate_record(rec)
        warn_total += bool(warnings)
        rec["strength_normalized"] = norm_strength(rec["strength"])
        key = Medicine.make_dedupe_key(rec["brand_name"], rec["strength"], rec["dosage_form"], rec["manufacturer"])
        changes, target = {}, None
        if errors:
            action = ImportRow.Action.ERROR
        elif key in seen:
            action = ImportRow.Action.DUPLICATE_IN_FILE
            warnings.append({"field": "", "message": f"Same medicine as row {seen[key]}; this row will be skipped."})
        elif key in existing:
            target = existing[key]
            incoming = _incoming_values(rec)
            changes = {f: {"from": getattr(target, f), "to": v} for f, v in incoming.items() if v and str(getattr(target, f)) != v}
            action = ImportRow.Action.UPDATE if changes else ImportRow.Action.UNCHANGED
        else:
            action = ImportRow.Action.CREATE
        seen.setdefault(key, i)
        counts[action] += 1
        batch.append(ImportRow(job=job, row_no=i, data=rec, action=action, errors=errors, warnings=warnings,
                               changes=changes, target=target))
        if len(batch) >= CHUNK:
            ImportRow.objects.bulk_create(batch)
            batch = []
    if batch:
        ImportRow.objects.bulk_create(batch)

    job.total_rows = len(body)
    job.create_count = counts["create"]
    job.update_count = counts["update"]
    job.unchanged_count = counts["unchanged"]
    job.duplicate_in_file_count = counts["duplicate_in_file"]
    job.error_count = counts["error"]
    job.warning_count = warn_total
    job.status = ImportJob.Status.PREVIEW_READY
    job.message = ""
    job.save()
    return job


def _incoming_values(rec):
    return {
        "generic_text": rec["generic"],
        "route": rec["route"],
        "therapeutic_class": rec["therapeutic_class"],
        "pack_info": rec["pack_info"],
        "keywords": rec["keywords"],
        "official_source": rec["official_source"],
        "data_quality": rec["data_quality"].lower(),
        "status": rec["status"].lower(),
    }


class _Lookups:
    def __init__(self):
        self.cache = {}

    def get(self, model, name):
        if not name:
            return None
        key = (model, norm(name))
        if key not in self.cache:
            obj = model.objects.filter(normalized=norm(name)).first()
            if obj is None:
                obj = model(name=name)
                obj.save()
            self.cache[key] = obj
        return self.cache[key]


def apply_job(job: ImportJob):
    """Apply a confirmed, previewed job. Chunked transactions; progress tracked on the job."""
    lookups = _Lookups()
    actions = [ImportRow.Action.CREATE]
    if job.mode == ImportJob.Mode.CREATE_AND_UPDATE:
        actions.append(ImportRow.Action.UPDATE)
    rows = job.rows.filter(action__in=actions, applied=False).order_by("row_no")
    processed = 0
    try:
        while True:
            chunk = list(rows[:CHUNK])
            if not chunk:
                break
            with transaction.atomic():
                for r in chunk:
                    _apply_row(job, r, lookups)
                    processed += 1
            job.processed_rows = processed
            job.save(update_fields=["processed_rows"])
        job.status = ImportJob.Status.COMPLETED
        job.completed_at = timezone.now()
        job.save(update_fields=["status", "completed_at", "processed_rows"])
    except Exception as e:  # keep already-applied chunks; admin may roll back
        job.status = ImportJob.Status.FAILED
        job.message = f"Import stopped after {processed} rows: {e.__class__.__name__}. Applied rows can be rolled back."
        job.save(update_fields=["status", "message", "processed_rows"])
    return job


def _apply_row(job, r, lookups):
    rec = r.data
    groups = [lookups.get(MedicineGroup, g.strip()) for g in re.split(r"[;|]", rec.get("groups", "")) if g.strip()]
    if r.action == ImportRow.Action.CREATE:
        incomplete = not all([rec["generic"], rec["manufacturer"], rec["strength"], rec["dosage_form"]])
        quality = rec["data_quality"].lower() or ("incomplete" if incomplete else "unverified")
        m = Medicine(
            brand_name=rec["brand_name"],
            generic=lookups.get(Generic, rec["generic"]) if "+" not in rec["generic"] else None,
            generic_text=rec["generic"],
            manufacturer=lookups.get(Manufacturer, rec["manufacturer"]),
            strength=rec["strength"],
            dosage_form=lookups.get(DosageForm, rec["dosage_form"]),
            route=rec["route"],
            therapeutic_class=rec["therapeutic_class"],
            pack_info=rec["pack_info"],
            keywords=rec["keywords"],
            official_source=rec["official_source"],
            data_quality=quality,
            status=rec["status"].lower() or Medicine.Status.ACTIVE,
            import_source=job.source_label or job.original_name,
            import_job=job,
        )
        m.save()
        if groups:
            m.groups.set(groups)
            m.refresh_search_text()
        r.target = m
    else:
        m = r.target
        if m is None:
            return
        r.previous_values = {f: getattr(m, f) for f in UPDATABLE}
        r.previous_values["groups"] = list(m.groups.values_list("id", flat=True))
        for f, change in r.changes.items():
            setattr(m, f, change["to"])
        m.import_job = job
        m.save()
        if groups:
            m.groups.add(*groups)
            m.refresh_search_text()
    r.applied = True
    r.save(update_fields=["target", "applied", "previous_values"])


@transaction.atomic
def rollback_job(job: ImportJob):
    from apps.prescriptions.models import PrescriptionItem

    for r in job.rows.filter(applied=True).select_related("target"):
        m = r.target
        if m is None:
            continue
        if r.action == ImportRow.Action.CREATE:
            if PrescriptionItem.objects.filter(medicine=m).exists():
                m.status = Medicine.Status.ARCHIVED  # already prescribed: keep for history
                m.save()
            else:
                m.delete()
                r.target = None
        elif r.action == ImportRow.Action.UPDATE and r.previous_values:
            prev = dict(r.previous_values)
            group_ids = prev.pop("groups", None)
            for f, v in prev.items():
                setattr(m, f, v)
            m.save()
            if group_ids is not None:
                m.groups.set(group_ids)
                m.refresh_search_text()
        r.applied = False
        r.save(update_fields=["applied", "target"])
    job.status = ImportJob.Status.ROLLED_BACK
    job.save(update_fields=["status"])
    return job
