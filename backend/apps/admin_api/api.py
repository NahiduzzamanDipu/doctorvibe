"""Super Admin API. Platform admins never get patient records through these endpoints."""
import csv
import io
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.audit import service as audit
from apps.audit.models import AuditLog
from apps.billing.api import PaymentSerializer
from apps.billing.models import Payment, Plan, Refund, Subscription
from apps.billing.services import approve_payment, grant_subscription, reject_payment, subscription_state
from apps.common.exceptions import ConflictError
from apps.common.permissions import IsPlatformAdmin
from apps.doctors.models import DoctorProfile, VerificationDocument, VerificationEvent, VerificationStatus
from apps.medicines import tasks as medicine_tasks
from apps.medicines.api import medicine_payload
from apps.medicines.importer import CANONICAL_COLUMNS, rollback_job, sample_csv
from apps.medicines.models import DosageForm, Generic, ImportJob, ImportRow, Manufacturer, Medicine, MedicineGroup
from apps.platform.models import DEFAULT_SETTINGS, ContentPage, PlatformSetting, all_settings
from apps.platform.providers import notify


class AdminView(APIView):
    permission_classes = [IsPlatformAdmin]


# ---------------------------------------------------------------- dashboard


class DashboardView(AdminView):
    def get(self, request):
        now = timezone.now()
        month_start = timezone.localtime(now).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        year_start = month_start.replace(month=1)
        doctors = DoctorProfile.objects.all()
        approved = Payment.objects.filter(status=Payment.Status.APPROVED)
        active_subs = Subscription.objects.filter(status="active", starts_at__lte=now, ends_at__gte=now).values("doctor").distinct().count()
        by_status = dict(doctors.values_list("verification_status").annotate(n=Count("id")))
        monthly = [
            {"month": r["m"].strftime("%Y-%m"), "revenue": str(r["s"])}
            for r in approved.filter(reviewed_at__gte=now - timedelta(days=365)).annotate(m=TruncMonth("reviewed_at")).values("m").annotate(s=Sum("amount")).order_by("m")
        ]
        return Response({
            "doctors": {
                "total": doctors.count(),
                "verified": by_status.get("verified", 0),
                "pending": sum(by_status.get(s, 0) for s in ("submitted", "pending_review", "in_progress")),
                "info_required": by_status.get("info_required", 0),
                "rejected": by_status.get("rejected", 0),
                "suspended": doctors.filter(Q(is_suspended=True) | Q(verification_status="suspended")).count(),
                "new_30d": doctors.filter(created_at__gte=now - timedelta(days=30)).count(),
            },
            "subscriptions": {
                "active": active_subs,
                "expired": DoctorProfile.objects.filter(subscriptions__isnull=False).distinct().count() - active_subs,
                "renewals_30d": approved.filter(reviewed_at__gte=now - timedelta(days=30), doctor__subscriptions__ends_at__lt=now).distinct().count(),
            },
            "revenue": {
                "month": str(approved.filter(reviewed_at__gte=month_start).aggregate(s=Sum("amount"))["s"] or 0),
                "year": str(approved.filter(reviewed_at__gte=year_start).aggregate(s=Sum("amount"))["s"] or 0),
                "total": str(approved.aggregate(s=Sum("amount"))["s"] or 0),
                "monthly": monthly,
            },
            "queues": {
                "pending_payments": Payment.objects.filter(status="pending").count(),
                "pending_verifications": doctors.filter(verification_status__in=["submitted", "pending_review", "in_progress"]).count(),
            },
            "catalogue": {
                "medicines": Medicine.objects.filter(owner__isnull=True).exclude(status="archived").count(),
                "groups": MedicineGroup.objects.count(),
            },
            "plans_active": Plan.objects.filter(is_active=True).count(),
            "recent_activity": [
                {"at": a.created_at, "actor": a.actor_label, "action": a.action} for a in AuditLog.objects.all()[:10]
            ],
        })


# ---------------------------------------------------------------- doctors & verification


def doctor_row(d: DoctorProfile):
    return {
        "id": str(d.id), "user_id": str(d.user_id), "full_name": d.user.full_name, "phone": d.user.phone, "email": d.user.email or "",
        "bmdc_reg_no": d.bmdc_reg_no, "primary_degree": d.primary_degree, "category": d.category, "specialty": d.specialty,
        "verification_status": d.verification_status, "submitted_at": d.verification_submitted_at, "is_suspended": d.is_suspended,
        "is_active": d.user.is_active, "created_at": d.created_at, "subscription": subscription_state(d)["status"],
    }


