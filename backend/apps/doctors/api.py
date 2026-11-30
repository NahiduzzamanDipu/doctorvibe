import re

from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit import service as audit
from apps.common.files import IMAGE_TYPES, validate_upload
from apps.common.permissions import IsDoctor, get_doctor

from .models import DoctorProfile, VerificationDocument, VerificationEvent, VerificationStatus

EDITABLE_WHILE = {VerificationStatus.DRAFT, VerificationStatus.INFO_REQUIRED, VerificationStatus.REJECTED}


def doctor_summary(d: DoctorProfile):
    return {
        "id": str(d.id),
        "full_name": d.user.full_name,
        "bmdc_reg_no": d.bmdc_reg_no,
        "primary_degree": d.primary_degree,
        "qualifications": d.qualifications,
        "category": d.category,
        "specialty": d.specialty,
        "designation": d.designation,
        "verification_status": d.verification_status,
        "is_verified": d.is_verified,
        "default_chamber_id": str(d.default_chamber_id) if d.default_chamber_id else None,
        "prescription_language": d.prescription_language,
        "has_signature": bool(d.signature),
        "has_photo": bool(d.photo),
    }


class ProfileSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(source="user.full_name", required=False, max_length=150)
    nid = serializers.CharField(write_only=True, required=False, allow_blank=True)
    nid_masked = serializers.CharField(read_only=True)
    confirm_accuracy = serializers.BooleanField(write_only=True, required=False)

    class Meta:
        model = DoctorProfile
        fields = [
            "id", "full_name", "bmdc_reg_no", "primary_degree", "primary_degree_institution", "primary_degree_year",
            "qualifications", "category", "specialty", "designation", "workplace", "bio", "nid", "nid_masked",
            "verification_status", "verified_at", "verification_note_to_doctor", "prescription_language",
            "default_chamber", "confirm_accuracy", "accuracy_confirmed_at",
        ]
        read_only_fields = ["id", "verification_status", "verified_at", "verification_note_to_doctor", "accuracy_confirmed_at"]

    def validate_bmdc_reg_no(self, v):
        v = v.strip().upper().replace(" ", "")
        if v and not re.fullmatch(r"[A-Z]{0,2}-?\d{2,7}", v):
            raise serializers.ValidationError("Enter the BMDC registration number as printed (e.g. A-12345).")
        return v

    def validate_nid(self, v):
        digits = re.sub(r"\D", "", v or "")
        if v and len(digits) not in (10, 13, 17):
            raise serializers.ValidationError("NID must be 10, 13 or 17 digits.")
        return digits

    def validate_primary_degree_year(self, v):
        if v and not (1950 <= v <= timezone.now().year):
            raise serializers.ValidationError("Enter a valid year.")
        return v

    def validate_default_chamber(self, chamber):
        if chamber and chamber.doctor_id != self.instance.id:
            raise serializers.ValidationError("Unknown chamber.")
        return chamber

    def validate(self, data):
        locked = {"bmdc_reg_no", "primary_degree", "nid"}
        if self.instance and self.instance.verification_status not in EDITABLE_WHILE and locked & set(data):
            changed = [f for f in locked & set(data) if f != "nid" and getattr(self.instance, f) != data[f]] + (
                ["nid"] if data.get("nid") else []
            )
            if changed:
                raise serializers.ValidationError(
                    "Identity fields cannot be changed while verification is in review or completed. Contact support."
                )
        return data

    def update(self, instance, data):
        user_data = data.pop("user", {})
        nid = data.pop("nid", None)
        if data.pop("confirm_accuracy", False):
            instance.accuracy_confirmed_at = timezone.now()
        if nid:
            instance.set_nid(nid)
        for k, v in data.items():
            setattr(instance, k, v)
        instance.save()
        if user_data.get("full_name"):
            instance.user.full_name = user_data["full_name"].strip()
            instance.user.save(update_fields=["full_name"])
        return instance


