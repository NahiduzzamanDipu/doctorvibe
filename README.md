# DoctorVibe

**Less Paperwork. More Patient Care.**

DoctorVibe is a practice-management and e-prescription platform for doctors in Bangladesh. Doctors can
register and get verified, write and print professional prescriptions, manage patient history, run
chambers and serials, and track follow-ups. A Super Admin portal handles doctor verification, payments,
plans and the medicine catalogue.

> Status: **MVP for internal testing.** It is not production-certified. See
> [`docs/FEATURE_ROADMAP.md`](docs/FEATURE_ROADMAP.md) for what is done, what is partial and what is not
> built yet. Do a legal review (PDPO 2025) and a security review before going live.

## Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.13+, Django 6, Django REST Framework, PostgreSQL (SQLite in local dev), Celery + Redis, drf-spectacular |
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, React Hook Form + Zod |
| Offline | IndexedDB draft store, service worker (app shell), PWA manifest |
| Auth | Django session cookie (httpOnly) + CSRF, reached through a same-origin Next.js `/api` proxy; OTP by SMS; 2FA for admins |

## Repository layout

```
backend/            Django project
  config/           settings (base/dev/prod/test), urls, celery
  apps/             accounts, doctors, billing, chambers, patients, medicines,
                    prescriptions, followups, platform, audit, admin_api, common
  tests/            pytest suite (56 tests)
frontend/           Next.js app
  src/app/          routes: / (marketing), /register, /login, /onboarding, /app/* (doctor),
                    /admin/* (super admin), /print/rx/[id], /verify/[code], /rx/[token]
  src/components/   UI kit, prescription sheet renderer, shells, forms
  src/lib/          API client, IndexedDB draft store, autosave/sync engine, types
docs/               product, architecture, security and operations documentation
docker-compose.yml  Postgres + Redis + Django + Celery + Next.js
```

## Quick start (local development, no Docker)

Prerequisites: Python 3.13+, Node 22+.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements-dev.txt
copy .env.example .env
.venv\Scripts\python manage.py migrate
.venv\Scripts\python manage.py seed_demo --admin-phone "<your-local-demo-phone>" --admin-password "<unique-local-password>"
.venv\Scripts\python manage.py runserver 127.0.0.1:8000
```

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:3000. Without Redis, the dev settings run background jobs inline
(`CELERY_TASK_ALWAYS_EAGER=true`). OTP codes are shown on screen in development only.

`seed_demo` refuses to run unless `DEBUG=True`. It creates a super admin with the phone you supply, three
plans with **demo prices**, the standard dosage forms and groups, and 17 **demo medicines** that are
marked `unverified`. Replace them with an officially sourced catalogue before real use.

## Tests

```powershell
cd backend; .venv\Scripts\python -m pytest -q
cd frontend; npx tsc --noEmit; npx eslint src; npm run build
```

## Documentation

- [Market research](docs/MARKET_RESEARCH.md) · [Product requirements](docs/PRODUCT_REQUIREMENTS.md) · [Roadmap & status](docs/FEATURE_ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [API](docs/API.md) · [UI/UX](docs/UI_UX.md)
- [Security](docs/SECURITY.md) · [Privacy](docs/PRIVACY.md) · [Threat model](docs/THREAT_MODEL.md)
- [Deployment](docs/DEPLOYMENT.md) · [Testing](docs/TESTING.md)
- [Admin guide](docs/ADMIN_GUIDE.md) · [Doctor guide](docs/DOCTOR_GUIDE.md)

## Non-negotiable product rules (enforced in code)

- Subscriptions **never auto-renew**. There is no stored payment token and no scheduled charge.
- No fake payments, verification, metrics, testimonials or medicine data. Demo data is labelled as demo.
- A prescription is issued only when the server confirms finalization. Offline drafts are never treated as issued.
- Patient records are isolated per doctor. Platform admins have no patient-record endpoints.
- AI features are not implemented. No AI behaviour is shown or implied.
