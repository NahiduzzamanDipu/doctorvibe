from datetime import timedelta
from unittest import mock

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.billing.models import Payment, Subscription
from apps.billing.services import subscription_state
from apps.billing.tasks import subscription_expiry_sweep
from apps.doctors.models import DoctorProfile
from apps.platform.models import PlatformSetting
from tests.conftest import client_for, make_doctor

pytestmark = pytest.mark.django_db
PDF = b"%PDF-1.4\n%test\n"


def test_full_onboarding_to_active_workspace(plan, aclient):
    d = make_doctor(verified=False, subscribed=False)
    d.bmdc_reg_no, d.nid_last4, d.nid_encrypted = "", "", ""
    d.save()
    c = client_for(d.user)
    assert c.get("/api/v1/auth/me/").data["workspace"]["onboarding_step"] == "profile"

    r = c.patch("/api/v1/doctor/profile/", {"bmdc_reg_no": "a-54321", "primary_degree": "MBBS", "category": "gp", "nid": "1990 2690 12345", "confirm_accuracy": True}, format="json")
    assert r.status_code == 200, r.data
    assert r.data["bmdc_reg_no"] == "A-54321" and r.data["nid_masked"].endswith("2345") and "nid" not in r.data
    d.refresh_from_db()
    assert d.get_nid() == "1990269012345" and "1990269012345" not in d.nid_encrypted

    # submission requires the BMDC certificate
    assert c.post("/api/v1/doctor/verification/submit/").status_code == 400
    up = c.post("/api/v1/doctor/verification/documents/", {"kind": "bmdc_certificate", "file": SimpleUploadedFile("c.pdf", PDF, "application/pdf")})
    assert up.status_code == 201, up.data
    assert c.post("/api/v1/doctor/verification/submit/").status_code == 200
    # identity fields now locked
    assert c.patch("/api/v1/doctor/profile/", {"bmdc_reg_no": "A-1"}, format="json").status_code == 400

    # payment (manual) — amount is computed by the server
    pay = c.post("/api/v1/billing/payments/", {"plan": str(plan.id), "method": "bkash", "transaction_id": "9ABC1234XY", "amount": "1"})
    assert pay.status_code == 201, pay.data
    assert pay.data["amount"] == "1000.00"
    assert c.get("/api/v1/auth/me/").data["workspace"]["can_write"] is False

    # admin approves verification & payment
    assert aclient.post(f"/api/v1/admin/doctors/{d.id}/verification/", {"action": "approve"}, format="json").status_code == 200
    r = aclient.post(f"/api/v1/admin/payments/{pay.data['id']}/approve/")
    assert r.status_code == 200 and r.data["receipt_no"]
    ws = c.get("/api/v1/auth/me/").data["workspace"]
    assert ws["can_write"] is True and ws["subscription"]["status"] == "active" and ws["onboarding_step"] == "setup"
    assert c.get(f"/api/v1/billing/payments/{pay.data['id']}/receipt/").status_code == 200


def test_payment_cannot_be_approved_twice_and_trx_unique(plan, aclient):
    d = make_doctor(subscribed=False)
    c = client_for(d.user)
    pay = c.post("/api/v1/billing/payments/", {"plan": str(plan.id), "method": "nagad", "transaction_id": "TRX0000001"}).data
    assert aclient.post(f"/api/v1/admin/payments/{pay['id']}/approve/").status_code == 200
    assert aclient.post(f"/api/v1/admin/payments/{pay['id']}/approve/").status_code == 409
    assert Subscription.objects.filter(doctor=d).count() == 1
    other = client_for(make_doctor(subscribed=False).user)
    assert other.post("/api/v1/billing/payments/", {"plan": str(plan.id), "method": "nagad", "transaction_id": "trx0000001"}).status_code == 400


def test_renewal_stacks_after_current_period(plan, aclient):
    d = make_doctor()  # active until +29 days
    end_before = subscription_state(d)["ends_at"]
    c = client_for(d.user)
    pay = c.post("/api/v1/billing/payments/", {"plan": str(plan.id), "method": "bkash", "transaction_id": "RENEW00001"}).data
    aclient.post(f"/api/v1/admin/payments/{pay['id']}/approve/")
    new = Subscription.objects.filter(doctor=d).order_by("-ends_at").first()
    assert new.starts_at == end_before
    assert new.ends_at - new.starts_at == timedelta(days=30)


