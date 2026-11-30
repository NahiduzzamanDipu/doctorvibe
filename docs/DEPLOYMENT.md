# Deployment

## Environments
| Env | Settings module | Notes |
|---|---|---|
| Development | `config.settings.dev` | SQLite fallback, inline Celery, OTP shown on screen, console SMS/email |
| Test | `config.settings.test` | in-memory SQLite, no throttles |
| Staging / Production | `config.settings.prod` | refuses to start without secrets; HSTS, secure cookies, SSL redirect |

Staging should mirror production and use SSLCommerz sandbox credentials.

## Docker Compose (single host / staging)

```powershell
copy backend\.env.example backend\.env   # fill DJANGO_SECRET_KEY, FIELD_ENCRYPTION_KEY, hosts, origins
docker compose up --build -d
docker compose exec backend python manage.py createsuperuser   # phone + name; then set admin_level in Django admin if needed
```

Services: `db` (Postgres 17), `redis`, `backend` (migrations + reference data + gunicorn), `worker`
(Celery worker + beat: expiry reminders every 6 h, imports), and `frontend` (Next.js on :3000).

Put a TLS-terminating reverse proxy (Caddy, Nginx or a cloud load balancer) in front of `frontend:3000`.
Only the frontend needs to be public; `/api` reaches Django through the internal network.

## Render free preview

The repository-level `render.yaml` defines a private PostgreSQL database, a private Key Value queue,
and separate Django and Next.js Docker web services in Singapore. The frontend must be a web service:
the App Router pages and same-origin `/api` proxy require the Next.js server.

The backend starts migrations and the idempotent reference-data bootstrap before starting Gunicorn and
the Celery worker/beat in the same free web instance. A free Render background worker is not available.
This combined setup is for an internal preview, not production workload sizing.

Render free Postgres is limited to 1 GB, has no backups, and expires 30 days after creation. Free web
services sleep after 15 minutes without traffic and have ephemeral filesystems. Free Key Value has 25 MB
and loses queued data on restart. Uploaded private files therefore use a private S3-compatible bucket;
the Blueprint prompts for its bucket, endpoint and server-side access credentials. Keep that bucket
private and in a suitable region. Do not use patient or identity documents until the storage region and
data handling have been reviewed. If the free quota is exceeded, uploads can stop until usage is reduced.

The production settings still disable OTP echo. `SMS_PROVIDER=console` is intentionally not an operational
production SMS gateway, so registration, password reset and admin second-factor codes require a real SMS
provider integration and its credentials before those flows can work. Do not enable debug OTP responses.

## Production checklist
- [ ] `FIELD_ENCRYPTION_KEY` generated, stored in a secret manager and **backed up**. Losing it makes NIDs unrecoverable.
- [ ] `DJANGO_ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS`, `PUBLIC_APP_URL` set to the real domain.
- [ ] Real SMS provider implemented in `apps/platform/providers.py` (Bangladeshi providers such as SSL
      Wireless or Alpha SMS need a registered sender ID) and `SMS_PROVIDER` set.
- [ ] Email backend configured.
- [ ] Payment instructions and enabled methods set in Admin › Platform settings. Plans priced in Admin › Plans.
- [ ] Optional: SSLCommerz credentials. Run sandbox payments end-to-end first.
- [ ] Legal pages published at slugs `terms` and `privacy` (Admin › Content) after legal review.
- [ ] `pg_trgm` indexes (DATABASE.md).
- [ ] Object storage for media: set `FILE_STORAGE_BACKEND` to an S3-compatible backend (django-storages) with private ACLs.
- [ ] Hosting region decided with counsel (PDPO 2025 localisation).
- [ ] Error reporting (e.g. Sentry) and uptime monitoring; logs are JSON on stdout.

## Backups
- Postgres: daily `pg_dump` (or managed PITR) with 30-day retention, encrypted, stored off-host.
- Media: versioned object storage.
- **Restore drill monthly:** restore into staging, run `manage.py check` and the smoke test in TESTING.md, and record the result.

## Zero-downtime migrations
Deploy additive migrations first, then code that uses them, and remove old columns in a later release.
