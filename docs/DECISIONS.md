# Decision Log

**Product:** Startup–Investor Matching Platform (working name)
**Sources:** PRD_BM.md (v2.1) and ARD.md (v2.0)
**Date:** 1 December 2026
**Owner:** Founder

This file lists every key decision made so far, in one place. Each decision links back to the document where it is explained in full. Use it to see what has been agreed, what is still open, and when to revisit each decision.

**Status values:** Decided · Proposed · Open · Superseded

---

## Summary

| Area | Decided | Proposed | Open |
| --- | --- | --- | --- |
| Product and strategy | 6 | 0 | 1 |
| Business model and pricing | 7 | 2 | 1 |
| Legal and compliance | 3 | 0 | 0 |
| Architecture and technology | 3 | 9 | 1 |
| Data, AI and trust | 6 | 2 | 0 |
| Operations | 2 | 2 | 3 |
| **Total** | **27** | **15** | **6** |

"Decided" means the founder has agreed it. "Proposed" means it's written down but not yet confirmed; most technical choices are proposed until whoever builds the platform reviews them.

---

## 1. Product and strategy

| ID | Decision | Why | Status | Source | Revisit when |
| --- | --- | --- | --- | --- | --- |
| D-01 | Start with an 8-week concierge test (Phase 0) before building any platform | Prove investors accept introductions before spending on engineering | Decided | PRD §8; ARD-013 | After week 8 |
| D-02 | The North Star metric is accepted introductions that become meetings, per week | One number that shows whether matching works | Decided | PRD §5; ARD-014 | Phase 2 |
| D-03 | Move from Phase 0 to building only if at least 15% of introductions become meetings for 4 weeks in a row, at least 2 accelerators will pay and at least 10 readiness checks are sold | Clear go or no-go rule | Decided | PRD §8 | End of Phase 0 |
| D-04 | Send each investor at most 5 matches a week | Keeps the weekly email worth reading | Decided | PRD §12; ARD-005 | When acceptance rate is known |
| D-05 | Launch in Nigeria first, then Kenya, Egypt and South Africa | Nigeria has the most active startups by deal count; it's the home market | Decided | PRD Part B §8 | After 12 months |
| D-06 | The long-term edge is verified traction data from connected bank and payment accounts (Phase 3) | AI matching alone is easy to copy; verified data builds trust and grows with use | Decided | PRD §8, F-14 | End of Phase 2 |
| D-07 | Which data provider to use for verified traction | — | **Open** | PRD §13 | Before Phase 3 |

---

## 2. Business model and pricing

| ID | Decision | Why | Status | Source | Revisit when |
| --- | --- | --- | --- | --- | --- |
| D-08 | Startups join for free | Grows the startup pool | Decided | PRD Part B §1 | — |
| D-09 | Angel investors use the platform for free | Investors are the scarce side of the market (about 554 active in Africa in 2025) | Decided | PRD Part B §1 | If investor supply is no longer the constraint |
| D-10 | Accelerators and hubs are the main paying customers (yearly contract per cohort programme) | They have budgets, renew yearly and already supply startups | Decided | PRD Part B §1 | After 10 contracts |
| D-11 | Charge a success fee of 1–3% of funds raised, only when a round closes with an investor the platform introduced | Main revenue line; only paid when the platform helped | Decided | PRD Part B §3 | Yearly |
| D-12 | Offer a paid, one-off investment-readiness check; basic verification stays free | Founders who want to prove they're ready pay; joining stays free | Decided | PRD F-16; Part B §3 | After 100 checks |
| D-13 | Keep Startup Pro as a secondary subscription | Startups stop paying after they raise, so it can't be the main income | Decided | PRD Part B §1 | After 6 months |
| D-14 | Offer an Institutional plan for VC funds ($299+/month) | Funds need team seats, analytics and export | Decided | PRD Part B §3 | Phase 2 |
| D-15 | Accelerator price: $1,500–5,000 per year per cohort programme | Starting point to test | Proposed | PRD Part B §3 | End of Phase 0 |
| D-16 | Readiness check price: $49–99, with a local NGN price to be set | Starting point to test | Proposed | PRD Part B §3 | End of Phase 0 |
| D-17 | Fixed success-fee rate, or lower for larger rounds? | — | **Open** | PRD §13 | Before the first invoice |

