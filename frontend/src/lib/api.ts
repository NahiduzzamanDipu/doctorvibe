/** Same-origin API client. Session cookie is httpOnly; CSRF token is echoed from its cookie. */

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string[] | string> | null;
  data: unknown;
  constructor(status: number, code: string, message: string, fields: ApiError["fields"], data: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.data = data;
  }
  fieldError(name: string): string | undefined {
    const v = this.fields?.[name];
    if (!v) return undefined;
    return Array.isArray(v) ? String(v[0]) : typeof v === "string" ? v : JSON.stringify(v);
  }
  get isNetwork() {
    return this.status === 0;
  }
}

function getCookie(name: string) {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : "";
}

let csrfReady: Promise<void> | null = null;
async function ensureCsrf() {
  if (getCookie("dv_csrftoken")) return;
  csrfReady ??= fetch("/api/v1/auth/csrf/", { credentials: "same-origin" }).then(() => undefined);
  await csrfReady;
}

type Opts = { method?: string; body?: unknown; query?: Record<string, string | number | boolean | undefined | null>; signal?: AbortSignal };

export function apiUrl(path: string, query?: Opts["query"]) {
  const p = path.startsWith("/") ? path : `/${path}`;
  let url = `/api/v1${p}`;
  if (query) {
    const qs = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const s = qs.toString();
    if (s) url += `?${s}`;
  }
  return url;
}

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const method = (opts.method || "GET").toUpperCase();
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (method !== "GET") {
    await ensureCsrf();
    headers["X-CSRFToken"] = getCookie("dv_csrftoken");
  }
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(apiUrl(path, opts.query), { method, headers, body, credentials: "same-origin", signal: opts.signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "network", "You appear to be offline. Check your connection.", null, null);
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = (data as { error?: { code: string; message: string; fields: ApiError["fields"] } })?.error;
    const fallback =
      res.status >= 500 ? "Something went wrong on our side. Please try again." : res.status === 404 ? "Not found." : "Request failed.";
    throw new ApiError(res.status, err?.code || String(res.status), err?.message || fallback, err?.fields || null, data);
  }
  return data as T;
}

export const get = <T,>(path: string, query?: Opts["query"]) => api<T>(path, { query });
export const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", body });
export const patch = <T,>(path: string, body?: unknown) => api<T>(path, { method: "PATCH", body });
export const put = <T,>(path: string, body?: unknown) => api<T>(path, { method: "PUT", body });
export const del = <T,>(path: string) => api<T>(path, { method: "DELETE" });

export function errorMessage(e: unknown) {
  if (e instanceof ApiError) {
    if (e.code === "validation_error" && e.fields) {
      const first = Object.entries(e.fields)[0];
      if (first) {
        const [k, v] = first;
        const msg = Array.isArray(v) ? String(v[0]) : typeof v === "string" ? v : "";
        return k === "non_field_errors" || /^\d+$/.test(k) ? msg : msg || e.message;
      }
    }
    return e.message;
  }
  return "Something went wrong. Please try again.";
}
