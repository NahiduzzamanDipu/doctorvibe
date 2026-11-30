"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Card, CardHeader, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { ApiError, errorMessage, get, patch, post } from "@/lib/api";
import { useMe } from "@/lib/session";

export default function SettingsPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const config = useQuery({ queryKey: ["public-config"], queryFn: () => get<{ settings: { support_email: string; support_phone: string } }>("/public/config/") });
  const [pw, setPw] = useState({ current_password: "", new_password: "" });
  const [pwErr, setPwErr] = useState<ApiError | null>(null);
  if (!me) return null;

  const updateMe = async (body: Record<string, unknown>) => {
    try {
      await patch("/auth/me/", body);
      qc.invalidateQueries({ queryKey: ["me"] });
      toast("success", "Saved");
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const updateProfile = async (body: Record<string, unknown>) => {
    try {
      await patch("/doctor/profile/", body);
      qc.invalidateQueries({ queryKey: ["me"] });
      toast("success", "Saved");
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr(null);
    try {
      await post("/auth/password/change/", pw);
      setPw({ current_password: "", new_password: "" });
      toast("success", "Password changed. Other devices have been signed out.");
    } catch (e) {
      setPwErr(e instanceof ApiError ? e : null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Settings" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Language" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Dashboard language" hint="Bangla interface translation is in progress.">
              {(id, d) => <Select id={id} aria-describedby={d} value={me.user.preferred_language} onChange={(e) => updateMe({ preferred_language: e.target.value })}><option value="en">English</option><option value="bn">বাংলা</option></Select>}
            </Field>
            <Field label="Default prescription language" hint="Medicine names always print in English.">
              {(id, d) => <Select id={id} aria-describedby={d} value={me.doctor?.prescription_language || "en"} onChange={(e) => updateProfile({ prescription_language: e.target.value })}><option value="en">English</option><option value="bn">বাংলা (advice & instructions)</option></Select>}
            </Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Security" />
          <div className="space-y-4 p-5">
            <Checkbox
              checked={me.user.two_factor_enabled}
              onChange={(e) => updateMe({ two_factor_enabled: e.target.checked })}
              label={<><b>Two-step sign-in.</b> Require a code sent to {me.user.phone_display} each time you sign in.</>}
            />
            <form onSubmit={changePw} className="grid gap-3 sm:grid-cols-2">
              <Field label="Current password" error={pwErr?.fieldError("current_password")}>{(id) => <Input id={id} type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />}</Field>
              <Field label="New password" error={pwErr?.fieldError("new_password")}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />}</Field>
              <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={!pw.current_password || !pw.new_password}>Change password</Button></div>
            </form>
            <p className="flex items-center gap-2 text-xs text-muted"><ShieldCheck className="size-3.5" /> Changing your password signs out every other device.</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Contact details" />
          <form className="grid gap-3 p-5" onSubmit={(e) => { e.preventDefault(); updateMe({ email: new FormData(e.currentTarget).get("email") }); }}>
            <Field label="Mobile number" hint="Contact support to change your verified number.">{(id, d) => <Input id={id} aria-describedby={d} value={me.user.phone_display} disabled />}</Field>
            <Field label="Email">{(id) => <Input id={id} name="email" type="email" defaultValue={me.user.email} />}</Field>
            <div><Button type="submit" variant="secondary">Save email</Button></div>
          </form>
        </Card>
        <Card>
          <CardHeader title="Your data" />
          <div className="space-y-4 p-5 text-sm">
            <p className="text-ink-2">Download all your patients and prescriptions as CSV/JSON. Export is always available, even after your subscription ends.</p>
            <a href="/api/v1/doctor/export/" className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 font-medium text-white hover:bg-brand-600"><Download className="size-4" /> Export my data (.zip)</a>
            <div className="border-t border-line pt-4">
              <p className="font-medium">Delete account</p>
              <p className="mt-1 text-muted">
                Medical records may need to be retained by law. To request account deletion, contact support
                {config.data?.settings.support_email ? <> at <a className="text-brand" href={`mailto:${config.data.settings.support_email}`}>{config.data.settings.support_email}</a></> : null}
                {config.data?.settings.support_phone ? <> or {config.data.settings.support_phone}</> : null}. We&apos;ll confirm your identity and explain what can be deleted.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
