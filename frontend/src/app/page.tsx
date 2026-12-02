"use client";

import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarClock, CloudOff, FileText, History, Lock, Pill, QrCode, Smartphone, Users } from "lucide-react";
import Link from "next/link";
import { PlanCards } from "@/components/billing";
import { Logo } from "@/components/brand";
import { RxSheet, SheetPreview, type SheetData } from "@/components/rx-sheet";
import { LinkButton, Spinner } from "@/components/ui";
import { get } from "@/lib/api";
import type { Plan } from "@/lib/types";

const SAMPLE: SheetData = {
  rx_number: "RX-2611-000128",
  visit_at: "2026-11-29T10:00:00+06:00",
  doctor_header: { name: "Dr. Sample Name", qualifications: "MBBS, FCPS (Medicine)", specialty: "Medicine Specialist", designation: "", workplace: "", bmdc_reg_no: "A-00000", is_verified: true, chamber: { name: "Your Chamber Name", address: "Road 00, Dhanmondi, Dhaka", phone: "01XXX-XXXXXX" } },
  patient: { name: "Patient Name", code: "P-00128", age: "42 y", gender: "Male" },
  bp_systolic: 130, bp_diastolic: 85, pulse: 82, temperature_f: "100.4",
  chief_complaints: [{ text: "Fever", duration: "3 days" }, { text: "Body ache", duration: "2 days" }],
  examination: "Throat congested",
  diagnosis: ["Viral fever"],
  investigations: [{ name: "CBC", note: "" }],
  items: [
    { medicine: null, medicine_name: "Tab. Example 500 mg", generic_name: "", dose: "1 tab", frequency: "1+1+1", duration: "5 days", quantity: "", route: "", timing: "after meal", instructions: "" },
    { medicine: null, medicine_name: "Cap. Example 20 mg", generic_name: "", dose: "1 cap", frequency: "1+0+1", duration: "7 days", quantity: "", route: "", timing: "before meal", instructions: "" },
  ],
  advice: "প্রচুর পানি পান করবেন। Rest for 3 days.",
  follow_up_note: "After 7 days with CBC report",
};

const FEATURES = [
  { icon: FileText, title: "Prescription in under a minute", body: "Keyboard-first builder: type a brand, press Enter, tab through dose, frequency and duration. Your usual instructions fill in — you always review." },
  { icon: History, title: "Returning patients by phone", body: "Type the number in any format — 017…, +88017…, 88017… — and see every previous visit, diagnosis and prescription as a timeline." },
  { icon: Pill, title: "Medicine search for Bangladesh", body: "Search by brand, generic, company, strength, form shorthand (Tab, Cap, Syp) or drug group. Favourites and recents one tap away." },
  { icon: Building2, title: "Multiple chambers", body: "Separate hours, fees and serials for every chamber. Switch the chamber printed on a prescription in one tap." },
  { icon: CalendarClock, title: "Serials & follow-ups", body: "A live serial queue with waiting estimates, and follow-ups created automatically from the date you write." },
  { icon: CloudOff, title: "Never lose a prescription", body: "Every keystroke is saved on your device first. Power cut or no internet? Keep writing — it syncs when you're back." },
  { icon: QrCode, title: "QR-verifiable prescriptions", body: "Pharmacies scan to confirm the prescription is genuine and unaltered — without seeing the patient's history." },
  { icon: Smartphone, title: "Made for your phone too", body: "A real mobile layout with large touch targets and a bottom action bar — not a shrunken desktop." },
  { icon: Lock, title: "Private by design", body: "Each doctor's patients are isolated. NID is encrypted. Platform admins cannot open patient records." },
];

