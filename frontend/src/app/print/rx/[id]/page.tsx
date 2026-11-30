"use client";

import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { RxSheet, pageSize } from "@/components/rx-sheet";
import { Button, ErrorState, Spinner } from "@/components/ui";
import { get } from "@/lib/api";
import type { Prescription } from "@/lib/types";

function PrintInner() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const q = useQuery({ queryKey: ["rx", id], queryFn: () => get<Prescription>(`/prescriptions/${id}/`) });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    document.title = `${q.data.rx_number || "Prescription"} — ${q.data.patient.name}`;
    const t = setTimeout(() => {
      setReady(true);
      if (params.get("auto")) window.print();
    }, 700); // allow fonts + QR to render
    return () => clearTimeout(t);
  }, [q.data, params]);

  if (q.isLoading) return <Spinner />;
  if (!q.data) return <ErrorState error={q.error} />;
  const rx = q.data;
  const [w, h] = pageSize(rx.design_detail);
  const origin = window.location.origin;

  return (
    <div className="min-h-dvh bg-sunken py-6 print:bg-white print:py-0">
      <style>{`@page { size: ${w}mm ${h}mm; margin: 0; } @media print { html, body { width: ${w}mm; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <p className="text-sm text-muted">Choose “Save as PDF” as the printer to download a PDF. Turn off browser headers and footers.</p>
        <Button onClick={() => window.print()} disabled={!ready}><Printer className="size-4" /> Print</Button>
      </div>
      <div className="mx-auto w-fit bg-white shadow-[var(--shadow-pop)] print:shadow-none">
        <RxSheet
          data={rx}
          design={rx.design_detail}
          draft={rx.status === "draft"}
          verifyBase={origin}
          signatureUrl="/api/v1/doctor/signature/"
          logoUrl={rx.design_detail?.has_logo ? `/api/v1/prescription-designs/${rx.design_detail.id}/logo/` : undefined}
        />
      </div>
    </div>
  );
}

export default function PrintPage() {
  return <Suspense><PrintInner /></Suspense>;
}
