from datetime import date

from django.db import transaction
from django.db.models import F, Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.audit import service as audit
from apps.common.files import validate_upload
from apps.common.permissions import DoctorWorkspace, TenantQuerysetMixin, get_doctor
from apps.common.phone import InvalidPhone, display_phone, normalize_bd_phone, phone_search_fragment
from apps.doctors.models import DoctorProfile

from .models import Allergy, Patient, PatientDocument


class AllergySerializer(serializers.ModelSerializer):
    class Meta:
        model = Allergy
        fields = ["id", "substance", "reaction", "severity"]


def _phone(v, required=False):
    if not v:
        if required:
            raise serializers.ValidationError("Phone number is required.")
        return ""
    try:
        return normalize_bd_phone(v)
    except InvalidPhone as e:
        raise serializers.ValidationError(str(e))


class PatientSerializer(serializers.ModelSerializer):
    allergies = AllergySerializer(many=True, read_only=True)
    phone_display = serializers.CharField(read_only=True)
    age_display = serializers.CharField(read_only=True)
    last_visit_at = serializers.SerializerMethodField()
    visit_count = serializers.SerializerMethodField()

    class Meta:
        model = Patient
        fields = [
            "id", "patient_code", "full_name", "phone", "phone_display", "alt_phone", "date_of_birth", "age_years",
            "age_months", "age_display", "gender", "address", "emergency_contact_name", "emergency_contact_phone",
            "blood_group", "past_history", "notes", "sms_consent", "allergies", "last_visit_at", "visit_count",
            "created_at", "updated_at",
        ]
        read_only_fields = ["patient_code"]

    def get_last_visit_at(self, obj):
        e = obj.encounters.order_by("-visit_at").first()
        return e.visit_at if e else None

    def get_visit_count(self, obj):
        return obj.encounters.count()

    def validate_full_name(self, v):
        v = " ".join(v.split())
        if len(v) < 2:
            raise serializers.ValidationError("Enter the patient's name.")
        return v

    def validate_phone(self, v):
        return _phone(v)

    def validate_alt_phone(self, v):
        return _phone(v)

    def validate_emergency_contact_phone(self, v):
        return _phone(v)

    def validate_blood_group(self, v):
        if v and v not in {"A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"}:
            raise serializers.ValidationError("Invalid blood group.")
        return v

    def validate(self, d):
        dob = d.get("date_of_birth")
        if dob and dob > date.today():
            raise serializers.ValidationError({"date_of_birth": ["Date of birth cannot be in the future."]})
        if d.get("age_years") is not None and d["age_years"] > 130:
            raise serializers.ValidationError({"age_years": ["Enter a valid age."]})
        if d.get("age_months") is not None and d["age_months"] > 11:
            raise serializers.ValidationError({"age_months": ["Months must be 0–11."]})
        if "age_years" in d or "age_months" in d:
            d["age_recorded_on"] = date.today()
        return d


def next_patient_code(doctor: DoctorProfile) -> str:
    with transaction.atomic():
        DoctorProfile.objects.filter(pk=doctor.pk).update(patient_sequence=F("patient_sequence") + 1)
        seq = DoctorProfile.objects.values_list("patient_sequence", flat=True).get(pk=doctor.pk)
    return f"P-{seq:05d}"


def search_patients(qs, q):
    q = (q or "").strip()
    if not q:
        return qs
    digits = phone_search_fragment(q)
    cond = Q(full_name__icontains=q) | Q(patient_code__iexact=q) | Q(patient_code__iexact=f"P-{q.zfill(5)}" if q.isdigit() else q)
    looks_like_phone = q.replace("+", "").replace("-", "").replace(" ", "").isdigit()
    if looks_like_phone and len(digits) >= 3:
        cond |= Q(phone__contains=digits) | Q(alt_phone__contains=digits)
    if q.upper().startswith("RX-"):
        cond |= Q(prescriptions__rx_number__iexact=q)
    return qs.filter(cond).distinct()


class PatientViewSet(TenantQuerysetMixin, viewsets.ModelViewSet):
    permission_classes = [DoctorWorkspace]
    serializer_class = PatientSerializer
    queryset = Patient.objects.alive().prefetch_related("allergies")
    filterset_fields = ["gender"]
    ordering_fields = ["full_name", "created_at", "updated_at"]

    def get_queryset(self):
        return search_patients(super().get_queryset(), self.request.query_params.get("q"))

    def perform_create(self, serializer):
        doctor = get_doctor(self.request)
        patient = serializer.save(doctor=doctor, patient_code=next_patient_code(doctor))
        audit.log(self.request, "patient.created", patient)

    def perform_update(self, serializer):
        patient = serializer.save()
        audit.log(self.request, "patient.updated", patient, fields=list(serializer.validated_data.keys()))

    def perform_destroy(self, instance):
        instance.deleted_at = timezone.now()  # soft delete — medical records are retained
        instance.save(update_fields=["deleted_at"])
        audit.log(self.request, "patient.archived", instance)

    @action(detail=False, methods=["get"])
    def lookup(self, request):
        """Returning-patient detection by phone: exact normalised match within this doctor only."""
        raw = request.query_params.get("phone", "")
        try:
            phone = normalize_bd_phone(raw)
        except InvalidPhone:
            return Response({"phone": None, "matches": []})
        qs = self.get_queryset().filter(Q(phone=phone) | Q(alt_phone=phone))
        return Response({"phone": phone, "phone_display": display_phone(phone), "matches": PatientSerializer(qs[:10], many=True).data})

    @action(detail=True, methods=["get"])
    def timeline(self, request, pk=None):
        patient = self.get_object()
        from apps.prescriptions.api import timeline_for

        return Response(timeline_for(patient))

    @action(detail=True, methods=["post", "delete"], url_path=r"allergies(?:/(?P<allergy_id>[^/.]+))?")
    def allergies(self, request, pk=None, allergy_id=None):
        patient = self.get_object()
        if request.method == "DELETE":
            get_object_or_404(Allergy, pk=allergy_id, patient=patient).delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        s = AllergySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        s.save(patient=patient)
        return Response(s.data, status=status.HTTP_201_CREATED)


class DocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = PatientDocument
        fields = ["id", "patient", "encounter", "category", "title", "mime", "original_name", "size", "notes", "created_at"]
        read_only_fields = ["mime", "original_name", "size"]


class PatientDocumentViewSet(TenantQuerysetMixin, viewsets.ModelViewSet):
    permission_classes = [DoctorWorkspace]
    serializer_class = DocumentSerializer
    queryset = PatientDocument.objects.all()
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filterset_fields = ["patient", "category", "encounter"]
    http_method_names = ["get", "post", "patch", "delete"]

    def perform_create(self, serializer):
        doctor = get_doctor(self.request)
        patient = serializer.validated_data["patient"]
        enc = serializer.validated_data.get("encounter")
        if patient.doctor_id != doctor.id or (enc and enc.doctor_id != doctor.id):
            raise serializers.ValidationError({"patient": ["Unknown patient."]})
        f = self.request.FILES.get("file")
        if not f:
            raise serializers.ValidationError({"file": ["Choose a file."]})
        mime = validate_upload(f)
        doc = serializer.save(doctor=doctor, file=f, mime=mime, original_name=f.name[:200], size=f.size)
        audit.log(self.request, "patient.document_uploaded", doc)

    def perform_destroy(self, instance):
        instance.file.delete(save=False)
        instance.delete()

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        doc = self.get_object()
        audit.log(request, "patient.document_viewed", doc)
        return FileResponse(doc.file.open("rb"), content_type=doc.mime, filename=doc.original_name)
