"use client";

import {
  BadgeCheck,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  CreditCard,
  FilePlus2,
  FileText,
  LayoutDashboard,
  LayoutTemplate,
  LifeBuoy,
  LogOut,
  Menu,
  Palette,
  Pill,
  Settings,
  UserRound,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useLogout, useMe, useOnline } from "@/lib/session";
import type { Me } from "@/lib/types";
import { Logo } from "./brand";
import { Alert, LinkButton, Spinner, cx } from "./ui";

const NAV = [
  { href: "/app", label: "Overview", icon: LayoutDashboard },
  { href: "/app/rx/new", label: "New Prescription", icon: FilePlus2 },
  { href: "/app/patients", label: "Patients", icon: Users },
  { href: "/app/prescriptions", label: "Prescriptions", icon: FileText },
  { href: "/app/appointments", label: "Appointments", icon: CalendarDays },
  { href: "/app/follow-ups", label: "Follow-ups", icon: CalendarClock },
  { href: "/app/chambers", label: "Chambers", icon: Building2 },
  { href: "/app/medicines", label: "Medicine Library", icon: Pill },
  { href: "/app/reports", label: "Reports & Insights", icon: BarChart3 },
  { href: "/app/templates", label: "Templates", icon: LayoutTemplate },
  { href: "/app/design", label: "Prescription Design", icon: Palette },
  { href: "/app/profile", label: "My Profile", icon: UserRound },
  { href: "/app/settings", label: "Settings", icon: Settings },
  { href: "/app/billing", label: "Subscription & Billing", icon: CreditCard },
  { href: "/app/help", label: "Help & Support", icon: LifeBuoy },
];

function isActive(path: string, href: string) {
  return href === "/app" ? path === "/app" : path === href || path.startsWith(href + "/");
}

export function DoctorShell({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading, isError, refetch } = useMe();
  const router = useRouter();
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const online = useOnline();
  const logout = useLogout();

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("dv-sidebar") === "1");
    } catch {}
  }, []);
  useEffect(() => setDrawer(false), [path]);

  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (me.user.role === "admin") router.replace("/admin");
    else if (me.workspace && !["setup", "done"].includes(me.workspace.onboarding_step)) router.replace("/onboarding");
  }, [me, isLoading, router, path]);

  if (isError && !me) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <WifiOff className="mx-auto size-8 text-warning" />
          <p className="mt-3 font-semibold">Can&apos;t reach DoctorVibe</p>
          <p className="mt-1 text-sm text-muted">Check your connection. Drafts on this device are safe.</p>
          <button onClick={() => refetch()} className="mt-4 text-sm font-medium text-brand">Try again</button>
        </div>
      </div>
    );
  }
  if (isLoading || !me || !me.workspace || !["setup", "done"].includes(me.workspace.onboarding_step)) {
    return <div className="grid min-h-dvh place-items-center"><Spinner label="Opening your workspace" /></div>;
  }

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("dv-sidebar", c ? "0" : "1");
      } catch {}
      return !c;
    });
  };

  return (
    <div className="min-h-dvh md:flex">
      {/* Desktop sidebar */}
      <aside
        className={cx(
          "no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface md:flex",
          collapsed ? "w-[68px]" : "w-[248px]",
        )}
      >
        <div className={cx("flex h-14 items-center border-b border-line", collapsed ? "justify-center" : "px-4")}>
          <Logo compact={collapsed} href="/app" />
        </div>
        <nav aria-label="Workspace" className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(path, href);
            const primary = href === "/app/rx/new";
            return (
              <Link
                key={href}
                href={href}
                title={collapsed ? label : undefined}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex h-9 items-center gap-3 rounded-lg text-[13.5px] font-medium transition-colors",
                  collapsed ? "justify-center" : "px-3",
                  primary && !active && "text-brand",
                  active ? "bg-brand-50 text-brand" : "text-ink-2 hover:bg-sunken hover:text-ink",
                )}
              >
                <Icon className="size-[18px] shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{label}</span>}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line p-2">
          <button
            onClick={toggle}
            className={cx("flex h-9 w-full items-center gap-3 rounded-lg text-[13px] text-muted hover:bg-sunken", collapsed ? "justify-center" : "px-3")}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Collapse</>}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar me={me} online={online} onMenu={() => setDrawer(true)} onLogout={logout} />
        <WorkspaceBanner me={me} />
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-28 pt-5 md:px-8 md:pb-10 md:pt-7">{children}</main>
      </div>

      <MobileNav path={path} onMore={() => setDrawer(true)} />

      {drawer && (
        <div className="no-print fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[82%] max-w-xs flex-col bg-surface shadow-[var(--shadow-pop)]">
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="font-semibold">Menu</span>
              <button onClick={() => setDrawer(false)} aria-label="Close menu" className="grid size-10 place-items-center rounded-lg hover:bg-sunken">
                <X className="size-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-2">
              {NAV.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className={cx(
                    "flex h-12 items-center gap-3 rounded-lg px-3 text-[15px]",
                    isActive(path, href) ? "bg-brand-50 text-brand" : "text-ink-2",
                  )}
                >
                  <Icon className="size-5" /> {label}
                </Link>
              ))}
            </nav>
            <button onClick={logout} className="flex h-14 items-center gap-3 border-t border-line px-5 text-[15px] text-danger">
              <LogOut className="size-5" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TopBar({ me, online, onMenu, onLogout }: { me: Me; online: boolean; onMenu: () => void; onLogout: () => void }) {
  const { data: notes } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => get<{ unread: number; items: { id: string; title: string; body: string; created_at: string }[] }>("/notifications/"),
    refetchInterval: 120_000,
  });
  const [open, setOpen] = useState(false);
  return (
    <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur md:px-8">
      <div className="md:hidden">
        <Logo compact href="/app" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">
          {me.user.full_name}
          {me.doctor?.is_verified && <BadgeCheck className="ml-1 inline size-4 text-brand" aria-label="Verified doctor" />}
        </p>
        <p className="hidden truncate text-xs text-muted sm:block">
          {me.doctor?.qualifications || me.doctor?.primary_degree} {me.doctor?.bmdc_reg_no && `· BMDC ${me.doctor.bmdc_reg_no}`}
        </p>
      </div>
      {(!online || (me as Me & { offline?: boolean }).offline) && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-50 px-2.5 py-1 text-xs font-medium text-warning">
          <WifiOff className="size-3.5" /> Offline
        </span>
      )}
      <div className="relative">
        <button
          onClick={() => setOpen((o) => !o)}
          className="relative grid size-10 place-items-center rounded-lg text-ink-2 hover:bg-sunken"
          aria-label={`Notifications${notes?.unread ? `, ${notes.unread} unread` : ""}`}
        >
          <Bell className="size-5" />
          {!!notes?.unread && <span className="absolute right-2 top-2 size-2 rounded-full bg-danger" />}
        </button>
        {open && (
          <div className="absolute right-0 top-12 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-2 shadow-[var(--shadow-pop)]">
            {notes?.items.length ? (
              notes.items.slice(0, 8).map((n) => (
                <div key={n.id} className="rounded-lg px-3 py-2 hover:bg-sunken">
                  <p className="text-sm font-medium">{n.title}</p>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</p>}
                  <p className="mt-1 text-[11px] text-muted">{fmtDate(n.created_at)}</p>
                </div>
              ))
            ) : (
              <p className="px-3 py-6 text-center text-sm text-muted">No notifications yet.</p>
            )}
          </div>
        )}
      </div>
      <button onClick={onLogout} className="hidden h-10 items-center gap-2 rounded-lg px-3 text-sm text-ink-2 hover:bg-sunken md:flex">
        <LogOut className="size-4" /> Sign out
      </button>
      <button onClick={onMenu} className="grid size-10 place-items-center rounded-lg hover:bg-sunken md:hidden" aria-label="Open menu">
        <Menu className="size-5" />
      </button>
    </header>
  );
}

