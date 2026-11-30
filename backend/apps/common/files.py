"""Upload validation by magic bytes (not the client-supplied content type)."""
from django.conf import settings
from rest_framework import serializers

SIGNATURES = {
    "application/pdf": [b"%PDF-"],
    "image/png": [b"\x89PNG\r\n\x1a\n"],
    "image/jpeg": [b"\xff\xd8\xff"],
    "image/webp": [b"RIFF"],
}
IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp"}
DOCUMENT_TYPES = IMAGE_TYPES | {"application/pdf"}


def sniff_mime(f) -> str | None:
    pos = f.tell() if hasattr(f, "tell") else 0
    head = f.read(16)
    f.seek(pos)
    for mime, sigs in SIGNATURES.items():
        for sig in sigs:
            if head.startswith(sig):
                if mime == "image/webp" and head[8:12] != b"WEBP":
                    continue
                return mime
    return None


def validate_upload(f, allowed=DOCUMENT_TYPES, max_bytes=None):
    max_bytes = max_bytes or settings.MAX_UPLOAD_BYTES
    if f.size > max_bytes:
        raise serializers.ValidationError(f"File is too large (max {max_bytes // (1024 * 1024)} MB).")
    mime = sniff_mime(f)
    if mime not in allowed:
        raise serializers.ValidationError("Unsupported file type. Allowed: PDF, PNG, JPEG, WEBP.")
    return mime
