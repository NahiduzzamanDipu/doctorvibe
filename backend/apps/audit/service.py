import ipaddress

from .models import AuditLog


def client_ip(request):
    if request is None:
        return None
    # Render's Cloudflare edge overwrites CF-Connecting-IP with the client IP.
    # X-Forwarded-For is an appended chain and its leftmost value is caller-controlled.
    value = request.META.get("HTTP_CF_CONNECTING_IP") or request.META.get("REMOTE_ADDR")
    if not value:
        return None
    try:
        return str(ipaddress.ip_address(value.strip()))
    except ValueError:
        return None


def log(request, action, target=None, actor=None, **metadata):
    user = actor or (getattr(request, "user", None) if request else None)
    if user is not None and not getattr(user, "is_authenticated", False):
        user = None
    return AuditLog.objects.create(
        actor=user,
        actor_label=str(user) if user else "system",
        action=action,
        target_type=target.__class__.__name__ if target is not None else "",
        target_id=str(getattr(target, "pk", "")) if target is not None else "",
        metadata=metadata,
        ip=client_ip(request),
        user_agent=(request.META.get("HTTP_USER_AGENT", "")[:300] if request else ""),
    )
