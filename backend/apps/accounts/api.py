from django.conf import settings
from django.contrib.auth import authenticate, login, logout, password_validation
from django.db import transaction
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.utils.decorators import method_decorator
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.audit import service as audit
from apps.common.phone import InvalidPhone, display_phone, normalize_bd_phone
from apps.doctors.models import DoctorProfile
from apps.platform.models import get_setting
from apps.platform.providers import send_sms

from .models import OTPChallenge, User


def phone_field(value):
    try:
        return normalize_bd_phone(value)
    except InvalidPhone as e:
        raise serializers.ValidationError(str(e))


class OTPRequestSerializer(serializers.Serializer):
    phone = serializers.CharField()
    purpose = serializers.ChoiceField(choices=[OTPChallenge.Purpose.REGISTER, OTPChallenge.Purpose.RESET])

    def validate_phone(self, v):
        return phone_field(v)


def _issue_and_send(phone, purpose):
    challenge, code = OTPChallenge.issue(phone, purpose)
    send_sms(phone, f"Your DoctorVibe code is {code}. It expires in 5 minutes. Do not share it.")
    data = {"challenge_id": str(challenge.id), "expires_in": settings.OTP_TTL_SECONDS}
    if settings.OTP_DEBUG_RETURN:
        data["debug_code"] = code  # development only — disabled in production settings
    return data


class OTPRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "otp"

    def post(self, request):
        s = OTPRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        phone, purpose = s.validated_data["phone"], s.validated_data["purpose"]
        exists = User.objects.filter(phone=phone).exists()
        if purpose == OTPChallenge.Purpose.REGISTER and exists:
            raise serializers.ValidationError({"phone": ["This number is already registered. Please sign in."]})
        if purpose == OTPChallenge.Purpose.RESET and not exists:
            # Do not reveal whether the number exists.
            return Response({"challenge_id": None, "expires_in": settings.OTP_TTL_SECONDS})
        return Response(_issue_and_send(phone, purpose))


def _verify_challenge(challenge_id, code, phone, purpose):
    challenge = OTPChallenge.objects.filter(id=challenge_id, phone=phone, purpose=purpose).first() if challenge_id else None
    if challenge is None:
        raise serializers.ValidationError({"code": ["Verification code not found. Request a new code."]})
    ok, msg = challenge.verify_code(code)
    if not ok:
        raise serializers.ValidationError({"code": [msg]})
    return challenge


class RegisterSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    phone = serializers.CharField()
    email = serializers.EmailField(required=False, allow_blank=True)
    password = serializers.CharField(write_only=True)
    challenge_id = serializers.UUIDField()
    code = serializers.CharField(max_length=6)
    accept_terms = serializers.BooleanField()
    accept_privacy = serializers.BooleanField()

    def validate_phone(self, v):
        v = phone_field(v)
        if User.objects.filter(phone=v).exists():
            raise serializers.ValidationError("This number is already registered.")
        return v

    def validate_email(self, v):
        if v and User.objects.filter(email__iexact=v).exists():
            raise serializers.ValidationError("This email is already registered.")
        return v.lower() if v else None

    def validate(self, data):
        if not (data["accept_terms"] and data["accept_privacy"]):
            raise serializers.ValidationError("You must accept the Terms of Service and Privacy Policy.")
        try:
            password_validation.validate_password(data["password"], User(full_name=data["full_name"], phone=data["phone"]))
        except Exception as e:
            raise serializers.ValidationError({"password": list(getattr(e, "messages", [str(e)]))})
        return data


def user_payload(user, request=None):
    from apps.doctors.api import doctor_summary
    from apps.doctors.services import workspace_state

    doctor = getattr(user, "doctor_profile", None)
    return {
        "user": {
            "id": str(user.id),
            "full_name": user.full_name,
            "phone": user.phone,
            "phone_display": display_phone(user.phone),
            "email": user.email or "",
            "role": user.role,
            "admin_level": user.admin_level,
            "preferred_language": user.preferred_language,
            "phone_verified": bool(user.phone_verified_at),
            "two_factor_enabled": user.two_factor_enabled,
        },
        "doctor": doctor_summary(doctor) if doctor else None,
        "workspace": workspace_state(doctor) if doctor else None,
    }


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"ok": True})


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    @transaction.atomic
    def post(self, request):
        s = RegisterSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        challenge = _verify_challenge(d["challenge_id"], d["code"], d["phone"], OTPChallenge.Purpose.REGISTER)
        now = timezone.now()
        user = User.objects.create_user(
            d["phone"], d["password"], full_name=d["full_name"].strip(), email=d.get("email"), phone_verified_at=now
        )
        DoctorProfile.objects.create(
            user=user,
            terms_version=get_setting("terms_version") or "",
            terms_accepted_at=now,
            privacy_accepted_at=now,
        )
        challenge.consume()
        login(request, user, backend="apps.accounts.backends.PhoneOrEmailBackend")
        request.session["second_factor_ok"] = True
        audit.log(request, "account.registered", user, actor=user)
        return Response(user_payload(user), status=status.HTTP_201_CREATED)


