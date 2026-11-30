"use client";

import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useToast } from "@/components/providers";
import { Alert, Badge, Button, Card, CardHeader, ErrorState, PageHeader, Pager, Select, Spinner, Tabs, statusTone } from "@/components/ui";
import { errorMessage, get, post } from "@/lib/api";
import type { Job } from "../page";

type Row = { row_no: number; action: string; data: Record<string, string>; errors: { field: string; message: string }[]; warnings: { field: string; message: string }[]; changes: Record<string, { from: string; to: string }>; applied: boolean };

export default function ImportDetail() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const job = useQuery({
    queryKey: ["import", id],
    queryFn: () => get<Job>(`/admin/imports/${id}/`),
    refetchInterval: (q) => (["validating", "importing", "uploaded"].includes(q.state.data?.status || "") ? 1500 : false),
  });
  const [tab, setTab] = useState<string>("create");
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState("create_only");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const rows = useQuery({ queryKey: ["import-rows", id, tab, page, job.data?.status], queryFn: () => get<{ count: number; results: Row[] }>(`/admin/imports/${id}/rows/`, { action: tab, page }), enabled: !!job.data });
  useEffect(() => {
    if (job.data) setMapping(Object.fromEntries(Object.entries(job.data.column_mapping || {}).map(([k, v]) => [k, String(v)])));
  }, [job.data]);

  if (job.isLoading) return <Spinner />;
  if (!job.data) return <ErrorState error={job.error} />;
  const j = job.data;
  const expected = j.create_count + (mode === "create_and_update" ? j.update_count : 0);

  const act = async (path: string, body?: unknown) => {
    try {
      await post(`/admin/imports/${id}/${path}/`, body);
      job.refetch();
      rows.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title={j.original_name} sub={<>{j.source_label || "No source label"} · <Badge tone={statusTone(j.status)}>{j.status.replace("_", " ")}</Badge></>} />
      {j.message && <Alert tone={j.status === "failed" ? "danger" : "brand"}>{j.message}</Alert>}
      {["validating", "importing"].includes(j.status) && (
        <Card className="p-5">
          <p className="text-sm font-medium">{j.status === "validating" ? "Validating rows…" : `Importing… ${j.processed_rows} rows applied`}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full bg-brand transition-all" style={{ width: `${j.status === "importing" && expected ? (j.processed_rows / expected) * 100 : 30}%` }} /></div>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[["New", j.create_count, "success"], ["Updates (matched)", j.update_count, "brand"], ["Unchanged", j.unchanged_count, "neutral"], ["Duplicate in file", j.duplicate_in_file_count, "warning"], ["Errors", j.error_count, "danger"]].map(([l, n, t]) => (
          <Card key={l as string} className="p-4"><p className="text-xs text-muted">{l}</p><p className="tabular mt-1 text-2xl font-semibold"><Badge tone={t as "success"} className="text-base">{n as number}</Badge></p></Card>
        ))}
      </div>

      {j.status === "preview_ready" && (
        <Card>
          <CardHeader title="Confirm import" sub={`${j.total_rows} rows read · ${j.warning_count} rows with warnings`} />
          <div className="space-y-4 p-5">
            <Select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Import mode" className="max-w-md">
              <option value="create_only">Create new medicines only (matched rows are skipped)</option>
              <option value="create_and_update">Create new and update {j.update_count} matched medicines</option>
            </Select>
            <Alert tone="warning">This will create <b>{j.create_count}</b> medicine{j.create_count === 1 ? "" : "s"}{mode === "create_and_update" && <> and update <b>{j.update_count}</b> existing record{j.update_count === 1 ? "" : "s"}</>}. Error and duplicate rows are skipped. You can roll back afterwards.</Alert>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => act("confirm", { mode, expected_changes: expected })} disabled={!expected}>Import {expected} change{expected === 1 ? "" : "s"}</Button>
              <Button variant="ghost" onClick={() => act("cancel")}>Cancel import</Button>
              {(j.error_count > 0 || j.duplicate_in_file_count > 0) && <a href={`/api/v1/admin/imports/${id}/error_report/`} className="inline-flex h-10 items-center gap-2 px-3 text-sm text-brand"><Download className="size-4" /> Error report (CSV)</a>}
            </div>
          </div>
        </Card>
      )}
      {["completed", "failed"].includes(j.status) && j.processed_rows > 0 && (
        <Alert tone={j.status === "completed" ? "success" : "danger"} title={j.status === "completed" ? "Import complete" : "Import stopped"} action={<Button size="sm" variant="secondary" onClick={() => confirm("Roll back this import? Created medicines are removed (or archived if already prescribed) and updated ones restored.") && act("rollback")}>Roll back</Button>}>
          {j.processed_rows} rows applied.
        </Alert>
      )}

      {["preview_ready", "failed"].includes(j.status) && j.detected_columns.length > 0 && (
        <Card>
          <CardHeader title="Column mapping" sub="Map your file's columns to catalogue fields, then re-validate." />
          <div className="grid gap-3 p-5 sm:grid-cols-3">
            {j.canonical_columns.map((c) => (
              <label key={c} className="flex flex-col gap-1 text-xs font-medium text-muted">{c}
                <Select value={mapping[c] ?? ""} onChange={(e) => setMapping({ ...mapping, [c]: e.target.value })}>
                  <option value="">— not mapped —</option>
                  {j.detected_columns.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </Select>
              </label>
            ))}
            <div className="sm:col-span-3"><Button variant="secondary" onClick={() => act("remap", { column_mapping: Object.fromEntries(Object.entries(mapping).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) })}>Re-validate with this mapping</Button></div>
          </div>
        </Card>
      )}

      <Card>
        <div className="px-3 pt-2"><Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} tabs={[{ id: "create", label: "New" }, { id: "update", label: "Updates" }, { id: "unchanged", label: "Unchanged" }, { id: "duplicate_in_file", label: "Duplicates" }, { id: "error", label: "Errors" }]} /></div>
        {rows.isLoading ? <Spinner /> : !rows.data?.results.length ? <p className="px-5 py-8 text-center text-sm text-muted">No rows in this group.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="px-5 py-2 font-medium">Row</th><th className="px-3 py-2 font-medium">Brand</th><th className="px-3 py-2 font-medium">Generic</th><th className="px-3 py-2 font-medium">Strength · Form</th><th className="px-3 py-2 font-medium">Manufacturer</th><th className="px-3 py-2 font-medium">Notes</th></tr></thead>
              <tbody>
                {rows.data.results.map((r) => (
                  <tr key={r.row_no} className="border-b border-line align-top last:border-0">
                    <td className="tabular px-5 py-2">{r.row_no}{r.applied && <Badge tone="success" className="ml-1">applied</Badge>}</td>
                    <td className="px-3 py-2 font-medium">{r.data.brand_name || <span className="text-danger">missing</span>}</td>
                    <td className="px-3 py-2">{r.data.generic}</td>
                    <td className="px-3 py-2">{r.data.strength} · {r.data.dosage_form}</td>
                    <td className="px-3 py-2">{r.data.manufacturer}</td>
                    <td className="px-3 py-2 text-xs">
                      {r.errors.map((e, i) => <p key={i} className="text-danger">{e.field}: {e.message}</p>)}
                      {r.warnings.map((e, i) => <p key={i} className="text-warning">{e.field && `${e.field}: `}{e.message}</p>)}
                      {Object.entries(r.changes).map(([k, c]) => <p key={k}>{k}: <s className="text-muted">{String(c.from) || "∅"}</s> → <b>{c.to}</b></p>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.data && <Pager page={page} count={rows.data.count} size={50} onPage={setPage} />}
      </Card>
    </div>
  );
}
