"""Bangladesh mobile number normalisation.

Accepts 01XXXXXXXXX, +8801XXXXXXXXX, 8801XXXXXXXXX, 008801XXXXXXXXX (spaces/dashes allowed).
Canonical storage form: +8801XXXXXXXXX. Display form: 01XXX-XXXXXX.
"""
import re

_BD_MOBILE = re.compile(r"^01[3-9]\d{8}$")


class InvalidPhone(ValueError):
    pass


def _digits(raw: str) -> str:
    return re.sub(r"\D", "", raw or "")


def normalize_bd_phone(raw: str) -> str:
    d = _digits(raw)
    if d.startswith("00880"):
        d = d[4:]
    elif d.startswith("880"):
        d = d[2:]
    if not _BD_MOBILE.match(d):
        raise InvalidPhone("Enter a valid Bangladesh mobile number (e.g. 01712345678).")
    return "+88" + d


def is_valid_bd_phone(raw: str) -> bool:
    try:
        normalize_bd_phone(raw)
        return True
    except InvalidPhone:
        return False


def display_phone(canonical: str) -> str:
    if not canonical:
        return ""
    local = canonical[3:] if canonical.startswith("+88") else canonical
    return f"{local[:5]}-{local[5:]}" if len(local) == 11 else local


def phone_search_fragment(raw: str) -> str:
    """Digits usable for partial matching against the canonical form (drops 88 / 0 prefixes)."""
    d = _digits(raw)
    if d.startswith("880"):
        d = d[3:]
    elif d.startswith("0"):
        d = d[1:]
    return d
