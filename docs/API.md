# API (v1)

Base path `/api/v1/`. Interactive OpenAPI docs: `/api/docs/` (schema at `/api/schema/`) on the backend.

**Auth**: session cookie `dv_session` (httpOnly). Unsafe methods need header `X-CSRFToken` set from the
`dv_csrftoken` cookie (call `GET auth/csrf/` once). **Errors** always use this shape:

```json
{ "error": { "code": "validation_error", "message": "Please correct the highlighted fields.", "fields": { "phone": ["…"] } } }
```

Common codes: `validation_error` (400), `not_authenticated` (401), `permission_denied` (403),
`not_found` (404), `conflict` (409), `workspace_locked` (402), `throttled` (429).
Lists are paginated with `?page=&page_size=` (max 200) and return `{count, next, previous, results}`.

## Auth
| Method | Path | Notes |
|---|---|---|
| GET | `auth/csrf/` | Sets the CSRF cookie |
| POST | `auth/otp/` | `{phone, purpose: register\|reset}`; throttled 10/hour. Dev returns `debug_code` |
| POST | `auth/register/` | `{full_name, phone, email?, password, challenge_id, code, accept_terms, accept_privacy}` |
| POST | `auth/login/` | `{identifier, password}` → user payload, or `{otp_required, challenge_id}` for admins and 2FA users |
| POST | `auth/login/verify/` | `{challenge_id, code}` completes 2FA |
| POST | `auth/logout/` · `auth/password/reset/` · `auth/password/change/` | |
| GET/PATCH | `auth/me/` | `{user, doctor, workspace}`; `workspace.can_write` drives the UI |

## Doctor self-service
`doctor/profile/` (GET/PATCH; `nid` is write-only, `nid_masked` is read-only) · `doctor/signature/`,
`doctor/photo/` (POST multipart `file`, GET, DELETE) · `doctor/verification/` ·
`doctor/verification/submit/` · `doctor/verification/documents/` (+ `{id}/`) · `doctor/dashboard/` ·
`doctor/reports/?from&to&chamber&format=csv` · `doctor/export/` (ZIP) · `notifications/`

## Billing
`plans/` (public) · `billing/subscription/` · `billing/instructions/` · `billing/payments/` (GET, POST
multipart `{plan, method, transaction_id, sender_number?, proof?}`; the amount is always computed by
the server) · `billing/payments/{id}/receipt/` · `billing/payments/{id}/proof/` ·
`billing/gateway/init/` (503 when not configured) · `billing/gateway/sslcommerz/ipn/` (validated server-to-server, replay-safe)

## Clinical (doctor; tenant-scoped)
| Resource | Endpoints |
|---|---|
| Patients | `patients/` CRUD (`?q=` phone/name/ID/Rx no.), `patients/lookup/?phone=`, `patients/{id}/timeline/`, `patients/{id}/allergies/[{aid}/]` |
| Documents | `patient-documents/` (multipart), `patient-documents/{id}/file/` |
| Chambers | `chambers/` CRUD (with `schedules[]`), `{id}/make_default/`, `{id}/closures/` |
| Appointments | `appointments/` (`?chamber&date&status`), `{id}/transition/ {status}`, `appointments/queue/?chamber=` |
| Drafts | `PUT prescriptions/drafts/{client_id}/` — create or update; `base_version` for concurrency |
| Prescriptions | `prescriptions/` (`?q&status&patient&client_id&from&to`), `{id}/`, `{id}/finalize/ {version}`, `{id}/void/ {reason}`, `{id}/clone/ {client_id, mode: full\|medicines}`, `{id}/shares/` (GET/POST `{expires_in_hours}`), `{id}/shares/{sid}/revoke/`, DELETE (drafts only) |
| Designs | `prescription-designs/` CRUD, `{id}/logo/` |
| Templates | `rx-templates/` CRUD, `{id}/used/` |
| Follow-ups | `follow-ups/?bucket=today\|overdue\|upcoming\|completed`, `summary/`, `{id}/complete/`, `{id}/cancel/` |
| Medicines | `medicines/search/?q=&limit=`, `medicines/quick/`, `medicines/{id}/favorite/`, `medicines/groups/`, `medicines/custom/` |

## Public (no auth, rate-limited 30/min)
`public/config/` · `public/content/{slug}/` · `public/verify/{code}/` (minimal disclosure: validity,
Rx number, issue date, patient initials, doctor name, BMDC number, verification status, integrity) ·
`public/rx/{token}/` (patient share link; returns 410 when expired or revoked)

## Admin (platform admins, session must have passed OTP)
Role gates: `super_admin` has every permission. `verifier` covers doctors and verification, `finance`
covers payments, plans and subscriptions, `catalogue` covers medicines and imports, `support` covers
accounts and content.

`admin/dashboard/` · `admin/doctors/?q&status&queue=verification` · `admin/doctors/{id}/` ·
`admin/doctors/{id}/verification/ {action: start_review|approve|reject|request_info|suspend|revoke|reinstate|note, message, internal_note}` ·
`admin/doctors/{id}/account/ {action: deactivate|reactivate|unlock, reason}` ·
`admin/doctors/{id}/subscription/ {action: grant|extend|pause|resume|cancel|expire|change_plan, reason, days?, plan?}` ·
`admin/doctors/{id}/reveal-nid/ {reason}` · `admin/verification-documents/{id}/file/` ·
`admin/plans/` CRUD (DELETE disables) · `admin/payments/` (`?status&method&q`), `{id}/approve/`, `{id}/reject/`, `{id}/proof/`, `{id}/refunds/` ·
`admin/medicines/` CRUD (DELETE archives), `bulk_status/`, `export/` · `admin/medicine-groups|generics|manufacturers|dosage-forms/` ·
`admin/imports/` (POST multipart), `{id}/rows/?action=`, `{id}/remap/`, `{id}/confirm/ {mode, expected_changes}`, `{id}/cancel/`, `{id}/rollback/`, `{id}/error_report/`, `template/` ·
`admin/audit-logs/`, `admin/audit-logs/verify/` · `admin/settings/` (GET/PATCH) · `admin/content/`
