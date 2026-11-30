from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit import service as audit
from apps.common.exceptions import ConflictError
from apps.common.files import validate_upload
from apps.common.permissions import IsDoctor, get_doctor
from apps.platform.models import get_setting

from .gateways import GatewayError, GatewayNotConfigured, get_gateway
from .models import Payment, Plan
from .services import approve_payment, subscription_state


def plan_payload(plan: Plan, monthly_price=None):
    price = plan.effective_price()
    months = max(round(plan.duration_days / 30), 1)
    per_month = (price / months).quantize(Decimal("0.01"))
    savings = None
    if monthly_price and months > 1:
        full = monthly_price * months
        if full > price:
            savings = {"amount": str((full - price).quantize(Decimal("1"))), "percent": int(round((full - price) / full * 100))}
    return {
        "id": str(plan.id),
        "code": plan.code,
        "name": plan.name,
        "name_bn": plan.name_bn,
        "description": plan.description,
        "period": plan.period,
        "duration_days": plan.duration_days,
        "price": str(plan.price),
        "effective_price": str(price),
        "promo_active": plan.promo_active(),
        "promo_ends_at": plan.promo_ends_at,
        "discount_label": plan.discount_label,
        "per_month": str(per_month),
        "savings": savings,
        "limits": plan.limits,
        "features": plan.features,
        "support_level": plan.support_level,
        "is_best_value": plan.code == get_setting("best_value_plan_code"),
        "auto_renew": False,
    }


def public_plans():
    plans = list(Plan.objects.filter(is_active=True))
    monthly = next((p for p in plans if p.period == Plan.Period.MONTHLY), None)
    mp = monthly.effective_price() if monthly else None
    return [plan_payload(p, mp) for p in plans]


class PublicPlansView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({"plans": public_plans(), "policy": {"auto_renew": False, "grace_period_days": get_setting("grace_period_days")}})


class PaymentSerializer(serializers.ModelSerializer):
    plan_name = serializers.CharField(source="plan.name", read_only=True)
    method_display = serializers.CharField(source="get_method_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    has_proof = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = [
            "id", "plan", "plan_name", "amount", "currency", "method", "method_display", "provider", "transaction_id",
            "sender_number", "status", "status_display", "rejection_reason", "receipt_no", "created_at", "reviewed_at",
            "has_proof",
        ]
        read_only_fields = ["amount", "currency", "provider", "status", "rejection_reason", "receipt_no", "reviewed_at"]

    def get_has_proof(self, obj):
        return bool(obj.proof)


class SubscriptionView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        doctor = get_doctor(request)
        history = [
            {
                "id": str(s.id), "plan": s.plan.name, "status": s.status, "starts_at": s.starts_at, "ends_at": s.ends_at,
            }
            for s in doctor.subscriptions.select_related("plan").all()[:50]
        ]
        return Response({"current": subscription_state(doctor), "history": history, "auto_renew": False})


class PaymentInstructionsView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        return Response({
            "methods": get_setting("enabled_payment_methods"),
            "instructions": get_setting("manual_payment_instructions"),
            "gateway_available": get_gateway().is_configured(),
        })


class PaymentsView(APIView):
    permission_classes = [IsDoctor]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        return Response(PaymentSerializer(get_doctor(request).payments.select_related("plan"), many=True).data)

    @transaction.atomic
    def post(self, request):
        doctor = get_doctor(request)
        plan = Plan.objects.filter(pk=request.data.get("plan"), is_active=True).first()
        if plan is None:
            raise serializers.ValidationError({"plan": ["Choose an available plan."]})
        method = request.data.get("method")
        if method not in (get_setting("enabled_payment_methods") or []):
            raise serializers.ValidationError({"method": ["Choose a payment method."]})
        trx = (request.data.get("transaction_id") or "").strip().upper()
        if not trx or len(trx) < 6 or len(trx) > 64:
            raise serializers.ValidationError({"transaction_id": ["Enter the transaction ID from your payment."]})
        if Payment.objects.filter(method=method, transaction_id=trx).exists():
            raise serializers.ValidationError({"transaction_id": ["This transaction ID has already been submitted."]})
        if doctor.payments.filter(status=Payment.Status.PENDING).exists():
            raise ConflictError("You already have a payment waiting for review.")
        payment = Payment(
            doctor=doctor,
            plan=plan,
            amount=plan.effective_price(),  # always server-computed
            method=method,
            transaction_id=trx,
            sender_number=(request.data.get("sender_number") or "").strip()[:20],
        )
        proof = request.FILES.get("proof")
        if proof:
            payment.proof_mime = validate_upload(proof)
            payment.proof = proof
        payment.save()
        audit.log(request, "payment.submitted", payment, plan=plan.code, amount=str(payment.amount), method=method)
        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)