**Revenue picture (12-month estimate, assumptions to test):** about $196,500 in total. Success fees are about 61% of it. Without them, the other lines bring in about $76,500.

---

## 3. Legal and compliance

| ID | Decision | Why | Status | Source | Revisit when |
| --- | --- | --- | --- | --- | --- |
| D-18 | Success fees are allowed; the founder has confirmed this with SEC Nigeria. Keep a written record | Removes the main legal risk to revenue | Decided | PRD v2.1; ARD-021 | Yearly, or if the fee model changes |
| D-19 | The platform never holds, receives or moves investment money | Avoids licensing and security risk | Decided | PRD §4; ARD-021 | Before adding escrow or SPVs |
| D-20 | The readiness badge means "prepared", not "will be funded" or "we recommend it"; the platform never gives investment advice | Avoids being seen as an adviser or guarantor | Decided | PRD §4, §12 | — |

---

## 4. Architecture and technology

| ID | Decision | Why | Status | Source | Revisit when |
| --- | --- | --- | --- | --- | --- |
| D-21 | Record all architecture decisions as ADRs; nothing is deleted, changed decisions are superseded | Keeps the history clear | Decided | ARD-001 | — |
| D-22 | Build one application split into clear modules (modular monolith), starting in Phase 1 | Fast and cheap for a small team | Proposed | ARD-002 | If one module needs to scale on its own |
| D-23 | Use TypeScript only: Next.js frontend, NestJS backend, BullMQ background jobs; no Python service for now | One language, one build, easier hiring | Decided | ARD-019 (replaces ARD-003) | If a needed library exists only in Python |
| D-24 | Use PostgreSQL with pgvector as the single database; store the embedding model version | One database for data and matching | Proposed | ARD-004 | Above about 1 million profiles |
| D-25 | Payments: Paystack first (NGN); Stripe (USD) in Phase 2; accelerator contracts and success fees by invoice and bank transfer | Most users pay in NGN; large amounts avoid card limits | Proposed | ARD-020 (replaces ARD-009) | Phase 2 |
| D-26 | Handle repeated payment notifications safely and compare against provider records daily | Prevents missed or double-counted payments | Proposed | ARD-020 | — |
| D-27 | Host with a major cloud provider in a region close to users, with a CDN; daily backups | Reliable and low effort | Proposed | ARD-010 | If the law or clients require data in Nigeria |
| D-28 | Managed login (email, Google, LinkedIn); 2FA for investors, reviewers, finance and admins | Secure without building login | Proposed | ARD-011 | — |
| D-29 | Nine user roles, including reviewer, accelerator admin and member, and finance; every sensitive action goes in an audit log | Clear permissions; money and results are traceable | Proposed | ARD-011 | When team accounts grow |
| D-30 | Phase 0 runs on forms, a structured spreadsheet and a shared inbox, with columns that match the future database | No engineering cost; clean data to import later | Decided | ARD-013 | End of Phase 0 |
| D-31 | Use a transactional email provider on a dedicated subdomain (SPF, DKIM, DMARC); one-click signed accept and decline links | The weekly email is the product; it must reach the inbox | Proposed | ARD-022 | — |
| D-32 | Record every introduction, readiness and deal step as an event, to measure the North Star metric | One trusted source for the main metric | Proposed | ARD-014 | — |
| D-33 | Which KYC/KYB provider to use | — | **Open** | PRD §13; ARD-008 | Before Phase 1 |

---

## 5. Data, AI and trust