function WorkspaceBanner({ me }: { me: Me }) {
  const ws = me.workspace!;
  const sub = ws.subscription;
  if (ws.read_only) {
    return (
      <div className="no-print mx-auto w-full max-w-[1280px] px-4 pt-4 md:px-8">
        <Alert
          tone="warning"
          title="Read-only workspace"
          action={sub.status !== "active" && sub.status !== "grace" ? <LinkButton href="/app/billing" size="sm">Renew</LinkButton> : undefined}
        >
          {ws.read_only_reasons.join(" ")} Your patients and prescriptions remain available to view and export.
        </Alert>
      </div>
    );
  }
  if (sub.status === "grace" || (sub.status === "active" && sub.days_left !== null && sub.days_left <= 7)) {
    return (
      <div className="no-print mx-auto w-full max-w-[1280px] px-4 pt-4 md:px-8">
        <Alert tone="warning" title={sub.status === "grace" ? "Subscription ended — grace period" : `Subscription ends ${fmtDate(sub.ends_at)}`}
          action={<LinkButton href="/app/billing" size="sm" variant="secondary">Renew manually</LinkButton>}>
          DoctorVibe never renews automatically.
        </Alert>
      </div>
    );
  }
  if (ws.onboarding_step === "setup") {
    return (
      <div className="no-print mx-auto w-full max-w-[1280px] px-4 pt-4 md:px-8">
        <Alert tone="brand" title="Add your first chamber" action={<LinkButton href="/app/chambers" size="sm">Add chamber</LinkButton>}>
          Your chamber details appear on every prescription.
        </Alert>
      </div>
    );
  }
  return null;
}

function MobileNav({ path, onMore }: { path: string; onMore: () => void }) {
  const items = [
    { href: "/app", label: "Home", icon: LayoutDashboard },
    { href: "/app/patients", label: "Patients", icon: Users },
    { href: "/app/rx/new", label: "New Rx", icon: FilePlus2, primary: true },
    { href: "/app/prescriptions", label: "History", icon: FileText },
  ];
  if (path.startsWith("/app/rx/")) return null; // builder has its own sticky action bar
  return (
    <nav aria-label="Primary" className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <div className="grid h-16 grid-cols-5">
        {items.map(({ href, label, icon: Icon, primary }) =>
          primary ? (
            <Link key={href} href={href} className="flex flex-col items-center justify-center" aria-label="New prescription">
              <span className="grid size-12 -translate-y-3 place-items-center rounded-2xl bg-brand text-white shadow-[var(--shadow-pop)]">
                <Icon className="size-6" />
              </span>
            </Link>
          ) : (
            <Link
              key={href}
              href={href}
              className={cx("flex flex-col items-center justify-center gap-1 text-[11px] font-medium", isActive(path, href) ? "text-brand" : "text-muted")}
            >
              <Icon className="size-5" /> {label}
            </Link>
          ),
        )}
        <button onClick={onMore} className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted">
          <Menu className="size-5" /> More
        </button>
      </div>
    </nav>
  );
}
