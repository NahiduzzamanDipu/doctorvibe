"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { useState } from "react";
import { Button, Card, CardHeader, ErrorState, Input, PageHeader, Select, SkeletonRows, Stat } from "@/components/ui";
import { apiUrl, get } from "@/lib/api";
import { addDaysISO, fmtBDT, todayISO } from "@/lib/format";
import type { Chamber } from "@/lib/types";

type Report = {
  visits: number;
  unique_patients: number;
  new_patients: number;
  returning_patients: number;
  prescriptions: number;
  appointments: { total: number; attended: number; no_show: number; attendance_rate: number | null };
  followups: { total: number; completed: number; completion_rate: number | null };
  fees_collected: string | null;
  daily: { date: string; visits: number }[];
  by_chamber: { chamber: string; visits: number }[];
  top_diagnoses: { diagnosis: string; count: number }[];
};

export default function ReportsPage() {
  const [from, setFrom] = useState(addDaysISO(-29));
  const [to, setTo] = useState(todayISO());
  const [chamber, setChamber] = useState("");
  const chambers = useQuery({ queryKey: ["chambers"], queryFn: () => get<Chamber[]>("/chambers/") });
  const q = useQuery({ queryKey: ["reports", from, to, chamber], queryFn: () => get<Report>("/doctor/reports/", { from, to, chamber }) });
  const r = q.data;
  const max = Math.max(1, ...(r?.daily.map((d) => d.visits) || [1]));

  return (
    <div>
      <PageHeader
        title="Reports & insights"
        sub="Aggregated from your own records. No patient identities are shown here."
        actions={
          <>
            <a href={apiUrl("/doctor/reports/", { from, to, chamber, format: "csv" })} className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-sunken"><Download className="size-4" /> CSV</a>
            <Button variant="secondary" onClick={() => window.print()}><Printer className="size-4" /> Print</Button>
          </>
        }
      />
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <Input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} className="w-44" />
        <Input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} className="w-44" />
        <Select aria-label="Chamber" value={chamber} onChange={(e) => setChamber(e.target.value)} className="w-auto min-w-48">
          <option value="">All chambers</option>
          {chambers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </div>
      {q.isLoading ? <Card><SkeletonRows /></Card> : q.isError || !r ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Visits" value={r.visits} hint={`${r.unique_patients} unique patients`} />
            <Stat label="New / returning" value={`${r.new_patients} / ${r.returning_patients}`} />
            <Stat label="Prescriptions issued" value={r.prescriptions} />
            <Stat label="Follow-up completion" value={r.followups.completion_rate === null ? "—" : `${r.followups.completion_rate}%`} hint={`${r.followups.completed} of ${r.followups.total}`} />
            <Stat label="Appointment attendance" value={r.appointments.attendance_rate === null ? "—" : `${r.appointments.attendance_rate}%`} hint={`${r.appointments.no_show} no-shows`} />
            <Stat label="Fees collected (marked paid)" value={r.fees_collected ? fmtBDT(r.fees_collected) : "—"} />
          </div>
          <Card>
            <CardHeader title="Daily visits" />
            <div className="overflow-x-auto px-5 pb-4 pt-5">
              <div className="flex h-40 min-w-[480px] items-end gap-[3px]" role="img" aria-label="Daily visits">
                {r.daily.map((d) => (
                  <div key={d.date} title={`${d.date}: ${d.visits}`} className="flex-1 rounded-t-[2px] bg-brand/75 hover:bg-brand" style={{ height: `${(d.visits / max) * 100}%`, minHeight: d.visits ? 3 : 1 }} />
                ))}
              </div>
            </div>
          </Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="By chamber" />
              <ul className="divide-y divide-line text-sm">
                {r.by_chamber.length ? r.by_chamber.map((c) => <li key={c.chamber} className="flex justify-between px-5 py-2.5"><span>{c.chamber}</span><span className="tabular font-medium">{c.visits}</span></li>) : <li className="px-5 py-4 text-muted">No visits in range.</li>}
              </ul>
            </Card>
            <Card>
              <CardHeader title="Most common diagnoses" />
              <ul className="divide-y divide-line text-sm">
                {r.top_diagnoses.length ? r.top_diagnoses.map((c) => <li key={c.diagnosis} className="flex justify-between px-5 py-2.5 capitalize"><span>{c.diagnosis}</span><span className="tabular font-medium">{c.count}</span></li>) : <li className="px-5 py-4 text-muted">No finalized prescriptions in range.</li>}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
