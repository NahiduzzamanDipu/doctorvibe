"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { Alert, Button, Field, Input } from "@/components/ui";
import { ApiError, errorMessage, post } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState<string | null | undefined>(undefined);
  const [debug, setDebug] = useState<string>();
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await post<{ challenge_id: string | null; debug_code?: string }>("/auth/otp/", { phone, purpose: "reset" });
      setChallenge(r.challenge_id);
      setDebug(r.debug_code);
    } catch (err) {
      setError(err instanceof ApiError ? err.fieldError("phone") || err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await post("/auth/password/reset/", { phone, challenge_id: challenge, code, new_password: pw });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.fieldError("code") || err.fieldError("new_password") || err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <AuthFrame title="Password updated">
        <Alert tone="success">You can now sign in with your new password.</Alert>
        <Link href="/login" className="mt-4 inline-block font-medium text-brand">Go to sign in →</Link>
      </AuthFrame>
    );

  return (
    <AuthFrame title="Reset your password" sub="We'll send a code to your registered mobile number.">
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      {challenge === undefined ? (
        <form onSubmit={send} className="space-y-4">
          <Field label="Mobile number">{(id) => <Input id={id} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" />}</Field>
          <Button type="submit" size="lg" className="w-full" loading={busy}>Send code</Button>
        </form>
      ) : challenge === null ? (
        <Alert tone="brand">If this number is registered, a code has been sent. Please check your SMS and try again from the start.</Alert>
      ) : (
        <form onSubmit={reset} className="space-y-4">
          {debug && <Alert tone="brand" title="Development mode">Code: <b>{debug}</b></Alert>}
          <Field label="6-digit code">{(id) => <Input id={id} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />}</Field>
          <Field label="New password" hint="At least 10 characters with letters and numbers.">
            {(id) => <Input id={id} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />}
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={busy}>Update password</Button>
        </form>
      )}
      <p className="mt-6 text-sm"><Link href="/login" className="text-brand">Back to sign in</Link></p>
    </AuthFrame>
  );
}
