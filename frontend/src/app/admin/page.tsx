"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Card, CardHeader, ErrorState, PageHeader, SkeletonRows, Stat } from "@/components/ui";
import { get } from "@/lib/api";
import { fmtBDT, fmtDateTime } from "@/lib/format";

type D = {
  doctors: { total: number; verified: number; pending: number; info_required: number; rejected: number; suspended: number; new_30d: number };
  subscriptions: { active: number; expired: number; renewals_30d: number };
  revenue: { month: string; year: string; total: string; monthly: { month: string; revenue: string }[] };
  queues: { pending_payments: number; pending_verifications: number };
  catalogue: { medicines: number; groups: number };
  plans_active: number;
  recent_activity: { at: string; actor: string; action: string }[];
};

export default function AdminDashboard() {
  const q = useQuery({ queryKey: ["admin-dash"], queryFn: () => get<D>("/admin/dashboard/"), refetchInterval: 60_000 });
  if (q.isLoading) return <SkeletonRows rows={6} />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const max = Math.max(1, ...d.revenue.monthly.map((m) => Number(m.revenue)));
  return (
    <div className="space-y-6">
      <PageHeader title="Platform overview" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pending verifications" value={d.queues.pending_verifications} href="/admin/verification" />
        <Stat label="Pending payments" value={d.queues.pending_payments} href="/admin/payments" />
        <Stat label="Revenue this month" value={fmtBDT(d.revenue.month)} hint={`${fmtBDT(d.revenue.year)} this year`} />
        <Stat label="Active subscriptions" value={d.subscriptions.active} hint={`${d.subscriptions.expired} lapsed`} />
        <Stat label="Registered doctors" value={d.doctors.total} hint={`${d.doctors.new_30d} in last 30 days`} href="/admin/doctors" />
        <Stat label="Verified doctors" value={d.doctors.verified} hint={`${d.doctors.rejected} rejected · ${d.doctors.suspended} suspended`} />
        <Stat label="Catalogue medicines" value={d.catalogue.medicines} hint={`${d.catalogue.groups} groups`} href="/admin/medicines" />
        <Stat label="Active plans" value={d.plans_active} href="/admin/plans" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Monthly revenue (approved payments)" />
          <div className="p-5">
            {d.revenue.monthly.length ? (
              <div className="flex h-40 items-end gap-2">
                {d.revenue.monthly.map((m) => (
                  <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
                    <div className="w-full rounded-t bg-brand/80" style={{ height: `${(Number(m.revenue) / max) * 100}%`, minHeight: 2 }} title={fmtBDT(m.revenue)} />
                    <span className="text-[10px] text-muted">{m.month.slice(2)}</span>
                  </div>
                ))}
              </div>
            ) : <p className="py-10 text-center text-sm text-muted">No approved payments yet.</p>}
          </div>
        </Card>
        <Card>
          <CardHeader title="Recent activity" action={<Link href="/admin/audit" className="text-sm text-brand">Audit log</Link>} />
          <ul className="divide-y divide-line text-sm">
            {d.recent_activity.map((a, i) => <li key={i} className="flex justify-between gap-3 px-5 py-2.5"><span className="truncate"><b className="font-medium">{a.actor}</b> · {a.action}</span><span className="shrink-0 text-xs text-muted">{fmtDateTime(a.at)}</span></li>)}
            {!d.recent_activity.length && <li className="px-5 py-6 text-center text-muted">No activity yet.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
