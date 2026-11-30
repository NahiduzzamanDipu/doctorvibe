"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthFrame } from "@/components/auth-frame";
import { Alert, Button, Field, Input } from "@/components/ui";
import { ApiError, errorMessage, post } from "@/lib/api";
import type { Me } from "@/lib/types";

const schema = z.object({
  identifier: z.string().min(3, "Enter your mobile number or email"),
  password: z.string().min(1, "Enter your password"),
});

type LoginResp = Me & { otp_required?: boolean; challenge_id?: string; debug_code?: string; phone_display?: string };

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const [otp, setOtp] = useState<{ challenge_id: string; phone: string; debug?: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  const finish = (me: Me) => {
    qc.setQueryData(["me"], me);
    const next = params.get("next");
    if (me.user.role === "admin") router.replace("/admin");
    else router.replace(next && next.startsWith("/app") ? next : "/app");
  };

  const onSubmit = handleSubmit(async (values) => {
    setError("");
    try {
      const r = await post<LoginResp>("/auth/login/", values);
      if (r.otp_required && r.challenge_id) setOtp({ challenge_id: r.challenge_id, phone: r.phone_display || "", debug: r.debug_code });
      else finish(r);
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      finish(await post<Me>("/auth/login/verify/", { challenge_id: otp!.challenge_id, code }));
    } catch (err) {
      setError(err instanceof ApiError ? err.fieldError("code") || err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (otp) {
    return (
      <AuthFrame title="Enter verification code" sub={`We sent a 6-digit code to ${otp.phone}.`}>
        <form onSubmit={verify} className="space-y-4">
          {otp.debug && <Alert tone="brand" title="Development mode">Code: <b className="tabular">{otp.debug}</b> (never shown in production)</Alert>}
          <Field label="Verification code" error={error}>
            {(id, d) => (
              <Input id={id} aria-describedby={d} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="tabular h-12 text-center text-xl tracking-[0.4em]" />
            )}
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>Verify and sign in</Button>
          <button type="button" className="w-full text-sm text-muted hover:text-ink" onClick={() => setOtp(null)}>Use a different account</button>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title="Sign in" sub={<>New to DoctorVibe? <Link href="/register" className="font-medium text-brand hover:underline">Create a doctor account</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Mobile number or email" error={formState.errors.identifier?.message}>
          {(id, d) => <Input id={id} aria-describedby={d} autoComplete="username" placeholder="01XXXXXXXXX" {...register("identifier")} />}
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          {(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="current-password" {...register("password")} />}
        </Field>
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-sm text-brand hover:underline">Forgot password?</Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>Sign in</Button>
      </form>
    </AuthFrame>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