class ProfileView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        return Response(ProfileSerializer(get_doctor(request)).data)

    def patch(self, request):
        doctor = get_doctor(request)
        s = ProfileSerializer(doctor, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        fields = [f for f in request.data.keys() if f != "nid"] + (["nid(masked)"] if request.data.get("nid") else [])
        audit.log(request, "doctor.profile_updated", doctor, fields=fields)
        return Response(ProfileSerializer(doctor).data)


class ImageUploadView(APIView):
    """POST multipart 'file' to set photo/signature; DELETE to remove."""

    permission_classes = [IsDoctor]
    parser_classes = [MultiPartParser, FormParser]
    field = None

    def post(self, request):
        f = request.FILES.get("file")
        if not f:
            raise serializers.ValidationError({"file": ["Choose an image."]})
        validate_upload(f, IMAGE_TYPES, max_bytes=2 * 1024 * 1024)
        doctor = get_doctor(request)
        getattr(doctor, self.field).save(f"{doctor.id}-{self.field}", f, save=True)
        audit.log(request, f"doctor.{self.field}_updated", doctor)
        return Response({"ok": True})

    def get(self, request):
        doctor = get_doctor(request)
        image = getattr(doctor, self.field)
        if not image:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return FileResponse(image.open("rb"))

    def delete(self, request):
        doctor = get_doctor(request)
        getattr(doctor, self.field).delete(save=True)
        return Response(status=status.HTTP_204_NO_CONTENT)


class SignatureView(ImageUploadView):
    field = "signature"


class PhotoView(ImageUploadView):
    field = "photo"


class DocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = VerificationDocument
        fields = ["id", "kind", "mime", "original_name", "size", "created_at"]


class VerificationDocumentsView(APIView):
    permission_classes = [IsDoctor]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        return Response(DocumentSerializer(get_doctor(request).verification_documents.all(), many=True).data)

    def post(self, request):
        doctor = get_doctor(request)
        if doctor.verification_status not in EDITABLE_WHILE:
            raise serializers.ValidationError("Documents cannot be changed while your verification is under review.")
        kind = request.data.get("kind")
        if kind not in VerificationDocument.Kind.values:
            raise serializers.ValidationError({"kind": ["Choose a document type."]})
        f = request.FILES.get("file")
        if not f:
            raise serializers.ValidationError({"file": ["Choose a file."]})
        mime = validate_upload(f)
        doc = VerificationDocument.objects.create(
            doctor=doctor, kind=kind, file=f, mime=mime, original_name=f.name[:200], size=f.size
        )
        audit.log(request, "verification.document_uploaded", doc, kind=kind)
        return Response(DocumentSerializer(doc).data, status=status.HTTP_201_CREATED)


class VerificationDocumentDetailView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request, pk):
        doc = get_object_or_404(VerificationDocument, pk=pk, doctor=get_doctor(request))
        return FileResponse(doc.file.open("rb"), content_type=doc.mime, filename=doc.original_name)

    def delete(self, request, pk):
        doctor = get_doctor(request)
        doc = get_object_or_404(VerificationDocument, pk=pk, doctor=doctor)
        if doctor.verification_status not in EDITABLE_WHILE:
            raise serializers.ValidationError("Documents cannot be changed while your verification is under review.")
        doc.file.delete(save=False)
        doc.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


REQUIRED_DOCS = {VerificationDocument.Kind.BMDC_CERTIFICATE}


class VerificationView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        doctor = get_doctor(request)
        events = doctor.verification_events.all()[:20]
        return Response({
            "status": doctor.verification_status,
            "submitted_at": doctor.verification_submitted_at,
            "verified_at": doctor.verified_at,
            "note": doctor.verification_note_to_doctor,
            "profile_complete": doctor.profile_complete(),
            "missing_documents": sorted(REQUIRED_DOCS - set(doctor.verification_documents.values_list("kind", flat=True))),
            "history": [
                {"at": e.created_at, "status": e.to_status, "message": e.message_to_doctor} for e in events
            ],
        })


class VerificationSubmitView(APIView):
    permission_classes = [IsDoctor]

    def post(self, request):
        doctor = get_doctor(request)
        if doctor.verification_status not in EDITABLE_WHILE:
            raise serializers.ValidationError("Verification has already been submitted.")
        problems = []
        if not doctor.profile_complete():
            problems.append("Complete BMDC number, degree, category and NID.")
        missing = REQUIRED_DOCS - set(doctor.verification_documents.values_list("kind", flat=True))
        if missing:
            problems.append("Upload your BMDC registration certificate.")
        if not doctor.accuracy_confirmed_at:
            problems.append("Confirm that your professional information is accurate.")
        if problems:
            raise serializers.ValidationError(problems)
        prev = doctor.verification_status
        doctor.verification_status = VerificationStatus.SUBMITTED
        doctor.verification_submitted_at = timezone.now()
        doctor.save(update_fields=["verification_status", "verification_submitted_at"])
        VerificationEvent.objects.create(doctor=doctor, actor=request.user, from_status=prev, to_status=doctor.verification_status)
        audit.log(request, "verification.submitted", doctor)
        return Response({"status": doctor.verification_status})
