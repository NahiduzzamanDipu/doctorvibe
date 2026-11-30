"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Card, CardHeader, Checkbox, ErrorState, Field, Input, PageHeader, Spinner, Textarea } from "@/components/ui";
import { errorMessage, get, patch } from "@/lib/api";

type S = Record<string, unknown> & {
  platform_name: string; support_phone: string; support_email: string; allow_workspace_before_verification: boolean; grace_period_days: number;
  expiry_reminder_days: number[]; maintenance_mode: boolean; announcement: string; manual_payment_instructions: Record<string, string>;
  enabled_payment_methods: string[]; best_value_plan_code: string; faq: { q: string; a: string }[];
};
const METHODS = ["bkash", "nagad", "rocket", "upay", "bank"];

export default function AdminSettings() {
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-settings"], queryFn: () => get<S>("/admin/settings/") });
  const [s, setS] = useState<S | null>(null);
  const [faqText, setFaqText] = useState("");
  useEffect(() => {
    if (q.data) {
      setS(q.data);
      setFaqText(q.data.faq.map((f) => `${f.q}\n${f.a}`).join("\n\n"));
    }
  }, [q.data]);
  if (q.isLoading || (!s && !q.isError)) return <Spinner />;
  if (!s) return <ErrorState error={q.error} />;
  const set = (k: keyof S, v: unknown) => setS({ ...s, [k]: v });
  const save = async () => {
    const faq = faqText.split(/\n\s*\n/).map((b) => b.split("\n")).filter((x) => x[0]?.trim()).map(([qq, ...a]) => ({ q: qq.trim(), a: a.join(" ").trim() }));
    const { platform_name, support_phone, support_email, allow_workspace_before_verification, grace_period_days, expiry_reminder_days, maintenance_mode, announcement, manual_payment_instructions, enabled_payment_methods, best_value_plan_code } = s;
    try {
      await patch("/admin/settings/", { platform_name, support_phone, support_email, allow_workspace_before_verification, grace_period_days: Number(grace_period_days), expiry_reminder_days, maintenance_mode, announcement, manual_payment_instructions, enabled_payment_methods, best_value_plan_code, faq });
      toast("success", "Settings saved");
      q.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  return (
    <div className="space-y-5">
      <PageHeader title="Platform settings" sub="Changes take effect immediately and are recorded in the audit log." actions={<Button onClick={save}>Save settings</Button>} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="General" />
          <div className="grid gap-3 p-5">
            <Field label="Platform name">{(id) => <Input id={id} value={s.platform_name} onChange={(e) => set("platform_name", e.target.value)} />}</Field>
            <Field label="Support phone">{(id) => <Input id={id} value={s.support_phone} onChange={(e) => set("support_phone", e.target.value)} />}</Field>
            <Field label="Support email">{(id) => <Input id={id} value={s.support_email} onChange={(e) => set("support_email", e.target.value)} />}</Field>
            <Field label="Announcement banner">{(id) => <Input id={id} value={s.announcement} onChange={(e) => set("announcement", e.target.value)} />}</Field>
            <Checkbox checked={s.maintenance_mode} onChange={(e) => set("maintenance_mode", e.target.checked)} label="Maintenance mode flag (shown on public site)" />
          </div>
        </Card>
        <Card>
          <CardHeader title="Subscription rules" />
          <div className="grid gap-3 p-5">
            <Checkbox checked={s.allow_workspace_before_verification} onChange={(e) => set("allow_workspace_before_verification", e.target.checked)} label="Let paid doctors use the workspace while verification is pending (no verified badge is shown)" />
            <Field label="Grace period after expiry (days)">{(id) => <Input id={id} type="number" min={0} max={30} value={s.grace_period_days} onChange={(e) => set("grace_period_days", Number(e.target.value))} />}</Field>
            <Field label="Expiry reminders (days before; 0 = expiry day; negative = after)">{(id) => <Input id={id} value={s.expiry_reminder_days.join(", ")} onChange={(e) => set("expiry_reminder_days", e.target.value.split(",").map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x)))} />}</Field>
            <Field label="Best-value plan code (highlighted on pricing)">{(id) => <Input id={id} value={s.best_value_plan_code} onChange={(e) => set("best_value_plan_code", e.target.value)} />}</Field>
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Manual payment instructions" sub="Shown to doctors when they choose a method. Include merchant/personal number and reference format." />
          <div className="grid gap-3 p-5 md:grid-cols-2">
            {METHODS.map((m) => (
              <div key={m} className="space-y-2">
                <Checkbox checked={s.enabled_payment_methods.includes(m)} onChange={(e) => set("enabled_payment_methods", e.target.checked ? [...s.enabled_payment_methods, m] : s.enabled_payment_methods.filter((x) => x !== m))} label={<b className="capitalize">{m}</b>} />
                <Textarea aria-label={`${m} instructions`} value={s.manual_payment_instructions[m] || ""} onChange={(e) => set("manual_payment_instructions", { ...s.manual_payment_instructions, [m]: e.target.value })} />
              </div>
            ))}
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="FAQ" sub="Question on the first line, answer below; separate entries with a blank line." />
          <div className="p-5"><Textarea aria-label="FAQ" className="min-h-48" value={faqText} onChange={(e) => setFaqText(e.target.value)} /></div>
        </Card>
      </div>
    </div>
  );
}
