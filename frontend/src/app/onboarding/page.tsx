"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ManualPaymentForm, PaymentHistory, PlanCards } from "@/components/billing";
import { Logo } from "@/components/brand";
import { ChamberForm } from "@/components/chamber-form";
import { ProfileForm, VerificationDocuments } from "@/components/profile-form";
import { useToast } from "@/components/providers";
import { Alert, Badge, Button, Card, CardHeader, Spinner, cx, statusTone } from "@/components/ui";
import { errorMessage, get, post } from "@/lib/api";
import { VERIFICATION_LABEL } from "@/lib/format";
import { useLogout, useMe } from "@/lib/session";
import type { Payment, Plan } from "@/lib/types";

const STEPS = [
  { id: "profile", label: "Professional details" },
  { id: "verification", label: "Verification" },
  { id: "plan", label: "Plan & payment" },
  { id: "setup", label: "Chamber setup" },
] as const;

type Verification = { status: string; note: string; profile_complete: boolean; missing_documents: string[]; history: { at: string; status: string; message: string }[] };

export default function OnboardingPage() {
  const { data: me, isLoading, refetch } = useMe();
  const router = useRouter();
  const logout = useLogout();
  const qc = useQueryClient();
  const step = me?.workspace?.onboarding_step;

  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace("/login");
    else if (me.user.role === "admin") router.replace("/admin");
    else if (step === "done") router.replace("/app");
  }, [me, isLoading, step, router]);

  if (!me?.workspace) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  const activeIndex = Math.max(0, STEPS.findIndex((s) => s.id === step));
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["verification"] });
    refetch();
  };

  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-center justify-between border-b border-line bg-surface px-4 md:px-8">
        <Logo />
        <Button variant="ghost" size="sm" onClick={logout}><LogOut className="size-4" /> Sign out</Button>
      </header>
      <div className="mx-auto max-w-4xl px-4 py-8 md:py-12">
        <p className="text-sm text-muted">Welcome, {me.user.full_name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Set up your practice</h1>
        <ol className="mt-6 grid grid-cols-4 gap-2" aria-label="Onboarding progress">
          {STEPS.map((s, i) => (
            <li key={s.id} aria-current={i === activeIndex ? "step" : undefined}
              className={cx("border-t-[3px] pt-2 text-xs font-medium sm:text-sm", i < activeIndex ? "border-brand text-ink-2" : i === activeIndex ? "border-brand text-brand" : "border-line text-muted")}>
              <span className="hidden sm:inline">{i + 1}. </span>{s.label}
            </li>
          ))}
        </ol>

        <div className="mt-8">
          {step === "profile" && (
            <Card>
              <CardHeader title="Professional details" sub="Your BMDC registration, degree and NID are separate items. NID is encrypted and only ever shown masked." />
              <div className="p-5"><ProfileForm showConfirm onSaved={refresh} /></div>
            </Card>
          )}
          {step === "verification" && <VerificationStep onDone={refresh} />}
          {step === "plan" && <PlanStep onDone={refresh} status={me.workspace.verification_status} />}
          {step === "setup" && (
            <Card>
              <CardHeader title="Add your chamber" sub="Chamber name, address and hours appear on your prescriptions. You can add more chambers later." />
              <div className="p-5">
                <ChamberForm onSaved={() => { refetch(); router.replace("/app"); }} />
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function VerificationStep({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const v = useQuery({ queryKey: ["verification"], queryFn: () => get<Verification>("/doctor/verification/") });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await post("/doctor/verification/submit/");
      toast("success", "Submitted for review");
      onDone();
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      {v.data?.status === "info_required" && <Alert tone="warning" title="More information needed">{v.data.note}</Alert>}
      {v.data?.status === "rejected" && <Alert tone="danger" title="Verification not approved">{v.data.note}</Alert>}
      <Card>
        <CardHeader title="Verification documents" sub="Our team checks your BMDC registration against the official BMDC register (verify.bmdc.org.bd) before issuing a verified badge." />
        <div className="space-y-4 p-5">
          <VerificationDocuments editable />
          <Button onClick={submit} loading={busy} disabled={!!v.data?.missing_documents.length}>Submit for verification</Button>
          {!!v.data?.missing_documents.length && <p className="text-sm text-muted">Upload your BMDC registration certificate to submit.</p>}
        </div>
      </Card>
      <Card>
        <CardHeader title="Edit professional details" />
        <div className="p-5"><ProfileForm showConfirm /></div>
      </Card>
    </div>
  );
}

function PlanStep({ onDone, status }: { onDone: () => void; status: string }) {
  const plans = useQuery({ queryKey: ["plans"], queryFn: () => get<{ plans: Plan[] }>("/plans/") });
  const payments = useQuery({ queryKey: ["payments"], queryFn: () => get<Payment[]>("/billing/payments/") });
  const [plan, setPlan] = useState<Plan | null>(null);
  const pending = payments.data?.find((p) => p.status === "pending");

  return (
    <div className="space-y-5">
      <Alert tone={status === "verified" ? "success" : "brand"} title={`Verification: ${VERIFICATION_LABEL[status] || status}`}>
        {status === "verified"
          ? "Your verified badge will appear on prescriptions."
          : "You can choose a plan now. Your verified badge appears only after our team approves your documents."}
      </Alert>
      {pending ? (
        <Card className="p-6 text-center">
          <Clock className="mx-auto size-8 text-warning" />
          <p className="mt-3 font-semibold">Payment under review</p>
          <p className="mt-1 text-sm text-muted">We received your {pending.method_display} payment (Trx {pending.transaction_id}). You&apos;ll be notified once it is confirmed — usually within a few working hours.</p>
          <Button variant="secondary" className="mt-4" onClick={() => { payments.refetch(); onDone(); }}>Check status</Button>
        </Card>
      ) : (
        <>
          {plans.isLoading ? <Spinner /> : <PlanCards plans={plans.data?.plans || []} selected={plan?.id} onSelect={setPlan} />}
          {plan && <ManualPaymentForm plan={plan} onDone={() => { payments.refetch(); onDone(); }} />}
        </>
      )}
      {!!payments.data?.length && (
        <Card>
          <CardHeader title="Payment history" />
          <PaymentHistory />
        </Card>
      )}
      <p className="flex items-center gap-2 text-xs text-muted"><CheckCircle2 className="size-3.5" /> Subscriptions never renew automatically. You&apos;ll get reminders before expiry. <Badge tone={statusTone(status)}>{VERIFICATION_LABEL[status]}</Badge></p>
    </div>
  );
}
