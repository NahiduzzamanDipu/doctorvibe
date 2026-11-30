"use client";

import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Eye, FileText } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Alert, Badge, Button, Card, CardHeader, Dialog, ErrorState, Field, Input, PageHeader, Select, Spinner, Textarea, statusTone } from "@/components/ui";
import { errorMessage, get, post } from "@/lib/api";
import { VERIFICATION_LABEL, fmtBDT, fmtDate, fmtDateTime } from "@/lib/format";
import type { Payment, Plan, SubscriptionState } from "@/lib/types";

type Detail = {
  id: string; full_name: string; phone: string; email: string; bmdc_reg_no: string; primary_degree: string; primary_degree_institution: string; primary_degree_year: number | null;
  qualifications: string; category: string; specialty: string; designation: string; workplace: string; nid_masked: string; verification_status: string; is_suspended: boolean; is_active: boolean;
  created_at: string; last_login: string | null; phone_verified: boolean; accuracy_confirmed_at: string | null; terms_accepted_at: string | null; bmdc_lookup_url: string; verification_note_to_doctor: string;
  documents: { id: string; kind: string; mime: string; original_name: string; size: number; created_at: string }[];
  events: { at: string; actor: string; from: string; to: string; message: string; internal_note: string }[];
  duplicates: { bmdc: { id: string; name: string; status: string }[]; nid: { id: string; name: string; status: string }[] };
  subscription: SubscriptionState;
  subscriptions: { id: string; plan: string; status: string; starts_at: string; ends_at: string; note: string }[];
  payments: Payment[];
  usage: { patients: number; prescriptions: number };
};

type Act = { kind: "verification" | "account" | "subscription"; action: string; label: string; needsMessage?: boolean };

