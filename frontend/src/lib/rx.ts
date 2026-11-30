import type { DraftData, Patient, Prescription, RxItem } from "./types";

export const FREQUENCIES = ["1+0+1", "1+1+1", "0+0+1", "1+0+0", "0+1+0", "1+1+1+1", "½+0+½", "SOS", "Once weekly", "Stat"];
export const DURATIONS = ["3 days", "5 days", "7 days", "10 days", "14 days", "1 month", "2 months", "3 months", "Continue"];
export const TIMINGS = ["after meal", "before meal", "with meal", "empty stomach", "at bedtime"];
export const DOSES = ["1 tab", "2 tabs", "½ tab", "1 cap", "1 tsf", "2 tsf", "½ tsf", "5 ml", "10 ml", "1 puff", "2 puffs", "1 drop", "2 drops"];

export function emptyItem(): RxItem {
  return { medicine: null, medicine_name: "", generic_name: "", dose: "", frequency: "", duration: "", quantity: "", route: "", timing: "", instructions: "" };
}

export function emptyDraft(p: Patient, chamber: string | null, language: "en" | "bn" = "en"): DraftData {
  return {
    patient: p.id,
    chamber,
    design: null,
    visit_type: "new",
    language,
    weight_kg: "",
    height_cm: "",
    bp_systolic: "",
    bp_diastolic: "",
    pulse: "",
    temperature_f: "",
    spo2: "",
    respiratory_rate: "",
    chief_complaints: [],
    history_present: "",
    past_history: p.past_history || "",
    drug_history: "",
    allergy_history: p.allergies.map((a) => a.substance).join(", "),
    examination: "",
    notes: "",
    diagnosis: [],
    differential_diagnosis: [],
    investigations: [],
    advice: "",
    non_pharm: "",
    follow_up_date: "",
    follow_up_note: "",
    items: [],
  };
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export function draftFromServer(rx: Prescription): DraftData {
  return {
    patient: rx.patient.id,
    chamber: (rx as unknown as { chamber: string | null }).chamber,
    appointment: (rx as unknown as { appointment: string | null }).appointment,
    design: (rx as unknown as { design: string | null }).design,
    visit_type: rx.visit_type,
    language: rx.language,
    weight_kg: s(rx.weight_kg),
    height_cm: s(rx.height_cm),
    bp_systolic: s(rx.bp_systolic),
    bp_diastolic: s(rx.bp_diastolic),
    pulse: s(rx.pulse),
    temperature_f: s(rx.temperature_f),
    spo2: s(rx.spo2),
    respiratory_rate: s(rx.respiratory_rate),
    chief_complaints: rx.chief_complaints || [],
    history_present: rx.history_present || "",
    past_history: rx.past_history || "",
    drug_history: rx.drug_history || "",
    allergy_history: rx.allergy_history || "",
    examination: rx.examination || "",
    notes: rx.notes || "",
    diagnosis: rx.diagnosis || [],
    differential_diagnosis: rx.differential_diagnosis || [],
    investigations: rx.investigations || [],
    advice: rx.advice || "",
    non_pharm: rx.non_pharm || "",
    follow_up_date: rx.follow_up_date || "",
    follow_up_note: rx.follow_up_note || "",
    items: rx.items || [],
  };
}

const num = (v: string) => (v.trim() === "" ? null : v.trim());

/** Normalises the local form into the API payload (empty strings -> null, blank rows dropped). */
export function draftPayload(d: DraftData, baseVersion: number | null) {
  return {
    ...d,
    base_version: baseVersion,
    weight_kg: num(d.weight_kg),
    height_cm: num(d.height_cm),
    bp_systolic: num(d.bp_systolic),
    bp_diastolic: num(d.bp_diastolic),
    pulse: num(d.pulse),
    temperature_f: num(d.temperature_f),
    spo2: num(d.spo2),
    respiratory_rate: num(d.respiratory_rate),
    follow_up_date: d.follow_up_date || null,
    chief_complaints: d.chief_complaints.filter((c) => c.text.trim()),
    investigations: d.investigations.filter((i) => i.name.trim()),
    diagnosis: d.diagnosis.filter((x) => x.trim()),
    items: d.items.filter((i) => i.medicine_name.trim()),
  };
}
