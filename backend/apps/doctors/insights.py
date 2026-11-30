"""Doctor dashboard, reports and data export. Aggregates only; no fake numbers."""
import csv
import io
import json
import zipfile
from datetime import timedelta

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit import service as audit
from apps.chambers.models import Appointment
from apps.common.permissions import IsDoctor, get_doctor
from apps.followups.models import FollowUp
from apps.patients.models import Patient
from apps.prescriptions.models import Encounter, Prescription


def _range(request, default_days=30):
    today = timezone.localdate()
    try:
        start = timezone.datetime.fromisoformat(request.query_params["from"]).date() if request.query_params.get("from") else today - timedelta(days=default_days - 1)
        end = timezone.datetime.fromisoformat(request.query_params["to"]).date() if request.query_params.get("to") else today
    except ValueError:
        start, end = today - timedelta(days=default_days - 1), today
    if (end - start).days > 366:
        start = end - timedelta(days=366)
    return start, end


class DashboardView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        doctor = get_doctor(request)
        today = timezone.localdate()
        enc_today = Encounter.objects.filter(doctor=doctor, visit_at__date=today)
        rx_today = Prescription.objects.filter(doctor=doctor, finalized_at__date=today)
        appts_today = Appointment.objects.filter(doctor=doctor, date=today)
        fu = FollowUp.objects.filter(doctor=doctor, status=FollowUp.Status.PENDING)
        start = today - timedelta(days=13)
        trend = {
            r["d"]: r["n"]
            for r in Encounter.objects.filter(doctor=doctor, visit_at__date__gte=start)
            .annotate(d=TruncDate("visit_at")).values("d").annotate(n=Count("id"))
        }
        recent_rx = Prescription.objects.filter(doctor=doctor).select_related("patient").order_by("-updated_at")[:6]
        recent_patients = Patient.objects.alive().filter(doctor=doctor).order_by("-updated_at")[:6]
        chamber = doctor.default_chamber
        schedule = []
        if chamber:
            schedule = [
                {"start": s.start_time, "end": s.end_time} for s in chamber.schedules.filter(weekday=today.weekday())
            ]
        return Response({
            "today": {
                "patients": enc_today.values("patient").distinct().count(),
                "prescriptions": rx_today.count(),
                "appointments_pending": appts_today.filter(status__in=["booked", "confirmed", "waiting"]).count(),
                "appointments_total": appts_today.exclude(status="cancelled").count(),
                "followups_due": fu.filter(due_date=today).count(),
                "followups_overdue": fu.filter(due_date__lt=today).count(),
            },
            "drafts": Prescription.objects.filter(doctor=doctor, status="draft").count(),
            "current_chamber": {"id": str(chamber.id), "name": chamber.name, "today_schedule": schedule} if chamber else None,
            "trend": [
                {"date": (start + timedelta(days=i)).isoformat(), "visits": trend.get(start + timedelta(days=i), 0)}
                for i in range(14)
            ],
            "recent_prescriptions": [
                {"id": str(r.id), "rx_number": r.rx_number, "status": r.status, "patient": r.patient.full_name,
                 "updated_at": r.updated_at, "diagnosis": r.diagnosis[:2]}
                for r in recent_rx
            ],
            "recent_patients": [
                {"id": str(p.id), "name": p.full_name, "code": p.patient_code, "phone": p.phone_display, "age": p.age_display}
                for p in recent_patients
            ],
            "totals": {
                "patients": Patient.objects.alive().filter(doctor=doctor).count(),
                "prescriptions": Prescription.objects.filter(doctor=doctor, status="finalized").count(),
            },
        })


