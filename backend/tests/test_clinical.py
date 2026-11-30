import uuid

import pytest
from rest_framework.test import APIClient

from apps.followups.models import FollowUp
from apps.prescriptions.models import Prescription
from tests.conftest import client_for, make_doctor

pytestmark = pytest.mark.django_db


def new_patient(c, **kw):
    r = c.post("/api/v1/patients/", {"full_name": "Abdul Karim", "phone": "01711223344", "age_years": 42, "gender": "male", **kw}, format="json")
    assert r.status_code == 201, r.data
    return r.data


def draft(c, patient_id, client_id=None, **kw):
    client_id = client_id or str(uuid.uuid4())
    body = {"patient": patient_id, "chief_complaints": [{"text": "Fever", "duration": "3 days"}], "bp_systolic": 120, "bp_diastolic": 80,
            "diagnosis": ["Viral fever"], "items": [{"medicine_name": "Tab. Napa 500 mg", "dose": "1+1+1", "duration": "5 days", "timing": "after meal"}],
            "advice": "Plenty of fluids", **kw}
    return client_id, c.put(f"/api/v1/prescriptions/drafts/{client_id}/", body, format="json")


def test_patient_codes_and_phone_lookup_scoped_to_doctor(dclient, doctor):
    p = new_patient(dclient)
    assert p["patient_code"] == "P-00001" and p["phone"] == "+8801711223344"
    other = client_for(make_doctor(name="Dr. Other").user)
    new_patient(other)  # same phone, different doctor
    for raw in ("01711223344", "+8801711223344", "8801711223344"):
        r = dclient.get("/api/v1/patients/lookup/", {"phone": raw})
        assert [m["id"] for m in r.data["matches"]] == [p["id"]]
    assert dclient.get("/api/v1/patients/", {"q": "1122"}).data["count"] == 1
    assert dclient.get("/api/v1/patients/", {"q": "P-00001"}).data["count"] == 1


def test_cross_doctor_isolation(dclient):
    p = new_patient(dclient)
    _, r = draft(dclient, p["id"])
    rx_id = r.data["id"]
    intruder = client_for(make_doctor(name="Dr. Intruder").user)
    assert intruder.get(f"/api/v1/patients/{p['id']}/").status_code == 404
    assert intruder.get(f"/api/v1/patients/{p['id']}/timeline/").status_code == 404
    assert intruder.get(f"/api/v1/prescriptions/{rx_id}/").status_code == 404
    assert intruder.post(f"/api/v1/prescriptions/{rx_id}/finalize/").status_code == 404
    # cannot attach someone else's patient to a draft
    _, r = draft(intruder, p["id"])
    assert r.status_code == 400
    assert intruder.get("/api/v1/patients/").data["count"] == 0


def test_draft_sync_idempotent_and_conflicts(dclient):
    p = new_patient(dclient)
    cid, r = draft(dclient, p["id"])
    assert r.status_code == 201 and r.data["version"] == 1 and r.data["status"] == "draft"
    _, r2 = draft(dclient, p["id"], cid, base_version=1, advice="Rest")
    assert r2.status_code == 200 and r2.data["version"] == 2
    # lost-response retry of the same payload is accepted without conflict
    _, r3 = draft(dclient, p["id"], cid, base_version=1, advice="Rest")
    assert r3.status_code == 200 and r3.data["version"] == 2
    # stale edit from another device conflicts and returns server copy
    _, r4 = draft(dclient, p["id"], cid, base_version=1, advice="Different")
    assert r4.status_code == 409 and r4.data["server"]["advice"] == "Rest"
    assert Prescription.objects.filter(client_id=cid).count() == 1


def test_finalize_verify_share_and_lock(dclient, chamber):
    p = new_patient(dclient)
    cid, r = draft(dclient, p["id"], follow_up_date="2030-01-15", follow_up_note="Review with CBC")
    rx_id = r.data["id"]
    f = dclient.post(f"/api/v1/prescriptions/{rx_id}/finalize/", {"version": 1}, format="json")
    assert f.status_code == 200, f.data
    assert f.data["status"] == "finalized" and f.data["rx_number"].startswith("RX-") and f.data["verify_code"]
    assert FollowUp.objects.filter(prescription_id=rx_id, status="pending").exists()
    # finalized drafts cannot be edited or re-finalized
    _, r2 = draft(dclient, p["id"], cid, base_version=1)
    assert r2.status_code == 409
    assert dclient.post(f"/api/v1/prescriptions/{rx_id}/finalize/").status_code == 409

    anon = APIClient()
    v = anon.get(f"/api/v1/public/verify/{f.data['verify_code']}/")
    assert v.status_code == 200 and v.data["valid"] is True and v.data["integrity"] == "intact"
    assert "items" not in v.data and "Abdul" not in str(v.data)  # minimal disclosure
    assert anon.get("/api/v1/public/verify/NOTREAL123/").status_code == 404

    # tampering is detected
    Prescription.objects.filter(pk=rx_id).update(advice="Tampered")
    assert anon.get(f"/api/v1/public/verify/{f.data['verify_code']}/").data["integrity"] == "mismatch"
    Prescription.objects.filter(pk=rx_id).update(advice="Plenty of fluids")

    s = dclient.post(f"/api/v1/prescriptions/{rx_id}/shares/", {"expires_in_hours": 24}, format="json")
    assert s.status_code == 201
    shared = anon.get(f"/api/v1/public/rx/{s.data['token']}/")
    assert shared.status_code == 200 and shared.data["items"][0]["medicine_name"] == "Tab. Napa 500 mg"
    dclient.post(f"/api/v1/prescriptions/{rx_id}/shares/{s.data['id']}/revoke/")
    assert anon.get(f"/api/v1/public/rx/{s.data['token']}/").status_code == 410