export default function AdminDoctorDetail() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-doctor", id], queryFn: () => get<Detail>(`/admin/doctors/${id}/`) });
  const plans = useQuery({ queryKey: ["admin-plans"], queryFn: () => get<Plan[]>("/admin/plans/") });
  const [act, setAct] = useState<Act | null>(null);
  const [form, setForm] = useState({ message: "", internal_note: "", reason: "", days: "30", plan: "" });
  const [nid, setNid] = useState<string | null>(null);
  const [nidOpen, setNidOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (q.isLoading) return <Spinner />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const s = d.verification_status;

  const run = async () => {
    if (!act) return;
    setBusy(true);
    try {
      const url = `/admin/doctors/${id}/${act.kind}/`;
      const body = act.kind === "verification" ? { action: act.action, message: form.message, internal_note: form.internal_note } : act.kind === "account" ? { action: act.action, reason: form.reason } : { action: act.action, reason: form.reason, days: form.days, plan: form.plan };
      await post(url, body);
      toast("success", `${act.label} — done`);
      setAct(null);
      setForm({ message: "", internal_note: "", reason: "", days: "30", plan: "" });
      q.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const reveal = async () => {
    try {
      const r = await post<{ nid: string }>(`/admin/doctors/${id}/reveal-nid/`, { reason: form.reason });
      setNid(r.nid);
      setNidOpen(false);
      setTimeout(() => setNid(null), 30_000);
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  const vActions: Act[] = [];
  if (["submitted", "pending_review"].includes(s)) vActions.push({ kind: "verification", action: "start_review", label: "Start review" });
  if (["submitted", "pending_review", "in_progress"].includes(s)) vActions.push({ kind: "verification", action: "approve", label: "Approve" }, { kind: "verification", action: "request_info", label: "Request info", needsMessage: true });
  if (["submitted", "pending_review", "in_progress", "info_required"].includes(s)) vActions.push({ kind: "verification", action: "reject", label: "Reject", needsMessage: true });
  if (s === "verified") vActions.push({ kind: "verification", action: "revoke", label: "Revoke", needsMessage: true });
  if (s !== "suspended") vActions.push({ kind: "verification", action: "suspend", label: "Suspend", needsMessage: true });
  else vActions.push({ kind: "verification", action: "reinstate", label: "Reinstate" });
  vActions.push({ kind: "verification", action: "note", label: "Add internal note" });

  return (
    <div className="space-y-5">
      <PageHeader
        title={d.full_name}
        sub={<>{d.phone} {d.email && `· ${d.email}`} · joined {fmtDate(d.created_at)} <Badge tone={statusTone(s)} className="ml-1">{VERIFICATION_LABEL[s]}</Badge></>}
        actions={vActions.map((a) => <Button key={a.action} size="sm" variant={a.action === "approve" ? "primary" : ["reject", "suspend", "revoke"].includes(a.action) ? "danger" : "secondary"} onClick={() => setAct(a)}>{a.label}</Button>)}
      />
      {(d.duplicates.bmdc.length > 0 || d.duplicates.nid.length > 0) && (
        <Alert tone="danger" title="Possible duplicate registration">
          {d.duplicates.bmdc.length > 0 && <p>Same BMDC number: {d.duplicates.bmdc.map((x) => <a key={x.id} className="underline" href={`/admin/doctors/${x.id}`}>{x.name} ({x.status})</a>)}</p>}
          {d.duplicates.nid.length > 0 && <p>Same NID: {d.duplicates.nid.map((x) => <a key={x.id} className="underline" href={`/admin/doctors/${x.id}`}>{x.name} ({x.status})</a>)}</p>}
        </Alert>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Professional identity" action={<a href={d.bmdc_lookup_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-sm text-brand">Check on BMDC <ExternalLink className="size-3.5" /></a>} />
            <dl className="grid gap-x-6 gap-y-3 p-5 text-sm sm:grid-cols-2">
              {[
                ["BMDC registration no.", d.bmdc_reg_no], ["Primary degree", `${d.primary_degree} ${d.primary_degree_institution ? `— ${d.primary_degree_institution}` : ""} ${d.primary_degree_year || ""}`],
                ["Qualifications", d.qualifications], ["Category / specialty", [d.category, d.specialty].filter(Boolean).join(" · ")], ["Designation", [d.designation, d.workplace].filter(Boolean).join(", ")],
                ["Phone verified", d.phone_verified ? "Yes" : "No"], ["Accuracy confirmed", fmtDateTime(d.accuracy_confirmed_at)], ["Terms accepted", fmtDateTime(d.terms_accepted_at)], ["Last login", fmtDateTime(d.last_login)],
              ].map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="font-medium">{v || "—"}</dd></div>)}
              <div>
                <dt className="text-xs text-muted">NID</dt>
                <dd className="flex items-center gap-2 font-medium">
                  <span className="tabular">{nid || d.nid_masked || "—"}</span>
                  {d.nid_masked && !nid && <button onClick={() => setNidOpen(true)} className="flex items-center gap-1 text-xs text-brand"><Eye className="size-3.5" /> Reveal</button>}
                </dd>
              </div>
            </dl>
          </Card>
          <Card>
            <CardHeader title="Verification documents" sub="Every view is recorded in the audit log." />
            {d.documents.length ? (
              <ul className="divide-y divide-line text-sm">
                {d.documents.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between px-5 py-3">
                    <span className="flex items-center gap-2"><FileText className="size-4 text-muted" /> <span><b className="font-medium">{doc.kind.replace(/_/g, " ")}</b><span className="block text-xs text-muted">{doc.original_name} · {(doc.size / 1024).toFixed(0)} KB · {fmtDate(doc.created_at)}</span></span></span>
                    <a href={`/api/v1/admin/verification-documents/${doc.id}/file/`} target="_blank" rel="noopener" className="font-medium text-brand">Open</a>
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 py-6 text-sm text-muted">No documents uploaded.</p>}
          </Card>
          <Card>
            <CardHeader title="Review history" />
            <ul className="divide-y divide-line text-sm">
              {d.events.map((e, i) => (
                <li key={i} className="px-5 py-3">
                  <p className="text-xs text-muted">{fmtDateTime(e.at)} · {e.actor}</p>
                  {e.to && <p>{VERIFICATION_LABEL[e.from] || e.from || "—"} → <b>{VERIFICATION_LABEL[e.to] || e.to}</b></p>}
                  {e.message && <p className="text-ink-2">To doctor: {e.message}</p>}
                  {e.internal_note && <p className="rounded bg-warning-50 px-2 py-1 text-ink-2">Internal: {e.internal_note}</p>}
                </li>
              ))}
              {!d.events.length && <li className="px-5 py-6 text-muted">No history.</li>}
            </ul>
          </Card>
        </div>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Subscription" />
            <div className="space-y-3 p-5 text-sm">
              <p><Badge tone={statusTone(d.subscription.status)}>{d.subscription.status}</Badge> {d.subscription.plan?.name} {d.subscription.ends_at && <>· ends {fmtDate(d.subscription.ends_at)}</>}</p>
              <div className="flex flex-wrap gap-1.5">
                {[["grant", "Grant plan"], ["extend", "Extend"], ["pause", "Pause"], ["resume", "Resume"], ["change_plan", "Change plan"], ["expire", "Expire now"], ["cancel", "Cancel"]].map(([a, l]) => (
                  <Button key={a} size="sm" variant="secondary" onClick={() => setAct({ kind: "subscription", action: a, label: l })}>{l}</Button>
                ))}
              </div>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {d.subscriptions.map((x) => <li key={x.id} className="px-3 py-2 text-xs"><b>{x.plan}</b> · {x.status} · {fmtDate(x.starts_at)} – {fmtDate(x.ends_at)}{x.note && <span className="block text-muted">{x.note}</span>}</li>)}
                {!d.subscriptions.length && <li className="px-3 py-2 text-xs text-muted">No subscriptions.</li>}
              </ul>
            </div>
          </Card>
          <Card>
            <CardHeader title="Payments" />
            <ul className="divide-y divide-line text-sm">
              {d.payments.map((p) => <li key={p.id} className="flex justify-between px-5 py-2.5"><span>{p.plan_name} · {p.method_display}<span className="block text-xs text-muted">{p.transaction_id} · {fmtDate(p.created_at)}</span></span><span className="text-right"><span className="tabular">{fmtBDT(p.amount)}</span><br /><Badge tone={statusTone(p.status)}>{p.status}</Badge></span></li>)}
              {!d.payments.length && <li className="px-5 py-4 text-muted">No payments.</li>}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Account" />
            <div className="space-y-3 p-5 text-sm">
              <p>Status: <b>{d.is_active ? "Active" : "Deactivated"}</b> · {d.usage.patients} patients · {d.usage.prescriptions} prescriptions (counts only)</p>
              <div className="flex flex-wrap gap-1.5">
                {d.is_active ? <Button size="sm" variant="secondary" onClick={() => setAct({ kind: "account", action: "deactivate", label: "Deactivate" })}>Deactivate</Button> : <Button size="sm" variant="secondary" onClick={() => setAct({ kind: "account", action: "reactivate", label: "Reactivate" })}>Reactivate</Button>}
                <Button size="sm" variant="secondary" onClick={() => setAct({ kind: "account", action: "unlock", label: "Unlock login" })}>Unlock login</Button>
              </div>
              <p className="text-xs text-muted">Admins cannot open patient records. Password resets are done by the doctor via OTP.</p>
            </div>
          </Card>
        </div>
      </div>

      <Dialog open={!!act} onClose={() => setAct(null)} title={act?.label || ""} footer={<><Button variant="ghost" onClick={() => setAct(null)}>Cancel</Button><Button onClick={run} loading={busy}>Confirm</Button></>}>
        {act?.kind === "verification" && (
          <div className="space-y-3">
            {act.action === "approve" && <Alert tone="brand">Approve only after confirming the BMDC number, name and degree on the official BMDC register.</Alert>}
            {act.action !== "note" && <Field label={act.needsMessage ? "Message to doctor (required)" : "Message to doctor (optional)"}>{(fid) => <Textarea id={fid} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />}</Field>}
            <Field label="Internal note (admins only)">{(fid) => <Textarea id={fid} value={form.internal_note} onChange={(e) => setForm({ ...form, internal_note: e.target.value })} />}</Field>
          </div>
        )}
        {act && act.kind !== "verification" && (
          <div className="space-y-3">
            {["grant", "change_plan"].includes(act.action) && (
              <Field label="Plan">{(fid) => <Select id={fid} value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}><option value="">Select plan</option>{plans.data?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.duration_days} days)</option>)}</Select>}</Field>
            )}
            {["grant", "extend"].includes(act.action) && <Field label="Days" hint={act.action === "grant" ? "Leave as plan duration or override" : undefined}>{(fid) => <Input id={fid} type="number" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />}</Field>}
            <Field label="Reason (recorded in audit log)">{(fid) => <Input id={fid} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />}</Field>
          </div>
        )}
      </Dialog>
      <Dialog open={nidOpen} onClose={() => setNidOpen(false)} title="Reveal full NID" footer={<Button onClick={reveal} disabled={form.reason.trim().length < 10}>Reveal for 30 seconds</Button>}>
        <p className="mb-3 text-sm text-muted">This access is logged with your name and reason.</p>
        <Field label="Justification">{(fid) => <Input id={fid} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Compare with uploaded NID image" />}</Field>
      </Dialog>
    </div>
  );
}
