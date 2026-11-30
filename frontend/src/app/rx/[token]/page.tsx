"use client";

import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { useParams } from "next/navigation";
import { Logo } from "@/components/brand";
import { RxSheet, SheetPreview, pageSize } from "@/components/rx-sheet";
import { Button, Card, ErrorState, Spinner } from "@/components/ui";
import { get } from "@/lib/api";
import type { Prescription } from "@/lib/types";

export default function SharedRxPage() {
  const { token } = useParams<{ token: string }>();
  const q = useQuery({ queryKey: ["shared", token], queryFn: () => get<Prescription>(`/public/rx/${token}/`), retry: false });
  if (q.isLoading) return <Spinner />;
  if (!q.data)
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <Logo />
        <Card className="mt-6"><ErrorState error={q.error} /></Card>
      </div>
    );
  const rx = q.data;
  const [w, h] = pageSize(rx.design_detail);
  return (
    <div className="min-h-dvh px-3 py-6 print:p-0">
      <style>{`@page { size: ${w}mm ${h}mm; margin: 0; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-3xl items-center justify-between">
        <Logo />
        <Button variant="secondary" onClick={() => window.print()}><Printer className="size-4" /> Print / Save PDF</Button>
      </div>
      <div className="mx-auto max-w-3xl print:hidden">
        <SheetPreview design={rx.design_detail}>
          <RxSheet data={rx} design={rx.design_detail} verifyBase={window.location.origin} />
        </SheetPreview>
      </div>
      <div className="hidden print:block">
        <RxSheet data={rx} design={rx.design_detail} verifyBase={window.location.origin} />
      </div>
    </div>
  );
}
