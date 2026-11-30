"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  CloudOff,
  Eye,
  History,
  Loader2,
  Pill,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/providers";
import { RxSheet, SheetPreview, type SheetData } from "@/components/rx-sheet";
import { Alert, Badge, Button, Card, Dialog, Input, LinkButton, Select, Spinner, Textarea, cx } from "@/components/ui";
import { ApiError, api, errorMessage, get, post } from "@/lib/api";
import { draftStore } from "@/lib/draftStore";
import { addDaysISO, fmtDate } from "@/lib/format";
import { DOSES, DURATIONS, FREQUENCIES, TIMINGS, emptyItem } from "@/lib/rx";
import { useDebounced, useMe, useOnline } from "@/lib/session";
import type { Chamber, Design, DraftData, Medicine, Patient, RxItem } from "@/lib/types";
import { useDraftSync, type SyncStatus } from "@/lib/use-draft-sync";

type Timeline = {
  events: { type: string; at: string; prescription?: { id: string; rx_number: string; status: string; diagnosis: string[]; medicines: string[] } | null; complaints?: { text: string }[] }[];
  latest_prescription_id: string | null;
  allergies: { substance: string; severity: string }[];
};

export default function BuilderPage() {
  const { clientId } = useParams<{ clientId: string }>();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const online = useOnline();
  const { data: me } = useMe();
  const sync = useDraftSync(clientId);
  const { data, update, status } = sync;
  const [preview, setPreview] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [removed, setRemoved] = useState<{ item: RxItem; index: number } | null>(null);
  const [showMore, setShowMore] = useState(false);

  const patient = useQuery({ queryKey: ["patient", data?.patient], queryFn: () => get<Patient>(`/patients/${data!.patient}/`), enabled: !!data?.patient });
  const timeline = useQuery({ queryKey: ["timeline", data?.patient], queryFn: () => get<Timeline>(`/patients/${data!.patient}/timeline/`), enabled: !!data?.patient });
  const chambers = useQuery({ queryKey: ["chambers"], queryFn: () => get<Chamber[]>("/chambers/") });
  const designs = useQuery({ queryKey: ["designs"], queryFn: () => get<Design[]>("/prescription-designs/") });

  useEffect(() => {
    if (status === "finalized" && sync.server) router.replace(`/app/prescriptions/${sync.server.id}`);
  }, [status, sync.server, router]);

  const design = useMemo(() => {
    const list = designs.data || [];
    return list.find((d) => d.id === data?.design) || list.find((d) => d.is_default) || null;
  }, [designs.data, data?.design]);

  const sheet: SheetData | null = useMemo(() => {
    if (!data || !me?.doctor) return null;
    const ch = chambers.data?.find((c) => c.id === data.chamber);
    const p = patient.data;
    return {
      ...data,
      status: "draft",
      visit_at: new Date().toISOString(),
      doctor_header: {
        name: me.doctor.full_name,
        qualifications: me.doctor.qualifications || me.doctor.primary_degree,
        specialty: me.doctor.specialty,
        designation: me.doctor.designation,
        workplace: "",
        bmdc_reg_no: me.doctor.bmdc_reg_no,
        is_verified: me.doctor.is_verified,
        chamber: ch ? { name: ch.name, address: ch.address, phone: ch.phone } : null,
      },
      patient: { name: p?.full_name || sync.patientName, code: p?.patient_code, age: p?.age_display, gender: p?.gender ? p.gender[0].toUpperCase() + p.gender.slice(1) : "" },
    };
  }, [data, me, chambers.data, patient.data, sync.patientName]);

  if (status === "loading" || status === "finalized") return <Spinner label="Opening prescription" />;
  if (status === "missing" || !data)
    return (
      <Card className="mx-auto max-w-lg p-8 text-center">
        <p className="font-semibold">This draft isn&apos;t available</p>
        <p className="mt-1 text-sm text-muted">It may have been discarded, or it was saved on another device that hasn&apos;t synced yet.</p>
        <LinkButton href="/app/rx/new" className="mt-5">Start a new prescription</LinkButton>
      </Card>
    );

  const set = <K extends keyof DraftData>(k: K, v: DraftData[K]) => update((d) => ({ ...d, [k]: v }));
  const setItem = (i: number, patch: Partial<RxItem>) => update((d) => ({ ...d, items: d.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const addMedicine = (m: Medicine | string) => {
    const item: RxItem =
      typeof m === "string"
        ? { ...emptyItem(), medicine_name: m }
        : {
            ...emptyItem(),
            medicine: m.id,
            medicine_name: [m.form_abbr, m.brand_name, m.strength].filter(Boolean).join(" "),
            generic_name: m.generic,
            dose: m.defaults?.dose || "",
            frequency: m.defaults?.frequency || "",
            duration: m.defaults?.duration || "",
            instructions: m.defaults?.instructions || "",
          };
    update((d) => ({ ...d, items: [...d.items, item] }));
    setTimeout(() => document.getElementById(`item-${data.items.length}-frequency`)?.focus(), 30);
  };
  const removeItem = (i: number) => {
    setRemoved({ item: data.items[i], index: i });
    update((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }));
  };
  const undoRemove = () => {
    if (!removed) return;
    update((d) => {
      const items = [...d.items];
      items.splice(Math.min(removed.index, items.length), 0, removed.item);
      return { ...d, items };
    });
    setRemoved(null);
  };
  const move = (i: number, dir: -1 | 1) =>
    update((d) => {
      const items = [...d.items];
      const j = i + dir;
      if (j < 0 || j >= items.length) return d;
      [items[i], items[j]] = [items[j], items[i]];
      return { ...d, items };
    });

  const reuseFrom = async (rxId: string) => {
    try {
      const rx = await get<{ items: RxItem[] }>(`/prescriptions/${rxId}/`);
      update((d) => ({ ...d, items: [...d.items, ...rx.items] }));
      toast("success", `Added ${rx.items.length} medicines — review doses before finalizing.`);
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  const canFinalize = online && status === "saved" && !sync.isDirty();
  const finalize = async () => {
    setFinalizing(true);
    try {
      await sync.flush();
      const rx = await post<{ id: string }>(`/prescriptions/${sync.server!.id}/finalize/`, { version: sync.version });
      await draftStore.remove(clientId).catch(() => {});
      qc.invalidateQueries({ queryKey: ["prescriptions"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast("success", "Prescription finalized");
      router.replace(`/app/prescriptions/${rx.id}?new=1`);
    } catch (e) {
      toast("error", errorMessage(e));
      if (e instanceof ApiError && e.status === 409) sync.flush();
    } finally {
      setFinalizing(false);
    }
  };

  const allergies = timeline.data?.allergies || [];
  const prevRx = (timeline.data?.events || []).filter((e) => e.type === "visit" && e.prescription && e.prescription.status === "finalized").slice(0, 4);

  return (
    <div className="-mx-4 -mt-5 md:-mx-8 md:-mt-7">
      {/* Sticky header */}
      <div className="no-print sticky top-14 z-20 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur md:px-8">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">
              {patient.data?.full_name || sync.patientName}
              {patient.data && <span className="ml-2 text-sm font-normal text-muted">{[patient.data.age_display, patient.data.gender, patient.data.patient_code].filter(Boolean).join(" · ")}</span>}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
              <SyncPill status={status} />
              {allergies.length > 0 && (
                <Badge tone="danger"><AlertTriangle className="size-3" /> Allergy: {allergies.map((a) => a.substance).join(", ")}</Badge>
              )}
            </div>
          </div>
          <div className="hidden items-center gap-2 md:flex">
            <Select aria-label="Chamber" value={data.chamber || ""} onChange={(e) => set("chamber", e.target.value || null)} className="h-9 w-48 text-sm">
              <option value="">No chamber</option>
              {chambers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Button variant="secondary" onClick={() => setPreview(true)}><Eye className="size-4" /> Preview</Button>
            <Button onClick={() => setPreview(true)} disabled={!canFinalize}><Check className="size-4" /> Review & finalize</Button>
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-[1280px] gap-5 px-4 pb-32 pt-5 md:px-8 xl:grid-cols-[minmax(0,1fr)_380px] lg:pb-10">
        <div className="min-w-0 space-y-4">
          {sync.conflict && (
            <Alert tone="warning" title="This draft was edited on another device"
              action={<div className="flex gap-2"><Button size="sm" onClick={() => sync.resolveConflict("mine")}>Keep this version</Button><Button size="sm" variant="secondary" onClick={() => sync.resolveConflict("theirs")}>Use the other version</Button></div>}>
              Choose which version to keep. Nothing is lost until you choose.
            </Alert>
          )}
          {status === "error" && <Alert tone="danger" title="Not saved to server">{sync.message} Your draft is kept on this device.</Alert>}

          {/* Complaints + vitals */}
          <Section title="Chief complaints">
            <ComplaintsEditor value={data.chief_complaints} onChange={(v) => set("chief_complaints", v)} />
          </Section>

          <Section title="Vitals">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Vital label="BP (mmHg)">
                <div className="flex items-center gap-1">
                  <Input inputMode="numeric" aria-label="Systolic" placeholder="120" value={data.bp_systolic} onChange={(e) => set("bp_systolic", e.target.value.replace(/\D/g, ""))} />
                  <span className="text-muted">/</span>
                  <Input inputMode="numeric" aria-label="Diastolic" placeholder="80" value={data.bp_diastolic} onChange={(e) => set("bp_diastolic", e.target.value.replace(/\D/g, ""))} />
                </div>
              </Vital>
              <Vital label="Pulse (/min)"><Input inputMode="numeric" value={data.pulse} onChange={(e) => set("pulse", e.target.value.replace(/\D/g, ""))} /></Vital>
              <Vital label="Temp (°F)"><Input inputMode="decimal" value={data.temperature_f} onChange={(e) => set("temperature_f", e.target.value.replace(/[^\d.]/g, ""))} /></Vital>
              <Vital label="SpO₂ (%)"><Input inputMode="numeric" value={data.spo2} onChange={(e) => set("spo2", e.target.value.replace(/\D/g, ""))} /></Vital>
              <Vital label="Weight (kg)"><Input inputMode="decimal" value={data.weight_kg} onChange={(e) => set("weight_kg", e.target.value.replace(/[^\d.]/g, ""))} /></Vital>
              <Vital label="Height (cm)"><Input inputMode="decimal" value={data.height_cm} onChange={(e) => set("height_cm", e.target.value.replace(/[^\d.]/g, ""))} /></Vital>
              <Vital label="Resp. rate"><Input inputMode="numeric" value={data.respiratory_rate} onChange={(e) => set("respiratory_rate", e.target.value.replace(/\D/g, ""))} /></Vital>
              <Vital label="Visit type">
                <Select value={data.visit_type} onChange={(e) => set("visit_type", e.target.value as DraftData["visit_type"])}>
                  <option value="new">New</option>
                  <option value="follow_up">Follow-up</option>
                  <option value="report">Report review</option>
                </Select>
              </Vital>
            </div>
          </Section>

          <Section
            title="History & examination"
            action={<button className="flex items-center gap-1 text-sm text-brand" onClick={() => setShowMore((s) => !s)}>{showMore ? "Hide" : "Show all"} <ChevronDown className={cx("size-4 transition-transform", showMore && "rotate-180")} /></button>}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <LabeledArea label="On examination (O/E)" value={data.examination} onChange={(v) => set("examination", v)} placeholder="e.g. Throat congested, chest clear" />
              <LabeledArea label="History of present illness" value={data.history_present} onChange={(v) => set("history_present", v)} />
              {showMore && (
                <>
                  <LabeledArea label="Past medical history" value={data.past_history} onChange={(v) => set("past_history", v)} />
                  <LabeledArea label="Drug history" value={data.drug_history} onChange={(v) => set("drug_history", v)} />
                  <LabeledArea label="Allergy history" value={data.allergy_history} onChange={(v) => set("allergy_history", v)} />
                  <LabeledArea label="Private notes (not printed)" value={data.notes} onChange={(v) => set("notes", v)} />
                </>
              )}
            </div>
          </Section>

          <Section title="Diagnosis">
            <ChipsInput value={data.diagnosis} onChange={(v) => set("diagnosis", v)} placeholder="Type a diagnosis and press Enter" />
          </Section>

          <Section title="Medicines" action={<TemplateMenu data={data} onApply={(t) => update((d) => ({ ...d, diagnosis: [...d.diagnosis, ...t.diagnosis.filter((x) => !d.diagnosis.includes(x))], items: [...d.items, ...t.items], investigations: [...d.investigations, ...t.investigations], advice: d.advice || t.advice }))} />}>
            <MedicineSearch onPick={addMedicine} />
            {removed && (
              <div className="mt-3 flex items-center justify-between rounded-lg bg-sunken px-3 py-2 text-sm">
                <span>Removed {removed.item.medicine_name}</span>
                <button onClick={undoRemove} className="flex items-center gap-1 font-medium text-brand"><RotateCcw className="size-3.5" /> Undo</button>
              </div>
            )}
            {data.items.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
                Search above to add medicines. Press <kbd className="rounded border border-line px-1">Enter</kbd> to add the highlighted result.
              </p>
            ) : (
              <ol className="mt-3 space-y-2">
                {data.items.map((it, i) => (
                  <ItemRow key={i} i={i} item={it} total={data.items.length} onChange={(p) => setItem(i, p)} onRemove={() => removeItem(i)} onMove={(d) => move(i, d)} />
                ))}
              </ol>
            )}
          </Section>

          <Section title="Investigations">
            <ChipsInput
              value={data.investigations.map((x) => x.name)}
              onChange={(names) => set("investigations", names.map((n) => data.investigations.find((x) => x.name === n) || { name: n, note: "" }))}
              placeholder="e.g. CBC, RBS, Chest X-ray P/A view"
              suggestions={["CBC", "ESR", "RBS", "FBS", "HbA1c", "Serum creatinine", "SGPT", "Lipid profile", "Urine R/E", "Chest X-ray P/A view", "ECG", "USG of whole abdomen", "TSH"]}
            />
          </Section>

          <Section title="Advice & follow-up">
            <div className="space-y-3">
              <Textarea aria-label="Advice" value={data.advice} onChange={(e) => set("advice", e.target.value)} placeholder="Advice for the patient (English or বাংলা)" className="bn min-h-24" />
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink-2">
                  Follow-up date
                  <Input type="date" value={data.follow_up_date} onChange={(e) => set("follow_up_date", e.target.value)} className="w-44" />
                </label>
                {[7, 14, 30].map((n) => (
                  <Button key={n} size="sm" variant="secondary" onClick={() => set("follow_up_date", addDaysISO(n))}>{n === 30 ? "1 month" : `${n} days`}</Button>
                ))}
                {data.follow_up_date && <Button size="sm" variant="ghost" onClick={() => set("follow_up_date", "")}>Clear</Button>}
              </div>
              <Input aria-label="Follow-up note" value={data.follow_up_note} onChange={(e) => set("follow_up_note", e.target.value)} placeholder="Follow-up note, e.g. come with CBC report" />
            </div>
          </Section>
        </div>

        {/* Right rail */}
        <aside className="no-print hidden space-y-4 xl:block">
          <div className="sticky top-[132px] space-y-4">
            <Card className="p-3">
              <p className="mb-2 px-1 text-xs font-medium text-muted">Live preview · {design?.name || "Default design"}</p>
              {sheet && <SheetPreview design={design}><RxSheet data={sheet} design={design} draft /></SheetPreview>}
            </Card>
            <Card>
              <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold"><History className="size-4" /> Previous prescriptions</div>
              {timeline.isLoading ? <Spinner /> : prevRx.length ? (
                <ul className="divide-y divide-line">
                  {prevRx.map((e) => (
                    <li key={e.prescription!.id} className="px-4 py-3 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{fmtDate(e.at)}</span>
                        <Link href={`/app/prescriptions/${e.prescription!.id}`} target="_blank" className="text-xs text-brand">View</Link>
                      </div>
                      {!!e.prescription!.diagnosis.length && <p className="text-xs text-muted">{e.prescription!.diagnosis.join(", ")}</p>}
                      <p className="mt-1 line-clamp-2 text-xs text-ink-2">{e.prescription!.medicines.join(" · ")}</p>
                      {!!e.prescription!.medicines.length && (
                        <button onClick={() => reuseFrom(e.prescription!.id)} className="mt-1.5 text-xs font-medium text-brand">+ Reuse these medicines</button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="px-4 py-6 text-center text-sm text-muted">No previous prescriptions.</p>}
            </Card>
          </div>
        </aside>
      </div>

      {/* Mobile sticky action bar */}
      <div className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
        <div className="flex items-center gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => setPreview(true)}><Eye className="size-4" /> Preview</Button>
          <Button className="flex-1" onClick={() => setPreview(true)} disabled={!canFinalize}><Check className="size-4" /> Finalize</Button>
        </div>
      </div>

      <Dialog
        open={preview}
        onClose={() => setPreview(false)}
        title="Review prescription"
        wide
        footer={
          <>
            <Select aria-label="Design" value={design?.id || ""} onChange={(e) => set("design", e.target.value || null)} className="mr-auto h-10 w-auto">
              {(designs.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              {!designs.data?.length && <option value="">Default design</option>}
            </Select>
            <Button variant="ghost" onClick={() => setPreview(false)}>Keep editing</Button>
            <Button onClick={finalize} loading={finalizing} disabled={!canFinalize}>
              <Check className="size-4" /> Finalize & issue
            </Button>
          </>
        }
      >
        {!canFinalize && (
          <div className="mb-3">
            <Alert tone="warning">
              {!online ? "You're offline. The draft is saved on this device; finalize once you're back online." : "Waiting for the draft to save to the server…"}
            </Alert>
          </div>
        )}
        <p className="mb-3 text-sm text-muted">Check every medicine, dose and duration. Once finalized, the prescription is locked and gets a verification QR code.</p>
        {sheet && <SheetPreview design={design}><RxSheet data={sheet} design={design} draft /></SheetPreview>}
      </Dialog>
    </div>
  );
}

function SyncPill({ status }: { status: SyncStatus }) {
  const map: Record<string, { text: string; cls: string; icon: React.ReactNode }> = {
    saving: { text: "Saving…", cls: "text-muted", icon: <Loader2 className="size-3 animate-spin" /> },
    saved: { text: "Saved", cls: "text-success", icon: <Check className="size-3" /> },
    local: { text: "Saved on this device · sync pending", cls: "text-muted", icon: <Loader2 className="size-3" /> },
    offline: { text: "Offline — saved locally", cls: "text-warning", icon: <CloudOff className="size-3" /> },
    error: { text: "Sync error — saved locally", cls: "text-danger", icon: <AlertTriangle className="size-3" /> },
    conflict: { text: "Version conflict", cls: "text-warning", icon: <AlertTriangle className="size-3" /> },
  };
  const m = map[status];
  if (!m) return null;
  return <span role="status" className={cx("inline-flex items-center gap-1 font-medium", m.cls)}>{m.icon}{m.text} · Draft</span>;
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-brand">{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function Vital({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-[12.5px] font-medium text-ink-2">
      {label}
      {children}
    </label>
  );
}

function LabeledArea({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-[12.5px] font-medium text-ink-2">
      {label}
      <Textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="bn min-h-16 text-sm font-normal" />
    </label>
  );
}

function ComplaintsEditor({ value, onChange }: { value: { text: string; duration: string }[]; onChange: (v: { text: string; duration: string }[]) => void }) {
  const [text, setText] = useState("");
  const [dur, setDur] = useState("");
  const add = () => {
    if (!text.trim()) return;
    onChange([...value, { text: text.trim(), duration: dur.trim() }]);
    setText("");
    setDur("");
    document.getElementById("cc-text")?.focus();
  };
  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2">
          {value.map((c, i) => (
            <li key={i} className="flex items-center gap-1.5 rounded-lg bg-brand-50 py-1 pl-2.5 pr-1 text-sm text-brand">
              {c.text}{c.duration && <span className="text-brand/70">· {c.duration}</span>}
              <button aria-label={`Remove ${c.text}`} onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded p-0.5 hover:bg-brand-100"><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2" onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}>
        <Input id="cc-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Complaint, e.g. Fever" className="bn flex-[2]" aria-label="Complaint" />
        <Input value={dur} onChange={(e) => setDur(e.target.value)} placeholder="for 3 days" className="flex-1" aria-label="Duration" list="cc-durations" />
        <datalist id="cc-durations">{["1 day", "2 days", "3 days", "5 days", "1 week", "2 weeks", "1 month"].map((d) => <option key={d} value={d} />)}</datalist>
        <Button variant="secondary" size="icon" onClick={add} aria-label="Add complaint"><Plus className="size-4" /></Button>
      </div>
    </div>
  );
}

function ChipsInput({ value, onChange, placeholder, suggestions }: { value: string[]; onChange: (v: string[]) => void; placeholder: string; suggestions?: string[] }) {
  const [text, setText] = useState("");
  const add = (t: string) => {
    const v = t.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setText("");
  };
  const listId = useMemo(() => `s-${Math.random().toString(36).slice(2)}`, []);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line-strong bg-surface p-1.5 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15">
        {value.map((v) => (
          <span key={v} className="flex items-center gap-1 rounded-md bg-brand-50 py-1 pl-2 pr-1 text-sm text-brand">
            {v}
            <button aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="rounded p-0.5 hover:bg-brand-100"><X className="size-3.5" /></button>
          </span>
        ))}
        <input
          value={text}
          list={suggestions ? listId : undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => text && add(text)}
          placeholder={value.length ? "" : placeholder}
          aria-label={placeholder}
          className="bn h-8 min-w-40 flex-1 bg-transparent px-1.5 text-[15px] outline-none"
        />
        {suggestions && <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>}
      </div>
    </div>
  );
}

function highlight(text: string, q: string) {
  const tokens = q.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
  if (!tokens.length) return text;
  const re = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return text.split(re).map((part, i) => (re.test(part) ? <mark key={i} className="rounded bg-mint/25 text-inherit">{part}</mark> : <span key={i}>{part}</span>));
}

function MedicineSearch({ onPick }: { onPick: (m: Medicine | string) => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q.trim(), 180);
  const inputRef = useRef<HTMLInputElement>(null);
  const res = useQuery({
    queryKey: ["med-search", dq],
    queryFn: ({ signal }) => api<{ results: Medicine[] }>("/medicines/search/", { query: { q: dq, limit: 12 }, signal }),
    enabled: dq.length >= 2,
    staleTime: 60_000,
  });
  const quick = useQuery({ queryKey: ["med-quick"], queryFn: () => get<{ favorites: Medicine[]; recent: Medicine[] }>("/medicines/quick/") });
  const results = dq.length >= 2 ? res.data?.results || [] : [];
  const pick = (m: Medicine | string) => {
    onPick(m);
    setQ("");
    setActive(0);
    setOpen(false);
  };
  const rows = results.length + (dq.length >= 2 ? 1 : 0);

  return (
    <div className="relative">
      <div className="relative">
        <Pill className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <Input
          ref={inputRef}
          role="combobox"
          aria-expanded={open && rows > 0}
          aria-controls="med-results"
          aria-activedescendant={open ? `med-opt-${active}` : undefined}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, rows - 1));
            }
            else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            }
            else if (e.key === "Enter" && dq.length >= 2) {
              e.preventDefault();
              if (active < results.length) pick(results[active]);
              else pick(q.trim());
            } else if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Search brand, generic, company or group — e.g. Napa, Omeprazole 20, Tab Azithro"
          className="h-12 pl-10 text-[15px]"
          aria-label="Search medicines"
          autoComplete="off"
        />
        {res.isFetching && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted" />}
      </div>

      {!q && quick.data && (quick.data.favorites.length > 0 || quick.data.recent.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[...quick.data.favorites, ...quick.data.recent.filter((r) => !quick.data!.favorites.some((f) => f.id === r.id))].slice(0, 10).map((m) => (
            <button key={m.id} onClick={() => pick(m)} className="flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-ink-2 hover:border-brand hover:text-brand">
              {m.is_favorite && <Star className="size-3 fill-current text-warning" />} {m.display_name}
            </button>
          ))}
        </div>
      )}

      {open && dq.length >= 2 && (
        <ul id="med-results" role="listbox" className="absolute inset-x-0 top-[52px] z-30 max-h-[min(420px,60dvh)] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-[var(--shadow-pop)]">
          {res.isLoading && <li className="px-3 py-3 text-sm text-muted">Searching…</li>}
          {res.isError && <li className="px-3 py-3 text-sm text-danger">{errorMessage(res.error)}</li>}
          {results.map((m, i) => (
            <li
              key={m.id}
              id={`med-opt-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => (e.preventDefault(), pick(m))}
              onMouseEnter={() => setActive(i)}
              className={cx("cursor-pointer rounded-lg px-3 py-2.5", i === active && "bg-brand-50")}
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="truncate text-[15px] font-semibold">
                  {m.form_abbr && <span className="font-normal text-muted">{m.form_abbr} </span>}
                  {highlight(m.brand_name, dq)} <span className="font-medium text-ink-2">{m.strength}</span>
                </p>
                <span className="shrink-0 text-xs text-muted">{m.manufacturer}</span>
              </div>
              <p className="truncate text-[13px] text-muted">
                {highlight(m.generic || "—", dq)} · {m.dosage_form}
                {m.groups.length > 0 && <> · {m.groups.join(", ")}</>}
                {m.data_quality !== "verified" && <span className="ml-1 text-warning">· unverified data</span>}
                {m.is_custom && <span className="ml-1 text-brand">· my medicine</span>}
              </p>
            </li>
          ))}
          {!res.isLoading && (
            <li
              id={`med-opt-${results.length}`}
              role="option"
              aria-selected={active === results.length}
              onMouseDown={(e) => (e.preventDefault(), pick(q.trim()))}
              onMouseEnter={() => setActive(results.length)}
              className={cx("cursor-pointer rounded-lg px-3 py-2.5 text-sm", active === results.length && "bg-brand-50")}
            >
              <Plus className="mr-1 inline size-4" /> Add “{q.trim()}” as written
              {!results.length && <span className="block text-xs text-muted">Not in the catalogue — it will be printed exactly as typed.</span>}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function ItemRow({ i, item, total, onChange, onRemove, onMove }: { i: number; item: RxItem; total: number; onChange: (p: Partial<RxItem>) => void; onRemove: () => void; onMove: (d: -1 | 1) => void }) {
  const [more, setMore] = useState(!!(item.quantity || item.route || item.instructions));
  return (
    <li className="rounded-xl border border-line bg-surface p-3">
      <div className="flex items-start gap-2">
        <span className="tabular mt-2 w-5 shrink-0 text-sm font-semibold text-brand">{i + 1}.</span>
        <div className="min-w-0 flex-1">
          <input
            aria-label={`Medicine ${i + 1} name`}
            value={item.medicine_name}
            onChange={(e) => onChange({ medicine_name: e.target.value, medicine: item.medicine })}
            className="w-full rounded-md bg-transparent px-1 py-1 text-[15px] font-semibold outline-none hover:bg-sunken focus:bg-sunken"
          />
          {item.generic_name && <p className="px-1 text-xs text-muted">{item.generic_name}</p>}
        </div>
        <div className="flex shrink-0 items-center">
          <button aria-label="Move up" disabled={i === 0} onClick={() => onMove(-1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-sunken disabled:opacity-30"><ArrowUp className="size-4" /></button>
          <button aria-label="Move down" disabled={i === total - 1} onClick={() => onMove(1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-sunken disabled:opacity-30"><ArrowDown className="size-4" /></button>
          <button aria-label={`Remove ${item.medicine_name}`} onClick={onRemove} className="grid size-8 place-items-center rounded-md text-muted hover:bg-danger-50 hover:text-danger"><Trash2 className="size-4" /></button>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 pl-7 sm:grid-cols-4">
        <SmallField id={`item-${i}-dose`} label="Dose" value={item.dose} onChange={(v) => onChange({ dose: v })} options={DOSES} />
        <SmallField id={`item-${i}-frequency`} label="Frequency" value={item.frequency} onChange={(v) => onChange({ frequency: v })} options={FREQUENCIES} />
        <SmallField id={`item-${i}-duration`} label="Duration" value={item.duration} onChange={(v) => onChange({ duration: v })} options={DURATIONS} />
        <SmallField id={`item-${i}-timing`} label="Timing" value={item.timing} onChange={(v) => onChange({ timing: v })} options={TIMINGS} />
      </div>
      <div className="pl-7">
        {more ? (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <SmallField id={`item-${i}-qty`} label="Quantity" value={item.quantity} onChange={(v) => onChange({ quantity: v })} />
            <SmallField id={`item-${i}-route`} label="Route" value={item.route} onChange={(v) => onChange({ route: v })} options={["Oral", "IV", "IM", "SC", "Topical", "Inhalation", "Eye", "Ear", "Nasal", "PR"]} />
            <div className="col-span-2">
              <SmallField id={`item-${i}-ins`} label="Instructions" value={item.instructions} onChange={(v) => onChange({ instructions: v })} />
            </div>
          </div>
        ) : (
          <button onClick={() => setMore(true)} className="mt-2 text-xs font-medium text-brand">+ Quantity, route, instructions</button>
        )}
      </div>
    </li>
  );
}

function SmallField({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options?: string[] }) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-[11.5px] font-medium text-muted">
      {label}
      <input
        id={id}
        value={value}
        list={options ? `${id}-list` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="bn h-9 w-full rounded-md border border-line-strong bg-surface px-2 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
      />
      {options && <datalist id={`${id}-list`}>{options.map((o) => <option key={o} value={o} />)}</datalist>}
    </label>
  );
}

type Tpl = { id: string; name: string; diagnosis: string[]; items: RxItem[]; investigations: { name: string; note: string }[]; advice: string };

function TemplateMenu({ data, onApply }: { data: DraftData; onApply: (t: Tpl) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const tpls = useQuery({ queryKey: ["rx-templates"], queryFn: () => get<Tpl[]>("/rx-templates/"), enabled: open });
  const save = async () => {
    try {
      await post("/rx-templates/", { name: name.trim(), diagnosis: data.diagnosis, items: data.items.filter((i) => i.medicine_name), investigations: data.investigations, advice: data.advice });
      toast("success", "Template saved");
      qc.invalidateQueries({ queryKey: ["rx-templates"] });
      setSaving(false);
      setName("");
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><BookmarkPlus className="size-4" /> Templates</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Prescription templates">
        <p className="mb-3 text-sm text-muted">Templates add saved medicines and advice to this draft. You review everything before finalizing.</p>
        {tpls.isLoading ? <Spinner /> : tpls.data?.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {tpls.data.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{t.name}</p>
                  <p className="truncate text-xs text-muted">{t.items.map((i) => i.medicine_name).join(" · ") || "No medicines"}</p>
                </div>
                <Button size="sm" variant="subtle" onClick={() => { onApply(t); post(`/rx-templates/${t.id}/used/`).catch(() => {}); setOpen(false); }}>Apply</Button>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">No templates yet.</p>}
        <div className="mt-4 border-t border-line pt-4">
          {saving ? (
            <div className="flex gap-2">
              <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name, e.g. Viral fever (adult)" />
              <Button onClick={save} disabled={!name.trim()}>Save</Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setSaving(true)} disabled={!data.items.length && !data.advice}>Save current prescription as template</Button>
          )}
        </div>
      </Dialog>
    </>
  );
}
