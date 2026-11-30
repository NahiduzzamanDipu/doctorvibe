"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ShieldCheck, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, ErrorState, Input, PageHeader, Pager, SkeletonRows } from "@/components/ui";
import { get } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useDebounced } from "@/lib/session";

type Log = { id: string; at: string; actor: string; action: string; target_type: string; target_id: string; metadata: Record<string, unknown>; ip: string | null };

export default function AuditPage() {
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [page, setPage] = useState(1);
  const da = useDebounced(action, 300);
  const dactor = useDebounced(actor, 300);
  const q = useQuery({ queryKey: ["audit", da, dactor, page], queryFn: () => get<{ count: number; results: Log[] }>("/admin/audit-logs/", { action: da, actor: dactor, page }), placeholderData: keepPreviousData });
  const [chain, setChain] = useState<{ checked: number; intact: boolean } | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader title="Audit log" sub="Append-only and hash-chained. Entries cannot be edited or deleted." actions={<Button variant="secondary" onClick={async () => setChain(await get("/admin/audit-logs/verify/"))}>Verify integrity</Button>} />
      {chain && (chain.intact ? <Alert tone="success" title="Chain intact"><ShieldCheck className="mr-1 inline size-4" />{chain.checked} entries verified.</Alert> : <Alert tone="danger" title="Chain broken"><ShieldAlert className="mr-1 inline size-4" />Tampering detected — investigate immediately.</Alert>)}
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <Input value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} placeholder="Action contains… e.g. payment" className="max-w-xs" aria-label="Action" />
          <Input value={actor} onChange={(e) => { setActor(e.target.value); setPage(1); }} placeholder="Actor" className="max-w-xs" aria-label="Actor" />
        </div>
        {q.isLoading ? <SkeletonRows /> : q.isError ? <ErrorState error={q.error} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="px-5 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Actor</th><th className="px-3 py-2 font-medium">Action</th><th className="px-3 py-2 font-medium">Target</th><th className="px-3 py-2 font-medium">Details</th></tr></thead>
              <tbody>
                {q.data?.results.map((l) => (
                  <tr key={l.id} className="border-b border-line align-top last:border-0">
                    <td className="whitespace-nowrap px-5 py-2 text-xs">{fmtDateTime(l.at)}<span className="block text-muted">{l.ip}</span></td>
                    <td className="px-3 py-2">{l.actor}</td>
                    <td className="px-3 py-2 font-mono text-xs">{l.action}</td>
                    <td className="px-3 py-2 text-xs text-muted">{l.target_type}<br />{l.target_id.slice(0, 8)}</td>
                    <td className="max-w-md break-words px-3 py-2 font-mono text-[11px] text-muted">{Object.keys(l.metadata).length ? JSON.stringify(l.metadata) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {q.data && <Pager page={page} count={q.data.count} size={50} onPage={setPage} />}
      </Card>
    </div>
  );
}
