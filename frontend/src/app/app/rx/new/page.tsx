"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { PatientPicker } from "@/components/patient-picker";
import { Card, PageHeader, Spinner } from "@/components/ui";
import { draftStore } from "@/lib/draftStore";
import { get } from "@/lib/api";
import { uuid } from "@/lib/format";
import { emptyDraft } from "@/lib/rx";
import { useMe } from "@/lib/session";
import type { Patient } from "@/lib/types";

function NewRxInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: me } = useMe();
  const pid = params.get("patient");
  const appt = params.get("appointment");
  const patient = useQuery({ queryKey: ["patient", pid], queryFn: () => get<Patient>(`/patients/${pid}/`), enabled: !!pid });
  const started = useRef(false);

  const start = async (p: Patient) => {
    if (started.current) return;
    started.current = true;
    const clientId = uuid();
    const data = emptyDraft(p, me?.doctor?.default_chamber_id || null, me?.doctor?.prescription_language === "bn" ? "bn" : "en");
    if (appt) data.appointment = appt;
    if (p.visit_count > 0) data.visit_type = "follow_up";
    await draftStore.put({ clientId, data, baseVersion: null, dirty: true, patientName: p.full_name, updatedAt: Date.now() }).catch(() => {});
    router.replace(`/app/rx/${clientId}`);
  };

  useEffect(() => {
    if (patient.data && me) start(patient.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.data, me]);

  if (pid) return <Spinner label="Starting prescription" />;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="New prescription" sub="Find a returning patient by phone number, or add a new one." />
      <Card className="p-4 sm:p-5">
        <PatientPicker onPick={start} autoFocus />
      </Card>
    </div>
  );
}

export default function NewRxPage() {
  return (
    <Suspense>
      <NewRxInner />
    </Suspense>
  );
}
