# DoctorVibe — Product Requirements

**Tagline:** Less Paperwork. More Patient Care.
**Market:** BMDC-registered doctors in Bangladesh. Currency BDT (৳). Timezone Asia/Dhaka.

## Personas
- **Private chamber GP** — 30–80 patients/day, speed is everything, often on a laptop or Android phone.
- **Specialist consultant** — 2–3 chambers, wants a premium branded prescription.
- **Platform owner (Super Admin)** — verifies doctors, confirms payments, curates the medicine catalogue.

## Principles
Doctor-first · Fast · Beautiful · Familiar · Mobile-first · Reliable · Secure · Doctor-controlled ·
Simple pricing (never auto-renews).

## Functional requirements (MVP)

### Onboarding & verification
- Register with name, mobile (OTP verified), email (optional), password, BMDC number, degree,
  category, NID (encrypted, masked), consents.
- BMDC number, MBBS degree and NID are separate fields; none is used as a substitute for another.
- Verification states: draft, submitted, pending_review, in_progress, verified, rejected,
  info_required, suspended, expired.
- Manual admin review (no official BMDC API exists publicly). Badge shown only when `verified`.

### Subscription
- Plans configured by admin (duration, price, promo, limits, features, active flag).
- Never auto-renews; manual renewal extends from the later of now/current expiry.
- Manual payment (TrxID + proof) reviewed by admin; gateway abstraction for SSLCommerz.
- Expiry → read-only workspace (records always readable/exportable) after grace period.

### Workspace
- Dashboard with real counts only, empty states otherwise.
- Patients scoped per doctor; BD phone normalisation (01X / +8801X / 8801X).
- Returning-patient lookup by phone with timeline of visits and prescriptions.
- Prescription builder: vitals, complaints, history, examination, diagnosis, medicines,
  investigations, advice, follow-up; autosave; offline drafts; preview; finalize; print.
- Medicine search by brand, generic, manufacturer, strength, form abbreviations, group.
- Prescription design: templates, colours, page size, margins, section toggles, pad overlay offsets.
- QR verification page showing minimum data; secure share links with expiry and revocation.
- Chambers with weekly schedule; appointments/serial queue; follow-ups list.

### Admin
- Dashboard metrics, doctor management, verification queue, payment queue, plans,
  medicine catalogue CRUD + CSV/XLSX import with preview, duplicates, rollback, groups,
  audit log, platform settings.

## Non-functional
- Every endpoint enforces authorization server-side; tenant = doctor.
- Sensitive identity data encrypted at rest; access audited.
- Works at 320px–1440px widths; Bangla renders in print.
- No fake metrics, payments, verification, AI or medicine data.

## MVP acceptance
See the Definition of Done checklist in `FEATURE_ROADMAP.md`.