class ReportsView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        doctor = get_doctor(request)
        start, end = _range(request)
        chamber = request.query_params.get("chamber")
        enc = Encounter.objects.filter(doctor=doctor, visit_at__date__gte=start, visit_at__date__lte=end)
        appts = Appointment.objects.filter(doctor=doctor, date__gte=start, date__lte=end)
        rx = Prescription.objects.filter(doctor=doctor, finalized_at__date__gte=start, finalized_at__date__lte=end)
        if chamber:
            enc, appts = enc.filter(chamber_id=chamber), appts.filter(chamber_id=chamber)
            rx = rx.filter(encounter__chamber_id=chamber)
        daily = {r["d"]: r["n"] for r in enc.annotate(d=TruncDate("visit_at")).values("d").annotate(n=Count("id"))}
        days = (end - start).days + 1
        new_patients = Patient.objects.filter(doctor=doctor, created_at__date__gte=start, created_at__date__lte=end).count()
        unique_patients = enc.values("patient").distinct().count()
        fu = FollowUp.objects.filter(doctor=doctor, due_date__gte=start, due_date__lte=end)
        fu_total = fu.exclude(status="cancelled").count()
        fu_done = fu.filter(status="completed").count()
        appt_total = appts.exclude(status="cancelled").count()
        attended = appts.filter(status="completed").count()
        fees = appts.filter(payment_status="paid").aggregate(s=Sum("fee"))["s"]
        data = {
            "range": {"from": start, "to": end},
            "visits": enc.count(),
            "unique_patients": unique_patients,
            "new_patients": new_patients,
            "returning_patients": max(unique_patients - enc.filter(patient__created_at__date__gte=start).values("patient").distinct().count(), 0),
            "prescriptions": rx.count(),
            "appointments": {"total": appt_total, "attended": attended, "no_show": appts.filter(status="no_show").count(),
                             "attendance_rate": round(attended / appt_total * 100) if appt_total else None},
            "followups": {"total": fu_total, "completed": fu_done, "completion_rate": round(fu_done / fu_total * 100) if fu_total else None},
            "fees_collected": str(fees) if fees is not None else None,
            "daily": [{"date": (start + timedelta(days=i)).isoformat(), "visits": daily.get(start + timedelta(days=i), 0)} for i in range(days)],
            "by_chamber": [
                {"chamber": r["chamber__name"] or "Unassigned", "visits": r["n"]}
                for r in enc.values("chamber__name").annotate(n=Count("id")).order_by("-n")
            ],
            "top_diagnoses": _top_diagnoses(rx),
        }
        if request.query_params.get("format") == "csv":
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["date", "visits"])
            for row in data["daily"]:
                w.writerow([row["date"], row["visits"]])
            resp = HttpResponse(buf.getvalue(), content_type="text/csv")
            resp["Content-Disposition"] = f'attachment; filename="visits-{start}-{end}.csv"'
            return resp
        return Response(data)


def _top_diagnoses(rx_qs):
    counts = {}
    for diag in rx_qs.values_list("diagnosis", flat=True)[:2000]:
        for d in diag or []:
            k = d.strip().lower()
            if k:
                counts[k] = counts.get(k, 0) + 1
    return [{"diagnosis": k, "count": v} for k, v in sorted(counts.items(), key=lambda x: -x[1])[:10]]


class DataExportView(APIView):
    """Doctor's own data as a ZIP of CSV + JSON. Always available, including after expiry."""

    permission_classes = [IsDoctor]

    def get(self, request):
        doctor = get_doctor(request)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            pts = io.StringIO()
            w = csv.writer(pts)
            w.writerow(["patient_code", "name", "phone", "gender", "age", "blood_group", "address", "created_at"])
            for p in Patient.objects.filter(doctor=doctor):
                w.writerow([p.patient_code, p.full_name, p.phone, p.gender, p.age_display, p.blood_group, p.address, p.created_at.isoformat()])
            z.writestr("patients.csv", pts.getvalue())
            rxs = []
            from apps.prescriptions.api import rx_payload

            for rx in Prescription.objects.filter(doctor=doctor).select_related("patient", "encounter__chamber", "doctor__user").prefetch_related("items"):
                rxs.append(rx_payload(rx, include_design=False))
            z.writestr("prescriptions.json", json.dumps(rxs, default=str, ensure_ascii=False, indent=1))
            z.writestr("README.txt", "DoctorVibe data export. patients.csv lists patients; prescriptions.json contains every prescription with visit details.\n")
        audit.log(request, "doctor.data_exported", doctor)
        resp = HttpResponse(buf.getvalue(), content_type="application/zip")
        resp["Content-Disposition"] = f'attachment; filename="doctorvibe-export-{timezone.localdate()}.zip"'
        return resp


class NotificationsView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        qs = request.user.notifications.all()[:30]
        return Response({
            "unread": request.user.notifications.filter(read_at__isnull=True).count(),
            "items": [{"id": str(n.id), "kind": n.kind, "title": n.title, "body": n.body, "read": bool(n.read_at), "created_at": n.created_at} for n in qs],
        })

    def post(self, request):
        request.user.notifications.filter(read_at__isnull=True).update(read_at=timezone.now())
        return Response({"ok": True})
