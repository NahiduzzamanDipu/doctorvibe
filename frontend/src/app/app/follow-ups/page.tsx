"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PatientPicker } from "@/components/patient-picker";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, LinkButton, PageHeader, SkeletonRows, Tabs } from "@/components/ui";
import { errorMessage, get, post } from "@/lib/api";
import { addDaysISO, fmtDate, relativeDays } from "@/lib/format";
import type { FollowUp, Paginated, Patient } from "@/lib/types";

type Bucket = "today" | "overdue" | "upcoming" | "completed";

export default function FollowUpsPage() {
  const toast = useToast();
  const [bucket, setBucket] = useState<Bucket>("today");
  const [adding, setAdding] = useState(false);
  const summary = useQuery({ queryKey: ["fu-summary"], queryFn: () => get<{ today: number; overdue: number; upcoming_7d: number }>("/follow-ups/summary/") });
  const list = useQuery({ queryKey: ["followups", bucket], queryFn: () => get<Paginated<FollowUp>>("/follow-ups/", { bucket, page_size: 100 }) });
  const act = async (f: FollowUp, a: "complete" | "cancel") => {
    try {
      await post(`/follow-ups/${f.id}/${a}/`);
      list.refetch();
      summary.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  return (
    <div>
      <PageHeader title="Follow-ups" sub="Created automatically when a prescription has a follow-up date." actions={<Button onClick={() => setAdding(true)}><Plus className="size-4" /> Add follow-up</Button>} />
      <Tabs
        value={bucket}
        onChange={setBucket}
        tabs={[
          { id: "today", label: <>Today {summary.data ? <Badge className="ml-1">{summary.data.today}</Badge> : null}</> },
          { id: "overdue", label: <>Overdue {summary.data?.overdue ? <Badge tone="danger" className="ml-1">{summary.data.overdue}</Badge> : null}</> },
          { id: "upcoming", label: "Upcoming" },
          { id: "completed", label: "Completed" },
        ]}
      />
      <Card className="mt-4">
        {list.isLoading ? <SkeletonRows /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.results.length ? (
          <EmptyState icon={<CalendarClock className="size-5" />} title={`No ${bucket} follow-ups`} />
        ) : (
          <ul className="divide-y divide-line">
            {list.data.results.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium"><Link href={`/app/patients/${f.patient}`} className="hover:text-brand">{f.patient_name}</Link> <span className="text-sm font-normal text-muted">{f.patient_code}</span></p>
                  <p className="text-sm text-muted">
                    {fmtDate(f.due_date)} ({relativeDays(f.due_date)}){f.reason && ` · ${f.reason}`}{f.required_tests && ` · Tests: ${f.required_tests}`}
                    {f.rx_number && <> · from {f.rx_number}</>}
                  </p>
                </div>
                {f.patient_phone && <a href={`tel:${f.patient_phone.replace("-", "")}`} className="text-sm text-brand">{f.patient_phone}</a>}
                {f.status === "pending" && (
                  <div className="flex gap-1.5">
                    <LinkButton size="sm" href={`/app/rx/new?patient=${f.patient}`}>Start visit</LinkButton>
                    <Button size="sm" variant="secondary" onClick={() => act(f, "complete")}>Done</Button>
                    <Button size="sm" variant="ghost" onClick={() => act(f, "cancel")}>Cancel</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <AddFollowUp open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); list.refetch(); summary.refetch(); }} />
    </div>
  );
}

function AddFollowUp({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [f, setF] = useState({ due_date: addDaysISO(7), reason: "", required_tests: "", notes: "" });
  const save = async () => {
    try {
      await post("/follow-ups/", { ...f, patient: patient!.id });
      setPatient(null);
      onDone();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Add follow-up" footer={patient ? <Button onClick={save}>Save follow-up</Button> : undefined}>
      {!patient ? <PatientPicker onPick={setPatient} /> : (
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="font-medium sm:col-span-2">{patient.full_name} <span className="text-sm text-muted">{patient.patient_code}</span></p>
          <Field label="Due date">{(id) => <Input id={id} type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />}</Field>
          <Field label="Reason">{(id) => <Input id={id} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />}</Field>
          <Field label="Tests required before visit" className="sm:col-span-2">{(id) => <Input id={id} value={f.required_tests} onChange={(e) => setF({ ...f, required_tests: e.target.value })} />}</Field>
        </div>
      )}
    </Dialog>
  );
}
