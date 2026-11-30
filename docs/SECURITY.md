# Security

This document describes the controls that are implemented. It is not a certification. Before launch,
commission an independent penetration test and a legal and compliance review.

## Authentication & sessions
- Phone-based accounts with SMS OTP at registration and password reset. OTPs are 6 digits, HMAC-hashed
  at rest, expire after 5 minutes, allow 5 attempts, are single use, and are throttled at 10 per hour per client.
- Passwords are hashed with scrypt. Minimum 10 characters, plus Django's common-password, numeric-only
  and similarity validators.
- Lockout: 5 failed logins lock the account for 15 minutes. Failed logins and lockouts are audited.
- **2FA:** required for every platform admin (an admin session works only after OTP). Doctors can turn it on in Settings.
- The session cookie is httpOnly, `SameSite=Lax`, and `Secure` in production, with a 12 h lifetime.
  Changing the password invalidates every other session (session auth hash).
- The user-enumeration surface is kept small: password-reset OTP requests return the same response for
  unknown numbers. Registration does reveal "already registered", which is a usability trade-off and is throttled.

## Authorization & tenant isolation
- Every endpoint is authenticated by default (`IsAuthenticated`). The public endpoints are only config,
  content, plans, verify, shared Rx and the gateway IPN.
- Doctor endpoints use `TenantQuerysetMixin`, so querysets are always filtered by the session's doctor.
  IDs sent by the client (patient, chamber, appointment, design, medicine) are re-validated against
  that tenant. Tests cover cross-doctor reads, writes, finalize and timeline access.
- Admin endpoints use `IsPlatformAdmin` with per-view `admin_levels`. Admins have **no** patient-record
  endpoints. The doctor detail view shows only aggregate patient and prescription counts.
- Workspace gating happens on the server (`DoctorWorkspace` → 402).

## Data protection
- NID is encrypted with Fernet (`FIELD_ENCRYPTION_KEY`, required in production), masked everywhere,
  never returned by doctor APIs, never shown to assistants or other doctors, and revealable only by
  verifier or super admins with a written justification. Every reveal is audited. A keyed HMAC is used
  for duplicate detection.
- Uploads are sniffed by magic bytes (PDF/PNG/JPEG/WEBP only) with size limits. They are stored under
  private media and served only through authorized views (`MEDIA_URL` is never exposed). Views of
  verification documents and payment proofs are audited.
- Share links use 192-bit random tokens. Only the hash is stored. Links carry expiry, revocation and an
  access counter.
- QR verification returns minimal data and is rate-limited.

## Web security
- CSRF protection (Django) on all unsafe requests. CORS is restricted to configured origins.
- Headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`,
  `Permissions-Policy`; in production HSTS (1 year, preload) and SSL redirect.
- React escapes output. The one raw-HTML spot (the receipt print window) escapes every value.
- SQL goes through the ORM only (parameterised).

## Audit log
`apps/audit`: append-only. `save()` refuses updates and `delete()` raises. Each row stores the previous
row's hash (a hash chain). Admins can run **Verify integrity** to detect tampering. It logs: logins
(including admin), failed logins and lockouts, registration, profile changes (field names only),
verification actions, payments, subscription changes, plan changes, medicine CRUD and imports,
settings, data exports, NID reveals, document views, prescription finalize, void and share.

For stronger guarantees, ship audit rows to WORM storage (e.g. object storage with object lock).

## Secrets & configuration
Secrets come from environment variables only (see `backend/.env.example`). `prod.py` refuses to start
without `DJANGO_SECRET_KEY`, `DATABASE_URL`, `FIELD_ENCRYPTION_KEY` and `REDIS_URL`, and forces OTP echo off.

## Known gaps (tracked in FEATURE_ROADMAP.md)
- A real SMS provider must be integrated (the console provider is dev-only and disabled in production).
- No device/session listing UI yet, and no login-notification SMS.
- Suspicious-login detection is limited to lockout.
- Rate limits are per-IP or per-user DRF throttles; add WAF / reverse-proxy limits in production.
- Content Security Policy header is not yet configured.
- Backups and restore drills are documented (DEPLOYMENT.md) but not automated in this repository.
