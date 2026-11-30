from django.db import IntegrityError, transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.audit import service as audit
from apps.common.permissions import DoctorWorkspace, TenantQuerysetMixin, get_doctor
from apps.patients.models import Patient

from .models import Appointment, Chamber, ChamberClosure, ChamberSchedule


class ScheduleSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChamberSchedule
        fields = ["id", "weekday", "start_time", "end_time", "break_start", "break_end"]

    def validate(self, d):
        if not 0 <= d["weekday"] <= 6:
            raise serializers.ValidationError("Invalid weekday.")
        if d["end_time"] <= d["start_time"]:
            raise serializers.ValidationError("End time must be after start time.")
        if bool(d.get("break_start")) != bool(d.get("break_end")):
            raise serializers.ValidationError("Set both break start and end, or neither.")
        return d


class ClosureSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChamberClosure
        fields = ["id", "date", "reason"]


class ChamberSerializer(serializers.ModelSerializer):
    schedules = ScheduleSerializer(many=True, required=False)
    closures = ClosureSerializer(many=True, read_only=True)
    is_default = serializers.SerializerMethodField()

    class Meta:
        model = Chamber
        fields = [
            "id", "name", "kind", "address", "phone", "consultation_fee", "follow_up_fee", "slot_minutes", "daily_limit",
            "accepts_walk_in", "notes", "is_active", "schedules", "closures", "is_default", "created_at",
        ]

    def get_is_default(self, obj):
        return obj.doctor.default_chamber_id == obj.id

    def _save_schedules(self, chamber, schedules):
        if schedules is None:
            return
        chamber.schedules.all().delete()
        ChamberSchedule.objects.bulk_create([ChamberSchedule(chamber=chamber, **s) for s in schedules])

    def create(self, data):
        schedules = data.pop("schedules", [])
        chamber = Chamber.objects.create(**data)
        self._save_schedules(chamber, schedules)
        doctor = chamber.doctor
        if doctor.default_chamber_id is None:
            doctor.default_chamber = chamber
            doctor.save(update_fields=["default_chamber"])
        return chamber

    def update(self, instance, data):
        schedules = data.pop("schedules", None)
        for k, v in data.items():
            setattr(instance, k, v)
        instance.save()
        self._save_schedules(instance, schedules)
        return instance


class ChamberViewSet(TenantQuerysetMixin, viewsets.ModelViewSet):
    permission_classes = [DoctorWorkspace]
    serializer_class = ChamberSerializer
    queryset = Chamber.objects.prefetch_related("schedules", "closures").select_related("doctor")
    pagination_class = None
    # Chamber setup is practice configuration (part of onboarding), not a clinical action.
    allow_write_when_locked = True

    def perform_create(self, serializer):
        doctor = get_doctor(self.request)
        limit = (doctor.subscriptions.order_by("-ends_at").first().plan.limits or {}).get("chambers") if doctor.subscriptions.exists() else None
        if limit is not None and doctor.chambers.filter(is_active=True).count() >= int(limit):
            raise serializers.ValidationError(f"Your plan allows up to {limit} chambers.")
        chamber = serializer.save(doctor=doctor)
        audit.log(self.request, "chamber.created", chamber)

    def perform_destroy(self, instance):
        if instance.appointments.exists():
            instance.is_active = False
            instance.save(update_fields=["is_active"])
        else:
            instance.delete()

    @action(detail=True, methods=["post"])
    def make_default(self, request, pk=None):
        chamber = self.get_object()
        doctor = get_doctor(request)
        doctor.default_chamber = chamber
        doctor.save(update_fields=["default_chamber"])
        return Response({"ok": True})

    @action(detail=True, methods=["post"])
    def closures(self, request, pk=None):
        chamber = self.get_object()
        s = ClosureSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ChamberClosure.objects.update_or_create(chamber=chamber, date=s.validated_data["date"], defaults={"reason": s.validated_data.get("reason", "")})
        return Response(ChamberSerializer(chamber).data)


class AppointmentSerializer(serializers.ModelSerializer):
    patient_name = serializers.CharField(source="patient.full_name", read_only=True)
    patient_code = serializers.CharField(source="patient.patient_code", read_only=True)
    patient_phone = serializers.CharField(source="patient.phone_display", read_only=True)
    patient_age = serializers.CharField(source="patient.age_display", read_only=True)
    chamber_name = serializers.CharField(source="chamber.name", read_only=True)

    class Meta:
        model = Appointment
        fields = [
            "id", "chamber", "chamber_name", "patient", "patient_name", "patient_code", "patient_phone", "patient_age",
            "date", "time", "serial_no", "kind", "status", "fee", "payment_status", "reason", "notes",
            "status_changed_at", "created_at",
        ]
        read_only_fields = ["serial_no", "status_changed_at"]

    def validate(self, d):
        doctor = self.context["doctor"]
        chamber = d.get("chamber") or getattr(self.instance, "chamber", None)
        patient = d.get("patient") or getattr(self.instance, "patient", None)
        if chamber and chamber.doctor_id != doctor.id:
            raise serializers.ValidationError({"chamber": ["Unknown chamber."]})
        if patient and patient.doctor_id != doctor.id:
            raise serializers.ValidationError({"patient": ["Unknown patient."]})
        date = d.get("date") or getattr(self.instance, "date", None)
        if chamber and date and ChamberClosure.objects.filter(chamber=chamber, date=date).exists() and not self.instance:
            raise serializers.ValidationError({"date": ["The chamber is closed on this date."]})
        return d


