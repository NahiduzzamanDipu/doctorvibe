"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, FilePlus2, Link2, MessageCircle, Printer, Share2, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useToast } from "@/components/providers";
import { RxSheet, SheetPreview } from "@/components/rx-sheet";
import { Alert, Badge, Button, Card, CardHeader, Dialog, ErrorState, Field, Input, LinkButton, PageHeader, Select, Spinner, statusTone } from "@/components/ui";
import { del, errorMessage, get, post } from "@/lib/api";
import { fmtDate, fmtDateTime, uuid } from "@/lib/format";
import type { Prescription } from "@/lib/types";

type Share = { id: string; channel: string; expires_at: string; revoked_at: string | null; access_count: number; created_at: string };

function Inner() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rx", id], queryFn: () => get<Prescription>(`/prescriptions/${id}/`) });
  const shares = useQuery({ queryKey: ["rx-shares", id], queryFn: () => get<Share[]>(`/prescriptions/${id}/shares/`), enabled: q.data?.status === "finalized" });
  const [shareOpen, setShareOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [hours, setHours] = useState("72");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const rx = q.data;
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const createShare = async () => {
    setBusy(true);
    try {
      const r = await post<{ token: string }>(`/prescriptions/${id}/shares/`, { expires_in_hours: Number(hours), channel: "link" });
      setLink(`${origin}/rx/${r.token}`);
      shares.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (sid: string) => {
    await post(`/prescriptions/${id}/shares/${sid}/revoke/`).catch((e) => toast("error", errorMessage(e)));
    shares.refetch();
  };
  const clone = async (mode: "full" | "medicines") => {
    try {
      const r = await post<Prescription>(`/prescriptions/${id}/clone/`, { client_id: uuid(), mode });
      router.push(`/app/rx/${r.client_id}`);
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const doVoid = async () => {
    try {
      await post(`/prescriptions/${id}/void/`, { reason });
      setVoidOpen(false);
      qc.invalidateQueries({ queryKey: ["rx", id] });
      toast("success", "Prescription voided");
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const discard = async () => {
    if (!confirm("Discard this draft? This cannot be undone.")) return;
    try {
      await del(`/prescriptions/${id}/`);
      router.replace("/app/prescriptions");
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const whatsapp = link ? `https://wa.me/?text=${encodeURIComponent(`Your prescription from ${rx.doctor_header.name}: ${link}`)}` : "";

  return (
    <div>
      {params.get("new") && (
        <div className="mb-4">
          <Alert tone="success" title="Prescription issued">{rx.rx_number} is finalized and can be verified by QR code.</Alert>
        </div>
      )}
      <PageHeader
        title={rx.rx_number || "Draft prescription"}
        sub={<>{rx.patient.name} · {rx.patient.code} · {fmtDateTime(rx.finalized_at || rx.updated_at)} <Badge tone={statusTone(rx.status)} className="ml-1">{rx.status}</Badge></>}
        actions={
          rx.status === "draft" ? (
            <>
              <LinkButton href={`/app/rx/${rx.client_id}`}>Continue editing</LinkButton>
              <Button variant="ghost" onClick={discard}><Trash2 className="size-4" /> Discard</Button>
            </>
          ) : (
            <>
              <Button onClick={() => window.open(`/print/rx/${rx.id}?auto=1`, "_blank")}><Printer className="size-4" /> Print / Save PDF</Button>
              {rx.status === "finalized" && <Button variant="secondary" onClick={() => setShareOpen(true)}><Share2 className="size-4" /> Share</Button>}
              <Button variant="secondary" onClick={() => clone("full")}><FilePlus2 className="size-4" /> Edit as new</Button>
            </>
          )
        }
      />
      {rx.status === "void" && <div className="mb-4"><Alert tone="danger" title="Voided">{rx.void_reason}</Alert></div>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="p-3 sm:p-5">
          <SheetPreview design={rx.design_detail}>
            <RxSheet data={rx} design={rx.design_detail} draft={rx.status === "draft"} verifyBase={origin} signatureUrl={rx.doctor_header ? "/api/v1/doctor/signature/" : undefined} logoUrl={rx.design_detail?.has_logo ? `/api/v1/prescription-designs/${rx.design_detail.id}/logo/` : undefined} />
          </SheetPreview>
        </Card>
        <div className="space-y-4">
          {rx.status === "finalized" && (
            <Card className="p-4">
              <p className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4 text-brand" /> Verification</p>
              <p className="mt-1 text-sm text-muted">Pharmacies can scan the QR code or visit:</p>
              <a className="mt-1 block break-all text-sm text-brand" href={`/verify/${rx.verify_code}`} target="_blank">{origin}/verify/{rx.verify_code}</a>
            </Card>
          )}
          <Card>
            <CardHeader title="Next visit" />
            <div className="space-y-2 p-4 text-sm">
              <p>{rx.follow_up_date ? <>Follow-up on <b>{fmtDate(rx.follow_up_date)}</b></> : "No follow-up set."}</p>
              <Button variant="subtle" size="sm" onClick={() => clone("medicines")}>New visit with same medicines</Button>
            </div>
          </Card>
          {rx.status === "finalized" && (
            <Card>
              <CardHeader title="Shared links" />
              {shares.data?.length ? (
                <ul className="divide-y divide-line text-sm">
                  {shares.data.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                      <span>
                        {s.revoked_at ? <Badge tone="danger">Revoked</Badge> : new Date(s.expires_at) < new Date() ? <Badge>Expired</Badge> : <Badge tone="success">Active</Badge>}
                        <span className="ml-2 text-xs text-muted">until {fmtDate(s.expires_at)} · {s.access_count} views</span>
                      </span>
                      {!s.revoked_at && new Date(s.expires_at) > new Date() && <Button size="sm" variant="ghost" onClick={() => revoke(s.id)}>Revoke</Button>}
                    </li>
                  ))}
                </ul>
              ) : <p className="px-4 py-4 text-sm text-muted">Not shared yet.</p>}
              <div className="border-t border-line p-3">
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => setVoidOpen(true)}><XCircle className="size-4" /> Void prescription</Button>
              </div>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={shareOpen} onClose={() => { setShareOpen(false); setLink(null); }} title="Share with patient">
        {!link ? (
          <div className="space-y-4">
            <p className="text-sm text-muted">Creates a private link the patient can open without an account. You can revoke it anytime.</p>
            <Field label="Link expires after">
              {(fid) => (
                <Select id={fid} value={hours} onChange={(e) => setHours(e.target.value)}>
                  <option value="24">24 hours</option>
                  <option value="72">3 days</option>
                  <option value="168">7 days</option>
                  <option value="720">30 days</option>
                </Select>
              )}
            </Field>
            <Button onClick={createShare} loading={busy}><Link2 className="size-4" /> Create secure link</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <Alert tone="success" title="Link created"><span className="flex items-center gap-1"><CheckCircle2 className="size-4" /> Copy it now — it won&apos;t be shown again.</span></Alert>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Share link" />
              <Button variant="secondary" onClick={() => { navigator.clipboard.writeText(link); toast("success", "Link copied"); }}><Copy className="size-4" /></Button>
            </div>
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1f8f4e] px-4 text-sm font-medium text-white">
              <MessageCircle className="size-4" /> Send via WhatsApp
            </a>
            <p className="text-xs text-muted">The WhatsApp message contains only the link — no medical details.</p>
          </div>
        )}
      </Dialog>

      <Dialog open={voidOpen} onClose={() => setVoidOpen(false)} title="Void prescription"
        footer={<><Button variant="ghost" onClick={() => setVoidOpen(false)}>Cancel</Button><Button variant="danger" onClick={doVoid} disabled={reason.trim().length < 3}>Void</Button></>}>
        <p className="mb-3 text-sm text-muted">The prescription stays in the record but QR verification will show it as void, and shared links stop working.</p>
        <Field label="Reason">{(fid) => <Input id={fid} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Issued to wrong patient" />}</Field>
      </Dialog>
    </div>
  );
}

export default function RxViewPage() {
  return <Suspense><Inner /></Suspense>;
}
