"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { WEEKDAYS } from "@/lib/format";
import type { Chamber } from "@/lib/types";
import { useToast } from "./providers";
import { Button, Checkbox, Field, Input, Select } from "./ui";

type Sched = Chamber["schedules"][number];

export function ChamberForm({ chamber, onSaved, onCancel }: { chamber?: Chamber; onSaved: (c: Chamber) => void; onCancel?: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: chamber?.name || "",
    kind: chamber?.kind || "chamber",
    address: chamber?.address || "",
    phone: chamber?.phone || "",
    consultation_fee: chamber?.consultation_fee || "",
    follow_up_fee: chamber?.follow_up_fee || "",
    slot_minutes: chamber?.slot_minutes ?? 10,
    daily_limit: chamber?.daily_limit ?? "",
    accepts_walk_in: chamber?.accepts_walk_in ?? true,
  });
  const [sched, setSched] = useState<Sched[]>(chamber?.schedules || []);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const body = {
      ...f,
      consultation_fee: f.consultation_fee || null,
      follow_up_fee: f.follow_up_fee || null,
      daily_limit: f.daily_limit === "" ? null : Number(f.daily_limit),
      schedules: sched.map((s) => ({ ...s, break_start: s.break_start || null, break_end: s.break_end || null })),
    };
    try {
      const c = await api<Chamber>(chamber ? `/chambers/${chamber.id}/` : "/chambers/", { method: chamber ? "PATCH" : "POST", body });
      toast("success", chamber ? "Chamber updated" : "Chamber added");
      onSaved(c);
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Chamber name" error={err?.fieldError("name")} required className="sm:col-span-2">
          {(id) => <Input id={id} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Popular Diagnostic Centre, Dhanmondi" />}
        </Field>
        <Field label="Type">
          {(id) => (
            <Select id={id} value={f.kind} onChange={(e) => set("kind", e.target.value)}>
              <option value="chamber">Private chamber</option>
              <option value="hospital">Hospital</option>
              <option value="clinic">Clinic / diagnostic centre</option>
            </Select>
          )}
        </Field>
        <Field label="Contact / serial phone">{(id) => <Input id={id} value={f.phone} onChange={(e) => set("phone", e.target.value)} />}</Field>
        <Field label="Address" className="sm:col-span-2">{(id) => <Input id={id} value={f.address} onChange={(e) => set("address", e.target.value)} />}</Field>
        <Field label="New patient fee (৳)" error={err?.fieldError("consultation_fee")}>
          {(id) => <Input id={id} inputMode="decimal" value={f.consultation_fee} onChange={(e) => set("consultation_fee", e.target.value)} />}
        </Field>
        <Field label="Follow-up fee (৳)" error={err?.fieldError("follow_up_fee")}>
          {(id) => <Input id={id} inputMode="decimal" value={f.follow_up_fee} onChange={(e) => set("follow_up_fee", e.target.value)} />}
        </Field>
        <Field label="Minutes per patient" hint="Used for waiting-time estimates">
          {(id, d) => <Input id={id} aria-describedby={d} type="number" min={1} max={120} value={f.slot_minutes} onChange={(e) => set("slot_minutes", Number(e.target.value))} />}
        </Field>
        <Field label="Daily patient limit" hint="Leave empty for no limit">
          {(id, d) => <Input id={id} aria-describedby={d} type="number" min={1} value={f.daily_limit} onChange={(e) => set("daily_limit", e.target.value)} />}
        </Field>
      </div>
      <Checkbox checked={f.accepts_walk_in} onChange={(e) => set("accepts_walk_in", e.target.checked)} label="Accept walk-in patients" />

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-medium">Weekly schedule</p>
          <Button size="sm" variant="subtle" onClick={() => setSched((s) => [...s, { weekday: 5, start_time: "17:00", end_time: "21:00", break_start: null, break_end: null }])}>
            <Plus className="size-4" /> Add hours
          </Button>
        </div>
        {err?.fieldError("schedules") && <p className="mb-2 text-sm text-danger">{err.fieldError("schedules")}</p>}
        {!sched.length && <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-sm text-muted">No hours yet. Add the days you sit at this chamber.</p>}
        <div className="space-y-2">
          {sched.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl border border-line p-3 sm:grid-cols-[150px_1fr_1fr_auto] sm:items-end">
              <Select aria-label="Day" value={s.weekday} onChange={(e) => setSched((x) => x.map((y, j) => (j === i ? { ...y, weekday: Number(e.target.value) } : y)))}>
                {WEEKDAYS.map((d, n) => <option key={d} value={n}>{d}</option>)}
              </Select>
              <button type="button" className="grid size-10 place-items-center rounded-lg text-muted hover:bg-sunken sm:order-last" aria-label="Remove hours" onClick={() => setSched((x) => x.filter((_, j) => j !== i))}>
                <Trash2 className="size-4" />
              </button>
              <label className="col-span-2 flex items-center gap-2 text-sm sm:col-span-1">
                From <Input type="time" value={s.start_time.slice(0, 5)} onChange={(e) => setSched((x) => x.map((y, j) => (j === i ? { ...y, start_time: e.target.value } : y)))} />
              </label>
              <label className="col-span-2 flex items-center gap-2 text-sm sm:col-span-1">
                To <Input type="time" value={s.end_time.slice(0, 5)} onChange={(e) => setSched((x) => x.map((y, j) => (j === i ? { ...y, end_time: e.target.value } : y)))} />
              </label>
            </div>
          ))}
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>{chamber ? "Save chamber" : "Add chamber"}</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
