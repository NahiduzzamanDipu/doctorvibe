const TZ = "Asia/Dhaka";

export function fmtDate(v?: string | null, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00+06:00` : v);
  return isNaN(+d) ? "—" : new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...opts }).format(d);
}

export function fmtDateTime(v?: string | null) {
  return fmtDate(v, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function fmtTime(v?: string | null) {
  if (!v) return "";
  const [h, m] = v.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function fmtBDT(v?: string | number | null) {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return `৳${n.toLocaleString("en-IN", { maximumFractionDigits: n % 1 ? 2 : 0 })}`;
}

export function todayISO() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

export function addDaysISO(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
}

export function relativeDays(iso?: string | null) {
  if (!iso) return "";
  const diff = Math.round((+new Date(`${iso.slice(0, 10)}T00:00:00+06:00`) - +new Date(`${todayISO()}T00:00:00+06:00`)) / 86400000);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const VERIFICATION_LABEL: Record<string, string> = {
  draft: "Not submitted",
  submitted: "Submitted",
  pending_review: "Pending review",
  in_progress: "In review",
  verified: "Verified",
  rejected: "Rejected",
  info_required: "More info needed",
  suspended: "Suspended",
  expired: "Expired",
};

export function uuid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16),
  );
}
