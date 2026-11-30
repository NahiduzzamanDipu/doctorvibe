"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, FilePlus2, FileText, Paperclip, Pencil, Stethoscope, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, CardHeader, Dialog, EmptyState, ErrorState, Field, Input, LinkButton, Select, Spinner, Tabs, Textarea, statusTone } from "@/components/ui";
import { ApiError, api, del, errorMessage, get, patch, post } from "@/lib/api";
import { fmtDate, fmtDateTime } from "@/lib/format";
import type { Patient } from "@/lib/types";

type Event = {
  type: "visit" | "follow_up" | "document";
  at: string;
  id?: string;
  visit_type?: string;
  chamber?: string;
  complaints?: { text: string; duration: string }[];
  vitals?: { bp: string; pulse: number | null; temperature_f: string | null; spo2: number | null; weight_kg: string | null };
  prescription?: { id: string; rx_number: string; status: string; diagnosis: string[]; medicines: string[]; investigations: string[]; advice: string; follow_up_date: string | null } | null;
  status?: string;
  reason?: string;
  category?: string;
  title?: string;
};
type Timeline = { events: Event[]; latest_diagnosis: string[]; current_medications: string[]; latest_prescription_id: string | null; allergies: { substance: string; severity: string; reaction: string }[] };
type Doc = { id: string; category: string; title: string; mime: string; original_name: string; size: number; notes: string; created_at: string };

