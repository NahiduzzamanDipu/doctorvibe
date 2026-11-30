import { Logo } from "./brand";

export function AuthFrame({ title, sub, children, aside }: { title: string; sub?: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,520px)]">
      <div className="relative hidden overflow-hidden bg-brand-700 p-12 text-white lg:flex lg:flex-col">
        <Logo className="text-white [&_span]:text-white" />
        <div className="mt-auto max-w-md">
          <p className="font-serif text-[64px] leading-none text-mint/80" aria-hidden>
            ℞
          </p>
          <p className="mt-4 text-3xl font-semibold leading-tight tracking-tight">Less paperwork.<br />More patient care.</p>
          <p className="mt-4 text-[15px] leading-relaxed text-white/70">
            {aside ?? "Professional prescriptions, patient history and chamber management — built for doctors practising in Bangladesh."}
          </p>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 top-24 h-[420px] w-[320px] rotate-6 rounded-xl border border-white/10 bg-white/[0.04]"
        />
      </div>
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="mx-auto my-auto w-full max-w-[400px] py-10">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {sub && <p className="mt-1.5 text-sm text-muted">{sub}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  );
}
