"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, FilePlus2, UserRoundPlus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { PatientPicker } from "@/components/patient-picker";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, LinkButton, PageHeader, Select, SkeletonRows, statusTone } from "@/components/ui";
import { errorMessage, get, post } from "@/lib/api";
import { fmtBDT, fmtTime, todayISO } from "@/lib/format";
import { useMe } from "@/lib/session";
import type { Appointment, Chamber, Paginated, Patient } from "@/lib/types";

const NEXT: Record<string, { to: string; label: string }[]> = {
  booked: [{ to: "waiting", label: "Arrived" }, { to: "cancelled", label: "Cancel" }, { to: "no_show", label: "No-show" }],
  confirmed: [{ to: "waiting", label: "Arrived" }, { to: "no_show", label: "No-show" }],
  waiting: [{ to: "in_consultation", label: "Call in" }, { to: "no_show", label: "No-show" }],
  in_consultation: [{ to: "completed", label: "Complete" }, { to: "waiting", label: "Back to queue" }],
};

function Inner() {
  const { data: me } = useMe();
  const params = useSearchParams();
  const toast = useToast();
  const chambers = useQuery({ queryKey: ["chambers"], queryFn: () => get<Chamber[]>("/chambers/") });
  const [chamber, setChamber] = useState("");
  const [date, setDate] = useState(todayISO());
  const [adding, setAdding] = useState(params.get("new") === "1");
  useEffect(() => {
    if (!chamber && chambers.data?.length) setChamber(me?.doctor?.default_chamber_id || chambers.data[0].id);
  }, [chambers.data, chamber, me]);

  const list = useQuery({
    queryKey: ["appointments", chamber, date],
    queryFn: () => get<Paginated<Appointment>>("/appointments/", { chamber, date, page_size: 200 }),
    enabled: !!chamber,
    refetchInterval: date === todayISO() ? 30_000 : false,
  });
  const items = list.data?.results || [];
  const serving = items.find((a) => a.status === "in_consultation");
  const waiting = items.filter((a) => ["waiting", "booked", "confirmed"].includes(a.status));

  const transition = async (a: Appointment, to: string) => {
    try {
      await post(`/appointments/${a.id}/transition/`, { status: to });
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  if (chambers.data && !chambers.data.length)
    return <EmptyState title="Add a chamber first" body="Serials and appointments are organised per chamber." action={<LinkButton href="/app/chambers">Add chamber</LinkButton>} />;

  return (
    <div>
      <PageHeader title="Appointments & serials" sub="Today's queue updates automatically." actions={<Button onClick={() => setAdding(true)}><CalendarPlus className="size-4" /> Add serial</Button>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select aria-label="Chamber" value={chamber} onChange={(e) => setChamber(e.target.value)} className="w-auto min-w-56">
          {chambers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
      </div>
      {date === todayISO() && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Card className="p-4"><p className="text-xs text-muted">Now serving</p><p className="tabular mt-1 text-3xl font-semibold text-brand">{serving ? `#${serving.serial_no}` : "—"}</p><p className="truncate text-sm">{serving?.patient_name}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted">Waiting</p><p className="tabular mt-1 text-3xl font-semibold">{waiting.length}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted">Completed</p><p className="tabular mt-1 text-3xl font-semibold">{items.filter((a) => a.status === "completed").length}</p></Card>
        </div>
      )}
      <Card>
        {list.isLoading || !chamber ? <SkeletonRows /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
          <EmptyState icon={<CalendarPlus className="size-5" />} title="No serials for this day" body="Add walk-in patients or booked appointments." action={<Button onClick={() => setAdding(true)}>Add serial</Button>} />
        ) : (
          <ul className="divide-y divide-line">
            {items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <span className="tabular grid size-10 shrink-0 place-items-center rounded-lg bg-sunken text-sm font-semibold">#{a.serial_no}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium"><Link href={`/app/patients/${a.patient}`} className="hover:text-brand">{a.patient_name}</Link> <span className="text-sm font-normal text-muted">{a.patient_age}</span></p>
                  <p className="truncate text-xs text-muted">
                    {a.kind === "walk_in" ? "Walk-in" : "Appointment"}{a.time && ` · ${fmtTime(a.time)}`} · {a.patient_phone || a.patient_code}{a.fee && ` · ${fmtBDT(a.fee)} ${a.payment_status}`}{a.reason && ` · ${a.reason}`}
                  </p>
                </div>
                <Badge tone={statusTone(a.status)}>{a.status.replace("_", " ")}</Badge>
                <div className="flex flex-wrap gap-1.5">
                  {(NEXT[a.status] || []).map((n) => (
                    <Button key={n.to} size="sm" variant={n.to === "in_consultation" || n.to === "completed" ? "primary" : "secondary"} onClick={() => transition(a, n.to)}>{n.label}</Button>
                  ))}
                  {["in_consultation", "waiting"].includes(a.status) && (
                    <LinkButton size="sm" variant="subtle" href={`/app/rx/new?patient=${a.patient}&appointment=${a.id}`}><FilePlus2 className="size-3.5" /> Rx</LinkButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <AddSerial open={adding} onClose={() => setAdding(false)} chamber={chamber} date={date} onDone={() => { setAdding(false); list.refetch(); }} />
    </div>
  );
}

function AddSerial({ open, onClose, chamber, date, onDone }: { open: boolean; onClose: () => void; chamber: string; date: string; onDone: () => void }) {
  const toast = useToast();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [kind, setKind] = useState<"walk_in" | "appointment">("walk_in");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!patient) return;
    setBusy(true);
    try {
      await post("/appointments/", { chamber, date, patient: patient.id, kind, time: time || null, reason });
      toast("success", "Serial added");
      setPatient(null);
      setReason("");
      onDone();
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Add serial" footer={patient ? <><Button variant="ghost" onClick={() => setPatient(null)}>Change patient</Button><Button onClick={save} loading={busy}>Add serial</Button></> : undefined}>
      {!patient ? <PatientPicker onPick={setPatient} autoFocus /> : (
        <div className="space-y-4">
          <Card className="flex items-center gap-3 p-3"><UserRoundPlus className="size-5 text-brand" /><div><p className="font-medium">{patient.full_name}</p><p className="text-xs text-muted">{patient.patient_code} · {patient.phone_display}</p></div></Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type">{(id) => <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as "walk_in")}><option value="walk_in">Walk-in (waiting now)</option><option value="appointment">Appointment</option></Select>}</Field>
            <Field label="Time (optional)">{(id) => <Input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
            <Field label="Reason (optional)" className="sm:col-span-2">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Report review" />}</Field>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export default function AppointmentsPage() {
  return <Suspense><Inner /></Suspense>;
}
