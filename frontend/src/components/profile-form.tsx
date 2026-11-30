"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { ApiError, api, del, errorMessage, get, patch } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useToast } from "./providers";
import { Alert, Button, Checkbox, Field, Input, Select, Spinner, Textarea } from "./ui";

export type Profile = {
  id: string;
  full_name: string;
  bmdc_reg_no: string;
  primary_degree: string;
  primary_degree_institution: string;
  primary_degree_year: number | null;
  qualifications: string;
  category: string;
  specialty: string;
  designation: string;
  workplace: string;
  bio: string;
  nid_masked: string;
  verification_status: string;
  verification_note_to_doctor: string;
  accuracy_confirmed_at: string | null;
  prescription_language: string;
};

const LOCKED = new Set(["submitted", "pending_review", "in_progress", "verified", "suspended"]);

export function ProfileForm({ onSaved, showConfirm = false }: { onSaved?: () => void; showConfirm?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["profile"], queryFn: () => get<Profile>("/doctor/profile/") });
  const [form, setForm] = useState<Partial<Profile> & { nid?: string; confirm_accuracy?: boolean }>({});
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  if (q.isLoading) return <Spinner />;
  if (!q.data) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  const p = { ...q.data, ...form };
  const locked = LOCKED.has(q.data.verification_status);
  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await patch("/doctor/profile/", form);
      setForm({});
      await Promise.all([qc.invalidateQueries({ queryKey: ["profile"] }), qc.invalidateQueries({ queryKey: ["me"] })]);
      toast("success", "Profile saved");
      onSaved?.();
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fe = (k: string) => err?.fieldError(k);

  return (
    <form onSubmit={save} className="space-y-5" noValidate>
      {locked && (
        <Alert tone="brand">
          BMDC number, degree and NID are locked while your verification is under review or complete. Contact support to correct them.
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" error={fe("full_name")} required>
          {(id) => <Input id={id} value={p.full_name} onChange={(e) => set("full_name", e.target.value)} />}
        </Field>
        <Field label="BMDC registration number" hint="As printed on your BMDC certificate, e.g. A-12345" error={fe("bmdc_reg_no")} required>
          {(id, d) => <Input id={id} aria-describedby={d} disabled={locked} value={p.bmdc_reg_no} onChange={(e) => set("bmdc_reg_no", e.target.value)} />}
        </Field>
        <Field label="Primary medical degree" hint="Your degree is separate from your BMDC registration." error={fe("primary_degree")} required>
          {(id, d) => (
            <Select id={id} aria-describedby={d} disabled={locked} value={p.primary_degree} onChange={(e) => set("primary_degree", e.target.value)}>
              <option value="">Select</option>
              <option value="MBBS">MBBS</option>
              <option value="BDS">BDS</option>
            </Select>
          )}
        </Field>
        <Field label="Degree institution" error={fe("primary_degree_institution")}>
          {(id) => <Input id={id} value={p.primary_degree_institution} onChange={(e) => set("primary_degree_institution", e.target.value)} placeholder="e.g. Dhaka Medical College" />}
        </Field>
        <Field label="Degree year" error={fe("primary_degree_year")}>
          {(id) => <Input id={id} inputMode="numeric" value={p.primary_degree_year ?? ""} onChange={(e) => set("primary_degree_year", e.target.value ? Number(e.target.value) : null)} />}
        </Field>
        <Field label="Doctor category" error={fe("category")} required>
          {(id) => (
            <Select id={id} value={p.category} onChange={(e) => set("category", e.target.value)}>
              <option value="">Select</option>
              <option value="gp">General practitioner</option>
              <option value="specialist">Specialist</option>
              <option value="consultant">Consultant</option>
              <option value="dental">Dental surgeon</option>
              <option value="other">Other</option>
            </Select>
          )}
        </Field>
        <Field label="Qualifications (as printed on prescriptions)" hint="e.g. MBBS, FCPS (Medicine)" error={fe("qualifications")} className="sm:col-span-2">
          {(id, d) => <Input id={id} aria-describedby={d} value={p.qualifications} onChange={(e) => set("qualifications", e.target.value)} />}
        </Field>
        <Field label="Specialty" error={fe("specialty")}>
          {(id) => <Input id={id} value={p.specialty} onChange={(e) => set("specialty", e.target.value)} placeholder="e.g. Medicine" />}
        </Field>
        <Field label="Designation" error={fe("designation")}>
          {(id) => <Input id={id} value={p.designation} onChange={(e) => set("designation", e.target.value)} placeholder="e.g. Assistant Professor" />}
        </Field>
        <Field label="Workplace" error={fe("workplace")} className="sm:col-span-2">
          {(id) => <Input id={id} value={p.workplace} onChange={(e) => set("workplace", e.target.value)} placeholder="e.g. Sir Salimullah Medical College Hospital" />}
        </Field>
        <Field
          label="National ID (NID)"
          hint={q.data.nid_masked ? `On file: ${q.data.nid_masked}. Encrypted and never shown to anyone else.` : "10, 13 or 17 digits. Encrypted at rest; only masked digits are ever displayed."}
          error={fe("nid")}
          required
          className="sm:col-span-2"
        >
          {(id, d) => (
            <Input id={id} aria-describedby={d} disabled={locked} inputMode="numeric" autoComplete="off" value={form.nid ?? ""}
              placeholder={q.data.nid_masked ? "Enter to replace" : "NID number"} onChange={(e) => set("nid", e.target.value)} />
          )}
        </Field>
        <Field label="Professional bio (optional)" className="sm:col-span-2">
          {(id) => <Textarea id={id} value={p.bio} onChange={(e) => set("bio", e.target.value)} />}
        </Field>
      </div>
      {showConfirm && !q.data.accuracy_confirmed_at && (
        <Checkbox
          checked={!!form.confirm_accuracy}
          onChange={(e) => set("confirm_accuracy", e.target.checked)}
          label="I confirm that this professional information is accurate and belongs to me."
        />
      )}
      <Button type="submit" loading={busy} disabled={!Object.keys(form).length}>Save profile</Button>
    </form>
  );
}

type Doc = { id: string; kind: string; original_name: string; size: number; created_at: string };
const DOC_KINDS = [
  { id: "bmdc_certificate", label: "BMDC registration certificate", required: true },
  { id: "degree_certificate", label: "MBBS / BDS degree certificate", required: false },
  { id: "nid_front", label: "NID — front", required: false },
  { id: "nid_back", label: "NID — back", required: false },
];

export function VerificationDocuments({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["vdocs"], queryFn: () => get<Doc[]>("/doctor/verification/documents/") });
  const [busy, setBusy] = useState<string | null>(null);

  const upload = async (kind: string, file?: File) => {
    if (!file) return;
    setBusy(kind);
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", file);
    try {
      await api("/doctor/verification/documents/", { method: "POST", body: fd });
      toast("success", "Document uploaded");
      qc.invalidateQueries({ queryKey: ["vdocs"] });
      qc.invalidateQueries({ queryKey: ["verification"] });
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (id: string) => {
    try {
      await del(`/doctor/verification/documents/${id}/`);
      qc.invalidateQueries({ queryKey: ["vdocs"] });
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  if (q.isLoading) return <Spinner />;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {DOC_KINDS.map((k) => {
        const docs = (q.data || []).filter((d) => d.kind === k.id);
        return (
          <li key={k.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {k.label} {k.required && <span className="text-danger">*</span>}
              </p>
              {docs.map((d) => (
                <p key={d.id} className="mt-1 flex items-center gap-2 text-xs text-muted">
                  <FileCheck2 className="size-3.5 text-success" /> <span className="truncate">{d.original_name}</span> · {fmtDate(d.created_at)}
                  {editable && (
                    <button onClick={() => remove(d.id)} className="text-danger hover:underline" aria-label={`Remove ${d.original_name}`}>
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </p>
              ))}
            </div>
            {editable && (
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-3 text-sm hover:bg-sunken">
                <Upload className="size-4" /> {busy === k.id ? "Uploading…" : docs.length ? "Add another" : "Upload"}
                <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(k.id, e.target.files?.[0])} />
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );
}
