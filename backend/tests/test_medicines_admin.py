import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.audit.models import AuditLog
from apps.medicines.models import Medicine
from apps.medicines.search import search_medicines
from tests.conftest import client_for, make_doctor

pytestmark = pytest.mark.django_db


def names(results):
    return [f"{m.brand_name} {m.strength}" for m in results]


def test_search_scenarios(catalogue):
    assert names(search_medicines("Napa"))[0] == "Napa 500 mg"
    assert set(names(search_medicines("Paracetamol"))) == {"Napa 500 mg"}
    assert names(search_medicines("NSAID")) == ["Naprosyn 500 mg"]
    assert names(search_medicines("Omeprazole 20")) == ["Seclo 20 mg"]
    assert names(search_medicines("Tab Azithro")) == ["Zimax 500 mg"]
    assert names(search_medicines("Cap Azithro")) == []
    assert set(names(search_medicines("square 500"))) == {"Zimax 500 mg", "Naprosyn 500 mg"}
    assert names(search_medicines("sec")) == ["Seclo 20 mg", "Seclo 40 mg"]


def test_inactive_and_custom_medicines_scoped(catalogue):
    catalogue["napa"].status = "inactive"
    catalogue["napa"].save()
    assert search_medicines("Napa") == []
    d1, d2 = make_doctor(), make_doctor(name="Dr. Two")
    c1 = client_for(d1.user)
    assert c1.post("/api/v1/medicines/custom/", {"brand_name": "MyMix", "strength": "10 mg"}, format="json").status_code == 201
    assert [m.brand_name for m in search_medicines("mymix", doctor=d1)] == ["MyMix"]
    assert search_medicines("mymix", doctor=d2) == []


def test_search_api_and_favorites(catalogue, dclient):
    r = dclient.get("/api/v1/medicines/search/", {"q": "seclo"})
    assert r.status_code == 200 and r.data["results"][0]["form_abbr"] == "Cap."
    mid = r.data["results"][1]["id"]
    assert dclient.post(f"/api/v1/medicines/{mid}/favorite/", {"favorite": True}, format="json").data["is_favorite"]
    assert dclient.get("/api/v1/medicines/quick/").data["favorites"][0]["id"] == mid


CSV = (
    "Brand Name,Generic,Company,Strength,Form,Groups\n"
    "Napa,Paracetamol,Beximco,500 mg,Tablet,Analgesics\n"  # existing -> update (adds group only) / unchanged fields
    "Fexo,Fexofenadine,Square,120mg,Tablet,Antihistamines\n"  # create
    "Fexo,Fexofenadine,Square,120 MG,tablet,\n"  # duplicate within file
    ",NoBrand,X,1 mg,Tablet,\n"  # error
    "Rupa,Rupatadine,Incepta,10 mg,Tablet,\n"  # create
)


def upload(aclient, content=CSV, name="meds.csv"):
    r = aclient.post("/api/v1/admin/imports/", {"file": SimpleUploadedFile(name, content.encode(), "text/csv"), "source_label": "Test list"})
    assert r.status_code == 201, r.data
    return r.data


def test_import_preview_confirm_and_rollback(catalogue, aclient):
    before = Medicine.objects.count()
    job = upload(aclient)
    assert job["status"] == "preview_ready"
    assert (job["create_count"], job["duplicate_in_file_count"], job["error_count"]) == (2, 1, 1)
    assert Medicine.objects.count() == before  # nothing written before confirmation
    errs = aclient.get(f"/api/v1/admin/imports/{job['id']}/rows/", {"action": "error"}).data
    assert errs["results"][0]["errors"][0]["field"] == "brand_name"
    # stale confirmation is refused
    assert aclient.post(f"/api/v1/admin/imports/{job['id']}/confirm/", {"mode": "create_only", "expected_changes": 99}, format="json").status_code == 409
    r = aclient.post(f"/api/v1/admin/imports/{job['id']}/confirm/", {"mode": "create_only", "expected_changes": 2}, format="json")
    assert r.data["status"] == "completed"
    assert Medicine.objects.count() == before + 2
    fexo = Medicine.objects.get(brand_name="Fexo")
    assert fexo.import_source == "Test list" and fexo.data_quality == "unverified"
    assert search_medicines("Antihistamine")[0].brand_name == "Fexo"
    assert aclient.get(f"/api/v1/admin/imports/{job['id']}/error_report/").status_code == 200
    assert aclient.post(f"/api/v1/admin/imports/{job['id']}/rollback/").data["status"] == "rolled_back"
    assert Medicine.objects.count() == before


def test_import_update_mode_and_rollback_restores(catalogue, aclient):
    csv = "brand_name,generic,manufacturer,strength,dosage_form,keywords\nNapa,Paracetamol,Beximco,500 mg,Tablet,fever pain\n"
    job = upload(aclient, csv)
    assert job["update_count"] == 1 and job["create_count"] == 0
    aclient.post(f"/api/v1/admin/imports/{job['id']}/confirm/", {"mode": "create_and_update", "expected_changes": 1}, format="json")
    napa = Medicine.objects.get(pk=catalogue["napa"].pk)
    assert napa.keywords == "fever pain"
    aclient.post(f"/api/v1/admin/imports/{job['id']}/rollback/")
    napa.refresh_from_db()
    assert napa.keywords == ""


