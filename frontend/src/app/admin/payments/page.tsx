"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CreditCard, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Pager, Select, SkeletonRows, Tabs, statusTone } from "@/components/ui";
import { errorMessage, get, post } from "@/lib/api";
import { fmtBDT, fmtDateTime } from "@/lib/format";
import type { Paginated, Payment } from "@/lib/types";

export default function AdminPayments() {
  const toast = useToast();
  const [status, setStatus] = useState<"pending" | "approved" | "rejected" | "">("pending");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [reject, setReject] = useState<Payment | null>(null);
  const [refund, setRefund] = useState<Payment | null>(null);
  const [f, setF] = useState({ reason: "", amount: "", reference: "" });
  const list = useQuery({
    queryKey: ["admin-payments", status, q, page],
    queryFn: () => get<Paginated<Payment>>("/admin/payments/", { status, q, page }),
    placeholderData: keepPreviousData,
  });

  const approve = async (p: Payment) => {
    if (!confirm(`Approve ${fmtBDT(p.amount)} from ${p.doctor?.name} (Trx ${p.transaction_id})? This activates their subscription.`)) return;
    try {
      await post(`/admin/payments/${p.id}/approve/`);
      toast("success", "Payment approved and subscription activated");
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const doReject = async () => {
    try {
      await post(`/admin/payments/${reject!.id}/reject/`, { reason: f.reason });
      setReject(null);
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const doRefund = async () => {
    try {
      await post(`/admin/payments/${refund!.id}/refunds/`, { amount: f.amount, reason: f.reason, reference: f.reference });
      toast("success", "Refund recorded");
      setRefund(null);
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  return (
    <div>
      <PageHeader title="Payments" sub="Verify each transaction ID in the bKash/Nagad/bank merchant panel before approving." />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ id: "pending", label: "Pending review" }, { id: "approved", label: "Approved" }, { id: "rejected", label: "Rejected" }, { id: "", label: "All" }]} />
      <Card className="mt-4">
        <div className="border-b border-line p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Transaction ID, doctor, phone or receipt no." className="pl-9" aria-label="Search payments" />
          </div>
        </div>
        {list.isLoading ? <SkeletonRows /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.results.length ? (
          <EmptyState icon={<CreditCard className="size-5" />} title="No payments here" />
        ) : (
          <ul className="divide-y divide-line">
            {list.data.results.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium"><Link href={`/admin/doctors/${p.doctor?.id}`} className="hover:text-brand">{p.doctor?.name}</Link> <span className="text-sm font-normal text-muted">{p.doctor?.phone}</span></p>
                  <p className="text-sm text-muted">
                    {p.plan_name} · {p.method_display} · Trx <b className="tabular text-ink">{p.transaction_id || "—"}</b>{p.sender_number && ` · from ${p.sender_number}`} · {fmtDateTime(p.created_at)}
                  </p>
                  {p.duplicate_trx && <Badge tone="danger">Transaction ID seen on another payment</Badge>}
                  {p.rejection_reason && <p className="text-xs text-danger">{p.rejection_reason}</p>}
                </div>
                <span className="tabular font-semibold">{fmtBDT(p.amount)}</span>
                <Badge tone={statusTone(p.status)}>{p.status_display}</Badge>
                <div className="flex gap-1.5">
                  {p.has_proof && <a className="inline-flex h-8 items-center rounded-lg px-3 text-[13px] text-brand hover:bg-sunken" href={`/api/v1/admin/payments/${p.id}/proof/`} target="_blank" rel="noopener">Proof</a>}
                  {p.status === "pending" && <><Button size="sm" onClick={() => approve(p)}>Approve</Button><Button size="sm" variant="secondary" onClick={() => { setF({ reason: "", amount: "", reference: "" }); setReject(p); }}>Reject</Button></>}
                  {["approved", "partially_refunded"].includes(p.status) && <Button size="sm" variant="ghost" onClick={() => { setF({ reason: "", amount: p.amount, reference: "" }); setRefund(p); }}>Record refund</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      </Card>
      <Dialog open={!!reject} onClose={() => setReject(null)} title="Reject payment" footer={<Button variant="danger" onClick={doReject} disabled={f.reason.trim().length < 5}>Reject</Button>}>
        <Field label="Reason shown to the doctor">{(id) => <Input id={id} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Transaction ID not found in bKash merchant statement" />}</Field>
      </Dialog>
      <Dialog open={!!refund} onClose={() => setRefund(null)} title="Record refund" footer={<Button onClick={doRefund}>Record</Button>}>
        <div className="space-y-3">
          <p className="text-sm text-muted">Records a refund you have already sent. DoctorVibe does not move money.</p>
          <Field label="Amount (৳)">{(id) => <Input id={id} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />}</Field>
          <Field label="Reason">{(id) => <Input id={id} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />}</Field>
          <Field label="Reference (refund Trx ID)">{(id) => <Input id={id} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />}</Field>
          <Field label="Status">{(id) => <Select id={id} disabled value="processed"><option value="processed">Processed</option></Select>}</Field>
        </div>
      </Dialog>
    </div>
  );
}