| ID | Decision | Why | Status | Source | Revisit when |
| --- | --- | --- | --- | --- | --- |
| D-34 | Matching: sector and region are strict filters; stage and ticket size only lower the score | Fewer startups end up with no match | Decided | ARD-005 (amended) | After 3 months of match data |
| D-35 | Never use gender, ethnicity, religion, founder name or photo in matching; audit fairness every quarter using demographic data kept separately with consent | Fair matching that can be checked | Decided | PRD §9.3; ARD-005 | Quarterly |
| D-36 | People make every final decision; AI only suggests, summarises and flags. Only reviewers or admins can set a readiness result | Trust and accountability | Decided | PRD §9.3; ARD-006 | — |
| D-37 | Use hosted AI services through one internal AI gateway; only providers with zero data retention | Fast to build; protects confidential data | Decided | ARD-006 | If AI cost passes 15% of revenue per user |
| D-38 | Protect against hidden instructions in uploaded documents: treat document text as data, require a fixed output format, flag suspicious text | Stops startups from gaming summaries or readiness checks | Decided | ARD-006 (amended) | After each model change |
| D-39 | Verify identity before a user's first introduction, not at sign-up | Fake sign-ups don't cost money | Proposed | ARD-008 (amended) | — |
| D-40 | Scan every upload for viruses; allow only PDF, PPTX, XLSX, DOCX, PNG, JPG up to 25 MB; delete readiness documents 90 days after the result unless the founder keeps them | Safety and data minimisation | Proposed | ARD-007 (amended) | — |
| D-41 | Accelerators see a startup's deal progress only with the founder's consent; otherwise only cohort totals from 5 or more startups | Founders stay in control of private data | Decided | ARD-017 | — |

---

## 6. Operations: success fees and readiness checks

| ID | Decision | Why | Status | Source | Revisit when |
| --- | --- | --- | --- | --- | --- |
| D-42 | An introduction counts towards a success fee for 18 months; deals go from reported to investor confirmed to invoiced to paid, with a disputed branch; one invoice per deal | Clear, fair and auditable fees | Decided | ARD-015 | After the first 10 deals |
| D-43 | The "Investment Ready" badge lasts 6 months; one free re-check within 90 days of a "not passed" result; result within 10 working days | Badge stays current; fair to founders | Decided | ARD-016 | After 50 checks |
| D-44 | Readiness checks use a fixed, versioned checklist; reviewers are assigned in turn and can't review startups they have a conflict with | Consistent, fair reviews | Proposed | ARD-016 | When the checklist changes |
| D-45 | Automated tests on every change, AI quality checks before model changes, error alerts and a quarterly backup restore test | Money and permissions can't break silently | Proposed | ARD-018 | — |
| D-46 | Which 2 to 3 accelerators join the Phase 0 pilot | — | **Open** | PRD §13 | Before Phase 0 starts |
| D-47 | Who reviews readiness checks: in-house staff or a panel of paid experts | — | **Open** | PRD §13 | Before the first paid check |
| D-48 | Include debt and grant funding, not just equity | — | **Open** | PRD §13 | End of Phase 1 |

---

## 7. Superseded decisions

| ID | Original decision | Replaced by | Why |
| --- | --- | --- | --- |
| S-01 | Build the full platform MVP from month 0 | D-01, D-30 | Test demand first with a concierge test |
| S-02 | Startups and investors both pay subscriptions | D-09, D-10 | Investors are scarce; accelerators can pay |
| S-03 | Success fees removed until legal approval | D-11, D-18 | Founder confirmed with SEC Nigeria |
| S-04 | TypeScript plus a Python worker service (ARD-003) | D-23 | One language is enough for now |
| S-05 | Paystack and Stripe both at launch (ARD-009) | D-25 | Stripe moved to Phase 2 |
| S-06 | Strict filters on stage and ticket size | D-34 | Too many startups got no match |
| S-07 | Identity checks at sign-up | D-39 | Fake sign-ups would cost money |

---

## 8. Upcoming decision dates

| When | Decisions to make or review |
| --- | --- |
| Before Phase 0 starts | D-46 pilot accelerators; D-47 who reviews readiness checks |
| Before the first success-fee invoice | D-17 fixed or sliding fee rate |
| End of Phase 0 (week 8) | D-03 go or no-go; D-15 and D-16 prices |
| Before Phase 1 build | D-33 KYC/KYB provider; confirm all "Proposed" technical decisions with the engineering lead |
| End of Phase 1 | D-48 debt and grant funding |
| Before Phase 3 | D-07 verified data provider |
| Every quarter | D-35 fairness audit; D-45 backup restore test |
| Every year | D-11 fee model; D-18 SEC Nigeria confirmation |
