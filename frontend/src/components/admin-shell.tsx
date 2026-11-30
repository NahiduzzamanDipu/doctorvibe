"use client";

import { BarChart3, BookOpen, CreditCard, FileSpreadsheet, LogOut, Menu, Package, Pill, ScrollText, Settings, Shapes, ShieldCheck, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLogout, useMe } from "@/lib/session";
import { Logo } from "./brand";
import { Badge, Spinner, cx } from "./ui";

const NAV = [
  { href: "/admin", label: "Dashboard", icon: BarChart3 },
  { href: "/admin/verification", label: "Verification queue", icon: ShieldCheck },
  { href: "/admin/doctors", label: "Doctors", icon: Users },
  { href: "/admin/payments", label: "Payments", icon: CreditCard },
  { href: "/admin/plans", label: "Plans", icon: Package },
  { href: "/admin/medicines", label: "Medicine catalogue", icon: Pill },
  { href: "/admin/imports", label: "Bulk imports", icon: FileSpreadsheet },
  { href: "/admin/catalogue", label: "Groups & lookups", icon: Shapes },
  { href: "/admin/content", label: "Content", icon: BookOpen },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
  { href: "/admin/settings", label: "Platform settings", icon: Settings },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  const path = usePathname();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (me.user.role !== "admin") router.replace("/app");
  }, [me, isLoading, router, path]);
  if (!me || me.user.role !== "admin") return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  const active = (href: string) => (href === "/admin" ? path === href : path.startsWith(href));
  const nav = (
    <nav className="space-y-0.5 p-2">
      {NAV.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}
          className={cx("flex h-9 items-center gap-3 rounded-lg px-3 text-[13.5px] font-medium", active(href) ? "bg-white/10 text-white" : "text-white/65 hover:bg-white/5 hover:text-white")}>
          <Icon className="size-[18px]" /> {label}
        </Link>
      ))}
    </nav>
  );
  return (
    <div className="min-h-dvh md:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-brand-700 text-white md:flex">
        <div className="flex h-14 items-center gap-2 border-b border-white/10 px-4">
          <Logo className="text-white [&_span]:text-white" href="/admin" />
          <Badge className="bg-white/10 text-white">Admin</Badge>
        </div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <div className="border-t border-white/10 p-3 text-xs text-white/60">
          <p className="truncate">{me.user.full_name}</p>
          <p className="capitalize">{me.user.admin_level.replace("_", " ")}</p>
          <button onClick={logout} className="mt-2 flex items-center gap-2 text-white/80 hover:text-white"><LogOut className="size-3.5" /> Sign out</button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-line bg-surface px-4 md:hidden">
          <Logo href="/admin" />
          <button onClick={() => setOpen(true)} aria-label="Open menu" className="grid size-10 place-items-center rounded-lg hover:bg-sunken"><Menu className="size-5" /></button>
        </header>
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 bg-brand-700 text-white">
            <div className="flex h-14 items-center justify-between px-4"><span className="font-semibold">Admin</span><button onClick={() => setOpen(false)} aria-label="Close"><X className="size-5" /></button></div>
            {nav}
            <button onClick={logout} className="mx-5 mt-4 flex items-center gap-2 text-sm text-white/80"><LogOut className="size-4" /> Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}
