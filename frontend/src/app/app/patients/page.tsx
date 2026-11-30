"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { QuickCreate } from "@/components/patient-picker";
import { Button, Card, Dialog, EmptyState, ErrorState, Input, PageHeader, Pager, SkeletonRows } from "@/components/ui";
import { get } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useDebounced } from "@/lib/session";
import type { Paginated, Patient } from "@/lib/types";

function Inner() {
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(params.get("new") === "1");
  const dq = useDebounced(q.trim(), 300);
  const list = useQuery({
    queryKey: ["patients", dq, page],
    queryFn: () => get<Paginated<Patient>>("/patients/", { q: dq, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Patients" sub="Only your own patients are visible here." actions={<Button onClick={() => setCreating(true)}><UserPlus className="size-4" /> Add patient</Button>} />
      <Card>
        <div className="border-b border-line p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <Input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Phone (any format), name, patient ID or Rx number" className="h-11 pl-10" aria-label="Search patients" />
          </div>
        </div>
        {list.isLoading ? <SkeletonRows /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.results.length ? (
          <EmptyState icon={<Users className="size-5" />} title={dq ? "No patient found" : "No patients yet"} body={dq ? "Check the number or add them as a new patient." : "Patients you add or prescribe for appear here."}
            action={<Button onClick={() => setCreating(true)}><UserPlus className="size-4" /> Add patient</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-5 py-2.5 font-medium">Patient</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Phone</th>
                  <th className="hidden px-3 py-2.5 font-medium md:table-cell">Age / sex</th>
                  <th className="px-3 py-2.5 font-medium">Last visit</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {list.data.results.map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-0 hover:bg-sunken">
                    <td className="px-5 py-3">
                      <Link href={`/app/patients/${p.id}`} className="font-medium hover:text-brand">{p.full_name}</Link>
                      <span className="block text-xs text-muted">{p.patient_code}<span className="sm:hidden"> · {p.phone_display}</span></span>
                    </td>
                    <td className="tabular hidden px-3 py-3 sm:table-cell">{p.phone_display || "—"}</td>
                    <td className="hidden px-3 py-3 capitalize md:table-cell">{[p.age_display, p.gender].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="px-3 py-3 text-ink-2">{p.last_visit_at ? fmtDate(p.last_visit_at) : <span className="text-muted">No visits</span>}</td>
                    <td className="px-5 py-3 text-right"><Link href={`/app/rx/new?patient=${p.id}`} className="text-sm font-medium text-brand">New Rx</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      </Card>
      <Dialog open={creating} onClose={() => setCreating(false)} title="Add patient">
        <QuickCreate initial={q} onCreated={(p) => router.push(`/app/patients/${p.id}`)} />
      </Dialog>
    </div>
  );
}

export default function PatientsPage() {
  return <Suspense><Inner /></Suspense>;
}