def test_finalize_requires_content(dclient):
    p = new_patient(dclient)
    _, r = draft(dclient, p["id"], diagnosis=[], items=[], advice="")
    assert dclient.post(f"/api/v1/prescriptions/{r.data['id']}/finalize/").status_code == 400


def test_clone_and_timeline(dclient):
    p = new_patient(dclient)
    _, r = draft(dclient, p["id"])
    dclient.post(f"/api/v1/prescriptions/{r.data['id']}/finalize/")
    c = dclient.post(f"/api/v1/prescriptions/{r.data['id']}/clone/", {"mode": "medicines"}, format="json")
    assert c.status_code == 201 and c.data["status"] == "draft" and c.data["diagnosis"] == []
    assert c.data["items"][0]["medicine_name"] == "Tab. Napa 500 mg"
    t = dclient.get(f"/api/v1/patients/{p['id']}/timeline/").data
    assert t["latest_diagnosis"] == ["Viral fever"] and len([e for e in t["events"] if e["type"] == "visit"]) == 2


def test_void_and_discard(dclient):
    p = new_patient(dclient)
    _, r = draft(dclient, p["id"])
    assert dclient.delete(f"/api/v1/prescriptions/{r.data['id']}/").status_code == 204
    _, r = draft(dclient, p["id"])
    dclient.post(f"/api/v1/prescriptions/{r.data['id']}/finalize/")
    assert dclient.delete(f"/api/v1/prescriptions/{r.data['id']}/").status_code == 409
    assert dclient.post(f"/api/v1/prescriptions/{r.data['id']}/void/", {"reason": "Wrong patient"}, format="json").data["status"] == "void"


def test_vitals_validation(dclient):
    p = new_patient(dclient)
    _, r = draft(dclient, p["id"], spo2=140)
    assert r.status_code == 400 and "spo2" in r.data["error"]["fields"]


def test_appointments_serials_and_queue(dclient, chamber):
    p = new_patient(dclient)
    a1 = dclient.post("/api/v1/appointments/", {"chamber": str(chamber.id), "patient": p["id"], "date": "2030-01-01"}, format="json")
    a2 = dclient.post("/api/v1/appointments/", {"chamber": str(chamber.id), "patient": p["id"], "date": "2030-01-01", "kind": "walk_in"}, format="json")
    assert (a1.data["serial_no"], a2.data["serial_no"]) == (1, 2)
    assert a1.data["fee"] == "800.00"
    assert a2.data["status"] == "waiting"
    bad = dclient.post(f"/api/v1/appointments/{a1.data['id']}/transition/", {"status": "completed"}, format="json")
    assert bad.status_code == 400
    ok = dclient.post(f"/api/v1/appointments/{a1.data['id']}/transition/", {"status": "waiting"}, format="json")
    assert ok.data["status"] == "waiting"
    assert dclient.get("/api/v1/appointments/queue/").status_code == 200


def test_chamber_schedule_validation(dclient):
    r = dclient.post("/api/v1/chambers/", {"name": "Chamber A", "schedules": [{"weekday": 0, "start_time": "18:00", "end_time": "17:00"}]}, format="json")
    assert r.status_code == 400
    r = dclient.post("/api/v1/chambers/", {"name": "Chamber A", "schedules": [{"weekday": 0, "start_time": "17:00", "end_time": "21:00"}]}, format="json")
    assert r.status_code == 201 and r.data["is_default"] is True


def test_followup_buckets(dclient):
    p = new_patient(dclient)
    dclient.post("/api/v1/follow-ups/", {"patient": p["id"], "due_date": "2020-01-01", "reason": "BP check"}, format="json")
    assert dclient.get("/api/v1/follow-ups/", {"bucket": "overdue"}).data["count"] == 1
    assert dclient.get("/api/v1/follow-ups/summary/").data["overdue"] == 1


def test_design_validation_and_single_default(dclient):
    r1 = dclient.post("/api/v1/prescription-designs/", {"name": "A4 Modern", "page_size": "A4"}, format="json")
    assert r1.status_code == 201
    r2 = dclient.post("/api/v1/prescription-designs/", {"name": "A5 Pad", "page_size": "A5", "pad_mode": True, "is_default": True}, format="json")
    designs = dclient.get("/api/v1/prescription-designs/").data
    assert sum(1 for d in designs if d["is_default"]) == 1
    assert dclient.post("/api/v1/prescription-designs/", {"primary_color": "red"}, format="json").status_code == 400


def test_dashboard_and_reports_real_counts(dclient):
    d = dclient.get("/api/v1/doctor/dashboard/").data
    assert d["today"]["patients"] == 0 and d["totals"]["patients"] == 0
    p = new_patient(dclient)
    _, r = draft(dclient, p["id"])
    dclient.post(f"/api/v1/prescriptions/{r.data['id']}/finalize/")
    d = dclient.get("/api/v1/doctor/dashboard/").data
    assert d["today"]["prescriptions"] == 1 and d["today"]["patients"] == 1
    rep = dclient.get("/api/v1/doctor/reports/").data
    assert rep["prescriptions"] == 1 and rep["top_diagnoses"][0]["diagnosis"] == "viral fever"