class PaymentReceiptView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request, pk):
        p = get_object_or_404(Payment.objects.select_related("plan", "subscription", "doctor__user"), pk=pk, doctor=get_doctor(request))
        if p.status not in (Payment.Status.APPROVED, Payment.Status.REFUNDED, Payment.Status.PARTIALLY_REFUNDED):
            raise serializers.ValidationError("A receipt is available once the payment is approved.")
        return Response({
            "receipt_no": p.receipt_no,
            "issued_at": p.reviewed_at,
            "doctor": p.doctor.user.full_name,
            "phone": p.doctor.user.phone,
            "plan": p.plan.name,
            "period": {"starts_at": p.subscription.starts_at, "ends_at": p.subscription.ends_at} if p.subscription else None,
            "amount": str(p.amount),
            "currency": p.currency,
            "method": p.get_method_display(),
            "transaction_id": p.transaction_id,
            "platform": get_setting("platform_name"),
            "note": "This subscription does not renew automatically.",
        })


class PaymentProofView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request, pk):
        p = get_object_or_404(Payment, pk=pk, doctor=get_doctor(request))
        if not p.proof:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return FileResponse(p.proof.open("rb"), content_type=p.proof_mime or None)


class GatewayInitView(APIView):
    permission_classes = [IsDoctor]

    def post(self, request):
        gateway = get_gateway()
        if not gateway.is_configured():
            return Response(
                {"error": {"code": "gateway_unavailable", "message": "Online payment is not available yet. Please use manual payment.", "fields": None}},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        doctor = get_doctor(request)
        plan = get_object_or_404(Plan, pk=request.data.get("plan"), is_active=True)
        payment = Payment.objects.create(
            doctor=doctor, plan=plan, amount=plan.effective_price(), method=Payment.Method.GATEWAY,
            provider=Payment.Provider.SSLCOMMERZ,
        )
        base = settings.PUBLIC_APP_URL
        try:
            url = gateway.create_session(
                payment,
                success_url=f"{base}/app/billing?payment={payment.id}",
                fail_url=f"{base}/app/billing?payment={payment.id}&failed=1",
                cancel_url=f"{base}/app/billing",
                ipn_url=request.build_absolute_uri("/api/v1/billing/gateway/sslcommerz/ipn/"),
            )
        except (GatewayError, OSError) as e:
            payment.status = Payment.Status.FAILED
            payment.gateway_payload = {"error": str(e)}
            payment.save()
            return Response({"error": {"code": "gateway_error", "message": "Could not start online payment.", "fields": None}}, status=502)
        return Response({"redirect_url": url, "payment_id": str(payment.id)})


class SSLCommerzIPNView(APIView):
    """Gateway webhook. Re-validates server-side; idempotent against replays."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        gateway = get_gateway()
        if not gateway.is_configured():
            return Response(status=status.HTTP_503_SERVICE_UNAVAILABLE)
        try:
            result = gateway.validate(request.data)
        except (GatewayError, OSError):
            return Response(status=status.HTTP_400_BAD_REQUEST)
        payment = Payment.objects.filter(pk=result["tran_id"], provider=Payment.Provider.SSLCOMMERZ).first()
        if payment is None or payment.amount != result["amount"] or result["currency"] != "BDT":
            return Response(status=status.HTTP_400_BAD_REQUEST)
        if payment.status == Payment.Status.APPROVED:
            return Response({"ok": True, "replay": True})
        payment.transaction_id = (result["bank_tran_id"] or "")[:64]
        payment.gateway_payload = result["raw"]
        payment.save(update_fields=["transaction_id", "gateway_payload"])
        try:
            approve_payment(payment.id, actor=None)
        except ConflictError:
            return Response({"ok": True, "replay": True})
        audit.log(request, "payment.gateway_approved", payment)
        return Response({"ok": True})