class LoginSerializer(serializers.Serializer):
    identifier = serializers.CharField()
    password = serializers.CharField()


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"
    generic_error = "Incorrect phone/email or password."

    def post(self, request):
        s = LoginSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ident = s.validated_data["identifier"].strip()
        candidate = None
        try:
            candidate = (
                User.objects.filter(email__iexact=ident).first() if "@" in ident
                else User.objects.filter(phone=normalize_bd_phone(ident)).first()
            )
        except InvalidPhone:
            pass
        if candidate and candidate.is_locked():
            audit.log(request, "auth.login_locked", candidate, actor=candidate)
            return Response(
                {"error": {"code": "locked", "message": "Too many failed attempts. Try again in 15 minutes.", "fields": None}},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        user = authenticate(request, username=ident, password=s.validated_data["password"])
        if user is None:
            if candidate:
                candidate.register_failed_login()
                audit.log(request, "auth.login_failed", candidate, actor=candidate)
            return Response(
                {"error": {"code": "invalid_credentials", "message": self.generic_error, "fields": None}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if user.requires_second_factor:
            request.session.flush()
            request.session["pending_2fa_user"] = str(user.id)
            data = _issue_and_send(user.phone, OTPChallenge.Purpose.LOGIN)
            return Response({"otp_required": True, "phone_display": display_phone(user.phone), **data})
        return self._complete(request, user)

    @staticmethod
    def _complete(request, user):
        login(request, user, backend="apps.accounts.backends.PhoneOrEmailBackend")
        request.session["second_factor_ok"] = True
        user.register_successful_login(audit.client_ip(request))
        audit.log(request, "auth.admin_login" if user.is_platform_admin else "auth.login", user, actor=user)
        return Response(user_payload(user))


class LoginVerifySerializer(serializers.Serializer):
    challenge_id = serializers.UUIDField()
    code = serializers.CharField(max_length=6)


class LoginVerifyView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        s = LoginVerifySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = User.objects.filter(id=request.session.get("pending_2fa_user")).first()
        if user is None:
            raise serializers.ValidationError("Your sign-in session expired. Please sign in again.")
        challenge = _verify_challenge(s.validated_data["challenge_id"], s.validated_data["code"], user.phone, OTPChallenge.Purpose.LOGIN)
        challenge.consume()
        request.session.pop("pending_2fa_user", None)
        return LoginView._complete(request, user)


class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        if request.user.is_authenticated:
            audit.log(request, "auth.logout", request.user)
        logout(request)
        return Response({"ok": True})


class MeSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(required=False, allow_blank=True)
    preferred_language = serializers.ChoiceField(choices=["en", "bn"], required=False)
    two_factor_enabled = serializers.BooleanField(required=False)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(user_payload(request.user))

    def patch(self, request):
        s = MeSerializer(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        user = request.user
        email = s.validated_data.get("email")
        if email and User.objects.filter(email__iexact=email).exclude(pk=user.pk).exists():
            raise serializers.ValidationError({"email": ["This email is already in use."]})
        for k, v in s.validated_data.items():
            setattr(user, k, (v or None) if k == "email" else v)
        user.save()
        audit.log(request, "account.updated", user, fields=list(s.validated_data.keys()))
        return Response(user_payload(user))


class PasswordResetSerializer(serializers.Serializer):
    phone = serializers.CharField()
    challenge_id = serializers.UUIDField()
    code = serializers.CharField(max_length=6)
    new_password = serializers.CharField()

    def validate_phone(self, v):
        return phone_field(v)


class PasswordResetView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        s = PasswordResetSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        user = User.objects.filter(phone=d["phone"]).first()
        if user is None:
            raise serializers.ValidationError({"code": ["Verification code not found. Request a new code."]})
        challenge = _verify_challenge(d["challenge_id"], d["code"], d["phone"], OTPChallenge.Purpose.RESET)
        try:
            password_validation.validate_password(d["new_password"], user)
        except Exception as e:
            raise serializers.ValidationError({"new_password": list(getattr(e, "messages", [str(e)]))})
        user.set_password(d["new_password"])
        user.failed_login_count, user.locked_until = 0, None
        user.save()
        challenge.consume()
        audit.log(request, "auth.password_reset", user, actor=user)
        return Response({"ok": True})


class PasswordChangeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        current, new = request.data.get("current_password", ""), request.data.get("new_password", "")
        user = request.user
        if not user.check_password(current):
            raise serializers.ValidationError({"current_password": ["Current password is incorrect."]})
        try:
            password_validation.validate_password(new, user)
        except Exception as e:
            raise serializers.ValidationError({"new_password": list(getattr(e, "messages", [str(e)]))})
        user.set_password(new)
        user.save()
        from django.contrib.auth import update_session_auth_hash

        update_session_auth_hash(request, user)
        audit.log(request, "auth.password_changed", user)
        return Response({"ok": True})
