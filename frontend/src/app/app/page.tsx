"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CalendarPlus, FilePlus2, Search, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { Badge, Card, CardHeader, EmptyState, ErrorState, LinkButton, Skeleton, Stat, statusTone } from "@/components/ui";
import { get } from "@/lib/api";
import { fmtDate, fmtTime } from "@/lib/format";
import { useMe } from "@/lib/session";

type Dash = {
  today: { patients: number; prescriptions: number; appointments_pending: number; appointments_total: number; followups_due: number; followups_overdue: number };
  drafts: number;
  current_chamber: { id: string; name: string; today_schedule: { start: string; end: string }[] } | null;
  trend: { date: string; visits: number }[];
  recent_prescriptions: { id: string; rx_number: string; status: string; patient: string; updated_at: string; diagnosis: string[] }[];
  recent_patients: { id: string; name: string; code: string; phone: string; age: string }[];
  totals: { patients: number; prescriptions: number };
};

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Dhaka" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function Overview() {
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => get<Dash>("/doctor/dashboard/"), refetchInterval: 60_000 });
  const d = q.data;
  const sub = me?.workspace?.subscription;
  const max = Math.max(1, ...(d?.trend.map((t) => t.visits) || [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{fmtDate(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{greeting()}, {me?.user.full_name.replace(/^Dr\.?\s*/i, "Dr. ")}</h1>
          {d?.current_chamber && (
            <p className="mt-1 text-sm text-ink-2">
              {d.current_chamber.name}
              {d.current_chamber.today_schedule.length > 0 ? ` · today ${d.current_chamber.today_schedule.map((s) => `${fmtTime(s.start)}–${fmtTime(s.end)}`).join(", ")}` : " · no hours today"}
            </p>
          )}
        </div>
        <LinkButton href="/app/rx/new" size="lg"><FilePlus2 className="size-5" /> New prescription</LinkButton>
      </div>

      {q.isError && <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!d ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[92px] rounded-[var(--radius-card)]" />) : (
          <>
            <Stat label="Patients today" value={d.today.patients} hint={`${d.totals.patients} total patients`} href="/app/patients" />
            <Stat label="Prescriptions today" value={d.today.prescriptions} hint={d.drafts ? `${d.drafts} draft${d.drafts > 1 ? "s" : ""} open` : "No open drafts"} href="/app/prescriptions" />
            <Stat label="Waiting / booked" value={d.today.appointments_pending} hint={`${d.today.appointments_total} serials today`} href="/app/appointments" />
            <Stat label="Follow-ups due" value={d.today.followups_due} hint={d.today.followups_overdue ? <span className="text-danger">{d.today.followups_overdue} overdue</span> : "None overdue"} href="/app/follow-ups" />
          </>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Visits — last 14 days" sub={d ? `${d.trend.reduce((a, b) => a + b.visits, 0)} visits` : undefined} />
            <div className="px-5 pb-4 pt-5">
              {!d ? <Skeleton className="h-32" /> : d.trend.every((t) => !t.visits) ? (
                <p className="py-10 text-center text-sm text-muted">Visit activity will appear here once you start seeing patients.</p>
              ) : (
                <div className="flex h-36 items-end gap-1.5" role="img" aria-label="Daily visits bar chart">
                  {d.trend.map((t) => (
                    <div key={t.date} className="group flex flex-1 flex-col items-center gap-1">
                      <span className="tabular text-[10px] text-muted opacity-0 group-hover:opacity-100">{t.visits}</span>
                      <div className="w-full rounded-t-[3px] bg-brand/80 transition-colors group-hover:bg-brand" style={{ height: `${(t.visits / max) * 100}%`, minHeight: t.visits ? 4 : 1 }} />
                      <span className="text-[10px] text-muted">{new Date(t.date).getDate()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Recent prescriptions" action={<Link href="/app/prescriptions" className="text-sm text-brand">View all</Link>} />
            {!d ? <div className="p-5"><Skeleton className="h-24" /></div> : d.recent_prescriptions.length === 0 ? (
              <EmptyState title="No prescriptions yet" body="Write your first prescription in under a minute." action={<LinkButton href="/app/rx/new" size="sm">Start now</LinkButton>} />
            ) : (
              <ul className="divide-y divide-line">
                {d.recent_prescriptions.map((r) => (
                  <li key={r.id}>
                    <Link href={`/app/prescriptions/${r.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-sunken">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{r.patient}</span>
                        <span className="block truncate text-xs text-muted">{r.diagnosis.join(", ") || "—"} · {fmtDate(r.updated_at)}</span>
                      </span>
                      <Badge tone={statusTone(r.status)}>{r.rx_number || r.status}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Quick actions" />
            <div className="grid grid-cols-2 gap-2 p-3">
              {[
                { href: "/app/patients?new=1", icon: UserPlus, label: "Add patient" },
                { href: "/app/patients", icon: Search, label: "Search patient" },
                { href: "/app/appointments?new=1", icon: CalendarPlus, label: "Schedule" },
                { href: "/app/follow-ups", icon: CalendarClock, label: "Follow-ups" },
                { href: "/app/appointments", icon: Users, label: "Today's queue" },
                { href: "/app/rx/new", icon: FilePlus2, label: "Prescription" },
              ].map(({ href, icon: Icon, label }) => (
                <Link key={label} href={href} className="flex flex-col items-start gap-2 rounded-xl border border-line p-3 text-sm font-medium hover:border-brand/40 hover:bg-brand-50/40">
                  <Icon className="size-5 text-brand" /> {label}
                </Link>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Recent patients" />
            {!d ? <div className="p-5"><Skeleton className="h-24" /></div> : d.recent_patients.length === 0 ? (
              <p className="px-5 py-6 text-center text-sm text-muted">No patients yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.recent_patients.map((p) => (
                  <li key={p.id}>
                    <Link href={`/app/patients/${p.id}`} className="block px-5 py-2.5 hover:bg-sunken">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block text-xs text-muted">{p.code} · {p.age} {p.phone && `· ${p.phone}`}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {sub && (
            <Card className="p-4 text-sm">
              <p className="text-muted">Subscription</p>
              <p className="mt-1 font-medium">{sub.plan?.name || "None"} · <Badge tone={statusTone(sub.status)}>{sub.status}</Badge></p>
              {sub.ends_at && <p className="mt-1 text-xs text-muted">Ends {fmtDate(sub.ends_at)} · never auto-renews</p>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
