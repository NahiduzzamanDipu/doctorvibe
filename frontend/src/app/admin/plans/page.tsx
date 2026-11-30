"use client";

import { useQuery } from "@tanstack/react-query";
import { Package, Plus } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Alert, Badge, Button, Card, Checkbox, Dialog, EmptyState, Field, Input, PageHeader, Select, SkeletonRows, Textarea } from "@/components/ui";
import { ApiError, api, errorMessage, get } from "@/lib/api";
import { fmtBDT } from "@/lib/format";

type AdminPlan = {
  id?: string; code: string; name: string; name_bn: string; description: string; period: string; duration_days: number; price: string; promo_price: string | null;
  promo_starts_at: string | null; promo_ends_at: string | null; discount_label: string; limits: Record<string, number | null>; features: string[]; support_level: string; is_active: boolean; sort_order: number;
};
const blank: AdminPlan = { code: "", name: "", name_bn: "", description: "", period: "monthly", duration_days: 30, price: "", promo_price: null, promo_starts_at: null, promo_ends_at: null, discount_label: "", limits: {}, features: [], support_level: "", is_active: true, sort_order: 0 };
const LIMITS = ["prescriptions_per_month", "patients", "chambers", "assistants", "storage_mb"];

export default function AdminPlans() {
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-plans"], queryFn: () => get<AdminPlan[]>("/admin/plans/") });
  const [edit, setEdit] = useState<AdminPlan | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const save = async () => {
    setErr(null);
    const body = { ...edit!, features: edit!.features.map((x) => x.trim()).filter(Boolean), promo_price: edit!.promo_price || null, promo_starts_at: edit!.promo_starts_at || null, promo_ends_at: edit!.promo_ends_at || null };
    try {
      await api(edit!.id ? `/admin/plans/${edit!.id}/` : "/admin/plans/", { method: edit!.id ? "PATCH" : "POST", body });
      toast("success", "Plan saved");
      setEdit(null);
      q.refetch();
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    }
  };
  const set = <K extends keyof AdminPlan>(k: K, v: AdminPlan[K]) => setEdit((p) => ({ ...p!, [k]: v }));

  return (
    <div>
      <PageHeader title="Subscription plans" sub="Prices shown on the website and in-app come from here. Changes are audit-logged." actions={<Button onClick={() => setEdit(blank)}><Plus className="size-4" /> New plan</Button>} />
      <Alert tone="brand">Subscriptions never auto-renew. This is a fixed platform policy and cannot be configured.</Alert>
      <Card className="mt-4">
        {q.isLoading ? <SkeletonRows /> : !q.data?.length ? <EmptyState icon={<Package className="size-5" />} title="No plans yet" action={<Button onClick={() => setEdit(blank)}>Create plan</Button>} /> : (
          <ul className="divide-y divide-line">
            {q.data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p.name} <span className="text-sm text-muted">({p.code})</span> {!p.is_active && <Badge>inactive</Badge>}</p>
                  <p className="text-sm text-muted">{p.duration_days} days · {fmtBDT(p.price)}{p.promo_price && ` · promo ${fmtBDT(p.promo_price)}`}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setEdit(p)}>Edit</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit plan" : "New plan"} wide footer={<Button onClick={save}>Save plan</Button>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" error={err?.fieldError("name")}>{(id) => <Input id={id} value={edit.name} onChange={(e) => set("name", e.target.value)} />}</Field>
            <Field label="Code (URL-safe)" error={err?.fieldError("code")}>{(id) => <Input id={id} value={edit.code} onChange={(e) => set("code", e.target.value)} />}</Field>
            <Field label="Name (বাংলা)">{(id) => <Input id={id} className="bn" value={edit.name_bn} onChange={(e) => set("name_bn", e.target.value)} />}</Field>
            <Field label="Period">{(id) => <Select id={id} value={edit.period} onChange={(e) => set("period", e.target.value)}><option value="monthly">Monthly</option><option value="half_yearly">Half-yearly</option><option value="yearly">Yearly</option></Select>}</Field>
            <Field label="Duration (days)" error={err?.fieldError("duration_days")}>{(id) => <Input id={id} type="number" value={edit.duration_days} onChange={(e) => set("duration_days", Number(e.target.value))} />}</Field>
            <Field label="Price (৳)" error={err?.fieldError("price")}>{(id) => <Input id={id} inputMode="decimal" value={edit.price} onChange={(e) => set("price", e.target.value)} />}</Field>
            <Field label="Promotional price (৳)" error={err?.fieldError("promo_price")}>{(id) => <Input id={id} inputMode="decimal" value={edit.promo_price || ""} onChange={(e) => set("promo_price", e.target.value)} />}</Field>
            <Field label="Discount label">{(id) => <Input id={id} value={edit.discount_label} onChange={(e) => set("discount_label", e.target.value)} placeholder="e.g. Eid offer" />}</Field>
            <Field label="Promo starts">{(id) => <Input id={id} type="datetime-local" value={edit.promo_starts_at?.slice(0, 16) || ""} onChange={(e) => set("promo_starts_at", e.target.value)} />}</Field>
            <Field label="Promo ends" error={err?.fieldError("promo_ends_at")}>{(id) => <Input id={id} type="datetime-local" value={edit.promo_ends_at?.slice(0, 16) || ""} onChange={(e) => set("promo_ends_at", e.target.value)} />}</Field>
            <Field label="Description" className="sm:col-span-2">{(id) => <Textarea id={id} value={edit.description} onChange={(e) => set("description", e.target.value)} />}</Field>
            <Field label="Features (one per line)" className="sm:col-span-2">{(id) => <Textarea id={id} value={edit.features.join("\n")} onChange={(e) => set("features", e.target.value.split("\n"))} />}</Field>
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-3">
              {LIMITS.map((k) => (
                <Field key={k} label={k.replace(/_/g, " ")} hint="Empty = unlimited">{(id) => <Input id={id} type="number" value={edit.limits[k] ?? ""} onChange={(e) => set("limits", { ...edit.limits, [k]: e.target.value === "" ? null : Number(e.target.value) })} />}</Field>
              ))}
            </div>
            <Field label="Support level">{(id) => <Input id={id} value={edit.support_level} onChange={(e) => set("support_level", e.target.value)} />}</Field>
            <Field label="Sort order">{(id) => <Input id={id} type="number" value={edit.sort_order} onChange={(e) => set("sort_order", Number(e.target.value))} />}</Field>
            <Checkbox checked={edit.is_active} onChange={(e) => set("is_active", e.target.checked)} label="Active (visible for purchase)" />
          </div>
        )}
      </Dialog>
    </div>
  );
}
