"""Production-safe reference taxonomies (dosage forms, starter medicine groups).
These are structural lists, not medicine data. Idempotent."""
from django.core.management.base import BaseCommand

from apps.medicines.models import DosageForm, MedicineGroup

FORMS = [
    ("Tablet", "Tab.", "tab,tabs"),
    ("Capsule", "Cap.", "cap,caps"),
    ("Syrup", "Syp.", "syp,syr"),
    ("Suspension", "Susp.", "susp"),
    ("Injection", "Inj.", "inj"),
    ("Drop", "Drop", "drops,eye drop,ear drop"),
    ("Cream", "Cream", "crm"),
    ("Ointment", "Oint.", "oint"),
    ("Gel", "Gel", ""),
    ("Suppository", "Supp.", "supp"),
    ("Inhaler", "Inh.", "inh,puff"),
    ("Nebuliser Solution", "Neb.", "neb,nebulizer"),
    ("Oral Solution", "Sol.", "sol"),
    ("Powder", "Powder", "sachet"),
    ("Lotion", "Lotion", ""),
    ("Spray", "Spray", "nasal spray"),
]
GROUPS = [
    ("Analgesics", "Pain relief"),
    ("NSAIDs", "Non-steroidal anti-inflammatory drugs"),
    ("Antibiotics", "Antibacterial agents"),
    ("Antihistamines", "H1 receptor antagonists"),
    ("Antacids & PPIs", "Acid suppression"),
    ("Antihypertensives", "Blood pressure lowering"),
    ("Antidiabetics", "Glucose lowering"),
    ("Vitamins & Minerals", "Supplements"),
    ("Antipyretics", "Fever reduction"),
    ("Bronchodilators", "Airway relief"),
]


class Command(BaseCommand):
    help = "Create standard dosage forms and starter medicine groups (idempotent)."

    def handle(self, *args, **opts):
        for name, abbr, aliases in FORMS:
            obj = DosageForm.objects.filter(normalized=name.lower()).first() or DosageForm(name=name)
            obj.abbreviation, obj.aliases = abbr, aliases
            obj.save()
        for name, desc in GROUPS:
            if not MedicineGroup.objects.filter(normalized=name.lower()).exists():
                MedicineGroup.objects.create(name=name, description=desc)
        self.stdout.write(self.style.SUCCESS(f"{len(FORMS)} dosage forms, {len(GROUPS)} groups ensured."))
