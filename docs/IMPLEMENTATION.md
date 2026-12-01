# Implementation notes

Status of the Phase 1 build against [DECISIONS.md](DECISIONS.md) and [ARD.md](ARD.md), as of 1 December 2026.

## Decisions and where they live

| Decision | Where in the code | Tested |
| --- | --- | --- |
| D-04 at most 5 matches per investor per week | `packages/domain/src/matching.ts` `selectWeeklyMatches`; `apps/api/src/matching/matching.service.ts` | Unit + integration |
| D-34 sector/region strict, stage/ticket soft | `matching.ts` `failedStrictFilters`, `scorePair` | Unit |
| D-35 no protected attributes in matching | `toMatchingStartup` drops them; matching queries select only allowed columns; demographics sit in a separate `founder_demographics` table | Unit |
| D-36 people set every result | `rbac.ts` (`readiness.set_result` = reviewer/admin only); `readiness.service.ts` checks the assigned reviewer | Unit + integration |
| D-37/ADR-006 one AI gateway | `apps/api/src/ai/ai.gateway.ts`: redacts personal data, wraps documents as data, fixed output schema, logs cost without content, fails closed | Integration |
| D-38 prompt-injection protection | `packages/domain/src/prompt-safety.ts`; findings and flags shown only to the reviewer | Unit + integration |
| D-39 verify before the first introduction | Matching only uses verified founders and investors; buying a readiness check starts verification | Integration |
| D-40 upload limits, virus scan, 90-day deletion | `documents/files.ts` (type, size, file signature, ClamAV); daily retention job | Integration |
| D-41 accelerator consent; totals only for 5+ startups | `domain/cohorts.ts`; `organisations.service.ts` `dashboard` | Unit + integration |
| D-42 18-month attribution, deal states, one invoice per deal | `domain/deals.ts`; `deals.service.ts`; unique `invoices.deal_id` and `idempotency_key` | Unit + integration |
| D-43 badge 6 months, free re-check within 90 days, 10 working days | `domain/readiness.ts` | Unit |
| D-44 versioned checklist, rotating reviewers, conflicts | `CHECKLIST_V1`, `pickReviewer`, `reviewer_conflicts` table | Unit + integration |
| D-26/ADR-020 webhook idempotency, daily reconciliation | `billing.service.ts`: signature check, `webhook_events` primary key, amount check, `reconcileDaily` | Unit + integration |
| D-29 nine roles, audit log | `domain/rbac.ts`; `audit_log` table protected by an append-only trigger | Unit + integration |
| D-31/ADR-022 email: outbox, one-click links | `notifications/email.service.ts`; links open a page that POSTs, so mail scanners can't act on them | Integration |
| D-32/ADR-014 events for the North Star metric | Append-only `events` table; `reports.service.ts`; Operations page | Unit + integration |
| D-03 go/no-go rule | `meetsPhaseGate` (15% for 4 weeks in a row), shown on the Operations page | Unit |

## Placeholders to confirm

- **Readiness check price**: ₦75,000 (`READINESS_PRICE_NGN_KOBO`). D-16 is still open.
- **Success fee**: 2%, capped at 1–3% (`SUCCESS_FEE_BPS`). D-17 (fixed or sliding rate) is still open; the rate is stored on each deal, so changing it later won't affect old deals.
- **Good standing**: a success-fee invoice unpaid for 60 days pauses the startup's matching and badge ranking. The PRD says standing matters but gives no number.
- **Checklist v1**: the sections follow the PRD. Weights, the 70% pass mark and the critical sections are my draft. They need the reviewers' sign-off (D-44, D-47).
- **Ticket fit**: an investor fits when their minimum ticket is no larger than the raise and their maximum ticket is at least 5% of it. The ADR doesn't define this rule.
- **Weekly send**: Monday 07:00 WAT. The working-day count skips weekends but not Nigerian public holidays; pass those in as configuration.
- **Product name**: "Matchpoint" is a placeholder in the web header.

## Not built yet

- **KYC/KYB provider (D-33 open)**: identity checks go to a manual admin queue, with at most 2 attempts before an admin must approve another. Adding a provider means replacing `requestCheck` in `verification.service.ts`.
- **Startup Pro subscription (F-11)**: accelerator invoices are built; the Pro plan is not.
- **Document watermarking (ADR-007 Phase 1)**: files are served through 5-minute signed links and every view is logged, but no watermark is stamped yet.
- **Production file storage**: files go to local disk. ADR-007 calls for encrypted S3-compatible storage behind the same `StorageService` interface.
- **Phase 0 import script (ADR-013)**: the database tables are ready for it.
- **Founder alert when a fitting investor joins (F-15 step 4)**: not built.
- **Startup team invitations**: the `startup_members` table exists, but there is no invite flow.
- **Quarterly fairness audit report (D-35)**: the consented demographic data has its own table, but no report reads it yet.
- **Deleting personal data on request (NDPA)**, rate limiting, and error tracking/uptime monitoring: alerts are only log lines starting with `ALERT:`.
- **AI quality test set (ADR-018)**: the 50 real decks and the prompt-injection document set need real, consented data.

## Untested against live services

These adapters follow each provider's API, but no keys were available, so they have only been exercised through the development stand-ins: Paystack (initialize, refund, transaction list, webhook), Claude through the AI gateway, Voyage embeddings, Postmark, ClamAV, and the OIDC login provider. Test each with sandbox keys before launch.
