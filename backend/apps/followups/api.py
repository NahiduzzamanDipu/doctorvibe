from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.common.permissions import DoctorWorkspace, TenantQuerysetMixin, get_doctor

from .models import FollowUp


class FollowUpSerializer(serializers.ModelSerializer):
    patient_name = serializers.CharField(source="patient.full_name", read_only=True)
    patient_code = serializers.CharField(source="patient.patient_code", read_only=True)
    patient_phone = serializers.CharField(source="patient.phone_display", read_only=True)
    rx_number = serializers.CharField(source="prescription.rx_number", read_only=True, default="")
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = FollowUp
        fields = [
            "id", "patient", "patient_name", "patient_code", "patient_phone", "prescription", "rx_number", "due_date",
            "reason", "notes", "required_tests", "reminder_channel", "status", "completed_at", "is_overdue", "created_at",
        ]
        read_only_fields = ["prescription", "completed_at"]

    def get_is_overdue(self, obj):
        return obj.status == FollowUp.Status.PENDING and obj.due_date < timezone.localdate()

    def validate_patient(self, p):
        if p.doctor_id != get_doctor(self.context["request"]).id:
            raise serializers.ValidationError("Unknown patient.")
        return p

    def validate_reminder_channel(self, v):
        if v not in {"none", "sms", "email"}:
            raise serializers.ValidationError("Invalid channel.")
        return v


class FollowUpViewSet(TenantQuerysetMixin, viewsets.ModelViewSet):
    permission_classes = [DoctorWorkspace]
    serializer_class = FollowUpSerializer
    queryset = FollowUp.objects.select_related("patient", "prescription")
    filterset_fields = ["status", "patient"]

    def get_queryset(self):
        qs = super().get_queryset()
        today = timezone.localdate()
        bucket = self.request.query_params.get("bucket")
        pending = qs.filter(status=FollowUp.Status.PENDING)
        if bucket == "today":
            return pending.filter(due_date=today)
        if bucket == "upcoming":
            return pending.filter(due_date__gt=today).order_by("due_date")
        if bucket == "overdue":
            return pending.filter(due_date__lt=today).order_by("due_date")
        if bucket == "completed":
            return qs.filter(status=FollowUp.Status.COMPLETED).order_by("-completed_at")
        return qs

    @action(detail=False, methods=["get"])
    def summary(self, request):
        qs = FollowUp.objects.filter(doctor=get_doctor(request), status=FollowUp.Status.PENDING)
        today = timezone.localdate()
        return Response({
            "today": qs.filter(due_date=today).count(),
            "overdue": qs.filter(due_date__lt=today).count(),
            "upcoming_7d": qs.filter(due_date__gt=today, due_date__lte=today + timedelta(days=7)).count(),
        })

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        f = self.get_object()
        f.status, f.completed_at = FollowUp.Status.COMPLETED, timezone.now()
        f.save(update_fields=["status", "completed_at"])
        return Response(FollowUpSerializer(f, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        f = self.get_object()
        f.status = FollowUp.Status.CANCELLED
        f.save(update_fields=["status"])
        return Response(FollowUpSerializer(f, context={"request": request}).data)
