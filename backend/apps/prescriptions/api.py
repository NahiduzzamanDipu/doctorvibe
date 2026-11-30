import hashlib
import json
import secrets
import uuid
from datetime import timedelta

from django.db import transaction
from django.db.models import F, Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.audit import service as audit
from apps.chambers.models import Appointment, Chamber
from apps.common.exceptions import ConflictError
from apps.common.files import IMAGE_TYPES, validate_upload
from apps.common.permissions import DoctorWorkspace, IsDoctor, TenantQuerysetMixin, get_doctor
from apps.common.phone import display_phone
from apps.doctors.models import DoctorProfile
from apps.followups.models import FollowUp
from apps.medicines.api import record_usage
from apps.medicines.models import Medicine
from apps.patients.models import Patient

from .models import Encounter, Prescription, PrescriptionDesign, PrescriptionItem, PrescriptionShare, RxTemplate

# ---------------------------------------------------------------- serializers


class ItemSerializer(serializers.Serializer):
    medicine = serializers.UUIDField(required=False, allow_null=True)
    medicine_name = serializers.CharField(max_length=250)
    generic_name = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    dose = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    frequency = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    duration = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    quantity = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    route = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    timing = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    instructions = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class ComplaintSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=200)
    duration = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")


class InvestigationSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


def _dec(max_digits, places, lo, hi):
    return serializers.DecimalField(max_digits=max_digits, decimal_places=places, required=False, allow_null=True, min_value=lo, max_value=hi)


def _int(lo, hi):
    return serializers.IntegerField(required=False, allow_null=True, min_value=lo, max_value=hi)


class DraftSerializer(serializers.Serializer):
    patient = serializers.UUIDField()
    chamber = serializers.UUIDField(required=False, allow_null=True)
    appointment = serializers.UUIDField(required=False, allow_null=True)
    design = serializers.UUIDField(required=False, allow_null=True)
    base_version = serializers.IntegerField(required=False, allow_null=True)
    visit_at = serializers.DateTimeField(required=False)
    visit_type = serializers.ChoiceField(choices=Encounter.VisitType.choices, required=False)
    language = serializers.ChoiceField(choices=["en", "bn"], required=False)
    weight_kg = _dec(5, 1, 0, 400)
    height_cm = _dec(5, 1, 0, 260)
    bp_systolic = _int(40, 300)
    bp_diastolic = _int(20, 200)
    pulse = _int(20, 250)
    temperature_f = _dec(4, 1, 85, 115)
    spo2 = _int(40, 100)
    respiratory_rate = _int(5, 80)
    chief_complaints = ComplaintSerializer(many=True, required=False)
    history_present = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    past_history = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    drug_history = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    allergy_history = serializers.CharField(required=False, allow_blank=True, max_length=1000)
    examination = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    diagnosis = serializers.ListField(child=serializers.CharField(max_length=200), required=False, max_length=20)
    differential_diagnosis = serializers.ListField(child=serializers.CharField(max_length=200), required=False, max_length=20)
    investigations = InvestigationSerializer(many=True, required=False)
    advice = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    non_pharm = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    follow_up_date = serializers.DateField(required=False, allow_null=True)
    follow_up_note = serializers.CharField(required=False, allow_blank=True, max_length=300)
    items = ItemSerializer(many=True, required=False)

    def validate_items(self, v):
        if len(v) > 40:
            raise serializers.ValidationError("A prescription can have at most 40 medicines.")
        return v


ENCOUNTER_FIELDS = [
    "visit_type", "weight_kg", "height_cm", "bp_systolic", "bp_diastolic", "pulse", "temperature_f", "spo2",
    "respiratory_rate", "chief_complaints", "history_present", "past_history", "drug_history", "allergy_history",
    "examination", "notes",
]
RX_FIELDS = ["language", "diagnosis", "differential_diagnosis", "investigations", "advice", "non_pharm", "follow_up_date", "follow_up_note"]


def _num(v):
    return str(v) if v is not None else None


def doctor_header(doctor: DoctorProfile, chamber=None):
    return {
        "name": doctor.user.full_name,
        "qualifications": doctor.qualifications or doctor.primary_degree,
        "specialty": doctor.specialty,
        "designation": doctor.designation,
        "workplace": doctor.workplace,
        "bmdc_reg_no": doctor.bmdc_reg_no,
        "is_verified": doctor.is_verified,
        "chamber": {
            "name": chamber.name, "address": chamber.address, "phone": chamber.phone,
        } if chamber else None,
    }