def test_expiry_makes_workspace_read_only_but_data_readable(plan):
    d = make_doctor()
    c = client_for(d.user)
    pid = c.post("/api/v1/patients/", {"full_name": "Karim Uddin", "phone": "01911223344"}, format="json").data["id"]
    Subscription.objects.filter(doctor=d).update(starts_at=timezone.now() - timedelta(days=40), ends_at=timezone.now() - timedelta(days=10))
    assert subscription_state(d)["status"] == "expired"
    assert c.get(f"/api/v1/patients/{pid}/").status_code == 200  # still readable
    assert c.get("/api/v1/doctor/export/").status_code == 200  # export always available
    r = c.post("/api/v1/patients/", {"full_name": "New", "phone": "01911223345"}, format="json")
    assert r.status_code == 402 and r.data["error"]["code"] == "workspace_locked"


def test_grace_period_allows_writes(plan):
    d = make_doctor()
    Subscription.objects.filter(doctor=d).update(ends_at=timezone.now() - timedelta(days=1))
    PlatformSetting.objects.create(key="grace_period_days", value=3)
    assert subscription_state(d)["status"] == "grace"
    assert client_for(d.user).post("/api/v1/patients/", {"full_name": "Grace Pt"}, format="json").status_code == 201


def test_expiry_sweep_sends_reminders_once_and_never_charges(plan):
    d = make_doctor()
    Subscription.objects.filter(doctor=d).update(ends_at=timezone.now() + timedelta(days=3, hours=1))
    with mock.patch("apps.billing.tasks.notify") as n:
        assert subscription_expiry_sweep() == 1
        assert subscription_expiry_sweep() == 0
        assert n.call_count == 1
    assert Payment.objects.count() == 0


def test_pending_verification_policy(plan):
    d = make_doctor(verified=False)
    d.verification_status = "submitted"
    d.save()
    c = client_for(d.user)
    assert c.get("/api/v1/auth/me/").data["workspace"]["can_write"] is False
    PlatformSetting.objects.create(key="allow_workspace_before_verification", value=True)
    me = c.get("/api/v1/auth/me/").data
    assert me["workspace"]["can_write"] is True and me["doctor"]["is_verified"] is False


def test_public_plans_show_no_auto_renew(plan, yearly_plan):
    from rest_framework.test import APIClient

    r = APIClient().get("/api/v1/plans/")
    assert r.status_code == 200
    assert r.data["policy"]["auto_renew"] is False
    yearly = next(p for p in r.data["plans"] if p["code"] == "yearly")
    assert yearly["savings"]["amount"] == "2400"


def test_upload_rejects_disguised_file(plan):
    d = make_doctor(verified=False, subscribed=False)
    c = client_for(d.user)
    r = c.post("/api/v1/doctor/verification/documents/", {"kind": "bmdc_certificate", "file": SimpleUploadedFile("x.pdf", b"MZ\x90\x00evil", "application/pdf")})
    assert r.status_code == 400


def test_gateway_unavailable_without_credentials(plan):
    d = make_doctor(subscribed=False)
    r = client_for(d.user).post("/api/v1/billing/gateway/init/", {"plan": str(plan.id)}, format="json")
    assert r.status_code == 503


def test_admin_payment_status_filter(plan, aclient):
    d = make_doctor(subscribed=False)
    pay = client_for(d.user).post("/api/v1/billing/payments/", {"plan": str(plan.id), "method": "bkash", "transaction_id": "FILTER0001"}).data
    assert aclient.get("/api/v1/admin/payments/", {"status": "pending"}).data["count"] == 1
    aclient.post(f"/api/v1/admin/payments/{pay['id']}/approve/")
    assert aclient.get("/api/v1/admin/payments/", {"status": "pending"}).data["count"] == 0
    assert aclient.get("/api/v1/admin/payments/", {"status": "approved"}).data["count"] == 1
