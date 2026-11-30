# Threat model (STRIDE, MVP scope)

**Assets:** patient clinical records, doctor identity data (NID, certificates), session credentials,
prescription authenticity, payment and subscription state, audit trail, medicine catalogue integrity.

**Trust boundaries:** browser ↔ Next.js proxy ↔ Django, Django ↔ Postgres/Redis/storage, public
endpoints (verify, share, IPN), admin portal.

| # | Threat | Vector | Mitigation (implemented) | Residual / to do |
|---|---|---|---|---|
| S1 | Account takeover | password stuffing | lockout after 5 failures, throttling, scrypt, OTP reset, admin 2FA | SMS-SIM-swap risk; add TOTP/app-based 2FA |
| S2 | Impersonating a doctor | fake BMDC data | manual review against the BMDC register, duplicate BMDC/NID detection, badge only when verified | none automated; reviewer training |
| T1 | Prescription forgery or alteration | edited paper or PDF | QR verify with server-side content hash and void status | a photocopied original stays "valid" — pharmacists must compare medicines |
| T2 | Audit tampering | DB write access | immutable model, hash chain, verify endpoint | DB superuser can rewrite the whole chain → ship logs to WORM |
| T3 | Catalogue corruption | bad import | preview, exact-count confirmation, create-only default, rollback, audit | — |
| R1 | Admin denies an action | — | every admin mutation audited with actor, IP and metadata | — |
| I1 | Cross-doctor data access | IDOR | tenant-scoped querysets, nested ID validation, tests | keep tests for every new endpoint |
| I2 | Leaking NID | API, UI, logs | encryption, masking, write-only field, justified reveal | — |
| I3 | Leaking via QR or share | URL guessing | 10-char code (32^10) + rate limit; 192-bit share tokens; minimal data | — |
| I4 | XSS stealing a session | injected content | React escaping, httpOnly cookie, nosniff, frame deny | add CSP |
| D1 | OTP/SMS cost abuse | scripted requests | throttles (10/hour) | add CAPTCHA-free proof (per-number cooldown, WAF) |
| D2 | Large import blocks the server | 50k-row XLSX | Celery background job, chunked writes, 25 MB cap | — |
| E1 | Doctor reaches admin APIs | role confusion | `IsPlatformAdmin` + OTP-verified session flag + per-role levels | — |
| E2 | Free workspace use | skipping payment | server-side `workspace_state`; amount computed on the server; unique TrxID; idempotent approval | — |
| E3 | Gateway IPN spoofing | forged callback | server-to-server validation, amount and currency check, replay-safe | sandbox test pending |
