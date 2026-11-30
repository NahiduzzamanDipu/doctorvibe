# Privacy

> Not legal advice. Bangladesh's Personal Data Protection Ordinance 2025 treats health data as
> sensitive personal data (see MARKET_RESEARCH.md §4). Obtain legal review before launch, including on
> data localisation and cross-border transfer.

## Roles
- **Doctor** — controls the records of their own patients. DoctorVibe processes those records on the doctor's behalf.
- **DoctorVibe (platform operator)** — controls doctor account, verification and billing data.

## Data collected

| Subject | Data | Purpose | Notes |
|---|---|---|---|
| Doctor | name, phone, email, BMDC no., degree, qualifications | account, verification, printing on prescriptions | |
| Doctor | NID | identity verification only | encrypted, masked, reveal audited |
| Doctor | verification documents, payment proofs | verification, payment reconciliation | private storage, views audited |
| Patient | name, phone, age/DOB, gender, address, emergency contact, blood group (optional) | clinical care by the doctor | minimal by default |
| Patient | visits, vitals, diagnosis, medicines, investigations, documents | clinical record | visible only to the treating doctor |

## Principles implemented
- **Isolation:** a patient record belongs to one doctor. The same phone number under another doctor is a separate record.
- **Minimum disclosure:** the QR page shows only authenticity data and patient initials. Share links
  expire and can be revoked. WhatsApp shares contain only a link, never medical text.
- **No admin browsing:** platform admins have no patient-record access. Break-glass access is not
  implemented. If it is ever added, it must require a written justification, a second approver and an audit entry.
- **Portability:** doctors can export all their data (ZIP: CSV + JSON) at any time, including after expiry.
- **No deletion because of expiry:** an expired subscription makes the workspace read-only and never deletes data.
- **No third-party AI:** no patient data is sent to any AI provider. AI features are not implemented.
- **Consent:** patients have an `sms_consent` flag. Reminder SMS must not be sent without it, and
  reminders must not contain medical details.

## Retention (proposed policy — confirm with counsel)
- Clinical records: retained while the doctor's account exists, then for the legally required period.
  Account deletion requests are handled manually by support.
- NID: kept until verification is complete, plus the period needed for disputes. A purge job is planned (roadmap).
- OTP challenges: may be purged after 30 days. Audit logs: retained for at least 5 years.