def patient_header(p: Patient):
    return {
        "id": str(p.id), "name": p.full_name, "code": p.patient_code, "age": p.age_display, "gender": p.get_gender_display() if p.gender else "",
        "phone": display_phone(p.phone), "blood_group": p.blood_group,
    }


def design_payload(d: PrescriptionDesign | None):
    if d is None:
        return None
    return {
        "id": str(d.id), "name": d.name, "template": d.template, "is_default": d.is_default, "page_size": d.page_size,
        "page_width_mm": d.page_width_mm, "page_height_mm": d.page_height_mm,
        "margins_mm": [d.margin_top_mm, d.margin_right_mm, d.margin_bottom_mm, d.margin_left_mm],
        "primary_color": d.primary_color, "accent_color": d.accent_color, "font_family": d.font_family,
        "font_size_pt": str(d.font_size_pt), "density": d.density, "layout_columns": d.layout_columns,
        "sections": d.sections, "header": d.header, "footer_text": d.footer_text, "show_qr": d.show_qr,
        "qr_position": d.qr_position, "show_signature": d.show_signature, "pad_mode": d.pad_mode,
        "pad_offset_x_mm": d.pad_offset_x_mm, "pad_offset_y_mm": d.pad_offset_y_mm,
        "pad_header_height_mm": d.pad_header_height_mm, "pad_footer_height_mm": d.pad_footer_height_mm,
        "has_logo": bool(d.logo), "chamber": str(d.chamber_id) if d.chamber_id else None,
    }


def rx_payload(rx: Prescription, include_design=True):
    e = rx.encounter
    chamber = e.chamber
    data = {
        "id": str(rx.id),
        "client_id": str(rx.client_id),
        "status": rx.status,
        "version": rx.version,
        "rx_number": rx.rx_number,
        "language": rx.language,
        "patient": patient_header(rx.patient),
        "chamber": str(chamber.id) if chamber else None,
        "appointment": str(e.appointment_id) if e.appointment_id else None,
        "encounter_id": str(e.id),
        "visit_at": e.visit_at,
        **{f: (_num(getattr(e, f)) if f in ("weight_kg", "height_cm", "temperature_f") else getattr(e, f)) for f in ENCOUNTER_FIELDS},
        **{f: getattr(rx, f) for f in RX_FIELDS},
        "items": [
            {
                "medicine": str(i.medicine_id) if i.medicine_id else None, "medicine_name": i.medicine_name,
                "generic_name": i.generic_name, "dose": i.dose, "frequency": i.frequency, "duration": i.duration,
                "quantity": i.quantity, "route": i.route, "timing": i.timing, "instructions": i.instructions,
            }
            for i in rx.items.all()
        ],
        "design": str(rx.design_id) if rx.design_id else None,
        "finalized_at": rx.finalized_at,
        "verify_code": rx.verify_code,
        "void_reason": rx.void_reason,
        "created_at": rx.created_at,
        "updated_at": rx.updated_at,
        "doctor_header": rx.snapshot.get("doctor") if rx.snapshot else doctor_header(rx.doctor, chamber),
    }
    if include_design:
        design = rx.design or rx.doctor.designs.filter(is_default=True).first()
        data["design_detail"] = design_payload(design)
    return data


def _payload_hash(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, default=str).encode()).hexdigest()


# ---------------------------------------------------------------- draft sync (autosave + offline)