class DoctorListView(AdminView):
    admin_levels = ["verifier", "support", "finance"]

    def get(self, request):
        qs = DoctorProfile.objects.select_related("user").order_by("-created_at")
        p = request.query_params
        if p.get("status"):
            qs = qs.filter(verification_status__in=p["status"].split(","))
        if p.get("q"):
            q = p["q"].strip()
            qs = qs.filter(Q(user__full_name__icontains=q) | Q(user__phone__contains=q.lstrip("0")) | Q(bmdc_reg_no__icontains=q) | Q(user__email__icontains=q))
        if p.get("queue") == "verification":
            qs = qs.filter(verification_status__in=["submitted", "pending_review", "in_progress"]).order_by("verification_submitted_at")
        page = int(p.get("page", 1) or 1)
        total = qs.count()
        items = qs[(page - 1) * 25 : page * 25]
        return Response({"count": total, "page": page, "results": [doctor_row(d) for d in items]})


class DoctorDetailView(AdminView):
    admin_levels = ["verifier", "support", "finance"]

    def get(self, request, pk):
        d = get_object_or_404(DoctorProfile.objects.select_related("user"), pk=pk)
        dup_bmdc = DoctorProfile.objects.filter(bmdc_reg_no__iexact=d.bmdc_reg_no).exclude(pk=d.pk) if d.bmdc_reg_no else DoctorProfile.objects.none()
        dup_nid = DoctorProfile.objects.filter(nid_hash=d.nid_hash).exclude(pk=d.pk) if d.nid_hash else DoctorProfile.objects.none()
        return Response({
            **doctor_row(d),
            "qualifications": d.qualifications, "designation": d.designation, "workplace": d.workplace,
            "primary_degree_institution": d.primary_degree_institution, "primary_degree_year": d.primary_degree_year,
            "nid_masked": d.nid_masked, "accuracy_confirmed_at": d.accuracy_confirmed_at,
            "terms_accepted_at": d.terms_accepted_at, "terms_version": d.terms_version,
            "last_login": d.user.last_login, "phone_verified": bool(d.user.phone_verified_at),
            "verification_note_to_doctor": d.verification_note_to_doctor,
            "bmdc_lookup_url": "https://verify.bmdc.org.bd/",
            "documents": [{"id": str(x.id), "kind": x.kind, "mime": x.mime, "original_name": x.original_name, "size": x.size, "created_at": x.created_at} for x in d.verification_documents.all()],
            "events": [
                {"at": e.created_at, "actor": str(e.actor) if e.actor else "system", "from": e.from_status, "to": e.to_status,
                 "message": e.message_to_doctor, "internal_note": e.internal_note}
                for e in d.verification_events.select_related("actor")[:50]
            ],
            "duplicates": {
                "bmdc": [{"id": str(x.id), "name": x.user.full_name, "status": x.verification_status} for x in dup_bmdc.select_related("user")],
                "nid": [{"id": str(x.id), "name": x.user.full_name, "status": x.verification_status} for x in dup_nid.select_related("user")],
            },
            "subscription": subscription_state(d),
            "subscriptions": [{"id": str(s.id), "plan": s.plan.name, "status": s.status, "starts_at": s.starts_at, "ends_at": s.ends_at, "note": s.note} for s in d.subscriptions.select_related("plan")[:20]],
            "payments": PaymentSerializer(d.payments.select_related("plan")[:20], many=True).data,
            "usage": {"patients": d.patients.count(), "prescriptions": d.prescriptions.filter(status="finalized").count()},
        })


TRANSITIONS = {
    "start_review": ({"submitted", "pending_review"}, VerificationStatus.IN_PROGRESS),
    "approve": ({"submitted", "pending_review", "in_progress"}, VerificationStatus.VERIFIED),
    "reject": ({"submitted", "pending_review", "in_progress", "info_required"}, VerificationStatus.REJECTED),
    "request_info": ({"submitted", "pending_review", "in_progress"}, VerificationStatus.INFO_REQUIRED),
    "suspend": (None, VerificationStatus.SUSPENDED),
    "revoke": ({"verified"}, VerificationStatus.REJECTED),
    "reinstate": ({"suspended"}, VerificationStatus.VERIFIED),
}


