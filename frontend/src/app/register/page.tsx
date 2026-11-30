"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthFrame } from "@/components/auth-frame";
import { Alert, Button, Checkbox, Field, Input } from "@/components/ui";
import { ApiError, errorMessage, post } from "@/lib/api";
import type { Me } from "@/lib/types";

const BD_PHONE = /^(?:\+?88)?01[3-9]\d{8}$/;

const schema = z.object({
  full_name: z.string().trim().min(3, "Enter your full name as registered with BMDC"),
  email: z.string().email("Enter a valid email").or(z.literal("")),
  password: z
    .string()
    .min(10, "Use at least 10 characters")
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Use letters and numbers"),
  accept_terms: z.literal(true, { errorMap: () => ({ message: "Required" }) }),
  accept_privacy: z.literal(true, { errorMap: () => ({ message: "Required" }) }),
});

export default function RegisterPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState<{ id: string; debug?: string } | null>(null);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const { register, handleSubmit, formState, setError: setFieldError } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: "" },
  });

  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    setError("");
    const p = phone.replace(/[\s-]/g, "");
    if (!BD_PHONE.test(p)) return setError("Enter a valid Bangladesh mobile number (e.g. 01712345678).");
    setSending(true);
    try {
      const r = await post<{ challenge_id: string; debug_code?: string }>("/auth/otp/", { phone: p, purpose: "register" });
      setChallenge({ id: r.challenge_id, debug: r.debug_code });
      setCooldown(60);
    } catch (e) {
      setError(e instanceof ApiError ? e.fieldError("phone") || e.message : errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const onSubmit = handleSubmit(async (v) => {
    setError("");
    try {
      const me = await post<Me>("/auth/register/", { ...v, phone, challenge_id: challenge!.id, code });
      qc.setQueryData(["me"], me);
      router.replace("/onboarding");
    } catch (e) {
      if (e instanceof ApiError && e.fields) {
        for (const k of ["full_name", "email", "password"] as const) {
          const m = e.fieldError(k);
          if (m) setFieldError(k, { message: m });
        }
        setError(e.fieldError("code") || e.fieldError("phone") || e.fieldError("non_field_errors") || "");
      } else setError(errorMessage(e));
    }
  });

  return (
    <AuthFrame
      title="Create your doctor account"
      sub={<>Already registered? <Link href="/login" className="font-medium text-brand hover:underline">Sign in</Link></>}
      aside="Registration is free. You'll verify your phone, submit your BMDC details for review, then choose a plan. Plans never renew automatically."
    >
      <ol className="mb-6 flex gap-2 text-xs font-medium text-muted" aria-label="Steps">
        {["Phone", "Account", "Professional details", "Plan"].map((s, i) => (
          <li key={s} className={`flex-1 border-t-2 pt-2 ${i === 0 || (i === 1 && challenge) ? "border-brand text-brand" : "border-line"}`}>{s}</li>
        ))}
      </ol>
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}

      <div className="space-y-4">
        <Field label="Mobile number" hint="We'll send a one-time code by SMS." required>
          {(id, d) => (
            <div className="flex gap-2">
              <Input id={id} aria-describedby={d} inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" value={phone}
                onChange={(e) => { setPhone(e.target.value); setChallenge(null); }} />
              <Button variant="secondary" onClick={sendCode} loading={sending} disabled={cooldown > 0} className="shrink-0">
                {cooldown > 0 ? `Resend ${cooldown}s` : challenge ? "Resend" : "Send code"}
              </Button>
            </div>
          )}
        </Field>

        {challenge && (
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            {challenge.debug && <Alert tone="brand" title="Development mode">Code: <b className="tabular">{challenge.debug}</b> (never shown in production)</Alert>}
            <Field label="6-digit code" required>
              {(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="tabular tracking-[0.3em]" />}
            </Field>
            <Field label="Full name" error={formState.errors.full_name?.message} required>
              {(id, d) => <Input id={id} aria-describedby={d} autoComplete="name" placeholder="Dr. Full Name" {...register("full_name")} />}
            </Field>
            <Field label="Email (optional)" error={formState.errors.email?.message}>
              {(id, d) => <Input id={id} aria-describedby={d} type="email" autoComplete="email" {...register("email")} />}
            </Field>
            <Field label="Password" hint="At least 10 characters with letters and numbers." error={formState.errors.password?.message} required>
              {(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="new-password" {...register("password")} />}
            </Field>
            <div className="space-y-2.5 rounded-xl bg-sunken p-3.5">
              <Checkbox label={<>I agree to the <Link href="/legal/terms" className="text-brand underline" target="_blank">Terms of Service</Link></>} {...register("accept_terms")} />
              <Checkbox label={<>I have read the <Link href="/legal/privacy" className="text-brand underline" target="_blank">Privacy Policy</Link></>} {...register("accept_privacy")} />
              {(formState.errors.accept_terms || formState.errors.accept_privacy) && <p className="text-xs text-danger">Please accept both to continue.</p>}
            </div>
            <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting} disabled={code.length !== 6}>
              Create account
            </Button>
          </form>
        )}
      </div>
    </AuthFrame>
  );
}
