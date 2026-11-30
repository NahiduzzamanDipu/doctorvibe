from apps.billing.services import subscription_state
from apps.platform.models import get_setting

from .models import AWAITING_STATUSES, VerificationStatus


def workspace_state(doctor):
    """Single source of truth for what a doctor may do. Used by API permissions and the UI."""
    user = doctor.user
    sub = subscription_state(doctor)
    verification_ok = doctor.is_verified or (
        bool(get_setting("allow_workspace_before_verification")) and doctor.verification_status in AWAITING_STATUSES
    )
    sub_ok = sub["status"] in ("active", "grace")
    can_write = bool(user.phone_verified_at) and sub_ok and verification_ok and not doctor.is_suspended

    if not user.phone_verified_at:
        step = "phone"
    elif not doctor.profile_complete():
        step = "profile"
    elif doctor.verification_status in (VerificationStatus.DRAFT, VerificationStatus.INFO_REQUIRED):
        step = "verification"
    elif sub["status"] == "none":
        step = "plan"
    elif doctor.default_chamber_id is None and not doctor.chambers.exists():
        step = "setup"
    else:
        step = "done"

    reasons = []
    if doctor.is_suspended or doctor.verification_status == VerificationStatus.SUSPENDED:
        reasons.append("Account suspended. Contact support.")
    if not sub_ok:
        reasons.append("No active subscription.")
    if not verification_ok and not doctor.is_suspended:
        reasons.append("Professional verification pending.")

    return {
        "onboarding_step": step,
        "can_write": can_write,
        "read_only": not can_write,
        "read_only_reasons": reasons,
        "verification_status": doctor.verification_status,
        "is_verified": doctor.is_verified,
        "subscription": sub,
    }
