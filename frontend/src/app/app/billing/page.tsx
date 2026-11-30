"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ManualPaymentForm, PaymentHistory, PlanCards } from "@/components/billing";
import { Alert, Badge, Card, CardHeader, PageHeader, Spinner, statusTone } from "@/components/ui";
import { get } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Payment, Plan, SubscriptionState } from "@/lib/types";

export default function BillingPage() {
  const sub = useQuery({ queryKey: ["subscription"], queryFn: () => get<{ current: SubscriptionState; history: { id: string; plan: string; status: string; starts_at: string; ends_at: string }[] }>("/billing/subscription/") });
  const plans = useQuery({ queryKey: ["plans"], queryFn: () => get<{ plans: Plan[] }>("/plans/") });
  const payments = useQuery({ queryKey: ["payments"], queryFn: () => get<Payment[]>("/billing/payments/") });
  const [plan, setPlan] = useState<Plan | null>(null);
  const pending = payments.data?.find((p) => p.status === "pending");
  const cur = sub.data?.current;

  return (
    <div className="space-y-5">
      <PageHeader title="Subscription & billing" sub="Plans never renew automatically. You choose when to renew." />
      {sub.isLoading ? <Spinner /> : cur && (
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm text-muted">Current plan</p>
              <p className="mt-1 text-xl font-semibold">{cur.plan?.name || "No active plan"} <Badge tone={statusTone(cur.status)}>{cur.status}</Badge></p>
              {cur.ends_at && (
                <p className="mt-1 text-sm text-ink-2">
                  {cur.status === "active" ? <>Active until <b>{fmtDate(cur.ends_at)}</b> ({cur.days_left} days left)</> : cur.status === "grace" ? <>Ended {fmtDate(cur.ends_at)} · grace period until {fmtDate(cur.grace_ends_at)}</> : <>Ended {fmtDate(cur.ends_at)}</>}
                </p>
              )}
            </div>
          </div>
          {cur.status === "expired" && <div className="mt-4"><Alert tone="warning">Your workspace is read-only. All patients and prescriptions are still available to view and export. Renew below to continue writing prescriptions.</Alert></div>}
        </Card>
      )}

      <Card>
        <CardHeader title={cur?.status === "active" ? "Renew or extend" : "Choose a plan"} sub="Renewing while active adds time after your current end date — you never lose days." />
        <div className="space-y-5 p-5">
          {pending ? (
            <Alert tone="brand" title="Payment under review">{pending.method_display} · Trx {pending.transaction_id} · submitted {fmtDate(pending.created_at)}. You&apos;ll be notified when it&apos;s confirmed.</Alert>
          ) : plans.isLoading ? <Spinner /> : (
            <>
              <PlanCards plans={plans.data?.plans || []} selected={plan?.id} onSelect={setPlan} />
              {plan && <ManualPaymentForm plan={plan} onDone={() => { setPlan(null); payments.refetch(); }} />}
            </>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Payment history" />
        <PaymentHistory />
      </Card>
      {!!sub.data?.history.length && (
        <Card>
          <CardHeader title="Subscription periods" />
          <ul className="divide-y divide-line text-sm">
            {sub.data.history.map((h) => <li key={h.id} className="flex justify-between px-5 py-2.5"><span>{h.plan} <Badge tone={statusTone(h.status)}>{h.status}</Badge></span><span className="tabular text-muted">{fmtDate(h.starts_at)} – {fmtDate(h.ends_at)}</span></li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}