export default function Landing() {
  const cfg = useQuery({ queryKey: ["public-config"], queryFn: () => get<{ settings: { faq: { q: string; a: string }[]; support_email: string; support_phone: string; platform_name: string }; plans: Plan[] }>("/public/config/") });
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-ink-2 md:flex">
            <a href="#features" className="hover:text-ink">Features</a>
            <a href="#design" className="hover:text-ink">Prescription design</a>
            <a href="#pricing" className="hover:text-ink">Pricing</a>
            <a href="#faq" className="hover:text-ink">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="px-3 text-sm font-medium text-ink-2 hover:text-ink">Sign in</Link>
            <LinkButton href="/register" size="sm">Start your account</LinkButton>
          </div>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-14 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:pt-20">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand-50 px-3 py-1 text-xs font-medium text-brand">For BMDC-registered doctors in Bangladesh</p>
          <h1 className="mt-5 text-[40px] font-semibold leading-[1.05] tracking-[-0.025em] text-ink sm:text-[54px]">
            Your practice. Your patients. Your prescription. <span className="text-brand">All in one place.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-2">
            A smarter digital workspace for doctors in Bangladesh. Write professional prescriptions, manage patient history, organize chambers, and simplify your everyday practice.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <LinkButton href="/register" size="lg">Start your doctor account</LinkButton>
            <LinkButton href="#features" size="lg" variant="secondary">Explore features</LinkButton>
          </div>
          <p className="mt-5 text-sm text-muted">Plans never renew automatically. No hidden fees.</p>
        </div>
        <div className="relative">
          <div className="rotate-[1.2deg] rounded-xl border border-line bg-white p-2 shadow-[var(--shadow-pop)]">
            <SheetPreview><RxSheet data={SAMPLE} /></SheetPreview>
          </div>
          <p className="mt-3 text-center text-xs text-muted">Illustration with sample content</p>
        </div>
      </section>

      <section id="workflow" className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-14 md:grid-cols-4">
          {[["1", "Find the patient", "Type the phone number. Returning patients appear with their history."], ["2", "Write", "Complaints, vitals, diagnosis, medicines — keyboard or touch."], ["3", "Review", "See the exact printed page before you finalize."], ["4", "Print or share", "A4, A5 or your own pad. PDF, QR and a private patient link."]].map(([n, t, b]) => (
            <div key={n}>
              <p className="font-serif text-3xl text-brand">{n}</p>
              <p className="mt-2 font-semibold">{t}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight">Built around how doctors in Bangladesh actually work.</h2>
        <div className="mt-10 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div key={title}>
              <Icon className="size-6 text-brand" aria-hidden />
              <p className="mt-3 font-semibold">{title}</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-ink-2">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="design" className="bg-brand-700 text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 lg:grid-cols-2 lg:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">A prescription that looks like yours.</h2>
            <p className="mt-4 text-white/75">Ten professional layouts, your colours, Bangla and English header lines, logo and signature. Already have a printed pad? Turn on pad mode and calibrate the print position in millimetres.</p>
            <ul className="mt-6 space-y-2 text-sm text-white/85">
              <li>• A4, A5, Letter or a custom size</li>
              <li>• Hide sections you don&apos;t use</li>
              <li>• Verification QR on every finalized prescription</li>
            </ul>
          </div>
          <div className="grid grid-cols-3 gap-3" aria-hidden>
            {["#0F5C5C", "#1F3A5F", "#8E3B5B", "#183B56", "#2D6A8E", "#17201F"].map((c) => (
              <div key={c} className="aspect-[1/1.41] rounded-lg bg-white p-2">
                <div className="h-3 rounded-sm" style={{ background: c }} />
                <div className="mt-2 space-y-1">{[70, 50, 85, 60, 40].map((w, i) => <div key={i} className="h-1 rounded bg-ink/10" style={{ width: `${w}%` }} />)}</div>
                <p className="mt-2 font-serif text-lg leading-none" style={{ color: c }}>℞</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-3xl font-semibold tracking-tight">Simple pricing</h2>
        <p className="mt-2 text-ink-2">Pay for the period you choose. Nothing renews automatically — we remind you before it ends, and your records stay readable and exportable after expiry.</p>
        <div className="mt-8">{cfg.isLoading ? <Spinner /> : <PlanCards plans={cfg.data?.plans || []} />}</div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-16 md:grid-cols-3">
          <div className="md:col-span-1"><Users className="size-6 text-brand" /><h2 className="mt-3 text-2xl font-semibold tracking-tight">Security & privacy</h2></div>
          <ul className="space-y-3 text-[15px] text-ink-2 md:col-span-2">
            <li><b className="text-ink">Verified doctors only.</b> Our team checks every BMDC registration against the official register before showing a verified badge.</li>
            <li><b className="text-ink">Isolated records.</b> Patients belong to the doctor who registered them; the same phone number under another doctor is a separate record.</li>
            <li><b className="text-ink">Encrypted identity data.</b> NID numbers are encrypted at rest and shown masked.</li>
            <li><b className="text-ink">Audited.</b> Sensitive admin actions are written to a tamper-evident audit log.</li>
          </ul>
        </div>
      </section>

      <section id="faq" className="mx-auto max-w-3xl px-4 py-20">
        <h2 className="text-3xl font-semibold tracking-tight">Questions</h2>
        <div className="mt-6 divide-y divide-line rounded-2xl border border-line bg-surface">
          {[
            { q: "Does the subscription renew automatically?", a: "No. Never. When your period ends you choose whether to renew. Nothing is charged without you paying manually." },
            { q: "What happens to my patients when my plan ends?", a: "Nothing is deleted. Your workspace becomes read-only: you can view, print and export everything, and renew any time." },
            { q: "Can I use it without internet?", a: "You can keep writing a prescription when the connection drops; it is saved on your device and synced later. Finalizing needs a connection so every issued prescription is confirmed by the server." },
            { q: "Is my BMDC verification automatic?", a: "No. There is no official public BMDC API, so our team reviews each registration manually against the BMDC register." },
            ...(cfg.data?.settings.faq || []),
          ].map((f) => (
            <details key={f.q} className="px-5 py-4">
              <summary className="cursor-pointer font-medium">{f.q}</summary>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-muted">
          <Logo />
          <p>Less Paperwork. More Patient Care.</p>
          <div className="flex gap-4">
            <Link href="/legal/terms">Terms</Link>
            <Link href="/legal/privacy">Privacy</Link>
            {cfg.data?.settings.support_email && <a href={`mailto:${cfg.data.settings.support_email}`}>Contact</a>}
          </div>
        </div>
        <p className="whitespace-nowrap px-4 pb-6 text-center text-xs text-muted">
          © 2026 <span aria-hidden="true">·</span> Developed by{" "}
          <a
            href="https://mdnahiduzzaman-dipu.pages.dev/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-ink-2 transition-colors duration-200 hover:text-brand focus-visible:rounded-sm"
          >
            MD Nahiduzzaman Dipu
          </a>
        </p>
      </footer>
    </div>
  );
}
