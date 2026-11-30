# Database

PostgreSQL in staging and production; SQLite only for local development and tests. All primary keys
for business entities are UUIDs. Timestamps are `created_at` and `updated_at` and are timezone-aware
(`Asia/Dhaka` display, UTC storage).

## Entity overview

```
User 1─1 DoctorProfile ─┬─< VerificationDocument
                        ├─< VerificationEvent            (review history)
                        ├─< Subscription >─ Plan
                        ├─< Payment >─ Plan ─< Refund    (Payment 1─1 Subscription)
                        ├─< Chamber ─< ChamberSchedule / ChamberClosure
                        ├─< Patient ─< Allergy / PatientDocument
                        ├─< Appointment >─ Chamber, Patient
                        ├─< Encounter >─ Patient, Chamber, Appointment
                        │      └─1 Prescription ─< PrescriptionItem >─ Medicine (nullable snapshot)
                        │              ├─< PrescriptionShare
                        │              └─1 FollowUp
                        ├─< PrescriptionDesign, RxTemplate
                        └─< DoctorMedicinePreference >─ Medicine
Medicine >─ Generic, Manufacturer, DosageForm; Medicine >─< MedicineGroup; Medicine.owner → DoctorProfile (custom only)
ImportJob ─< ImportRow >─ Medicine
OTPChallenge, PlatformSetting, Notification, ContentPage, AuditLog (hash chain)
```

## Tenant isolation

The tenant is `DoctorProfile`. Every clinical table has a `doctor` foreign key. `TenantQuerysetMixin`
filters every queryset by the requesting doctor, and nested references (patient, chamber,
appointment, design) are re-checked against the same doctor before use. Medicines are either shared
(`owner IS NULL`) or private to one doctor.

## Important constraints and indexes

| Table | Constraint / index |
|---|---|
| `accounts_user` | unique `phone` (canonical `+8801XXXXXXXXX`), unique `email` |
| `patients_patient` | unique (`doctor`, `patient_code`); index (`doctor`, `phone`), (`doctor`, `full_name`); soft delete `deleted_at` |
| `prescriptions_prescription` | unique (`doctor`, `client_id`) — offline idempotency; unique `verify_code` |
| `billing_payment` | unique (`method`, `transaction_id`) where TrxID is not empty — prevents duplicate activation; `subscription` one-to-one |
| `chambers_appointment` | unique (`chamber`, `date`, `serial_no`) |
| `medicines_medicine` | index on `dedupe_key`, (`status`, `brand_name`) |
| `audit_auditlog` | rows are immutable in code; `prev_hash`/`row_hash` chain |

### Production search index (recommended migration)

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX medicine_search_trgm ON medicines_medicine USING gin (search_text gin_trgm_ops);
CREATE INDEX patient_phone_trgm ON patients_patient USING gin (phone gin_trgm_ops);
```

These keep `LIKE '%term%'` fast on catalogues with 30k+ products. Add them through a Postgres-only migration.

## Sensitive columns

- `DoctorProfile.nid_encrypted` holds a Fernet ciphertext. `nid_last4` is used for masking and
  `nid_hash` (keyed HMAC) for duplicate detection. Plaintext is never stored.
- `OTPChallenge.code_hash` holds an HMAC of the code, never the code itself.
- `PrescriptionShare.token_hash` holds a SHA-256 of the share token. The token is shown once.

## Migrations

Run `manage.py migrate` on deploy; CI runs `makemigrations --check`. Never edit an applied migration.
Data-changing migrations must be reversible or come with a written rollback plan.

## Retention

Medical records are never deleted because a subscription expires. Patients are soft-deleted.
Medicines are archived, not deleted, when prescriptions reference them.
