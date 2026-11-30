"""DEVELOPMENT/DEMO ONLY. Refuses to run unless DEBUG=True.

Creates: a super admin, three subscription plans with DEMO prices, reference taxonomies and a small
set of DEMO medicines (data_quality=unverified, import_source=demo-seed) so the search can be tried.
Demo medicines are well-known Bangladeshi brands but have NOT been verified against DGDA records.
Replace them with an officially sourced catalogue before any real use.
"""
from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User
from apps.billing.models import Plan
from apps.medicines.models import DosageForm, Generic, Manufacturer, Medicine, MedicineGroup
from apps.platform.models import PlatformSetting

DEMO_MEDICINES = [
    # brand, generic, manufacturer, strength, form, groups
    ("Napa", "Paracetamol", "Beximco Pharmaceuticals Ltd.", "500 mg", "Tablet", ["Analgesics", "Antipyretics"]),
    ("Napa Extra", "Paracetamol + Caffeine", "Beximco Pharmaceuticals Ltd.", "500 mg+65 mg", "Tablet", ["Analgesics"]),
    ("Napa", "Paracetamol", "Beximco Pharmaceuticals Ltd.", "120 mg/5 ml", "Suspension", ["Analgesics", "Antipyretics"]),
    ("Ace", "Paracetamol", "Square Pharmaceuticals Ltd.", "500 mg", "Tablet", ["Analgesics", "Antipyretics"]),
    ("Seclo", "Omeprazole", "Square Pharmaceuticals Ltd.", "20 mg", "Capsule", ["Antacids & PPIs"]),
    ("Seclo", "Omeprazole", "Square Pharmaceuticals Ltd.", "40 mg", "Capsule", ["Antacids & PPIs"]),
    ("Losectil", "Omeprazole", "Eskayef Pharmaceuticals Ltd.", "20 mg", "Capsule", ["Antacids & PPIs"]),
    ("Zimax", "Azithromycin", "Square Pharmaceuticals Ltd.", "500 mg", "Tablet", ["Antibiotics"]),
    ("Azithrocin", "Azithromycin", "Beximco Pharmaceuticals Ltd.", "500 mg", "Tablet", ["Antibiotics"]),
    ("Fexo", "Fexofenadine Hydrochloride", "Square Pharmaceuticals Ltd.", "120 mg", "Tablet", ["Antihistamines"]),
    ("Rupa", "Rupatadine", "Incepta Pharmaceuticals Ltd.", "10 mg", "Tablet", ["Antihistamines"]),
    ("Naprosyn", "Naproxen", "Radiant Pharmaceuticals Ltd.", "500 mg", "Tablet", ["NSAIDs", "Analgesics"]),
    ("Clofenac", "Diclofenac Sodium", "Square Pharmaceuticals Ltd.", "50 mg", "Tablet", ["NSAIDs", "Analgesics"]),
    ("Amdocal", "Amlodipine", "Beximco Pharmaceuticals Ltd.", "5 mg", "Tablet", ["Antihypertensives"]),
    ("Comet", "Metformin Hydrochloride", "Square Pharmaceuticals Ltd.", "500 mg", "Tablet", ["Antidiabetics"]),
    ("Ceevit", "Vitamin C", "Square Pharmaceuticals Ltd.", "250 mg", "Tablet", ["Vitamins & Minerals"]),
    ("Sultolin", "Salbutamol", "Square Pharmaceuticals Ltd.", "2 mg/5 ml", "Syrup", ["Bronchodilators"]),
]


class Command(BaseCommand):
    help = "Seed DEMO data for local development (DEBUG only)."

    def add_arguments(self, parser):
        parser.add_argument("--admin-phone", default="01700000000")
        parser.add_argument("--admin-password", default=None)

    def handle(self, *args, **opts):
        if not settings.DEBUG:
            raise CommandError("seed_demo only runs with DEBUG=True.")
        call_command("bootstrap_reference")
        pw = opts["admin_password"]
        if not User.objects.filter(phone="+88" + opts["admin_phone"]).exists():
            if not pw:
                raise CommandError("Pass --admin-password for the demo admin account.")
            User.objects.create_superuser(opts["admin_phone"], pw, full_name="Demo Super Admin")
            self.stdout.write("Created demo super admin.")
        plans = [
            ("monthly", "Monthly", 30, "1000.00", 1),
            ("half-yearly", "Half-Yearly", 182, "5400.00", 2),
            ("yearly", "Yearly", 365, "9600.00", 3),
        ]
        for code, name, days, price, order in plans:
            Plan.objects.update_or_create(code=code, defaults={
                "name": name, "period": {"monthly": "monthly", "half-yearly": "half_yearly", "yearly": "yearly"}[code],
                "duration_days": days, "price": price, "sort_order": order, "is_active": True,
                "description": "DEMO price — configure real pricing in Admin › Plans.",
                "limits": {"chambers": 5, "prescriptions_per_month": None, "assistants": 2, "storage_mb": 2048},
                "features": ["Unlimited patients", "Prescription designer", "Medicine search", "QR verification", "Offline drafts"],
                "support_level": "Standard",
            })
        PlatformSetting.objects.update_or_create(key="best_value_plan_code", defaults={"value": "yearly"})
        forms = {f.name: f for f in DosageForm.objects.all()}
        made = 0
        for brand, generic, mfr, strength, form, groups in DEMO_MEDICINES:
            g = Generic.objects.filter(normalized=generic.lower()).first() or Generic.objects.create(name=generic)
            m_ = Manufacturer.objects.filter(normalized=mfr.lower()).first() or Manufacturer.objects.create(name=mfr)
            key = Medicine.make_dedupe_key(brand, strength, form, mfr)
            if Medicine.objects.filter(dedupe_key=key).exists():
                continue
            med = Medicine(brand_name=brand, generic=g if "+" not in generic else None, generic_text=generic, manufacturer=m_,
                           strength=strength, dosage_form=forms[form], data_quality="unverified", import_source="demo-seed")
            med.save()
            med.groups.set([MedicineGroup.objects.get(normalized=n.lower()) for n in groups])
            med.refresh_search_text()
            made += 1
        self.stdout.write(self.style.WARNING(f"Seeded {made} DEMO medicines (unverified). Plans use DEMO prices."))
