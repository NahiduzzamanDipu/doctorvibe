# Architecture

## Overview

```
Browser (doctor / admin / patient / pharmacy)
   │  same-origin HTTPS
   ▼
Next.js 15 (frontend)  ── rewrites /api/* ──►  Django + DRF (backend)  ──►  PostgreSQL
   │  client-rendered pages                       │                         ▲
   │  IndexedDB drafts, service worker            ├─► Redis ◄─ Celery worker/beat
   ▼                                              └─► file storage (private media)
```

- **Same-origin proxy.** The browser talks only to the Next.js origin. `next.config.ts` rewrites
  `/api/:path*` to Django and appends the trailing slash Django expects. Because of this, the session
  cookie stays first-party, `SameSite=Lax`, httpOnly. CSRF uses Django's double-submit token
  (`dv_csrftoken` cookie, `X-CSRFToken` header).
- **Backend is the only authority.** Every permission, tenant scope, plan limit and state transition is
  enforced in DRF. The frontend only reflects `workspace_state` returned by `/auth/me/`.

## Backend modules (`backend/apps`)

| App | Responsibility |
|---|---|
| `common` | Base models, BD phone normalisation, field encryption, upload sniffing, permissions, error envelope |
| `accounts` | Custom `User` (phone login), OTP challenges, register/login/2FA/reset/password change |
| `doctors` | `DoctorProfile`, verification documents and review history, `workspace_state`, dashboard/reports/export |
| `billing` | Plans, subscriptions (never auto-renew), payments, refunds, SSLCommerz adapter, expiry sweep task |
| `chambers` | Chambers, weekly schedules, closures, appointments and the serial queue |
| `patients` | Patients (per-doctor tenant), allergies, documents |
| `medicines` | Catalogue, lookups (generic/manufacturer/form/group), search, preferences, bulk import |
| `prescriptions` | Encounters, prescriptions and items, designs, templates, share links, public verify |
| `followups` | Follow-up tracking |
| `platform` | Admin-editable settings, notifications, content pages, messaging providers |
| `audit` | Hash-chained, append-only audit log |
| `admin_api` | Super Admin endpoints (no patient access) |

### Key flows

- **Workspace gating** (`apps/doctors/services.py::workspace_state`): `can_write` requires verified
  phone, subscription `active` or `grace`, verification `verified` (or pending when the admin policy
  allows), and no suspension. `DoctorWorkspace` permission returns **402 workspace_locked** for writes
  when locked; reads and data export always work.
- **Draft sync** (`PUT /prescriptions/drafts/{client_id}/`): idempotent on a client-generated UUID,
  optimistic concurrency via `base_version`, and a payload hash so a retry after a lost response is
  accepted instead of reported as a conflict. Finalization is a separate `POST …/finalize/` that
  requires the version the doctor reviewed.
- **Integrity**: on finalize, a SHA-256 hash of canonical content plus the server secret is stored. The
  public verify endpoint recomputes it and reports `intact` or `mismatch`.
- **Bulk import**: upload → `stage_job` (parse, validate, dedupe, stage every row as
  create/update/unchanged/duplicate/error) → admin confirms with the exact expected change count →
  `apply_job` in 500-row transactions → optional `rollback_job`. Runs on Celery (eager in dev).

## Frontend (`frontend/src`)

- `app/app/*` doctor workspace inside `DoctorShell` (collapsible sidebar, mobile bottom nav, read-only banner).
- `app/admin/*` admin portal inside `AdminShell`.
- `components/rx-sheet.tsx` is the single prescription renderer used for live preview, review, print,
  public share and the design studio. It is laid out in millimetres, so the screen matches paper.
- `lib/use-draft-sync.ts` + `lib/draftStore.ts`: every edit goes to IndexedDB first, then is debounced
  to the server. Statuses: Saving, Saved, Saved on this device, Offline — saved locally, Sync error,
  Version conflict.
- `lib/session.ts` caches the last `/auth/me/` so an offline reload still opens local drafts.

## Decisions and trade-offs

| Decision | Reason |
|---|---|
| Session cookie + proxy instead of JWT in JS | Tokens are never readable by scripts (XSS can't steal them); CSRF is a solved problem in Django |
| PDF through the browser print engine | Correct Bangla shaping with no server font stack; exact `@page` sizes. A headless-Chromium Celery worker can be added for server-side PDFs |
| SQLite fallback in dev | The dev machine had no Postgres or Docker. Search uses portable `LIKE`/regex; add a `pg_trgm` GIN index in production (see DATABASE.md) |
| Manual BMDC review | There is no documented public BMDC API |
| Manual payments first | Works today; the gateway adapter turns on when SSLCommerz credentials exist |
