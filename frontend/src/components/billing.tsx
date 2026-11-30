"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { ApiError, api, errorMessage, get } from "@/lib/api";
import { fmtBDT, fmtDate } from "@/lib/format";
import type { Payment, Plan } from "@/lib/types";
import { useToast } from "./providers";
import { Alert, Badge, Button, Card, Field, Input, Select, Spinner, cx, statusTone } from "./ui";

export function PlanCards({ plans, selected, onSelect }: { plans: Plan[]; selected?: string; onSelect?: (p: Plan) => void }) {
  if (!plans.length) return <Alert tone="brand">Plans are being configured. Please check back soon.</Alert>;
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {plans.map((p) => {
        const active = selected === p.id;
        return (
          <div
            key={p.id}
            className={cx(
              "relative flex flex-col rounded-2xl border bg-surface p-5 transition-colors",
              active ? "border-brand ring-2 ring-brand/20" : p.is_best_value ? "border-brand/40" : "border-line",
            )}
          >
            {p.is_best_value && <span className="absolute -top-2.5 left-5 rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-semibold text-white">Best value</span>}
            <p className="font-semibold">{p.name}</p>
            <p className="text-xs text-muted">{p.duration_days} days access</p>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="tabular text-3xl font-semibold tracking-tight">{fmtBDT(p.effective_price)}</span>
              {p.promo_active && <span className="tabular text-sm text-muted line-through">{fmtBDT(p.price)}</span>}
            </div>
            <p className="tabular mt-1 text-xs text-muted">≈ {fmtBDT(p.per_month)} / month</p>
            {p.savings && <Badge tone="success" className="mt-2 w-fit">Save {fmtBDT(p.savings.amount)} ({p.savings.percent}%)</Badge>}
            {p.discount_label && <Badge tone="brand" className="mt-2 w-fit">{p.discount_label}</Badge>}
            <ul className="mt-4 flex-1 space-y-2 text-sm text-ink-2">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand" /> {f}</li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-muted">Does not renew automatically.</p>
            {onSelect && (
              <Button className="mt-4" variant={active ? "primary" : "secondary"} onClick={() => onSelect(p)}>
                {active ? "Selected" : `Choose ${p.name}`}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

const METHOD_LABEL: Record<string, string> = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket", upay: "Upay", bank: "Bank transfer" };

export function ManualPaymentForm({ plan, onDone }: { plan: Plan; onDone?: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const info = useQuery({
    queryKey: ["pay-instructions"],
    queryFn: () => get<{ methods: string[]; instructions: Record<string, string>; gateway_available: boolean }>("/billing/instructions/"),
  });
  const [method, setMethod] = useState("");
  const [trx, setTrx] = useState("");
  const [sender, setSender] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  if (info.isLoading) return <Spinner />;
  const methods = info.data?.methods || [];
  const m = method || methods[0] || "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    const fd = new FormData();
    fd.append("plan", plan.id);
    fd.append("method", m);
    fd.append("transaction_id", trx);
    fd.append("sender_number", sender);
    if (proof) fd.append("proof", proof);
    try {
      await api("/billing/payments/", { method: "POST", body: fd });
      toast("success", "Payment submitted for review");
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["me"] });
      onDone?.();
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const gateway = async () => {
    try {
      const r = await api<{ redirect_url: string }>("/billing/gateway/init/", { method: "POST", body: { plan: plan.id } });
      window.location.href = r.redirect_url;
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">Pay {fmtBDT(plan.effective_price)} for {plan.name}</p>
        <p className="flex items-center gap-1 text-xs text-muted"><ShieldCheck className="size-3.5" /> One-time payment · no auto-renewal</p>
      </div>
      {info.data?.gateway_available && (
        <div className="mt-4">
          <Button variant="subtle" onClick={gateway}>Pay online (card / mobile banking)</Button>
          <p className="mt-2 text-xs text-muted">Or pay manually below.</p>
        </div>
      )}
      <form onSubmit={submit} className="mt-4 space-y-4">
        <Field label="Payment method">
          {(id) => (
            <Select id={id} value={m} onChange={(e) => setMethod(e.target.value)}>
              {methods.map((x) => <option key={x} value={x}>{METHOD_LABEL[x] || x}</option>)}
            </Select>
          )}
        </Field>
        <div className="rounded-xl bg-sunken p-3.5 text-sm text-ink-2">
          {info.data?.instructions?.[m] ? (
            <p className="whitespace-pre-line">{info.data.instructions[m]}</p>
          ) : (
            <p>Payment instructions for this method have not been published yet. Contact support before paying.</p>
          )}
          <p className="mt-2 text-xs text-muted">Send exactly {fmtBDT(plan.effective_price)}, then enter the transaction ID below.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Transaction ID" error={err?.fieldError("transaction_id")} required>
            {(id, d) => <Input id={id} aria-describedby={d} value={trx} onChange={(e) => setTrx(e.target.value.trim())} placeholder="e.g. 9BC4XY12" />}
          </Field>
          <Field label="Sender number (optional)">
            {(id) => <Input id={id} inputMode="tel" value={sender} onChange={(e) => setSender(e.target.value)} />}
          </Field>
        </div>
        <Field label="Payment screenshot (optional)" hint="PNG, JPG or PDF up to 8 MB" error={err?.fieldError("proof")}>
          {(id, d) => <input id={id} aria-describedby={d} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setProof(e.target.files?.[0] || null)} className="text-sm" />}
        </Field>
        <Button type="submit" loading={busy} disabled={!trx || !m}>Submit payment for review</Button>
      </form>
    </Card>
  );
}

export function PaymentHistory() {
  const q = useQuery({ queryKey: ["payments"], queryFn: () => get<Payment[]>("/billing/payments/") });
  const toast = useToast();
  if (q.isLoading) return <Spinner />;
  if (!q.data?.length) return <p className="px-5 py-8 text-center text-sm text-muted">No payments yet.</p>;
  const receipt = async (id: string) => {
    try {
      const raw = await get<Record<string, unknown>>(`/billing/payments/${id}/receipt/`);
      const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      const r = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === "string" ? esc(v) : v]));
      const w = window.open("", "_blank", "width=640,height=760");
      if (!w) return;
      const period = r.period as { starts_at: string; ends_at: string } | null;
      w.document.write(`<!doctype html><title>Receipt ${r.receipt_no}</title><body style="font-family:system-ui;padding:32px;color:#17201f">
        <h2 style="margin:0">${r.platform} — Payment receipt</h2><p style="color:#6b7574">Receipt ${r.receipt_no} · ${fmtDate(String(r.issued_at))}</p><hr>
        <p><b>Doctor:</b> ${r.doctor}</p><p><b>Plan:</b> ${r.plan}</p>
        ${period ? `<p><b>Period:</b> ${fmtDate(period.starts_at)} – ${fmtDate(period.ends_at)}</p>` : ""}
        <p><b>Amount:</b> ${fmtBDT(String(r.amount))} (${r.method}, Trx ${r.transaction_id || "—"})</p>
        <p style="color:#6b7574">${r.note}</p><button onclick="print()">Print</button></body>`);
      w.document.close();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted">
          <tr className="border-b border-line">
            <th className="px-5 py-2.5 font-medium">Date</th>
            <th className="px-3 py-2.5 font-medium">Plan</th>
            <th className="px-3 py-2.5 font-medium">Amount</th>
            <th className="px-3 py-2.5 font-medium">Method</th>
            <th className="px-3 py-2.5 font-medium">Status</th>
            <th className="px-5 py-2.5" />
          </tr>
        </thead>
        <tbody>
          {q.data.map((p) => (
            <tr key={p.id} className="border-b border-line last:border-0">
              <td className="px-5 py-3">{fmtDate(p.created_at)}</td>
              <td className="px-3 py-3">{p.plan_name}</td>
              <td className="tabular px-3 py-3">{fmtBDT(p.amount)}</td>
              <td className="px-3 py-3">{p.method_display}<span className="block text-xs text-muted">{p.transaction_id}</span></td>
              <td className="px-3 py-3">
                <Badge tone={statusTone(p.status)}>{p.status_display}</Badge>
                {p.rejection_reason && <span className="mt-1 block text-xs text-danger">{p.rejection_reason}</span>}
              </td>
              <td className="px-5 py-3 text-right">
                {p.receipt_no && <Button size="sm" variant="ghost" onClick={() => receipt(p.id)}>Receipt</Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