TERMINAL = {Appointment.Status.COMPLETED, Appointment.Status.CANCELLED, Appointment.Status.NO_SHOW}
ALLOWED_TRANSITIONS = {
    Appointment.Status.BOOKED: {"confirmed", "waiting", "cancelled", "no_show"},
    Appointment.Status.CONFIRMED: {"waiting", "cancelled", "no_show"},
    Appointment.Status.WAITING: {"in_consultation", "cancelled", "no_show"},
    Appointment.Status.IN_CONSULTATION: {"completed", "waiting"},
}


class AppointmentViewSet(TenantQuerysetMixin, viewsets.ModelViewSet):
    permission_classes = [DoctorWorkspace]
    serializer_class = AppointmentSerializer
    queryset = Appointment.objects.select_related("patient", "chamber")
    filterset_fields = ["chamber", "status", "date", "patient", "kind"]
    ordering_fields = ["date", "serial_no", "time"]

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "doctor": get_doctor(self.request)}

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("from"):
            qs = qs.filter(date__gte=p["from"])
        if p.get("to"):
            qs = qs.filter(date__lte=p["to"])
        return qs.order_by("date", "serial_no")

    def perform_create(self, serializer):
        doctor = get_doctor(self.request)
        chamber, date = serializer.validated_data["chamber"], serializer.validated_data["date"]
        if chamber.daily_limit and Appointment.objects.filter(chamber=chamber, date=date).exclude(status="cancelled").count() >= chamber.daily_limit:
            raise serializers.ValidationError({"date": [f"Daily limit of {chamber.daily_limit} patients reached."]})
        status = Appointment.Status.WAITING if serializer.validated_data.get("kind") == Appointment.Kind.WALK_IN else Appointment.Status.BOOKED
        for _ in range(3):  # retry on serial race
            try:
                with transaction.atomic():
                    last = Appointment.objects.select_for_update().filter(chamber=chamber, date=date).aggregate(m=Max("serial_no"))["m"] or 0
                    serializer.save(
                        doctor=doctor, serial_no=last + 1, created_by=self.request.user, status=status,
                        fee=serializer.validated_data.get("fee", chamber.consultation_fee),
                    )
                    return
            except IntegrityError:
                continue
        raise serializers.ValidationError("Could not assign a serial number. Please retry.")

    def perform_update(self, serializer):
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        appt = self.get_object()
        appt.status = Appointment.Status.CANCELLED
        appt.status_changed_at = timezone.now()
        appt.save(update_fields=["status", "status_changed_at"])
        return Response(AppointmentSerializer(appt).data)

    @action(detail=True, methods=["post"])
    def transition(self, request, pk=None):
        appt = self.get_object()
        target = request.data.get("status")
        if target not in ALLOWED_TRANSITIONS.get(appt.status, set()):
            raise serializers.ValidationError({"status": [f"Cannot move from {appt.get_status_display()} to {target}."]})
        appt.status = target
        appt.status_changed_at = timezone.now()
        appt.save(update_fields=["status", "status_changed_at"])
        return Response(AppointmentSerializer(appt).data)

    @action(detail=False, methods=["get"])
    def queue(self, request):
        """Today's serial queue for one chamber with a simple waiting-time estimate."""
        doctor = get_doctor(request)
        chamber_id = request.query_params.get("chamber") or doctor.default_chamber_id
        chamber = Chamber.objects.filter(pk=chamber_id, doctor=doctor).first() if chamber_id else None
        if chamber is None:
            return Response({"chamber": None, "items": [], "now_serving": None})
        today = timezone.localdate()
        items = list(Appointment.objects.filter(chamber=chamber, date=today).select_related("patient").order_by("serial_no"))
        waiting_ahead = 0
        out = []
        for a in items:
            data = AppointmentSerializer(a).data
            if a.status in (Appointment.Status.WAITING, Appointment.Status.CONFIRMED, Appointment.Status.BOOKED):
                data["estimated_wait_minutes"] = waiting_ahead * chamber.slot_minutes
                waiting_ahead += 1
            out.append(data)
        serving = next((a for a in items if a.status == Appointment.Status.IN_CONSULTATION), None)
        return Response({
            "chamber": {"id": str(chamber.id), "name": chamber.name},
            "items": out,
            "now_serving": serving.serial_no if serving else None,
        })


def validate_patient_owner(doctor, patient_id):
    return Patient.objects.alive().filter(pk=patient_id, doctor=doctor).first()
