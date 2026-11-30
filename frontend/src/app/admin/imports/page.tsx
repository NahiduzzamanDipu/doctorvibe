"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, SkeletonRows, statusTone } from "@/components/ui";
import { api, errorMessage, get } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";

export type Job = {
  id: string; original_name: string; source_label: string; status: string; mode: string; column_mapping: Record<string, number>; detected_columns: string[];
  total_rows: number; processed_rows: number; create_count: number; update_count: number; unchanged_count: number; duplicate_in_file_count: number; error_count: number; warning_count: number;
  message: string; created_at: string; completed_at: string | null; created_by: string; canonical_columns: string[];
};

export default function Imports() {
  const toast = useToast();
  const router = useRouter();
  const jobs = useQuery({ queryKey: ["imports"], queryFn: () => get<Job[]>("/admin/imports/") });
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const upload = async () => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("source_label", source);
    try {
      const j = await api<Job>("/admin/imports/", { method: "POST", body: fd });
      router.push(`/admin/imports/${j.id}`);
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      <PageHeader title="Bulk medicine import" sub="Upload → validate → review preview → confirm. Nothing changes in the catalogue until you confirm." actions={<a href="/api/v1/admin/imports/template/" className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-sunken"><Download className="size-4" /> Sample template</a>} />
      <Card>
        <CardHeader title="New import" sub="CSV (UTF-8) or XLSX, up to 25 MB. Columns are matched automatically; you can remap them in the preview." />
        <div className="grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="File">{(id) => <input id={id} type="file" accept=".csv,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-sm" />}</Field>
          <Field label="Data source" hint="Recorded on every imported medicine">{(id, d) => <Input id={id} aria-describedby={d} value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. DGDA list Nov 2026" />}</Field>
          <Button onClick={upload} loading={busy} disabled={!file}><Upload className="size-4" /> Upload & validate</Button>
        </div>
      </Card>
      <Card>
        <CardHeader title="Import history" />
        {jobs.isLoading ? <SkeletonRows /> : !jobs.data?.length ? <EmptyState icon={<FileSpreadsheet className="size-5" />} title="No imports yet" /> : (
          <ul className="divide-y divide-line">
            {jobs.data.map((j) => (
              <li key={j.id}>
                <Link href={`/admin/imports/${j.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-sunken">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{j.original_name}</p>
                    <p className="text-xs text-muted">{fmtDateTime(j.created_at)} · {j.created_by} · {j.total_rows} rows · +{j.create_count} new · {j.update_count} updates · {j.error_count} errors</p>
                  </div>
                  <Badge tone={statusTone(j.status)}>{j.status.replace("_", " ")}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
