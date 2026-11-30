# Testing

## Automated (backend) — `cd backend && pytest -q` → **56 passed**

| File | Covers |
|---|---|
| `test_auth.py` | BD phone normalisation (valid and invalid), register via OTP, wrong OTP, weak password, OTP attempt limit, duplicate phone, login with any phone format, lockout, admin 2FA, password reset without enumeration, 401 for anonymous |
| `test_onboarding_billing.py` | full onboarding → verification → manual payment → admin approval → active workspace; server-computed amount; identity lock after submit; double-approval prevention; duplicate TrxID; renewal stacking; expiry → read-only (402) with reads and export still allowed; grace period; reminder sweep idempotency; pending-verification policy; public plans (savings, no auto-renew); disguised upload rejection; gateway unavailable; admin payment status filter |
| `test_clinical.py` | per-doctor patient codes; phone lookup in 3 formats; **cross-doctor isolation** (read, timeline, finalize, attach); draft idempotency, lost-response retry, conflict; finalize → QR verify → tamper detection → share → revoke; content required to finalize; clone and timeline; void and discard; vitals validation; serial numbers, fees and transitions; schedule validation; follow-up buckets; design validation; dashboard and report counts |
| `test_medicines_admin.py` | search scenarios (Napa, Paracetamol, NSAID, Omeprazole 20, Tab Azithro, company + strength, prefix); inactive and private medicines; favourites; CSV import preview, stale confirmation guard, create, rollback; update mode and rollback restore; create-only never overwrites; XLSX import; admin CRUD duplicate guard; "verified" requires a source; admin role gates; admins cannot list patients; audit immutability and chain; NID reveal; reject requires a message; duplicate BMDC flag; plan validation; settings validation |

## Frontend static checks
`npx tsc --noEmit` (clean), `npx eslint src` (clean), `npm run build` (succeeds, 40 routes).
No automated component or E2E tests yet — see the roadmap (Playwright recommended).

## Manual browser verification (performed 2026-11-29, Chromium, local dev)
1. Landing page renders dynamic plans. A hero overflow bug was found and fixed.
2. Register: phone → OTP (dev code) → account → onboarding.
3. Professional details saved. A placeholder NID was set server-side for the test account.
4. Verification document uploaded (through the API from the page; the browser tool cannot pick files) → submitted.
5. Plan chosen → manual bKash payment with a fake TrxID → "Payment under review".
6. Admin login with OTP → dashboard counts → doctor review page → **Approve** → Payments → **Approve**
   (found and fixed a bug: the status filter was ignored).
7. Doctor → chamber setup → workspace with verified badge.
8. New Rx: phone search → new patient → builder: complaint, "Omeprazole 20" (20 mg only), keyboard
   select, "Tab Napa", diagnosis → autosave "Saved".
9. **Connection failure:** backend stopped → edited advice → "Sync error — saved locally" → reload →
   (found and fixed a bug: an offline reload redirected to login) → reload offline shows the local draft
   with "Offline — saved locally" and finalize disabled → backend restarted → synced "Saved".
10. Review dialog → Finalize → RX-2611-000001 with QR → print page → public verify page: Valid / Intact / Verified.
11. Share link opens without login. Phone lookup with `+880…` finds the patient with timeline.
12. Mobile 375 px: dashboard and builder, sticky action bar, no horizontal overflow.

## Not yet verified
- Widths 320, 360, 390, 430, 768 and 1440 px; landscape.
- Physical printing on A4/A5 printers and pad calibration on real paper.
- Admin bulk import through the browser UI (covered by API tests only).
- Celery against a real Redis and PostgreSQL, and the Docker Compose stack (Docker was not available on the dev machine).
- SSLCommerz sandbox.
