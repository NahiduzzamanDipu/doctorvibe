"use client";

import { useQuery } from "@tanstack/react-query";
import { Phone, Search, UserPlus } from "lucide-react";
import { useState } from "react";
import { ApiError, errorMessage, get, post } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useDebounced } from "@/lib/session";
import type { Paginated, Patient } from "@/lib/types";
import { useToast } from "./providers";
import { Badge, Button, Card, Field, Input, Select, Spinner } from "./ui";

const looksLikePhone = (q: string) => /^[+\d][\d\s-]{2,}$/.test(q.trim());

export function PatientPicker({ onPick, autoFocus }: { onPick: (p: Patient) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 250);
  const [creating, setCreating] = useState(false);
  const results = useQuery({
    queryKey: ["patients", "pick", dq],
    queryFn: () => get<Paginated<Patient>>("/patients/", { q: dq, page_size: 8 }),
    enabled: dq.length >= 2,
  });
  const recent = useQuery({ queryKey: ["patients", "recent"], queryFn: () => get<Paginated<Patient>>("/patients/", { page_size: 6 }), enabled: dq.length < 2 });
  const list = dq.length >= 2 ? results.data?.results : recent.data?.results;

  if (creating) return <QuickCreate initial={q} onCancel={() => setCreating(false)} onCreated={onPick} />;

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <Input
          autoFocus={autoFocus}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by phone, name, patient ID or Rx number"
          className="h-12 pl-10 text-base"
          aria-label="Search patients"
        />
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted">{dq.length >= 2 ? (looksLikePhone(dq) ? "Matches for this number" : "Search results") : "Recent patients"}</p>
        <Button size="sm" variant="subtle" onClick={() => setCreating(true)}>
          <UserPlus className="size-4" /> New patient
        </Button>
      </div>
      {(results.isFetching && !list) || recent.isLoading ? (
        <Spinner />
      ) : list?.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {list.map((p) => (
            <li key={p.id}>
              <button onClick={() => onPick(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-sunken focus-visible:bg-sunken">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand">
                  {p.full_name.split(" ").map((x) => x[0]).slice(0, 2).join("")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.full_name}</span>
                  <span className="block truncate text-xs text-muted">
                    {p.patient_code} · {[p.age_display, p.gender].filter(Boolean).join(", ")} {p.phone_display && `· ${p.phone_display}`}
                  </span>
                </span>
                <span className="hidden text-right text-xs text-muted sm:block">
                  {p.visit_count ? <>{p.visit_count} visit{p.visit_count > 1 ? "s" : ""}<br />Last {fmtDate(p.last_visit_at)}</> : <Badge>New</Badge>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : dq.length >= 2 ? (
        <Card className="p-6 text-center">
          <p className="font-medium">No patient found</p>
          <p className="mt-1 text-sm text-muted">{looksLikePhone(dq) ? "This number isn't in your patient list yet." : "Try a phone number or patient ID."}</p>
          <Button className="mt-4" onClick={() => setCreating(true)}><UserPlus className="size-4" /> Add as new patient</Button>
        </Card>
      ) : (
        <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">No patients yet. Add your first patient to start.</p>
      )}
    </div>
  );
}

export function QuickCreate({ initial, onCreated, onCancel }: { initial?: string; onCreated: (p: Patient) => void; onCancel?: () => void }) {
  const toast = useToast();
  const phoneish = initial && looksLikePhone(initial);
  const [f, setF] = useState({ full_name: phoneish ? "" : initial || "", phone: phoneish ? initial : "", age_years: "", age_months: "", gender: "", address: "" });
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const p = await post<Patient>("/patients/", {
        ...f,
        age_years: f.age_years === "" ? null : Number(f.age_years),
        age_months: f.age_months === "" ? null : Number(f.age_months),
      });
      onCreated(p);
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Patient name" error={err?.fieldError("full_name")} required className="sm:col-span-2">
          {(id) => <Input id={id} autoFocus value={f.full_name} onChange={(e) => set("full_name", e.target.value)} />}
        </Field>
        <Field label="Mobile number" error={err?.fieldError("phone")}>
          {(id) => (
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input id={id} inputMode="tel" className="pl-9" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="01XXXXXXXXX" />
            </div>
          )}
        </Field>
        <Field label="Gender">
          {(id) => (
            <Select id={id} value={f.gender} onChange={(e) => set("gender", e.target.value)}>
              <option value="">—</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </Select>
          )}
        </Field>
        <Field label="Age (years)" error={err?.fieldError("age_years")}>
          {(id) => <Input id={id} inputMode="numeric" value={f.age_years} onChange={(e) => set("age_years", e.target.value.replace(/\D/g, ""))} />}
        </Field>
        <Field label="Months (infants)" error={err?.fieldError("age_months")}>
          {(id) => <Input id={id} inputMode="numeric" value={f.age_months} onChange={(e) => set("age_months", e.target.value.replace(/\D/g, ""))} />}
        </Field>
        <Field label="Address" className="sm:col-span-2">{(id) => <Input id={id} value={f.address} onChange={(e) => set("address", e.target.value)} />}</Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>Save patient</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Back to search</Button>}
      </div>
    </form>
  );
}
