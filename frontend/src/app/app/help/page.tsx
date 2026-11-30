"use client";

import { useQuery } from "@tanstack/react-query";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { get } from "@/lib/api";

const GUIDE = [
  ["Write a prescription fast", "Press New Rx, type the patient's phone number, pick them, then type medicine names and press Enter. Tab moves between dose, frequency and duration. Your last-used instructions for each medicine are filled in automatically — always review them."],
  ["Working offline", "Every keystroke is saved on your device first. If the internet drops, keep writing — the status shows “Offline — saved locally”. It syncs when you're back online. A prescription can only be finalized while online, so nothing is ever issued without the server confirming it."],
  ["Recovering a draft", "Open Prescriptions. Drafts saved on this device that haven't synced are listed at the top."],
  ["Printing on your existing pad", "Go to Prescription Design, enable “pre-printed pad”, run a test print on plain paper, hold it over your pad and adjust the shift values."],
  ["Download a PDF", "Open a finalized prescription → Print / Save PDF → choose “Save as PDF” as the printer."],
  ["Verification QR", "Each finalized prescription has a QR code. Pharmacies scanning it see only the prescription ID, issue date, your name and BMDC number and whether the content is unchanged — never the patient's medical details."],
  ["Subscription", "Plans never renew automatically. When a plan ends, your records stay readable and exportable; renew any time from Subscription & Billing."],
];

export default function HelpPage() {
  const cfg = useQuery({ queryKey: ["public-config"], queryFn: () => get<{ settings: { support_email: string; support_phone: string; faq: { q: string; a: string }[] } }>("/public/config/") });
  const s = cfg.data?.settings;
  return (
    <div className="space-y-5">
      <PageHeader title="Help & support" />
      <Card className="p-5">
        <p className="font-semibold">Contact support</p>
        <p className="mt-1 text-sm text-ink-2">
          {s?.support_phone || s?.support_email ? <>Phone: {s.support_phone || "—"} · Email: {s.support_email ? <a className="text-brand" href={`mailto:${s.support_email}`}>{s.support_email}</a> : "—"}</> : "Support contact details will be published by the platform administrator."}
        </p>
      </Card>
      <Card>
        <CardHeader title="Doctor guide" />
        <div className="divide-y divide-line">
          {GUIDE.map(([q, a]) => (
            <details key={q} className="group px-5 py-3">
              <summary className="cursor-pointer list-none font-medium marker:hidden">{q}</summary>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{a}</p>
            </details>
          ))}
          {s?.faq?.map((f) => (
            <details key={f.q} className="px-5 py-3"><summary className="cursor-pointer font-medium">{f.q}</summary><p className="mt-2 text-sm text-ink-2">{f.a}</p></details>
          ))}
        </div>
      </Card>
    </div>
  );
}
