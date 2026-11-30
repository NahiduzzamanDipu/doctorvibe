# Feature roadmap & implementation status

Legend: ✅ built and verified · 🟡 partial · ⬜ not built yet. Updated 2026-11-29.

## MVP Definition-of-Done check (doctor)
| # | Capability | Status |
|---|---|---|
| 1–2 | Register, verify phone (OTP) | ✅ browser-verified (dev OTP; **real SMS provider still needed**) |
| 3 | Submit professional verification | ✅ |
| 4–6 | Select plan, manual/test payment, activation | ✅ (SSLCommerz adapter written but not sandbox-tested) |
| 7–8 | Configure profile, add chamber | ✅ |
| 9–11 | Add patient, phone search, previous history | ✅ |
| 12–16 | Encounter, medicine search, add medicines, complete, preview | ✅ |
| 17–18 | Print, download PDF | ✅ through the browser print engine (no server-side PDF file yet) |
| 19 | Share securely | ✅ expiring, revocable link; WhatsApp link |
| 20 | Manage subscription | ✅ |
| 21 | Mobile | ✅ 375 px verified; other widths not checked yet |
| 22 | Recover draft after connection failure | ✅ browser-verified |

## MVP Definition-of-Done check (admin)
Login (2FA) ✅ · dashboard ✅ · review/approve/reject verification ✅ · manage doctors ✅ · plans ✅ ·
review and approve payments ✅ · activate subscription ✅ · single medicine CRUD ✅ · bulk upload with
preview, validation, duplicates and rollback ✅ (UI built; flow tested through the API) · groups ✅ ·
catalogue update/export ✅ · audit logs ✅

## Phase status
**Phase 1 — Foundation** ✅ architecture, auth, OTP, registration, verification, subscription model,
admin auth with 2FA, tenant isolation.
**Phase 2 — Core workspace** ✅ dashboard, patients, lookup, encounter, builder, designs (10 layouts),
print, medicine search, history. 🟡 PDF is browser-generated only.
**Phase 3 — Admin** ✅ all listed items.
**Phase 4 — Chambers** ✅ chambers, schedules, closures, appointments, serial queue. ⬜ staff and assistant accounts and permissions.
**Phase 5 — Practice intelligence** ✅ follow-ups, reports, CSV export, in-app notifications, patient
documents. ⬜ SMS/email follow-up and appointment reminders to patients (needs consent and an SMS provider). ⬜ PDF reports.
**Phase 6 — Advanced** ✅ offline drafts, PWA shell, QR verification, secure sharing. ⬜ voice
dictation, AI note assistance, OCR, telemedicine (no AI is implemented or implied). ⬜ OTP-protected share links, image export, email share.
**Phase 7 — Production readiness** 🟡 security controls, docs, Docker/CI files. ⬜ external pentest,
accessibility audit, load test, automated backups, monitoring integration, CSP.

## Known gaps / next priorities (ordered)
1. **SMS provider integration** (registration is blocked in production without it).
2. **Staff/assistant module**: `ChamberStaff` + permission matrix; resolve the tenant in `get_doctor()` for staff.
3. Frontend automated tests (Vitest + Testing Library) and Playwright E2E for the flows in TESTING.md.
4. Server-side PDF (headless Chromium worker) and image export.
5. Bangla interface translation (the language preference is stored; UI strings are English).
6. Patient reminders (SMS) with consent tracking (`PatientConsent` model).
7. Session/device list, login notifications, TOTP 2FA, CSP header.
8. NID purge job after verification and a retention policy job.
9. `pg_trgm` migration, Postgres CI job, Docker Compose smoke test.
10. Previous-prescription panel on mobile and tablet in the builder (currently ≥1280 px only).
11. Break-glass access workflow (only if a legal need is confirmed).
12. Telemedicine, online patient booking, multi-doctor clinics (enterprise).

## Product backlog ideas (hypotheses — validate with doctors)
Pharmacy-facing verification app · doctor-specific dose presets per medicine · Bangla advice snippets
library · chamber TV queue display · referral letters · certificate templates (fitness/sick leave).