def test_import_create_only_never_overwrites(catalogue, aclient):
    csv = "brand_name,generic,manufacturer,strength,dosage_form,keywords\nNapa,Paracetamol,Beximco,500 mg,Tablet,changed\n"
    job = upload(aclient, csv)
    aclient.post(f"/api/v1/admin/imports/{job['id']}/confirm/", {"mode": "create_only", "expected_changes": 0}, format="json")
    assert Medicine.objects.get(pk=catalogue["napa"].pk).keywords == ""


def test_import_xlsx(catalogue, aclient, tmp_path):
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.append(["Brand", "Generic", "Manufacturer", "Strength", "Dosage Form"])
    ws.append(["Monas", "Montelukast", "ACME", "10 mg", "Tablet"])
    path = tmp_path / "m.xlsx"
    wb.save(path)
    r = aclient.post("/api/v1/admin/imports/", {"file": SimpleUploadedFile("m.xlsx", path.read_bytes())})
    assert r.data["create_count"] == 1, r.data


def test_admin_medicine_crud_and_duplicate_guard(catalogue, aclient):
    r = aclient.post("/api/v1/admin/medicines/", {"brand_name": "Napa", "generic_name": "Paracetamol", "manufacturer_name": "Beximco", "strength": "500 mg", "dosage_form_name": "Tablet"}, format="json")
    assert r.status_code == 400  # duplicate
    r = aclient.post("/api/v1/admin/medicines/", {"brand_name": "Napa", "generic_name": "Paracetamol", "manufacturer_name": "Beximco", "strength": "665 mg", "dosage_form_name": "Tablet", "group_names": ["Analgesics"]}, format="json")
    assert r.status_code == 201 and r.data["groups"] == ["Analgesics"]
    assert aclient.post("/api/v1/admin/medicines/", {"brand_name": "X", "data_quality": "verified"}, format="json").status_code == 400
    assert aclient.delete(f"/api/v1/admin/medicines/{r.data['id']}/").status_code == 204
    assert Medicine.objects.get(pk=r.data["id"]).status == "archived"


def test_admin_permissions_and_roles(dclient, admin_user):
    assert dclient.get("/api/v1/admin/dashboard/").status_code == 403
    from apps.accounts.models import User

    verifier = User.objects.create_user("01788888888", "Ver1fier-Pass!", full_name="V", role="admin", admin_level="verifier")
    vc = client_for(verifier)
    assert vc.get("/api/v1/admin/doctors/").status_code == 200
    assert vc.get("/api/v1/admin/payments/").status_code == 403
    assert vc.get("/api/v1/admin/settings/").status_code == 403


def test_admin_never_sees_patients(aclient, dclient):
    dclient.post("/api/v1/patients/", {"full_name": "Secret Patient"}, format="json")
    assert aclient.get("/api/v1/patients/").status_code == 403


def test_audit_log_is_immutable_and_chain_verifies(aclient, doctor):
    aclient.post(f"/api/v1/admin/doctors/{doctor.id}/verification/", {"action": "note", "internal_note": "Checked BMDC site"}, format="json")
    log = AuditLog.objects.first()
    with pytest.raises(RuntimeError):
        log.save()
    with pytest.raises(RuntimeError):
        log.delete()
    assert aclient.get("/api/v1/admin/audit-logs/verify/").data["intact"] is True


def test_nid_reveal_requires_reason_and_is_audited(aclient, doctor):
    assert aclient.post(f"/api/v1/admin/doctors/{doctor.id}/reveal-nid/", {}, format="json").status_code == 400
    r = aclient.post(f"/api/v1/admin/doctors/{doctor.id}/reveal-nid/", {"reason": "Mismatch with uploaded NID image"}, format="json")
    assert r.data["nid"] == "1234567890"
    assert AuditLog.objects.filter(action="admin.nid_revealed").exists()
    detail = aclient.get(f"/api/v1/admin/doctors/{doctor.id}/").data
    assert "1234567890" not in str(detail)


def test_reject_requires_message_and_duplicate_bmdc_flagged(aclient):
    d1 = make_doctor(verified=False)
    d1.verification_status = "submitted"
    d1.save()
    d2 = make_doctor(verified=False, name="Dr. Copy")
    d2.bmdc_reg_no = d1.bmdc_reg_no
    d2.save()
    assert aclient.post(f"/api/v1/admin/doctors/{d1.id}/verification/", {"action": "reject"}, format="json").status_code == 400
    assert aclient.get(f"/api/v1/admin/doctors/{d1.id}/").data["duplicates"]["bmdc"][0]["id"] == str(d2.id)


def test_plan_admin_and_settings(aclient):
    r = aclient.post("/api/v1/admin/plans/", {"code": "monthly", "name": "Monthly", "period": "monthly", "duration_days": 30, "price": "1000", "promo_price": "1200"}, format="json")
    assert r.status_code == 400
    r = aclient.post("/api/v1/admin/plans/", {"code": "monthly", "name": "Monthly", "period": "monthly", "duration_days": 30, "price": "1000"}, format="json")
    assert r.status_code == 201
    assert aclient.patch("/api/v1/admin/settings/", {"grace_period_days": "x"}, format="json").status_code == 400
    assert aclient.patch("/api/v1/admin/settings/", {"grace_period_days": 5}, format="json").data["grace_period_days"] == 5
