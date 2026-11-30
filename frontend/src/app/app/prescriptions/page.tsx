"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CloudOff, FileText, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Badge, Card, EmptyState, ErrorState, Input, LinkButton, PageHeader, Pager, Select, SkeletonRows, statusTone } from "@/components/ui";
import { get } from "@/lib/api";
import { draftStore, type LocalDraft } from "@/lib/draftStore";
import { fmtDateTime } from "@/lib/format";
import { useDebounced } from "@/lib/session";
import type { Paginated } from "@/lib/types";

type Row = { id: string; client_id: string; rx_number: string; status: string; patient: { name: string; code: string; phone: string }; diagnosis: string[]; item_count: number; created_at: string; finalized_at: string | null; chamber_name: string };

export default function PrescriptionsPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const list = useQuery({
    queryKey: ["prescriptions", dq, status, page],
    queryFn: () => get<Paginated<Row>>("/prescriptions/", { q: dq, status, page }),
    placeholderData: keepPreviousData,
  });
  const [local, setLocal] = useState<LocalDraft[]>([]);
  useEffect(() => {
    draftStore.all().then((all) => setLocal(all.filter((d) => d.dirty).sort((a, b) => b.updatedAt - a.updatedAt))).catch(() => {});
  }, []);

  return (
    <div>
      <PageHeader title="Prescriptions" sub="Every prescription you've written, newest first." actions={<LinkButton href="/app/rx/new">New prescription</LinkButton>} />
      {local.length > 0 && (
        <div className="mb-4">
          <Alert tone="warning" title={`${local.length} draft${local.length > 1 ? "s" : ""} saved on this device not yet synced`}>
            <ul className="mt-1 space-y-1">
              {local.map((d) => (
                <li key={d.clientId} className="flex items-center gap-2">
                  <CloudOff className="size-3.5" />
                  <Link href={`/app/rx/${d.clientId}`} className="font-medium text-brand underline">{d.patientName || "Untitled draft"}</Link>
                  <span className="text-xs text-muted">edited {fmtDateTime(new Date(d.updatedAt).toISOString())}</span>
                </li>
              ))}
            </ul>
          </Alert>
        </div>
      )}
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Patient name, phone, ID or Rx number" className="pl-9" aria-label="Search prescriptions" />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-40" aria-label="Status">
            <option value="">All statuses</option>
            <option value="finalized">Finalized</option>
            <option value="draft">Drafts</option>
            <option value="void">Void</option>
          </Select>
        </div>
        {list.isLoading ? <SkeletonRows /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.results.length ? (
          <EmptyState icon={<FileText className="size-5" />} title={dq || status ? "No matching prescriptions" : "No prescriptions yet"} body={dq || status ? "Try a different search." : "Your first prescription will appear here."} action={!dq && !status ? <LinkButton href="/app/rx/new">Write a prescription</LinkButton> : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {list.data.results.map((r) => (
              <li key={r.id}>
                <Link href={r.status === "draft" ? `/app/rx/${r.client_id}` : `/app/prescriptions/${r.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-sunken sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{r.patient.name} <span className="text-sm font-normal text-muted">· {r.patient.code}</span></p>
                    <p className="truncate text-sm text-muted">{r.diagnosis.join(", ") || "No diagnosis"} · {r.item_count} medicine{r.item_count === 1 ? "" : "s"}{r.chamber_name && ` · ${r.chamber_name}`}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                    <p className="tabular mt-1 text-xs text-muted">{r.rx_number || "—"}</p>
                    <p className="text-xs text-muted">{fmtDateTime(r.finalized_at || r.created_at)}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      </Card>
    </div>
  );
}
