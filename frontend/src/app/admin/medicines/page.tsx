"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, Pill, Plus, Search } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Pager, Select, SkeletonRows, statusTone } from "@/components/ui";
import { ApiError, api, apiUrl, errorMessage, get, post } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useDebounced } from "@/lib/session";
import type { Medicine } from "@/lib/types";

type Row = Medicine & { import_source: string; updated_at: string; keywords: string; official_source: string };
type Form = { id?: string; brand_name: string; generic_name: string; manufacturer_name: string; strength: string; dosage_form_name: string; route: string; therapeutic_class: string; pack_info: string; keywords: string; official_source: string; data_quality: string; status: string; groups: string };
const blank: Form = { brand_name: "", generic_name: "", manufacturer_name: "", strength: "", dosage_form_name: "", route: "", therapeutic_class: "", pack_info: "", keywords: "", official_source: "", data_quality: "unverified", status: "active", groups: "" };

export default function AdminMedicines() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [quality, setQuality] = useState("");
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string[]>([]);
  const [edit, setEdit] = useState<Form | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const dq = useDebounced(q, 300);
  const list = useQuery({
    queryKey: ["admin-meds", dq, status, quality, page],
    queryFn: () => get<{ count: number; results: Row[] }>("/admin/medicines/", { q: dq, status, data_quality: quality, page, page_size: 50 }),
    placeholderData: keepPreviousData,
  });

  const open = (m?: Row) =>
    setEdit(m ? { id: m.id, brand_name: m.brand_name, generic_name: m.generic, manufacturer_name: m.manufacturer, strength: m.strength, dosage_form_name: m.dosage_form, route: m.route, therapeutic_class: m.therapeutic_class, pack_info: "", keywords: m.keywords, official_source: m.official_source, data_quality: m.data_quality, status: m.status, groups: m.groups.join("; ") } : blank);
  const save = async () => {
    setErr(null);
    const { id, groups, ...rest } = edit!;
    const body = { ...rest, group_names: groups.split(";").map((g) => g.trim()).filter(Boolean) };
    try {
      await api(id ? `/admin/medicines/${id}/` : "/admin/medicines/", { method: id ? "PATCH" : "POST", body });
      toast("success", "Medicine saved");
      setEdit(null);
      list.refetch();
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    }
  };
  const bulk = async (target: string) => {
    let confirmText: string | undefined;
    if (target === "archived") {
      confirmText = prompt(`Type ARCHIVE ${sel.length} to archive ${sel.length} medicines`) || "";
    }
    try {
      const r = await post<{ updated: number }>("/admin/medicines/bulk_status/", { ids: sel, status: target, confirm: confirmText });
      toast("success", `${r.updated} updated`);
      setSel([]);
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const set = (k: keyof Form, v: string) => setEdit((f) => ({ ...f!, [k]: v }));

  return (
    <div>
      <PageHeader
        title="Medicine catalogue"
        sub="Never mark data as verified without an official source."
        actions={
          <>
            <a href={apiUrl("/admin/medicines/export/", { q: dq, status, data_quality: quality })} className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-sunken"><Download className="size-4" /> Export CSV</a>
            <Button onClick={() => open()}><Plus className="size-4" /> Add medicine</Button>
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Brand, generic, company, group…" className="pl-9" aria-label="Search catalogue" />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36" aria-label="Status"><option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option></Select>
          <Select value={quality} onChange={(e) => setQuality(e.target.value)} className="w-40" aria-label="Data quality"><option value="">Any quality</option><option value="verified">Verified</option><option value="unverified">Unverified</option><option value="incomplete">Incomplete</option></Select>
        </div>
        {sel.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-50 px-4 py-2 text-sm">
            {sel.length} selected
            <Button size="sm" variant="secondary" onClick={() => bulk("active")}>Activate</Button>
            <Button size="sm" variant="secondary" onClick={() => bulk("inactive")}>Deactivate</Button>
            <Button size="sm" variant="danger" onClick={() => bulk("archived")}>Archive</Button>
            <button className="ml-auto text-muted" onClick={() => setSel([])}>Clear</button>
          </div>
        )}
        {list.isLoading ? <SkeletonRows /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.results.length ? (
          <EmptyState icon={<Pill className="size-5" />} title="No medicines" body="Add medicines one by one or use Bulk imports." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="w-10 px-4 py-2.5"><input type="checkbox" aria-label="Select all" checked={sel.length === list.data.results.length} onChange={(e) => setSel(e.target.checked ? list.data!.results.map((m) => m.id) : [])} /></th><th className="px-2 py-2.5 font-medium">Brand</th><th className="px-3 py-2.5 font-medium">Generic</th><th className="hidden px-3 py-2.5 font-medium md:table-cell">Manufacturer</th><th className="px-3 py-2.5 font-medium">Quality</th><th className="hidden px-3 py-2.5 font-medium lg:table-cell">Source</th><th /></tr></thead>
              <tbody>
                {list.data.results.map((m) => (
                  <tr key={m.id} className="border-b border-line last:border-0 hover:bg-sunken">
                    <td className="px-4 py-2.5"><input type="checkbox" aria-label={`Select ${m.brand_name}`} checked={sel.includes(m.id)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, m.id] : s.filter((x) => x !== m.id)))} /></td>
                    <td className="px-2 py-2.5"><b>{m.brand_name}</b> {m.strength}<span className="block text-xs text-muted">{m.dosage_form} {m.groups.length > 0 && `· ${m.groups.join(", ")}`}</span></td>
                    <td className="px-3 py-2.5">{m.generic || "—"}</td>
                    <td className="hidden px-3 py-2.5 md:table-cell">{m.manufacturer || "—"}</td>
                    <td className="px-3 py-2.5"><Badge tone={m.data_quality === "verified" ? "success" : "warning"}>{m.data_quality}</Badge> {m.status !== "active" && <Badge tone={statusTone(m.status)}>{m.status}</Badge>}</td>
                    <td className="hidden px-3 py-2.5 text-xs text-muted lg:table-cell">{m.import_source || "—"}<br />{fmtDate(m.updated_at)}</td>
                    <td className="px-4 py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => open(m)}>Edit</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && <Pager page={page} count={list.data.count} size={50} onPage={setPage} />}
      </Card>
      <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit medicine" : "Add medicine"} wide footer={<Button onClick={save}>Save</Button>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            {err?.message && err.code === "validation_error" && !err.fields?.brand_name && <p className="text-sm text-danger sm:col-span-2">{errorMessage(err)}</p>}
            {([["brand_name", "Brand name"], ["generic_name", "Generic / combination"], ["strength", "Strength"], ["dosage_form_name", "Dosage form"], ["manufacturer_name", "Manufacturer"], ["route", "Route"], ["therapeutic_class", "Therapeutic class"], ["pack_info", "Pack info"], ["keywords", "Search keywords / synonyms"], ["official_source", "Official source URL"]] as [keyof Form, string][]).map(([k, l]) => (
              <Field key={k} label={l} error={err?.fieldError(k)} required={k === "brand_name"}>{(id) => <Input id={id} value={edit[k] || ""} onChange={(e) => set(k, e.target.value)} />}</Field>
            ))}
            <Field label="Groups" hint="Separate with semicolons, e.g. NSAIDs; Analgesics">{(id, d) => <Input id={id} aria-describedby={d} value={edit.groups} onChange={(e) => set("groups", e.target.value)} />}</Field>
            <Field label="Data quality" error={err?.fieldError("data_quality")}>{(id) => <Select id={id} value={edit.data_quality} onChange={(e) => set("data_quality", e.target.value)}><option value="unverified">Unverified</option><option value="incomplete">Incomplete</option><option value="verified">Verified (requires official source)</option></Select>}</Field>
            <Field label="Status">{(id) => <Select id={id} value={edit.status} onChange={(e) => set("status", e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option></Select>}</Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}
