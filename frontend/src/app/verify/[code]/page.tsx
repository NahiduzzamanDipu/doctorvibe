"use client";

import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, ShieldAlert, ShieldCheck } from "lucide-react";
import { useParams } from "next/navigation";
import { Logo } from "@/components/brand";
import { Badge, Card, Spinner } from "@/components/ui";
import { ApiError, get } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";

type V = {
  valid: boolean;
  status: string;
  rx_number: string;
  issued_at: string;
  integrity: "intact" | "mismatch";
  patient_initials: string;
  doctor: { name: string; qualifications: string; bmdc_reg_no: string; professional_verification: "verified" | "not_verified" };
  message?: string;
};

export default function VerifyPage() {
  const { code } = useParams<{ code: string }>();
  const q = useQuery({
    queryKey: ["verify", code],
    queryFn: async () => {
      try {
        return await get<V>(`/public/verify/${code}/`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
  });
  const v = q.data;
  return (
    <div className="min-h-dvh px-4 py-8">
      <div className="mx-auto max-w-md">
        <Logo />
        <h1 className="mt-8 text-xl font-semibold">Prescription verification</h1>
        <Card className="mt-4 overflow-hidden">
          {q.isLoading ? <Spinner label="Checking" /> : q.isError ? (
            <p className="p-6 text-sm text-danger">Could not check right now. Please try again.</p>
          ) : !v ? (
            <div className="p-6 text-center">
              <ShieldAlert className="mx-auto size-10 text-danger" />
              <p className="mt-3 font-semibold text-danger">Not found</p>
              <p className="mt-1 text-sm text-muted">No DoctorVibe prescription matches code <b>{code}</b>. It may be mistyped or not genuine.</p>
            </div>
          ) : (
            <>
              <div className={`p-6 text-center ${v.valid ? "bg-success-50" : "bg-danger-50"}`}>
                {v.valid ? <ShieldCheck className="mx-auto size-10 text-success" /> : <ShieldAlert className="mx-auto size-10 text-danger" />}
                <p className={`mt-2 text-lg font-semibold ${v.valid ? "text-success" : "text-danger"}`}>
                  {v.valid ? "Valid prescription" : v.status === "void" ? "This prescription was voided" : "Integrity check failed"}
                </p>
              </div>
              <dl className="divide-y divide-line text-sm">
                <Row k="Prescription ID" v={v.rx_number} />
                <Row k="Issued" v={fmtDateTime(v.issued_at)} />
                <Row k="Patient" v={v.patient_initials || "—"} />
                <Row k="Doctor" v={<>{v.doctor.name}<span className="block text-xs text-muted">{v.doctor.qualifications}</span></>} />
                <Row k="BMDC Reg. No." v={v.doctor.bmdc_reg_no || "—"} />
                <Row k="Professional verification" v={v.doctor.professional_verification === "verified" ? <Badge tone="success"><BadgeCheck className="size-3" /> Verified by DoctorVibe</Badge> : <Badge tone="warning">Not verified</Badge>} />
                <Row k="Content integrity" v={v.integrity === "intact" ? <Badge tone="success">Unchanged since issue</Badge> : <Badge tone="danger">Altered</Badge>} />
              </dl>
            </>
          )}
        </Card>
        <p className="mt-4 text-xs text-muted">For privacy, this page shows only what is needed to confirm authenticity. Compare the medicines with the paper copy.</p>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-5 py-3">
      <dt className="text-muted">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}