class DraftSyncView(APIView):
    """PUT /prescriptions/drafts/<client_id>/ — create-or-update a draft.

    * Idempotent on client_id (offline queue retries never create duplicates).
    * Optimistic concurrency via base_version; mismatches return 409 with the server copy,
      unless the payload is identical to what the server already has (lost-response retry).
    * Never finalizes. Finalization is a separate explicit doctor action.
    """

    permission_classes = [DoctorWorkspace]

    @transaction.atomic
    def put(self, request, client_id):
        doctor = get_doctor(request)
        s = DraftSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        base_version = d.pop("base_version", None)
        payload_hash = _payload_hash({k: v for k, v in request.data.items() if k != "base_version"})

        patient = Patient.objects.alive().filter(pk=d.pop("patient"), doctor=doctor).first()
        if patient is None:
            raise serializers.ValidationError({"patient": ["Unknown patient."]})
        chamber_id = d.pop("chamber", None)
        chamber = Chamber.objects.filter(pk=chamber_id, doctor=doctor).first() if chamber_id else None
        if chamber_id and chamber is None:
            raise serializers.ValidationError({"chamber": ["Unknown chamber."]})
        appt_id = d.pop("appointment", None)
        appointment = Appointment.objects.filter(pk=appt_id, doctor=doctor).first() if appt_id else None
        design_id = d.pop("design", None)
        design = PrescriptionDesign.objects.filter(pk=design_id, doctor=doctor).first() if design_id else None
        items = d.pop("items", None)
        visit_at = d.pop("visit_at", None)

        rx = Prescription.objects.select_for_update().filter(doctor=doctor, client_id=client_id).select_related("encounter").first()
        created = rx is None
        if created:
            encounter = Encounter.objects.create(
                doctor=doctor, patient=patient, chamber=chamber or doctor.default_chamber, appointment=appointment,
                visit_at=visit_at or timezone.now(),
            )
            rx = Prescription(doctor=doctor, patient=patient, encounter=encounter, client_id=client_id,
                              language=doctor.prescription_language)
        else:
            if rx.status != Prescription.Status.DRAFT:
                raise ConflictError("This prescription has already been finalized and cannot be edited.")
            if base_version is not None and base_version != rx.version:
                if rx.sync_hash == payload_hash:
                    return Response(rx_payload(rx))  # retry of an already-applied save
                return Response(
                    {"error": {"code": "conflict", "message": "This draft was changed on another device.", "fields": None},
                     "server": rx_payload(rx)},
                    status=status.HTTP_409_CONFLICT,
                )
            if rx.patient_id != patient.id:
                raise serializers.ValidationError({"patient": ["The patient of an existing draft cannot be changed."]})
            encounter = rx.encounter
            if chamber:
                encounter.chamber = chamber
            if appointment:
                encounter.appointment = appointment
            if visit_at:
                encounter.visit_at = visit_at
            rx.version += 1

        for f in ENCOUNTER_FIELDS:
            if f in d:
                setattr(encounter, f, d[f])
        encounter.save()
        for f in RX_FIELDS:
            if f in d:
                setattr(rx, f, d[f])
        if design:
            rx.design = design
        rx.sync_hash = payload_hash
        rx.save()

        if items is not None:
            rx.items.all().delete()
            valid_meds = set(
                Medicine.objects.filter(pk__in=[i["medicine"] for i in items if i.get("medicine")])
                .filter(Q(owner__isnull=True) | Q(owner=doctor)).values_list("id", flat=True)
            )
            PrescriptionItem.objects.bulk_create(
                [PrescriptionItem(**_item_kwargs(rx, n, i, valid_meds)) for n, i in enumerate(items)]
            )
        if created:
            audit.log(request, "prescription.draft_created", rx)
        return Response(rx_payload(rx), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


def _item_kwargs(rx, n, i, valid_meds):
    i = dict(i)
    med = i.pop("medicine", None)
    return {"prescription": rx, "order": n, "medicine_id": med if med in valid_meds else None, **i}


# ---------------------------------------------------------------- prescriptions


class PrescriptionViewSet(TenantQuerysetMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [DoctorWorkspace]
    queryset = Prescription.objects.select_related("patient", "encounter__chamber", "doctor__user", "design").prefetch_related("items")

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("patient"):
            qs = qs.filter(patient_id=p["patient"])
        if p.get("client_id"):
            try:
                qs = qs.filter(client_id=uuid.UUID(p["client_id"]))
            except ValueError:
                return qs.none()
        if p.get("from"):
            qs = qs.filter(created_at__date__gte=p["from"])
        if p.get("to"):
            qs = qs.filter(created_at__date__lte=p["to"])
        if p.get("q"):
            q = p["q"].strip()
            qs = qs.filter(Q(rx_number__iexact=q) | Q(patient__full_name__icontains=q) | Q(patient__phone__contains=q.lstrip("0")) | Q(patient__patient_code__iexact=q))
        return qs.order_by("-created_at")

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        data = [
            {
                "id": str(rx.id), "client_id": str(rx.client_id), "rx_number": rx.rx_number, "status": rx.status,
                "patient": patient_header(rx.patient), "diagnosis": rx.diagnosis, "item_count": len(rx.items.all()),
                "created_at": rx.created_at, "finalized_at": rx.finalized_at,
                "chamber_name": rx.encounter.chamber.name if rx.encounter.chamber else "",
            }
            for rx in page
        ]
        return self.get_paginated_response(data)

    def retrieve(self, request, *args, **kwargs):
        return Response(rx_payload(self.get_object()))

    def destroy(self, request, pk=None):
        rx = self.get_object()
        if rx.status != Prescription.Status.DRAFT:
            raise ConflictError("Only drafts can be discarded. Finalized prescriptions can be voided.")
        rx.encounter.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def finalize(self, request, pk=None):
        rx = Prescription.objects.select_for_update().get(pk=self.get_object().pk)
        if rx.status != Prescription.Status.DRAFT:
            raise ConflictError("This prescription is already finalized.")
        if request.data.get("version") is not None and int(request.data["version"]) != rx.version:
            raise ConflictError("The draft changed since you previewed it. Review the latest version before finalizing.")
        items = list(rx.items.all())
        if not (items or rx.advice.strip() or rx.investigations or rx.diagnosis):
            raise serializers.ValidationError("Add at least a diagnosis, medicine, investigation or advice before finalizing.")
        doctor = rx.doctor
        _check_monthly_limit(doctor)
        DoctorProfile.objects.filter(pk=doctor.pk).update(rx_sequence=F("rx_sequence") + 1)
        seq = DoctorProfile.objects.values_list("rx_sequence", flat=True).get(pk=doctor.pk)
        now = timezone.now()
        rx.rx_number = f"RX-{timezone.localtime(now).strftime('%y%m')}-{seq:06d}"
        rx.status = Prescription.Status.FINALIZED
        rx.finalized_at = now
        rx.verify_code = Prescription.new_verify_code()
        while Prescription.objects.filter(verify_code=rx.verify_code).exists():
            rx.verify_code = Prescription.new_verify_code()
        if rx.design is None:
            rx.design = doctor.designs.filter(is_default=True).first()
        rx.snapshot = {"doctor": doctor_header(doctor, rx.encounter.chamber), "patient": patient_header(rx.patient)}
        rx.content_hash = rx.compute_hash()
        rx.save()
        record_usage(doctor, items)
        if rx.follow_up_date:
            FollowUp.objects.update_or_create(
                prescription=rx,
                defaults={"doctor": doctor, "patient": rx.patient, "due_date": rx.follow_up_date, "reason": rx.follow_up_note[:200]},
            )
        # A visit completes any pending follow-up for this patient that was due by today.
        FollowUp.objects.filter(doctor=doctor, patient=rx.patient, status=FollowUp.Status.PENDING, due_date__lte=timezone.localdate()).exclude(prescription=rx).update(
            status=FollowUp.Status.COMPLETED, completed_at=now, completed_encounter=rx.encounter
        )
        appt = rx.encounter.appointment
        if appt and appt.status not in (Appointment.Status.CANCELLED, Appointment.Status.COMPLETED):
            appt.status, appt.status_changed_at = Appointment.Status.COMPLETED, now
            appt.save(update_fields=["status", "status_changed_at"])
        audit.log(request, "prescription.finalized", rx, rx_number=rx.rx_number)
        return Response(rx_payload(rx))

    @action(detail=True, methods=["post"])
    def void(self, request, pk=None):
        rx = self.get_object()
        reason = (request.data.get("reason") or "").strip()
        if rx.status != Prescription.Status.FINALIZED:
            raise ConflictError("Only finalized prescriptions can be voided.")
        if len(reason) < 3:
            raise serializers.ValidationError({"reason": ["Give a reason for voiding."]})
        rx.status, rx.void_reason = Prescription.Status.VOID, reason[:300]
        rx.save(update_fields=["status", "void_reason", "updated_at"])
        rx.shares.filter(revoked_at__isnull=True).update(revoked_at=timezone.now())
        audit.log(request, "prescription.voided", rx, reason=reason)
        return Response(rx_payload(rx))

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def clone(self, request, pk=None):
        """Start a new draft from this prescription (same patient). Doctor must review before finalizing."""
        src = self.get_object()
        doctor = get_doctor(request)
        client_id = request.data.get("client_id") or str(uuid.uuid4())
        mode = request.data.get("mode", "full")  # full | medicines
        existing = Prescription.objects.filter(doctor=doctor, client_id=client_id).first()
        if existing:
            return Response(rx_payload(existing))
        e = src.encounter
        enc = Encounter.objects.create(
            doctor=doctor, patient=src.patient, chamber=doctor.default_chamber or e.chamber, visit_at=timezone.now(),
            visit_type=Encounter.VisitType.FOLLOW_UP,
            past_history=e.past_history, drug_history=e.drug_history, allergy_history=e.allergy_history,
        )
        rx = Prescription.objects.create(
            doctor=doctor, patient=src.patient, encounter=enc, client_id=client_id, language=src.language, source=src,
            diagnosis=src.diagnosis if mode == "full" else [], investigations=src.investigations if mode == "full" else [],
            advice=src.advice if mode == "full" else "", design=src.design,
        )
        PrescriptionItem.objects.bulk_create([
            PrescriptionItem(
                prescription=rx, order=i.order, medicine_id=i.medicine_id, medicine_name=i.medicine_name, generic_name=i.generic_name,
                dose=i.dose, frequency=i.frequency, duration=i.duration, quantity=i.quantity, route=i.route, timing=i.timing,
                instructions=i.instructions,
            )
            for i in src.items.all()
        ])
        audit.log(request, "prescription.cloned", rx, source=str(src.id))
        return Response(rx_payload(rx), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get", "post"])
    def shares(self, request, pk=None):
        rx = self.get_object()
        if request.method == "GET":
            return Response([
                {"id": str(s.id), "channel": s.channel, "expires_at": s.expires_at, "revoked_at": s.revoked_at,
                 "access_count": s.access_count, "created_at": s.created_at}
                for s in rx.shares.order_by("-created_at")
            ])
        if rx.status != Prescription.Status.FINALIZED:
            raise ConflictError("Only finalized prescriptions can be shared.")
        hours = int(request.data.get("expires_in_hours") or 72)
        if not 1 <= hours <= 24 * 30:
            raise serializers.ValidationError({"expires_in_hours": ["Choose between 1 hour and 30 days."]})
        token = secrets.token_urlsafe(24)
        share = PrescriptionShare.objects.create(
            prescription=rx, token_hash=PrescriptionShare.hash_token(token), channel=(request.data.get("channel") or "link")[:12],
            expires_at=timezone.now() + timedelta(hours=hours), created_by=request.user,
        )
        audit.log(request, "prescription.shared", rx, channel=share.channel, hours=hours)
        return Response({"id": str(share.id), "token": token, "expires_at": share.expires_at}, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path=r"shares/(?P<share_id>[^/.]+)/revoke")
    def revoke_share(self, request, pk=None, share_id=None):
        rx = self.get_object()
        share = get_object_or_404(PrescriptionShare, pk=share_id, prescription=rx)
        share.revoked_at = share.revoked_at or timezone.now()
        share.save(update_fields=["revoked_at"])
        audit.log(request, "prescription.share_revoked", rx)
        return Response({"ok": True})


def _check_monthly_limit(doctor):
    from apps.billing.services import current_subscription

    sub = current_subscription(doctor)
    limit = (sub.plan.limits or {}).get("prescriptions_per_month") if sub else None
    if limit:
        start = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        used = Prescription.objects.filter(doctor=doctor, finalized_at__gte=start).count()
        if used >= int(limit):
            raise serializers.ValidationError(f"Your plan allows {limit} prescriptions per month. Upgrade to continue.")


# ---------------------------------------------------------------- designs & templates


class DesignSerializer(serializers.ModelSerializer):
    class Meta:
        model = PrescriptionDesign
        exclude = ["doctor", "logo", "background"]

    def validate(self, d):
        for f in ("primary_color", "accent_color"):
            v = d.get(f)
            if v and not (len(v) == 7 and v.startswith("#") and all(c in "0123456789abcdefABCDEF" for c in v[1:])):
                raise serializers.ValidationError({f: ["Use a hex colour like #0F5C5C."]})
        if d.get("page_size") and d["page_size"] not in {"A4", "A5", "Letter", "custom"}:
            raise serializers.ValidationError({"page_size": ["Choose A4, A5, Letter or custom."]})
        if d.get("page_size") == "custom" and not (d.get("page_width_mm") and d.get("page_height_mm")):
            raise serializers.ValidationError({"page_size": ["Custom size needs width and height."]})
        for f in ("margin_top_mm", "margin_right_mm", "margin_bottom_mm", "margin_left_mm"):
            if d.get(f) is not None and d[f] > 60:
                raise serializers.ValidationError({f: ["Margin must be 60 mm or less."]})
        if d.get("font_size_pt") is not None and not (7 <= d["font_size_pt"] <= 16):
            raise serializers.ValidationError({"font_size_pt": ["Font size must be 7–16 pt."]})
        chamber = d.get("chamber")
        if chamber and chamber.doctor_id != self.context["doctor"].id:
            raise serializers.ValidationError({"chamber": ["Unknown chamber."]})
        return d


class DesignViewSet(TenantQuerysetMixin, viewsets.ModelViewSet):
    permission_classes = [DoctorWorkspace]
    allow_write_when_locked = True  # print layout configuration, not a clinical action
    serializer_class = DesignSerializer
    queryset = PrescriptionDesign.objects.all()
    pagination_class = None

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "doctor": get_doctor(self.request)}

    def list(self, request, *args, **kwargs):
        return Response([design_payload(d) | {"id": str(d.id)} for d in self.get_queryset().order_by("-is_default", "name")])

    def retrieve(self, request, *args, **kwargs):
        return Response(design_payload(self.get_object()))

    def perform_create(self, serializer):
        doctor = get_doctor(self.request)
        first = not doctor.designs.exists()
        d = serializer.save(doctor=doctor, is_default=first or serializer.validated_data.get("is_default", False))
        self._ensure_single_default(d)

    def perform_update(self, serializer):
        self._ensure_single_default(serializer.save())

    def _ensure_single_default(self, d):
        if d.is_default:
            PrescriptionDesign.objects.filter(doctor=d.doctor).exclude(pk=d.pk).update(is_default=False)

    @action(detail=True, methods=["post", "get", "delete"])
    def logo(self, request, pk=None):
        d = self.get_object()
        if request.method == "GET":
            if not d.logo:
                return Response(status=status.HTTP_404_NOT_FOUND)
            return FileResponse(d.logo.open("rb"))
        if request.method == "DELETE":
            d.logo.delete(save=True)
            return Response(status=status.HTTP_204_NO_CONTENT)
        f = request.FILES.get("file")
        if not f:
            raise serializers.ValidationError({"file": ["Choose an image."]})
        validate_upload(f, IMAGE_TYPES, max_bytes=1024 * 1024)
        d.logo.save(f"{d.id}-logo", f, save=True)
        return Response({"ok": True})


class RxTemplateSerializer(serializers.ModelSerializer):
    items = ItemSerializer(many=True, required=False)
    investigations = InvestigationSerializer(many=True, required=False)

    class Meta:
        model = RxTemplate
        fields = ["id", "name", "diagnosis", "items", "investigations", "advice", "use_count", "created_at"]
        read_only_fields = ["use_count"]

    def to_internal_value(self, data):
        v = super().to_internal_value(data)
        if "items" in v:
            v["items"] = [{**i, "medicine": str(i["medicine"]) if i.get("medicine") else None} for i in v["items"]]
        return v


class RxTemplateViewSet(TenantQuerysetMixin, viewsets.ModelViewSet):
    permission_classes = [DoctorWorkspace]
    serializer_class = RxTemplateSerializer
    queryset = RxTemplate.objects.all()
    pagination_class = None

    @action(detail=True, methods=["post"])
    def used(self, request, pk=None):
        t = self.get_object()
        RxTemplate.objects.filter(pk=t.pk).update(use_count=F("use_count") + 1)
        return Response({"ok": True})


# ---------------------------------------------------------------- timeline


def timeline_for(patient):
    events = []
    for e in patient.encounters.select_related("chamber").prefetch_related("prescription__items").order_by("-visit_at")[:100]:
        rx = getattr(e, "prescription", None)
        events.append({
            "type": "visit",
            "at": e.visit_at,
            "encounter_id": str(e.id),
            "visit_type": e.visit_type,
            "chamber": e.chamber.name if e.chamber else "",
            "complaints": e.chief_complaints,
            "vitals": {
                "bp": f"{e.bp_systolic}/{e.bp_diastolic}" if e.bp_systolic and e.bp_diastolic else "",
                "pulse": e.pulse, "temperature_f": _num(e.temperature_f), "spo2": e.spo2, "weight_kg": _num(e.weight_kg),
            },
            "prescription": {
                "id": str(rx.id), "rx_number": rx.rx_number, "status": rx.status, "diagnosis": rx.diagnosis,
                "medicines": [i.medicine_name for i in rx.items.all()], "investigations": [i.get("name") for i in rx.investigations],
                "advice": rx.advice[:200], "follow_up_date": rx.follow_up_date,
            } if rx else None,
        })
    for f in patient.followups.all()[:50]:
        events.append({"type": "follow_up", "at": f.due_date, "id": str(f.id), "status": f.status, "reason": f.reason})
    for d in patient.documents.all()[:50]:
        events.append({"type": "document", "at": d.created_at, "id": str(d.id), "category": d.category, "title": d.title or d.original_name})
    events.sort(key=lambda x: str(x["at"]), reverse=True)
    latest_rx = patient.prescriptions.filter(status=Prescription.Status.FINALIZED).order_by("-finalized_at").first()
    return {
        "events": events,
        "latest_diagnosis": latest_rx.diagnosis if latest_rx else [],
        "current_medications": [i.medicine_name for i in latest_rx.items.all()] if latest_rx else [],
        "latest_prescription_id": str(latest_rx.id) if latest_rx else None,
        "allergies": [{"substance": a.substance, "severity": a.severity, "reaction": a.reaction} for a in patient.allergies.all()],
    }


# ---------------------------------------------------------------- public endpoints


class PublicVerifyView(APIView):
    """QR target. Reveals only what is needed to confirm authenticity — no clinical content."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_verify"

    def get(self, request, code):
        rx = Prescription.objects.select_related("doctor__user", "patient").filter(verify_code=code.upper()).first()
        if rx is None:
            return Response({"valid": False, "message": "No prescription matches this code."}, status=status.HTTP_404_NOT_FOUND)
        intact = rx.status != Prescription.Status.DRAFT and rx.compute_hash() == rx.content_hash
        name = rx.patient.full_name.split()
        return Response({
            "valid": rx.status == Prescription.Status.FINALIZED and intact,
            "status": rx.status,
            "rx_number": rx.rx_number,
            "issued_at": rx.finalized_at,
            "integrity": "intact" if intact else "mismatch",
            "patient_initials": "".join(p[0].upper() for p in name[:3]),
            "doctor": {
                "name": rx.doctor.user.full_name,
                "qualifications": rx.doctor.qualifications or rx.doctor.primary_degree,
                "bmdc_reg_no": rx.doctor.bmdc_reg_no,
                "professional_verification": "verified" if rx.doctor.is_verified else "not_verified",
            },
        })


class PublicSharedRxView(APIView):
    """Patient access via a secure share link. No account or subscription required."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_verify"

    def get(self, request, token):
        share = PrescriptionShare.objects.select_related("prescription").filter(token_hash=PrescriptionShare.hash_token(token)).first()
        now = timezone.now()
        if share is None or share.revoked_at or share.expires_at < now or share.prescription.status != Prescription.Status.FINALIZED:
            return Response({"error": {"code": "link_unavailable", "message": "This link has expired or was revoked. Ask your doctor for a new link.", "fields": None}}, status=status.HTTP_410_GONE)
        PrescriptionShare.objects.filter(pk=share.pk).update(access_count=F("access_count") + 1, last_accessed_at=now)
        rx = Prescription.objects.select_related("patient", "encounter__chamber", "doctor__user", "design").prefetch_related("items").get(pk=share.prescription_id)
        data = rx_payload(rx)
        for k in ("client_id", "version", "appointment", "encounter_id", "notes"):
            data.pop(k, None)
        return Response(data)


class SignatureForRxView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        doctor = get_doctor(request)
        if not doctor.signature:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return FileResponse(doctor.signature.open("rb"))
