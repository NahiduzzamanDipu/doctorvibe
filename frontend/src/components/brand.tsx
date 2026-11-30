import Link from "next/link";
import { cx } from "./ui";

/** Wordmark: a stylised ℞ tile. The Rx glyph is the product's signature element. */
export function Logo({ className, compact, href = "/" }: { className?: string; compact?: boolean; href?: string }) {
  return (
    <Link href={href} className={cx("inline-flex items-center gap-2 font-semibold tracking-[-0.01em] text-ink", className)} aria-label="DoctorVibe home">
      <span className="grid size-8 place-items-center rounded-lg bg-brand font-serif text-[17px] leading-none text-white shadow-sm" aria-hidden>
        ℞
      </span>
      {!compact && (
        <span className="text-[17px]">
          Doctor<span className="text-brand">Vibe</span>
        </span>
      )}
    </Link>
  );
}
