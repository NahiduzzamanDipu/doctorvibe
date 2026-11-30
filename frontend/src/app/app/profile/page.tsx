"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Upload } from "lucide-react";
import { useState } from "react";
import { ProfileForm, VerificationDocuments } from "@/components/profile-form";
import { useToast } from "@/components/providers";
import { Alert, Badge, Button, Card, CardHeader, PageHeader, statusTone } from "@/components/ui";
import { api, del, errorMessage, get } from "@/lib/api";
import { VERIFICATION_LABEL, fmtDate } from "@/lib/format";
import { useMe } from "@/lib/session";

type Verification = { status: string; note: string; verified_at: string | null; history: { at: string; status: string; message: string }[] };

export default function ProfilePage() {
  const { data: me } = useMe();
  const toast = useToast();
  const qc = useQueryClient();
  const v = useQuery({ queryKey: ["verification"], queryFn: () => get<Verification>("/doctor/verification/") });
  const [sigKey, setSigKey] = useState(0);
  const status = v.data?.status || me?.doctor?.verification_status || "draft";

  const upload = async (f?: File) => {
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      await api("/doctor/signature/", { method: "POST", body: fd });
      setSigKey((k) => k + 1);
      qc.invalidateQueries({ queryKey: ["me"] });
      toast("success", "Signature saved");
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const removeSig = async () => {
    await del("/doctor/signature/").catch(() => {});
    qc.invalidateQueries({ queryKey: ["me"] });
    setSigKey((k) => k + 1);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="My profile" sub="This information appears on your prescriptions and public verification page." />
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-muted">Professional verification</p>
            <p className="mt-1 flex items-center gap-2 text-lg font-semibold">
              {status === "verified" && <BadgeCheck className="size-5 text-brand" />} {VERIFICATION_LABEL[status]}
              <Badge tone={statusTone(status)}>{status}</Badge>
            </p>
            {v.data?.verified_at && <p className="text-xs text-muted">Verified on {fmtDate(v.data.verified_at)} against the BMDC register by DoctorVibe staff.</p>}
          </div>
        </div>
        {v.data?.note && status !== "verified" && <div className="mt-3"><Alert tone={status === "rejected" ? "danger" : "warning"}>{v.data.note}</Alert></div>}
      </Card>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader title="Professional details" />
          <div className="p-5"><ProfileForm /></div>
        </Card>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Signature" sub="PNG with transparent background works best." />
            <div className="space-y-3 p-5">
              <div className="grid h-24 place-items-center rounded-xl border border-dashed border-line-strong bg-white">
                {me?.doctor?.has_signature ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={sigKey} src={`/api/v1/doctor/signature/?v=${sigKey}`} alt="Your signature" className="max-h-20" />
                ) : <span className="text-sm text-muted">No signature uploaded</span>}
              </div>
              <div className="flex gap-2">
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-3 text-sm hover:bg-sunken">
                  <Upload className="size-4" /> Upload
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
                </label>
                {me?.doctor?.has_signature && <Button size="sm" variant="ghost" onClick={removeSig}>Remove</Button>}
              </div>
            </div>
          </Card>
          <Card>
            <CardHeader title="Verification documents" />
            <div className="p-4"><VerificationDocuments editable={["draft", "info_required", "rejected"].includes(status)} /></div>
          </Card>
          {!!v.data?.history.length && (
            <Card>
              <CardHeader title="Review history" />
              <ul className="divide-y divide-line text-sm">
                {v.data.history.map((h, i) => <li key={i} className="px-5 py-2.5"><Badge tone={statusTone(h.status)}>{VERIFICATION_LABEL[h.status] || h.status || "Note"}</Badge> <span className="text-xs text-muted">{fmtDate(h.at)}</span>{h.message && <p className="mt-1 text-ink-2">{h.message}</p>}</li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
