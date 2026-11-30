"""Medicine search tuned for Bangladeshi prescribing habits.

Query tokens are AND-ed against a denormalised `search_text`. Dosage-form shorthands used on
Bangladeshi prescriptions (tab, cap, syp, inj, susp, supp, drop, oint) are expanded so that
"Tab Azithro" matches Azithromycin tablets, and "Omeprazole 20" matches 20 mg products.
Results are ranked: brand prefix > generic prefix > group/other matches, then doctor usage.
Works on SQLite and PostgreSQL (add pg_trgm GIN index on search_text in production).
"""
import re

from django.db.models import Case, IntegerField, Q, Value, When

from .models import DoctorMedicinePreference, Medicine, norm

FORM_ALIASES = {
    "tab": "tablet",
    "tabs": "tablet",
    "cap": "capsule",
    "caps": "capsule",
    "syp": "syrup",
    "syr": "syrup",
    "inj": "injection",
    "susp": "suspension",
    "supp": "suppository",
    "drop": "drop",
    "drops": "drop",
    "oint": "ointment",
    "crm": "cream",
    "sol": "solution",
    "neb": "nebuliser",
    "inh": "inhaler",
}


def tokenize(query: str):
    q = norm(query)
    # split "500mg" -> "500", "mg" so strengths match normalised '500 mg'
    q = re.sub(r"(\d)(mg|mcg|g|ml|iu|%)\b", r"\1 \2", q)
    tokens = [t for t in re.split(r"[\s,+]+", q) if t]
    return tokens[:6]


def token_q(token: str) -> Q:
    alias = FORM_ALIASES.get(token.rstrip("."))
    if alias:
        return Q(search_text__contains=f" {alias}") | Q(search_text__contains=f" {token.rstrip('.')} ")
    if token.isdigit():
        # numeric tokens should match a whole number prefix: '20' must not match '200'
        return Q(search_text__regex=rf"(^|[^0-9.]){re.escape(token)}([^0-9]|$)")
    return Q(search_text__contains=token)


def search_medicines(query: str, doctor=None, limit=20, include_inactive=False):
    tokens = tokenize(query)
    if not tokens:
        return Medicine.objects.none()
    qs = Medicine.objects.select_related("generic", "manufacturer", "dosage_form").prefetch_related("groups")
    if not include_inactive:
        qs = qs.filter(status=Medicine.Status.ACTIVE)
    qs = qs.filter(Q(owner__isnull=True) | Q(owner=doctor)) if doctor else qs.filter(owner__isnull=True)
    for t in tokens:
        qs = qs.filter(token_q(t))

    lead = next((t for t in tokens if t not in FORM_ALIASES and not t.isdigit()), tokens[0])
    qs = qs.annotate(
        rank=Case(
            When(brand_name__iexact=lead, then=Value(0)),
            When(brand_name__istartswith=lead, then=Value(1)),
            When(generic__normalized__startswith=lead, then=Value(2)),
            When(generic_text__icontains=lead, then=Value(3)),
            default=Value(4),
            output_field=IntegerField(),
        )
    )
    results = list(qs.order_by("rank", "brand_name", "strength")[: limit * 3])
    if doctor and results:
        prefs = {
            p.medicine_id: p
            for p in DoctorMedicinePreference.objects.filter(doctor=doctor, medicine_id__in=[m.id for m in results])
        }
        for m in results:
            p = prefs.get(m.id)
            m.is_favorite = bool(p and p.is_favorite)
            m.use_count = p.use_count if p else 0
        results.sort(key=lambda m: (m.rank, -int(m.is_favorite), -m.use_count, m.brand_name.lower(), m.strength))
    return results[:limit]
