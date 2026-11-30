import itertools
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.billing.models import Plan, Subscription
from apps.chambers.models import Chamber
from apps.doctors.models import DoctorProfile
from apps.medicines.models import DosageForm, Generic, Manufacturer, Medicine, MedicineGroup

_phones = itertools.count(11000000)


def next_phone():
    return f"017{next(_phones):08d}"


@pytest.fixture
def plan(db):
    return Plan.objects.create(code="monthly", name="Monthly", period="monthly", duration_days=30, price="1000.00",
                               limits={"chambers": 3})


@pytest.fixture
def yearly_plan(db):
    return Plan.objects.create(code="yearly", name="Yearly", period="yearly", duration_days=365, price="9600.00")


def make_doctor(verified=True, subscribed=True, plan=None, name="Dr. Test"):
    user = User.objects.create_user(next_phone(), "Str0ng-Passw0rd!", full_name=name, phone_verified_at=timezone.now())
    d = DoctorProfile.objects.create(
        user=user, bmdc_reg_no=f"A-{user.phone[-5:]}", primary_degree="MBBS", category="gp",
        qualifications="MBBS", verification_status="verified" if verified else "draft",
    )
    d.set_nid("1234567890")
    d.save()
    if subscribed:
        plan = plan or Plan.objects.get_or_create(code="monthly", defaults=dict(name="Monthly", period="monthly", duration_days=30, price="1000.00"))[0]
        Subscription.objects.create(doctor=d, plan=plan, starts_at=timezone.now() - timedelta(days=1), ends_at=timezone.now() + timedelta(days=29))
    return d


def client_for(user, second_factor=True):
    c = APIClient()
    c.force_login(user)
    if second_factor:
        s = c.session
        s["second_factor_ok"] = True
        s.save()
    return c


@pytest.fixture
def doctor(db):
    return make_doctor()


@pytest.fixture
def dclient(doctor):
    return client_for(doctor.user)


@pytest.fixture
def chamber(doctor):
    c = Chamber.objects.create(doctor=doctor, name="Popular Diagnostic, Dhanmondi", consultation_fee="800")
    doctor.default_chamber = c
    doctor.save()
    return c


@pytest.fixture
def admin_user(db):
    return User.objects.create_superuser("01799999999", "Adm1n-Passw0rd!", full_name="Super Admin")


@pytest.fixture
def aclient(admin_user):
    return client_for(admin_user)


@pytest.fixture
def catalogue(db):
    tab = DosageForm.objects.create(name="Tablet", abbreviation="Tab.", aliases="tab")
    cap = DosageForm.objects.create(name="Capsule", abbreviation="Cap.", aliases="cap")
    nsaid = MedicineGroup.objects.create(name="NSAIDs")
    abx = MedicineGroup.objects.create(name="Antibiotics")
    bx = Manufacturer.objects.create(name="Beximco")
    sq = Manufacturer.objects.create(name="Square")
    para, ome, azi, nap = (Generic.objects.create(name=n) for n in ["Paracetamol", "Omeprazole", "Azithromycin", "Naproxen"])
    meds = {}
    for key, brand, gen, mfr, strength, form, groups in [
        ("napa", "Napa", para, bx, "500 mg", tab, []),
        ("seclo20", "Seclo", ome, sq, "20 mg", cap, []),
        ("seclo40", "Seclo", ome, sq, "40 mg", cap, []),
        ("zimax", "Zimax", azi, sq, "500 mg", tab, [abx]),
        ("naprosyn", "Naprosyn", nap, sq, "500 mg", tab, [nsaid]),
    ]:
        m = Medicine(brand_name=brand, generic=gen, manufacturer=mfr, strength=strength, dosage_form=form)
        m.save()
        if groups:
            m.groups.set(groups)
            m.refresh_search_text()
        meds[key] = m
    return meds