export default function PatientProfile() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<"timeline" | "documents" | "details">("timeline");
  const [editing, setEditing] = useState(false);
  const p = useQuery({ queryKey: ["patient", id], queryFn: () => get<Patient>(`/patients/${id}/`) });
  const t = useQuery({ queryKey: ["timeline", id], queryFn: () => get<Timeline>(`/patients/${id}/timeline/`) });

  if (p.isLoading) return <Spinner />;
  if (!p.data) return <ErrorState error={p.error} onRetry={() => p.refetch()} />;
  const pt = p.data;

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="flex flex-wrap items-start gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-full bg-brand-50 text-lg font-semibold text-brand">
            {pt.full_name.split(" ").map((x) => x[0]).slice(0, 2).join("")}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">{pt.full_name}</h1>
            <p className="mt-0.5 text-sm text-muted">
              {pt.patient_code} · {[pt.age_display, pt.gender, pt.blood_group].filter(Boolean).join(" · ")}
              {pt.phone_display && <> · <a href={`tel:${pt.phone}`} className="text-brand">{pt.phone_display}</a></>}
            </p>
            {pt.allergies.length > 0 && (
              <p className="mt-2 flex flex-wrap gap-1.5">
                {pt.allergies.map((a) => <Badge key={a.id} tone="danger"><AlertTriangle className="size-3" /> {a.substance}{a.severity !== "unknown" ? ` (${a.severity})` : ""}</Badge>)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}><Pencil className="size-4" /> Edit</Button>
            <LinkButton href={`/app/rx/new?patient=${pt.id}`}><FilePlus2 className="size-4" /> New visit</LinkButton>
          </div>
        </div>
        {t.data && (t.data.latest_diagnosis.length > 0 || t.data.current_medications.length > 0) && (
          <div className="mt-4 grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Latest diagnosis</p>
              <p className="mt-1">{t.data.latest_diagnosis.join(", ") || "—"}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Last prescribed</p>
              <p className="mt-1 text-ink-2">{t.data.current_medications.join(" · ") || "—"}</p>
              {t.data.latest_prescription_id && <Link href={`/app/prescriptions/${t.data.latest_prescription_id}`} className="mt-1 inline-block text-xs font-medium text-brand">View previous prescription →</Link>}
            </div>
          </div>
        )}
      </Card>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "timeline", label: "History" },
          { id: "documents", label: "Documents & reports" },
          { id: "details", label: "Details & allergies" },
        ]}
      />

      {tab === "timeline" && (
        <Card>
          {t.isLoading ? <Spinner /> : t.isError ? <ErrorState error={t.error} onRetry={() => t.refetch()} /> : !t.data?.events.length ? (
            <EmptyState icon={<Stethoscope className="size-5" />} title="No visits yet" body="Start a visit to build this patient's history." action={<LinkButton href={`/app/rx/new?patient=${pt.id}`}>Start visit</LinkButton>} />
          ) : (
            <ol className="relative px-5 py-4">
              <span aria-hidden className="absolute bottom-6 left-[29px] top-6 w-px bg-line" />
              {t.data.events.map((e, i) => (
                <li key={i} className="relative flex gap-4 py-3">
                  <span className="z-[1] mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-line bg-surface text-brand">
                    {e.type === "visit" ? <FileText className="size-3.5" /> : e.type === "follow_up" ? <CalendarClock className="size-3.5" /> : <Paperclip className="size-3.5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted">{e.type === "follow_up" ? fmtDate(e.at) : fmtDateTime(e.at)}{e.chamber && ` · ${e.chamber}`}</p>
                    {e.type === "visit" && (
                      <div className="mt-1 rounded-xl border border-line p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-medium">{e.prescription?.diagnosis.join(", ") || e.complaints?.map((c) => c.text).join(", ") || "Visit"}</p>
                          {e.prescription && (
                            <Link href={e.prescription.status === "draft" ? "#" : `/app/prescriptions/${e.prescription.id}`}>
                              <Badge tone={statusTone(e.prescription.status)}>{e.prescription.rx_number || e.prescription.status}</Badge>
                            </Link>
                          )}
                        </div>
                        {!!e.complaints?.length && <p className="mt-1 text-sm text-ink-2">C/C: {e.complaints.map((c) => `${c.text}${c.duration ? ` (${c.duration})` : ""}`).join(", ")}</p>}
                        {e.vitals && (e.vitals.bp || e.vitals.pulse) && (
                          <p className="tabular mt-1 text-xs text-muted">{[e.vitals.bp && `BP ${e.vitals.bp}`, e.vitals.pulse && `P ${e.vitals.pulse}`, e.vitals.temperature_f && `T ${e.vitals.temperature_f}°F`, e.vitals.spo2 && `SpO₂ ${e.vitals.spo2}%`, e.vitals.weight_kg && `${e.vitals.weight_kg} kg`].filter(Boolean).join(" · ")}</p>
                        )}
                        {!!e.prescription?.medicines.length && <p className="mt-2 text-sm">℞ {e.prescription.medicines.join(" · ")}</p>}
                        {!!e.prescription?.investigations.length && <p className="mt-1 text-xs text-muted">Inv: {e.prescription.investigations.join(", ")}</p>}
                      </div>
                    )}
                    {e.type === "follow_up" && <p className="mt-0.5 text-sm">Follow-up {e.reason && `— ${e.reason}`} <Badge tone={statusTone(e.status || "")}>{e.status}</Badge></p>}
                    {e.type === "document" && <p className="mt-0.5 text-sm">Uploaded {e.title} <Badge>{e.category}</Badge></p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}
      {tab === "documents" && <Documents patientId={pt.id} />}
      {tab === "details" && <Details patient={pt} />}

      <Dialog open={editing} onClose={() => setEditing(false)} title="Edit patient">
        <EditPatient patient={pt} onDone={() => setEditing(false)} />
      </Dialog>
    </div>
  );
}

function EditPatient({ patient, onDone }: { patient: Patient; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    full_name: patient.full_name, phone: patient.phone_display.replace("-", ""), alt_phone: patient.alt_phone, gender: patient.gender,
    age_years: patient.age_years?.toString() || "", date_of_birth: patient.date_of_birth || "", blood_group: patient.blood_group, address: patient.address,
    emergency_contact_name: patient.emergency_contact_name, emergency_contact_phone: patient.emergency_contact_phone, past_history: patient.past_history, notes: patient.notes,
  });
  const [err, setErr] = useState<ApiError | null>(null);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await patch(`/patients/${patient.id}/`, { ...f, age_years: f.age_years ? Number(f.age_years) : null, date_of_birth: f.date_of_birth || null });
      qc.invalidateQueries({ queryKey: ["patient", patient.id] });
      toast("success", "Patient updated");
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    }
  };
  const fields: [string, string, string?][] = [
    ["full_name", "Name"], ["phone", "Phone", "tel"], ["alt_phone", "Alternative phone", "tel"], ["age_years", "Age (years)", "numeric"],
    ["date_of_birth", "Date of birth", "date"], ["address", "Address"], ["emergency_contact_name", "Emergency contact"], ["emergency_contact_phone", "Emergency phone", "tel"],
  ];
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      {fields.map(([k, label, kind]) => (
        <Field key={k} label={label} error={err?.fieldError(k)}>
          {(fid) => <Input id={fid} type={kind === "date" ? "date" : "text"} inputMode={kind === "tel" ? "tel" : kind === "numeric" ? "numeric" : undefined} value={(f as Record<string, string>)[k]} onChange={(e) => set(k, e.target.value)} />}
        </Field>
      ))}
      <Field label="Gender">{(fid) => <Select id={fid} value={f.gender} onChange={(e) => set("gender", e.target.value)}><option value="">—</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></Select>}</Field>
      <Field label="Blood group" error={err?.fieldError("blood_group")}>{(fid) => <Select id={fid} value={f.blood_group} onChange={(e) => set("blood_group", e.target.value)}><option value="">—</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => <option key={b}>{b}</option>)}</Select>}</Field>
      <Field label="Past medical history" className="sm:col-span-2">{(fid) => <Textarea id={fid} value={f.past_history} onChange={(e) => set("past_history", e.target.value)} />}</Field>
      <Field label="Notes" className="sm:col-span-2">{(fid) => <Textarea id={fid} value={f.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
      <div className="sm:col-span-2"><Button type="submit">Save changes</Button></div>
    </form>
  );
}

function Details({ patient }: { patient: Patient }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [a, setA] = useState({ substance: "", reaction: "", severity: "unknown" });
  const add = async () => {
    try {
      await post(`/patients/${patient.id}/allergies/`, a);
      setA({ substance: "", reaction: "", severity: "unknown" });
      qc.invalidateQueries({ queryKey: ["patient", patient.id] });
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const remove = async (aid: string) => {
    await del(`/patients/${patient.id}/allergies/${aid}/`).catch((e) => toast("error", errorMessage(e)));
    qc.invalidateQueries({ queryKey: ["patient", patient.id] });
  };
  const rows: [string, string][] = [
    ["Address", patient.address], ["Alternative phone", patient.alt_phone], ["Emergency contact", [patient.emergency_contact_name, patient.emergency_contact_phone].filter(Boolean).join(" · ")],
    ["Date of birth", patient.date_of_birth ? fmtDate(patient.date_of_birth) : ""], ["Past history", patient.past_history], ["Notes", patient.notes], ["Registered", fmtDate(patient.created_at)],
  ];
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Patient details" />
        <dl className="divide-y divide-line text-sm">
          {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[140px_1fr] gap-3 px-5 py-2.5"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v || "—"}</dd></div>)}
        </dl>
      </Card>
      <Card>
        <CardHeader title="Allergies" sub="Shown as a warning in the prescription builder." />
        <ul className="divide-y divide-line">
          {patient.allergies.map((x) => (
            <li key={x.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
              <span><b>{x.substance}</b> {x.reaction && `— ${x.reaction}`} <Badge tone={x.severity === "severe" ? "danger" : "warning"}>{x.severity}</Badge></span>
              <button onClick={() => remove(x.id)} aria-label={`Remove ${x.substance}`} className="text-muted hover:text-danger"><Trash2 className="size-4" /></button>
            </li>
          ))}
          {!patient.allergies.length && <li className="px-5 py-4 text-sm text-muted">No known allergies recorded.</li>}
        </ul>
        <div className="grid gap-2 border-t border-line p-4 sm:grid-cols-[1fr_1fr_120px_auto]">
          <Input placeholder="Substance" aria-label="Allergy substance" value={a.substance} onChange={(e) => setA({ ...a, substance: e.target.value })} />
          <Input placeholder="Reaction" aria-label="Reaction" value={a.reaction} onChange={(e) => setA({ ...a, reaction: e.target.value })} />
          <Select aria-label="Severity" value={a.severity} onChange={(e) => setA({ ...a, severity: e.target.value })}>
            <option value="unknown">Unknown</option><option value="mild">Mild</option><option value="moderate">Moderate</option><option value="severe">Severe</option>
          </Select>
          <Button onClick={add} disabled={!a.substance.trim()}>Add</Button>
        </div>
      </Card>
    </div>
  );
}

function Documents({ patientId }: { patientId: string }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ["pdocs", patientId], queryFn: () => get<{ results: Doc[] }>("/patient-documents/", { patient: patientId }) });
  const [category, setCategory] = useState("lab");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("patient", patientId);
    fd.append("category", category);
    fd.append("title", title);
    fd.append("file", file);
    try {
      await api("/patient-documents/", { method: "POST", body: fd });
      setTitle("");
      q.refetch();
      toast("success", "Document uploaded");
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-2 border-b border-line p-4">
        <Field label="Category">{(fid) => <Select id={fid} value={category} onChange={(e) => setCategory(e.target.value)}><option value="lab">Lab report</option><option value="imaging">Imaging report</option><option value="prescription">Previous prescription</option><option value="referral">Referral</option><option value="other">Other</option></Select>}</Field>
        <Field label="Title (optional)" className="min-w-48 flex-1">{(fid) => <Input id={fid} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. CBC 12 Nov" />}</Field>
        <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-600">
          <Upload className="size-4" /> {busy ? "Uploading…" : "Upload file"}
          <input type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
      </div>
      {q.isLoading ? <Spinner /> : !q.data?.results.length ? (
        <EmptyState icon={<Paperclip className="size-5" />} title="No documents" body="Upload lab reports, imaging or referral letters (PDF or image, max 8 MB)." />
      ) : (
        <ul className="divide-y divide-line">
          {q.data.results.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{d.title || d.original_name}</span>
                <span className="text-xs text-muted">{d.category} · {(d.size / 1024).toFixed(0)} KB · {fmtDate(d.created_at)}</span>
              </span>
              <a href={`/api/v1/patient-documents/${d.id}/file/`} target="_blank" rel="noopener" className="font-medium text-brand">Open</a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
