# Startup–Investor Matching Platform

Phase 1 platform MVP for the startup–investor matching product described in [`docs/PRD_BM.md`](docs/PRD_BM.md), built to the architecture in [`docs/ARD.md`](docs/ARD.md). Decisions are tracked in [`docs/DECISIONS.md`](docs/DECISIONS.md). [`docs/IMPLEMENTATION.md`](docs/IMPLEMENTATION.md) maps each decision to the code and lists what is not built yet.

> The PRD says to run the 8-week concierge test (Phase 0) before building, and to build only if it passes (D-01, D-03). This code was built ahead of that test at the founder's request. It can import the Phase 0 spreadsheet data later (ADR-013), but no import script exists yet.

## What it does

- **Investors** set their criteria and get up to 5 matched startups each Monday. Each match lists the reasons it fits. They accept or decline from the email in one click (signed links that work once and expire after 14 days) or in the app.
- **Founders** create a profile (AI can pre-fill it from deck text) and see why they have no matches yet. They track introductions through meetings, buy an investment-readiness check, report closed rounds, and decide whether their accelerator can see their progress.
- **Reviewers** score readiness checks against a fixed, versioned checklist. The AI pre-check only lists findings and flags hidden instructions in uploaded documents; only a person sets the result.
- **Finance** issues success-fee invoices (one per deal, 2% by default, only on money from introduced investors within 18 months) and accelerator invoices, then matches bank transfers to them.
- **Accelerators** see their cohort's results: per-startup only with the founder's consent, and totals only when 5 or more startups are in the cohort.
- **Admins** see the North Star metric (accepted introductions that become meetings, per week) and whether the 15%-for-4-weeks go/no-go rule is met. They also handle identity checks and read the audit log.

## Layout

```
packages/domain   Business rules with no I/O: matching, state machines, fees, money,
                  signed links, permissions, prompt-injection checks. 63 unit tests.
apps/api          NestJS modular monolith on PostgreSQL + pgvector, BullMQ jobs.
                  24 integration tests against a real database.
apps/web          Next.js app for every role.
docs/             PRD, ADRs, decision log, implementation notes.
```

## Run it locally

Needs Node 22 and Docker (or a local PostgreSQL 16 with pgvector).

```bash
docker compose up -d postgres
```

```bash
cp .env.example .env
```

```bash
npm install
```

```bash
npm run build -w @sip/domain
```

```bash
npm run db:migrate && npm run db:seed
```

```bash
npm run dev:api
```

In a second terminal:

```bash
npm run dev:web
```

Open http://localhost:3000 and sign in as any seeded user, for example `admin@example.com`. On the Operations page, click **Refresh embeddings** and then **Run this week's matching**. Then sign in as `david@example.com` to see the matches.

By default everything runs locally with no outside accounts. AI, email, payments and virus scanning use development stand-ins, and jobs run inside the API process. To use real services, set the values in `.env`. Production refuses to start with any development setting.

| Setting | Development | Production |
| --- | --- | --- |
| `AUTH_MODE` | `dev` (pick a seeded user) | `oidc` (managed sign-in provider; 2FA comes from the token's `amr` claim) |
| `PAYMENTS_MODE` | `dev` (test payment page) | `paystack` |
| `AI_PROVIDER` / `EMBEDDING_PROVIDER` | `fake` | `anthropic` (Claude, through the AI gateway) / `voyage` |
| `EMAIL_PROVIDER` | `log` | `postmark` |
| `VIRUS_SCANNER` | `dev` | `clamav` (`docker compose --profile scan up`) |
| `JOBS_MODE` | `inline` | `queue`, plus a worker process (`npm run worker -w @sip/api`) |

## Tests

```bash
npm test
```

This runs the domain unit tests and the API integration tests. The integration tests need PostgreSQL with pgvector at `TEST_DATABASE_URL` (default `postgres://postgres:postgres@localhost:5432/sip_test`). CI runs the same tests on every push (`.github/workflows/ci.yml`).
