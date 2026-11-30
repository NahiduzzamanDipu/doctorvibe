import pytest
from rest_framework.test import APIClient

from apps.accounts.models import OTPChallenge, User
from apps.common.phone import InvalidPhone, display_phone, normalize_bd_phone

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("raw", ["01712345678", "+8801712345678", "8801712345678", "017-1234 5678", "008801712345678"])
def test_phone_normalisation(raw):
    assert normalize_bd_phone(raw) == "+8801712345678"
    assert display_phone("+8801712345678") == "01712-345678"


@pytest.mark.parametrize("raw", ["0171234567", "02123456789", "01212345678", "abc", ""])
def test_invalid_phone(raw):
    with pytest.raises(InvalidPhone):
        normalize_bd_phone(raw)


def register(client, phone="01812345678", password="Very-Str0ng-Pass!"):
    r = client.post("/api/v1/auth/otp/", {"phone": phone, "purpose": "register"}, format="json")
    assert r.status_code == 200, r.data
    return client.post("/api/v1/auth/register/", {
        "full_name": "Dr. Rahima Khatun", "phone": phone, "password": password, "challenge_id": r.data["challenge_id"],
        "code": r.data["debug_code"], "accept_terms": True, "accept_privacy": True,
    }, format="json")


def test_register_flow_creates_doctor_in_draft():
    c = APIClient()
    r = register(c)
    assert r.status_code == 201, r.data
    assert r.data["user"]["phone_verified"] is True
    assert r.data["doctor"]["verification_status"] == "draft"
    assert r.data["workspace"]["can_write"] is False
    assert r.data["workspace"]["onboarding_step"] == "profile"
    assert c.get("/api/v1/auth/me/").status_code == 200


def test_register_rejects_wrong_otp_and_weak_password():
    c = APIClient()
    r = c.post("/api/v1/auth/otp/", {"phone": "01812345678", "purpose": "register"}, format="json")
    bad = c.post("/api/v1/auth/register/", {
        "full_name": "X Y", "phone": "01812345678", "password": "Very-Str0ng-Pass!", "challenge_id": r.data["challenge_id"],
        "code": "000000" if r.data["debug_code"] != "000000" else "111111", "accept_terms": True, "accept_privacy": True,
    }, format="json")
    assert bad.status_code == 400 and bad.data["error"]["fields"]["code"]
    weak = c.post("/api/v1/auth/register/", {
        "full_name": "X Y", "phone": "01812345678", "password": "123", "challenge_id": r.data["challenge_id"],
        "code": r.data["debug_code"], "accept_terms": True, "accept_privacy": True,
    }, format="json")
    assert weak.status_code == 400 and "password" in weak.data["error"]["fields"]


def test_otp_expires_after_max_attempts():
    ch, code = OTPChallenge.issue("+8801812345678", "register")
    for _ in range(5):
        ch.verify_code("999999" if code != "999999" else "888888")
    ok, msg = ch.verify_code(code)
    assert not ok and "Too many" in msg


def test_duplicate_phone_registration_blocked():
    c = APIClient()
    assert register(c).status_code == 201
    r = APIClient().post("/api/v1/auth/otp/", {"phone": "+8801812345678", "purpose": "register"}, format="json")
    assert r.status_code == 400


def test_login_with_any_phone_format_and_lockout():
    register(APIClient())
    c = APIClient()
    assert c.post("/api/v1/auth/login/", {"identifier": "8801812345678", "password": "Very-Str0ng-Pass!"}, format="json").status_code == 200
    c = APIClient()
    for _ in range(5):
        assert c.post("/api/v1/auth/login/", {"identifier": "01812345678", "password": "wrong"}, format="json").status_code == 400
    r = c.post("/api/v1/auth/login/", {"identifier": "01812345678", "password": "Very-Str0ng-Pass!"}, format="json")
    assert r.status_code == 429


def test_admin_login_requires_second_factor(admin_user):
    c = APIClient()
    r = c.post("/api/v1/auth/login/", {"identifier": "01799999999", "password": "Adm1n-Passw0rd!"}, format="json")
    assert r.data["otp_required"] is True
    assert c.get("/api/v1/admin/dashboard/").status_code in (401, 403)
    r2 = c.post("/api/v1/auth/login/verify/", {"challenge_id": r.data["challenge_id"], "code": r.data["debug_code"]}, format="json")
    assert r2.status_code == 200
    assert c.get("/api/v1/admin/dashboard/").status_code == 200


def test_password_reset_flow():
    register(APIClient())
    c = APIClient()
    r = c.post("/api/v1/auth/otp/", {"phone": "01812345678", "purpose": "reset"}, format="json")
    r2 = c.post("/api/v1/auth/password/reset/", {"phone": "01812345678", "challenge_id": r.data["challenge_id"], "code": r.data["debug_code"], "new_password": "Another-Str0ng-1!"}, format="json")
    assert r2.status_code == 200
    assert User.objects.get(phone="+8801812345678").check_password("Another-Str0ng-1!")
    # unknown number does not reveal existence
    r3 = c.post("/api/v1/auth/otp/", {"phone": "01911111111", "purpose": "reset"}, format="json")
    assert r3.status_code == 200 and r3.data["challenge_id"] is None


def test_unauthenticated_gets_401():
    assert APIClient().get("/api/v1/patients/").status_code == 401
