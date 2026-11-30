"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { get } from "@/lib/api";
import { VERIFICATION_LABEL, fmtDate } from "@/lib/format";
import { useDebounced } from "@/lib/session";
import { Badge, Card, EmptyState, ErrorState, Input, Pager, Select, SkeletonRows, statusTone } from "./ui";

type Row = { id: string; full_name: string; phone: string; email: string; bmdc_reg_no: string; primary_degree: string; category: string; verification_status: string; submitted_at: string | null; is_active: boolean; is_suspended: boolean; created_at: string; subscription: string };

export function AdminDoctorList({ queue }: { queue?: boolean }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const list = useQuery({
    queryKey: ["admin-doctors", queue, dq, status, page],
    queryFn: () => get<{ count: number; results: Row[] }>("/admin/doctors/", { q: dq, status, page, queue: queue ? "verification" : undefined }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card>
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Name, phone, email or BMDC number" className="pl-9" aria-label="Search doctors" />
        </div>
        {!queue && (
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-52" aria-label="Verification status">
            <option value="">All statuses</option>
            {Object.entries(VERIFICATION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        )}
      </div>
      {list.isLoading ? <SkeletonRows /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.results.length ? (
        <EmptyState icon={<ShieldCheck className="size-5" />} title={queue ? "Verification queue is empty" : "No doctors found"} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="px-5 py-2.5 font-medium">Doctor</th><th className="px-3 py-2.5 font-medium">BMDC</th><th className="px-3 py-2.5 font-medium">Verification</th><th className="px-3 py-2.5 font-medium">Subscription</th><th className="px-5 py-2.5 font-medium">{queue ? "Submitted" : "Joined"}</th></tr></thead>
            <tbody>
              {list.data.results.map((d) => (
                <tr key={d.id} className="border-b border-line last:border-0 hover:bg-sunken">
                  <td className="px-5 py-3"><Link href={`/admin/doctors/${d.id}`} className="font-medium hover:text-brand">{d.full_name}</Link><span className="block text-xs text-muted">{d.phone}{!d.is_active && " · deactivated"}</span></td>
                  <td className="tabular px-3 py-3">{d.bmdc_reg_no || "—"}<span className="block text-xs text-muted">{d.primary_degree}</span></td>
                  <td className="px-3 py-3"><Badge tone={statusTone(d.verification_status)}>{VERIFICATION_LABEL[d.verification_status]}</Badge></td>
                  <td className="px-3 py-3"><Badge tone={statusTone(d.subscription)}>{d.subscription}</Badge></td>
                  <td className="px-5 py-3 text-muted">{fmtDate(queue ? d.submitted_at : d.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
    </Card>
  );
}