class DoctorVerificationActionView(AdminView):
    admin_levels = ["verifier"]

    @transaction.atomic
    def post(self, request, pk):
        d = DoctorProfile.objects.select_for_update().select_related("user").get(pk=get_object_or_404(DoctorProfile, pk=pk).pk)
        act = request.data.get("action")
        message = (request.data.get("message") or "").strip()
        note = (request.data.get("internal_note") or "").strip()
        if act == "note":
            if not note:
                raise serializers.ValidationError({"internal_note": ["Write a note."]})
            VerificationEvent.objects.create(doctor=d, actor=request.user, internal_note=note)
            audit.log(request, "admin.doctor_note", d)
            return Response({"ok": True})
        if act not in TRANSITIONS:
            raise serializers.ValidationError({"action": ["Unknown action."]})
        allowed, target = TRANSITIONS[act]
        if allowed is not None and d.verification_status not in allowed:
            raise ConflictError(f"Cannot {act.replace('_', ' ')} a doctor whose status is {d.get_verification_status_display()}.")
        if act in ("reject", "request_info", "suspend", "revoke") and len(message) < 5:
            raise serializers.ValidationError({"message": ["Explain the reason to the doctor (min 5 characters)."]})
        if act == "approve" and not d.profile_complete():
            raise ConflictError("Profile is incomplete; request additional information instead.")
        prev = d.verification_status
        d.verification_status = target
        d.verification_note_to_doctor = message
        if target == VerificationStatus.VERIFIED:
            d.verified_at, d.verified_by = timezone.now(), request.user
        if act == "suspend":
            d.is_suspended = True
        if act == "reinstate":
            d.is_suspended = False
        d.save()
        VerificationEvent.objects.create(doctor=d, actor=request.user, from_status=prev, to_status=target, message_to_doctor=message, internal_note=note)
        audit.log(request, f"admin.verification_{act}", d, from_status=prev, to_status=target)
        titles = {
            "approve": "Your professional verification is approved",
            "reject": "Your verification was not approved",
            "request_info": "More information is needed for your verification",
            "suspend": "Your account has been suspended",
            "revoke": "Your verification was revoked",
            "reinstate": "Your account has been reinstated",
        }
        if act in titles:
            notify(d.user, "verification", titles[act], message, email=True)
        return Response(doctor_row(d))


class DoctorAccountActionView(AdminView):
    admin_levels = ["support"]

    def post(self, request, pk):
        d = get_object_or_404(DoctorProfile.objects.select_related("user"), pk=pk)
        act = request.data.get("action")
        reason = (request.data.get("reason") or "").strip()
        if len(reason) < 5:
            raise serializers.ValidationError({"reason": ["A reason is required."]})
        user = d.user
        if act == "deactivate":
            user.is_active = False
        elif act == "reactivate":
            user.is_active = True
        elif act == "unlock":
            user.failed_login_count, user.locked_until = 0, None
        else:
            raise serializers.ValidationError({"action": ["Unknown action."]})
        user.save()
        audit.log(request, f"admin.account_{act}", d, reason=reason)
        return Response(doctor_row(d))


class VerificationDocumentFileView(AdminView):
    admin_levels = ["verifier"]

    def get(self, request, pk):
        doc = get_object_or_404(VerificationDocument, pk=pk)
        audit.log(request, "admin.verification_document_viewed", doc.doctor, document=str(doc.id), kind=doc.kind)
        return FileResponse(doc.file.open("rb"), content_type=doc.mime)


class RevealNIDView(AdminView):
    """Break-glass style: requires a justification, restricted roles, always audited."""

    admin_levels = ["verifier"]

    def post(self, request, pk):
        d = get_object_or_404(DoctorProfile, pk=pk)
        reason = (request.data.get("reason") or "").strip()
        if len(reason) < 10:
            raise serializers.ValidationError({"reason": ["State why the full NID is needed (min 10 characters)."]})
        audit.log(request, "admin.nid_revealed", d, reason=reason)
        return Response({"nid": d.get_nid()})


# ---------------------------------------------------------------- subscriptions


class DoctorSubscriptionActionView(AdminView):
    admin_levels = ["finance"]

    @transaction.atomic
    def post(self, request, pk):
        d = get_object_or_404(DoctorProfile, pk=pk)
        act = request.data.get("action")
        reason = (request.data.get("reason") or "").strip()
        if len(reason) < 5:
            raise serializers.ValidationError({"reason": ["A reason is required for every subscription change."]})
        sub = d.subscriptions.filter(status__in=["active", "paused"]).order_by("-ends_at").first()
        if act == "grant":
            plan = get_object_or_404(Plan, pk=request.data.get("plan"))
            days = request.data.get("days")
            sub = grant_subscription(d, plan, actor=request.user, note=f"Admin grant: {reason}", days=int(days) if days else None)
        elif sub is None:
            raise ConflictError("The doctor has no active subscription.")
        elif act == "extend":
            days = int(request.data.get("days") or 0)
            if not 1 <= days <= 366:
                raise serializers.ValidationError({"days": ["Extend by 1–366 days."]})
            sub.ends_at += timedelta(days=days)
        elif act == "pause":
            sub.status = Subscription.Status.PAUSED
        elif act == "resume":
            sub.status = Subscription.Status.ACTIVE
        elif act == "cancel":
            sub.status = Subscription.Status.CANCELLED
        elif act == "expire":
            sub.ends_at = timezone.now()
            sub.status = Subscription.Status.EXPIRED
        elif act == "change_plan":
            sub.plan = get_object_or_404(Plan, pk=request.data.get("plan"))
        else:
            raise serializers.ValidationError({"action": ["Unknown action."]})
        sub.note = (sub.note + f" | {act}: {reason}")[-300:]
        sub.save()
        audit.log(request, f"admin.subscription_{act}", sub, doctor=str(d.id), reason=reason, ends_at=sub.ends_at.isoformat())
        return Response(subscription_state(d))


class PlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = Plan
        fields = "__all__"

    def validate(self, d):
        price, promo = d.get("price", getattr(self.instance, "price", None)), d.get("promo_price")
        if price is not None and price < 0:
            raise serializers.ValidationError({"price": ["Price cannot be negative."]})
        if promo is not None and price is not None and promo >= price:
            raise serializers.ValidationError({"promo_price": ["Promotional price must be lower than the price."]})
        if d.get("promo_starts_at") and d.get("promo_ends_at") and d["promo_ends_at"] <= d["promo_starts_at"]:
            raise serializers.ValidationError({"promo_ends_at": ["End must be after start."]})
        if "duration_days" in d and not 1 <= d["duration_days"] <= 1100:
            raise serializers.ValidationError({"duration_days": ["Duration must be 1–1100 days."]})
        return d


class PlanViewSet(viewsets.ModelViewSet):
    permission_classes = [IsPlatformAdmin]
    admin_levels = ["finance"]
    serializer_class = PlanSerializer
    queryset = Plan.objects.all()
    pagination_class = None

    def perform_create(self, serializer):
        audit.log(self.request, "admin.plan_created", serializer.save())

    def perform_update(self, serializer):
        before = {k: str(getattr(serializer.instance, k)) for k in serializer.validated_data}
        plan = serializer.save()
        audit.log(self.request, "admin.plan_updated", plan, before=before, after={k: str(v) for k, v in serializer.validated_data.items()})

    def destroy(self, request, *args, **kwargs):
        plan = self.get_object()
        plan.is_active = False  # plans with history are never deleted
        plan.save(update_fields=["is_active"])
        audit.log(request, "admin.plan_disabled", plan)
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- payments


class AdminPaymentViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [IsPlatformAdmin]
    admin_levels = ["finance"]
    serializer_class = PaymentSerializer
    queryset = Payment.objects.select_related("plan", "doctor__user")
    filterset_fields = ["status", "method", "provider"]

    def get_queryset(self):
        qs = super().get_queryset()
        q = self.request.query_params.get("q")
        if q:
            qs = qs.filter(Q(transaction_id__icontains=q) | Q(doctor__user__full_name__icontains=q) | Q(doctor__user__phone__contains=q.lstrip("0")) | Q(receipt_no__iexact=q))
        return qs.order_by("-created_at")

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.filter_queryset(self.get_queryset()))
        data = [
            {**PaymentSerializer(p).data, "doctor": {"id": str(p.doctor_id), "name": p.doctor.user.full_name, "phone": p.doctor.user.phone},
             "duplicate_trx": Payment.objects.filter(transaction_id__iexact=p.transaction_id).exclude(pk=p.pk).exists() if p.transaction_id else False}
            for p in page
        ]
        return self.get_paginated_response(data)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        p = approve_payment(pk, request.user)
        audit.log(request, "admin.payment_approved", p, amount=str(p.amount), trx=p.transaction_id)
        notify(p.doctor.user, "payment", "Payment approved — subscription active",
               f"Your {p.plan.name} subscription is active until {timezone.localtime(p.subscription.ends_at):%d %b %Y}. It will not renew automatically.", email=True)
        return Response(PaymentSerializer(p).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        reason = (request.data.get("reason") or "").strip()
        if len(reason) < 5:
            raise serializers.ValidationError({"reason": ["Explain the reason to the doctor."]})
        p = reject_payment(pk, request.user, reason)
        audit.log(request, "admin.payment_rejected", p, reason=reason)
        notify(p.doctor.user, "payment", "Payment could not be verified", reason, email=True)
        return Response(PaymentSerializer(p).data)

    @action(detail=True, methods=["get"])
    def proof(self, request, pk=None):
        p = self.get_object()
        if not p.proof:
            return Response(status=status.HTTP_404_NOT_FOUND)
        audit.log(request, "admin.payment_proof_viewed", p)
        return FileResponse(p.proof.open("rb"), content_type=p.proof_mime or None)

    @action(detail=True, methods=["get", "post"])
    def refunds(self, request, pk=None):
        p = self.get_object()
        if request.method == "GET":
            return Response([{"id": str(r.id), "amount": str(r.amount), "reason": r.reason, "status": r.status, "reference": r.reference, "created_at": r.created_at} for r in p.refunds.all()])
        if p.status not in (Payment.Status.APPROVED, Payment.Status.PARTIALLY_REFUNDED):
            raise ConflictError("Only approved payments can be refunded.")
        try:
            amount = abs(round(float(request.data.get("amount")), 2))
        except (TypeError, ValueError):
            raise serializers.ValidationError({"amount": ["Enter an amount."]})
        already = sum(float(r.amount) for r in p.refunds.exclude(status="declined"))
        if amount <= 0 or amount + already > float(p.amount):
            raise serializers.ValidationError({"amount": ["Refund exceeds the amount paid."]})
        reason = (request.data.get("reason") or "").strip()
        if len(reason) < 5:
            raise serializers.ValidationError({"reason": ["A reason is required."]})
        r = Refund.objects.create(payment=p, amount=amount, reason=reason, status=request.data.get("status", "processed"),
                                  reference=(request.data.get("reference") or "")[:80], recorded_by=request.user)
        p.status = Payment.Status.REFUNDED if amount + already >= float(p.amount) else Payment.Status.PARTIALLY_REFUNDED
        p.save(update_fields=["status"])
        audit.log(request, "admin.refund_recorded", p, amount=str(amount), reason=reason)
        return Response({"id": str(r.id)}, status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------- medicines


class AdminMedicineSerializer(serializers.ModelSerializer):
    generic_name = serializers.CharField(write_only=True, required=False, allow_blank=True)
    manufacturer_name = serializers.CharField(write_only=True, required=False, allow_blank=True)
    dosage_form_name = serializers.CharField(write_only=True, required=False, allow_blank=True)
    group_names = serializers.ListField(child=serializers.CharField(), write_only=True, required=False)

    class Meta:
        model = Medicine
        fields = [
            "id", "brand_name", "generic_text", "strength", "route", "therapeutic_class", "pack_info", "country", "status",
            "keywords", "official_source", "data_quality", "generic_name", "manufacturer_name", "dosage_form_name", "group_names",
        ]

    def validate(self, d):
        if d.get("data_quality") == "verified" and not (d.get("official_source") or getattr(self.instance, "official_source", "")):
            raise serializers.ValidationError({"data_quality": ["'Verified' requires an official source URL."]})
        return d

    def _lookup(self, model, name):
        name = (name or "").strip()
        if not name:
            return None
        obj = model.objects.filter(normalized=name.lower()).first()
        return obj or model.objects.create(name=name)

    def save_with_relations(self, instance=None):
        d = dict(self.validated_data)
        rel = {
            "generic": ("generic_name", Generic), "manufacturer": ("manufacturer_name", Manufacturer), "dosage_form": ("dosage_form_name", DosageForm),
        }
        groups = d.pop("group_names", None)
        m = instance or Medicine(import_source="admin-manual")
        for field, (key, model) in rel.items():
            if key in d:
                setattr(m, field, self._lookup(model, d.pop(key)))
        if "generic_name" not in self.validated_data and not instance:
            m.generic = None
        for k, v in d.items():
            setattr(m, k, v)
        key = m.compute_dedupe_key()
        dup = Medicine.objects.filter(dedupe_key=key, owner__isnull=True).exclude(pk=m.pk).first()
        if dup:
            raise serializers.ValidationError(f"A matching medicine already exists: {dup.display_name}.")
        m.save()
        if groups is not None:
            m.groups.set([self._lookup(MedicineGroup, g) for g in groups if g.strip()])
            m.refresh_search_text()
        return m


class AdminMedicineViewSet(viewsets.ViewSet):
    permission_classes = [IsPlatformAdmin]
    admin_levels = ["catalogue"]

    def _qs(self, request):
        qs = Medicine.objects.filter(owner__isnull=True).select_related("generic", "manufacturer", "dosage_form").prefetch_related("groups")
        p = request.query_params
        if p.get("q"):
            for t in p["q"].lower().split()[:5]:
                qs = qs.filter(search_text__contains=t)
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("data_quality"):
            qs = qs.filter(data_quality=p["data_quality"])
        if p.get("group"):
            qs = qs.filter(groups__id=p["group"])
        if p.get("manufacturer"):
            qs = qs.filter(manufacturer_id=p["manufacturer"])
        return qs.order_by("brand_name", "strength")

    def list(self, request):
        qs = self._qs(request)
        page = int(request.query_params.get("page", 1) or 1)
        size = min(int(request.query_params.get("page_size", 50) or 50), 200)
        items = qs[(page - 1) * size : page * size]
        return Response({"count": qs.count(), "page": page, "results": [
            medicine_payload(m, {"import_source": m.import_source, "updated_at": m.updated_at, "keywords": m.keywords, "official_source": m.official_source})
            for m in items
        ]})

    def retrieve(self, request, pk=None):
        m = get_object_or_404(Medicine, pk=pk, owner__isnull=True)
        return Response(medicine_payload(m, {"keywords": m.keywords, "official_source": m.official_source, "import_source": m.import_source}))

    def create(self, request):
        s = AdminMedicineSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        m = s.save_with_relations()
        audit.log(request, "admin.medicine_created", m, name=m.display_name)
        return Response(medicine_payload(m), status=status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        m = get_object_or_404(Medicine, pk=pk, owner__isnull=True)
        before = medicine_payload(m)
        s = AdminMedicineSerializer(m, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        m = s.save_with_relations(m)
        audit.log(request, "admin.medicine_updated", m, before=before, fields=list(request.data.keys()))
        return Response(medicine_payload(m))

    def destroy(self, request, pk=None):
        m = get_object_or_404(Medicine, pk=pk, owner__isnull=True)
        m.status = Medicine.Status.ARCHIVED  # archive, never hard-delete: prescriptions reference it
        m.save()
        audit.log(request, "admin.medicine_archived", m)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"])
    def bulk_status(self, request):
        ids = request.data.get("ids") or []
        target = request.data.get("status")
        if target not in Medicine.Status.values or not ids or len(ids) > 1000:
            raise serializers.ValidationError("Provide up to 1000 ids and a valid status.")
        if target == "archived" and request.data.get("confirm") != f"ARCHIVE {len(ids)}":
            raise serializers.ValidationError({"confirm": [f"Type 'ARCHIVE {len(ids)}' to confirm."]})
        n = Medicine.objects.filter(pk__in=ids, owner__isnull=True).update(status=target, updated_at=timezone.now())
        audit.log(request, "admin.medicine_bulk_status", None, count=n, status=target)
        return Response({"updated": n})

    @action(detail=False, methods=["get"])
    def export(self, request):
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(CANONICAL_COLUMNS)
        for m in self._qs(request).iterator(chunk_size=2000):
            w.writerow([
                m.brand_name, m.generic_text or (m.generic.name if m.generic else ""), m.manufacturer.name if m.manufacturer else "",
                m.strength, m.dosage_form.name if m.dosage_form else "", m.route, m.therapeutic_class,
                ";".join(g.name for g in m.groups.all()), m.pack_info, m.keywords, m.official_source, m.data_quality, m.status,
            ])
        audit.log(request, "admin.medicine_exported", None)
        resp = HttpResponse("﻿" + buf.getvalue(), content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="medicine-catalogue-{timezone.localdate()}.csv"'
        return resp


def lookup_viewset(model, extra_fields=()):
    class S(serializers.ModelSerializer):
        medicine_count = serializers.IntegerField(read_only=True)

        class Meta:
            fields = ["id", "name", "medicine_count", *extra_fields]

    S.Meta.model = model

    class VS(viewsets.ModelViewSet):
        permission_classes = [IsPlatformAdmin]
        admin_levels = ["catalogue"]
        serializer_class = S
        pagination_class = None

        def get_queryset(self):
            qs = model.objects.annotate(medicine_count=Count("medicines")).order_by("name")
            q = self.request.query_params.get("q")
            return qs.filter(name__icontains=q) if q else qs

        def perform_create(self, serializer):
            if model.objects.filter(normalized=serializer.validated_data["name"].strip().lower()).exists():
                raise serializers.ValidationError({"name": ["Already exists."]})
            audit.log(self.request, f"admin.{model.__name__.lower()}_created", serializer.save())

        def perform_update(self, serializer):
            obj = serializer.save()
            field = {Generic: "generic", Manufacturer: "manufacturer", DosageForm: "dosage_form", MedicineGroup: "groups"}[model]
            for m in Medicine.objects.filter(**{field: obj}):
                m.save()  # rebuild search text with the new name
            audit.log(self.request, f"admin.{model.__name__.lower()}_updated", obj)

        def destroy(self, request, *args, **kwargs):
            obj = self.get_object()
            if obj.medicines.exists():
                raise ConflictError("This entry is used by medicines. Reassign them first.")
            audit.log(request, f"admin.{model.__name__.lower()}_deleted", obj, name=obj.name)
            obj.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)

    VS.__name__ = f"{model.__name__}AdminViewSet"
    return VS


GroupViewSet = lookup_viewset(MedicineGroup, ("description",))
GenericViewSet = lookup_viewset(Generic)
ManufacturerViewSet = lookup_viewset(Manufacturer)
DosageFormViewSet = lookup_viewset(DosageForm, ("abbreviation", "aliases"))


def job_payload(j: ImportJob):
    return {
        "id": str(j.id), "original_name": j.original_name, "source_label": j.source_label, "status": j.status, "mode": j.mode,
        "column_mapping": j.column_mapping, "detected_columns": j.detected_columns, "total_rows": j.total_rows,
        "processed_rows": j.processed_rows, "create_count": j.create_count, "update_count": j.update_count,
        "unchanged_count": j.unchanged_count, "duplicate_in_file_count": j.duplicate_in_file_count, "error_count": j.error_count,
        "warning_count": j.warning_count, "message": j.message, "created_at": j.created_at, "completed_at": j.completed_at,
        "created_by": str(j.created_by) if j.created_by else "", "canonical_columns": CANONICAL_COLUMNS,
    }


class ImportViewSet(viewsets.ViewSet):
    permission_classes = [IsPlatformAdmin]
    admin_levels = ["catalogue"]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def list(self, request):
        return Response([job_payload(j) for j in ImportJob.objects.select_related("created_by").order_by("-created_at")[:100]])

    def retrieve(self, request, pk=None):
        return Response(job_payload(get_object_or_404(ImportJob, pk=pk)))

    def create(self, request):
        f = request.FILES.get("file")
        if not f:
            raise serializers.ValidationError({"file": ["Choose a CSV or XLSX file."]})
        name = f.name.lower()
        if not (name.endswith(".csv") or name.endswith(".xlsx")):
            raise serializers.ValidationError({"file": ["Only .csv and .xlsx files are supported."]})
        if f.size > 25 * 1024 * 1024:
            raise serializers.ValidationError({"file": ["File is larger than 25 MB."]})
        head = f.read(4)
        f.seek(0)
        if name.endswith(".xlsx") and head != b"PK\x03\x04":
            raise serializers.ValidationError({"file": ["This is not a valid XLSX file."]})
        job = ImportJob.objects.create(created_by=request.user, file=f, original_name=f.name[:200],
                                       source_label=(request.data.get("source_label") or "")[:120])
        audit.log(request, "admin.medicine_import_uploaded", job, file=job.original_name)
        medicine_tasks.stage_import.delay(str(job.id))
        job.refresh_from_db()
        return Response(job_payload(job), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get"])
    def rows(self, request, pk=None):
        job = get_object_or_404(ImportJob, pk=pk)
        qs = job.rows.all()
        act = request.query_params.get("action")
        if act:
            qs = qs.filter(action=act)
        page = int(request.query_params.get("page", 1) or 1)
        items = qs[(page - 1) * 50 : page * 50]
        return Response({"count": qs.count(), "page": page, "results": [
            {"row_no": r.row_no, "action": r.action, "data": r.data, "errors": r.errors, "warnings": r.warnings, "changes": r.changes, "applied": r.applied}
            for r in items
        ]})

    @action(detail=True, methods=["post"])
    def remap(self, request, pk=None):
        job = get_object_or_404(ImportJob, pk=pk)
        if job.status not in (ImportJob.Status.PREVIEW_READY, ImportJob.Status.FAILED):
            raise ConflictError("Only previewed jobs can be re-validated.")
        mapping = request.data.get("column_mapping") or {}
        if not isinstance(mapping, dict) or any(k not in CANONICAL_COLUMNS for k in mapping):
            raise serializers.ValidationError({"column_mapping": ["Invalid mapping."]})
        job.column_mapping = {k: v for k, v in mapping.items() if v not in (None, "")}
        job.save(update_fields=["column_mapping"])
        medicine_tasks.stage_import.delay(str(job.id))
        job.refresh_from_db()
        return Response(job_payload(job))

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        with transaction.atomic():
            job = ImportJob.objects.select_for_update().get(pk=get_object_or_404(ImportJob, pk=pk).pk)
            if job.status != ImportJob.Status.PREVIEW_READY:
                raise ConflictError("This import is not awaiting confirmation.")
            mode = request.data.get("mode", ImportJob.Mode.CREATE_ONLY)
            if mode not in ImportJob.Mode.values:
                raise serializers.ValidationError({"mode": ["Invalid mode."]})
            expected = job.create_count + (job.update_count if mode == ImportJob.Mode.CREATE_AND_UPDATE else 0)
            if int(request.data.get("expected_changes", -1)) != expected:
                raise ConflictError("The preview changed. Review the latest counts before confirming.")
            job.mode, job.status = mode, ImportJob.Status.IMPORTING
            job.save(update_fields=["mode", "status"])
        audit.log(request, "admin.medicine_import_confirmed", job, mode=mode, creates=job.create_count,
                  updates=job.update_count if mode == ImportJob.Mode.CREATE_AND_UPDATE else 0)
        medicine_tasks.apply_import.delay(str(job.id))
        job.refresh_from_db()
        return Response(job_payload(job))

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        job = get_object_or_404(ImportJob, pk=pk)
        if job.status not in (ImportJob.Status.PREVIEW_READY, ImportJob.Status.FAILED, ImportJob.Status.UPLOADED):
            raise ConflictError("This import cannot be cancelled.")
        job.status = ImportJob.Status.CANCELLED
        job.save(update_fields=["status"])
        return Response(job_payload(job))

    @action(detail=True, methods=["post"])
    def rollback(self, request, pk=None):
        job = get_object_or_404(ImportJob, pk=pk)
        if job.status not in (ImportJob.Status.COMPLETED, ImportJob.Status.FAILED) or not job.rows.filter(applied=True).exists():
            raise ConflictError("Nothing to roll back for this import.")
        rollback_job(job)
        audit.log(request, "admin.medicine_import_rolled_back", job)
        return Response(job_payload(job))

    @action(detail=True, methods=["get"])
    def error_report(self, request, pk=None):
        job = get_object_or_404(ImportJob, pk=pk)
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["row", "action", "field", "message", *CANONICAL_COLUMNS])
        for r in job.rows.filter(Q(action=ImportRow.Action.ERROR) | Q(action=ImportRow.Action.DUPLICATE_IN_FILE)):
            for e in (r.errors or r.warnings or [{"field": "", "message": ""}]):
                w.writerow([r.row_no, r.action, e.get("field"), e.get("message"), *[r.data.get(c, "") for c in CANONICAL_COLUMNS]])
        resp = HttpResponse("﻿" + buf.getvalue(), content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="import-errors-{job.id}.csv"'
        return resp

    @action(detail=False, methods=["get"])
    def template(self, request):
        resp = HttpResponse("﻿" + sample_csv(), content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = 'attachment; filename="medicine-import-template.csv"'
        return resp


# ---------------------------------------------------------------- audit, settings, content


class AuditLogView(AdminView):
    admin_levels = ["super_admin"]

    def get(self, request):
        qs = AuditLog.objects.all()
        p = request.query_params
        if p.get("action"):
            qs = qs.filter(action__icontains=p["action"])
        if p.get("actor"):
            qs = qs.filter(actor_label__icontains=p["actor"])
        if p.get("target_id"):
            qs = qs.filter(target_id=p["target_id"])
        page = int(p.get("page", 1) or 1)
        items = qs[(page - 1) * 50 : page * 50]
        return Response({"count": qs.count(), "page": page, "results": [
            {"id": str(a.id), "at": a.created_at, "actor": a.actor_label, "action": a.action, "target_type": a.target_type,
             "target_id": a.target_id, "metadata": a.metadata, "ip": a.ip}
            for a in items
        ]})


class AuditVerifyView(AdminView):
    admin_levels = ["super_admin"]

    def get(self, request):
        prev, broken = "", None
        n = 0
        for a in AuditLog.objects.order_by("created_at").iterator():
            n += 1
            if a.prev_hash != prev or a.compute_hash() != a.row_hash:
                broken = str(a.id)
                break
            prev = a.row_hash
        return Response({"checked": n, "intact": broken is None, "first_broken": broken})


class SettingsView(AdminView):
    admin_levels = ["super_admin"]

    def get(self, request):
        return Response(all_settings())

    def patch(self, request):
        unknown = set(request.data) - set(DEFAULT_SETTINGS)
        if unknown:
            raise serializers.ValidationError({k: ["Unknown setting."] for k in unknown})
        for key, value in request.data.items():
            expected = type(DEFAULT_SETTINGS[key])
            if expected in (int,) and isinstance(value, bool) or not isinstance(value, expected):
                raise serializers.ValidationError({key: [f"Expected {expected.__name__}."]})
            PlatformSetting.objects.update_or_create(key=key, defaults={"value": value, "updated_by": request.user})
        audit.log(request, "admin.settings_updated", None, keys=list(request.data.keys()))
        return Response(all_settings())


class ContentPageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContentPage
        fields = ["id", "slug", "title", "body", "is_published", "updated_at"]


class ContentPageViewSet(viewsets.ModelViewSet):
    permission_classes = [IsPlatformAdmin]
    admin_levels = ["support"]
    serializer_class = ContentPageSerializer
    queryset = ContentPage.objects.all().order_by("slug")
    pagination_class = None

    def perform_create(self, serializer):
        audit.log(self.request, "admin.content_created", serializer.save())

    def perform_update(self, serializer):
        audit.log(self.request, "admin.content_updated", serializer.save())
