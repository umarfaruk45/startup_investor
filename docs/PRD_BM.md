# PRD_BM: AI Product Requirements Document and Business Model

**Product:** Startup–Investor Matching Platform (working name)
**Document owner:** Founder
**Status:** Draft v2.1
**Date:** 1 December 2026

---

## What changed in v2.1

| Area | v2.0 | v2.1 |
| --- | --- | --- |
| Success fees | Removed until legal approval | Back in the plan: the founder has confirmed with SEC Nigeria that they are allowed |
| Investment readiness | Not offered | New paid service: startups join free, and pay a one-off fee if they want a check of whether they are ready for investment |

## What changed in v2.0

| Area | v1.0 | v2.0 |
| --- | --- | --- |
| First release | Full platform MVP (12 platform + 3 AI features) | 8-week concierge test first; build only if it works |
| Main success metric | Several metrics, no main one | One North Star: introductions accepted that become meetings |
| Who pays | Startups and investors pay subscriptions | Accelerators and hubs pay (B2B); investors are free; Startup Pro is secondary |
| Success fees | About 73% of planned year-one revenue | Not in the launch plan; added only after legal approval |
| Competitive edge | AI matching | Long-term: verified traction data; AI matching supports it |
| Competitors | Not named | Named and compared |
| Startups with no match | Not covered | Clear "not matched yet" experience |
| AI pitch feedback, Q&A assistant | In v1.1 and v1.2 | Moved to later |

---

## Part A: AI Product Requirements Document

### 1. Summary

The platform introduces verified early-stage startups to investors whose sector, stage, region and ticket size fit. It starts as a hands-on (concierge) matching service, then grows into a platform where AI ranks matches and investors see traction data the platform has verified.

The launch market is Nigeria, followed by the wider African ecosystem and global investors who back African startups.

### 2. Problem

| User | Problem today |
| --- | --- |
| Startups | Founders without a network can't reach investors. Cold emails go unanswered, and fundraising takes months. |
| Investors | Too many pitches that don't fit. Claims in pitch decks are hard to trust, so screening is slow. |
| Accelerators | Demo days reach a small, fixed group of investors, and outcomes for their cohorts are hard to track. |

**Market context (2025):**
- African startups raised $3.2B in 2025, up 40% from $2.2B in 2024 (Africa: The Big Deal, via BusinessDay).
- Only about 554 investors were active, roughly flat compared with 2024. Investors are the scarce side of this market.
- 215 startups raised $1M or more, but only 69 raised $10M or more. Early-stage founders are underserved.
- Nigerian startups raised $343M, down 17%. Still, 86 Nigerian startups raised at least $100K, the highest count in Africa.

### 3. The key question to answer first

> **Do investors accept the introductions we suggest, and do those introductions become meetings?**

If they don't, nothing else in this document matters. Everything is built in an order that answers this question before money is spent on the full platform.

### 4. Goals and non-goals

**Goals**
1. Prove that suggested introductions become meetings: at least 15% of introductions lead to a meeting during the concierge test.
2. Sign up investors first, and keep them free, so the scarce side of the market grows.
3. Build trust by verifying every user, and later by verifying traction data.
4. Reach sustainable revenue from accelerators (B2B), investment-readiness checks and success fees on closed rounds.

**Non-goals (v1)**
- Processing investment money or holding funds. Success fees are invoiced to the startup after a round closes; the platform never handles the investment itself.
- Acting as a broker-dealer or giving investment advice. The readiness check reviews how prepared a startup is; it is not a recommendation to invest.
- Equity crowdfunding open to the general public.
- Secondary share trading.

### 5. North Star metric

**Accepted introductions that become meetings, per week.**

| Supporting metric | Why it matters |
| --- | --- |
| Introduction acceptance rate (investor says yes) | Shows match quality |
| Meeting rate (accepted introduction becomes a meeting) | Shows real interest |
| Active investors per week | The scarce side of the market |
| Time from startup sign-up to first introduction | Founder experience |
| Accelerator renewal rate | Revenue health |

### 6. Users and personas

| Persona | Description | Pays? | Key jobs to be done |
| --- | --- | --- | --- |
| Accelerator manager | Runs a startup cohort in Lagos | Yes (main paying customer) | Present the cohort to investors, track outcomes, report to sponsors |
| Founder (Amaka) | Pre-seed fintech founder in Lagos raising $300K | Free to join; optional readiness check, Startup Pro, and success fee when a round closes | Find investors who fit, prove she's ready, share deck safely, track conversations |
| Angel investor (David) | Invests $25K–$100K in African fintech and health tech | Free | Get vetted deals that fit, with trusted data |
| VC fund | Screens deal flow for a fund | Optional Institutional plan | Filter at scale, export pipeline, use team seats |
| Platform admin | Internal operations | — | Verify users, make matches during the concierge phase, moderate |

### 7. User journeys (scenario chains)

**Accelerator journey (paying customer)**
1. Signs a yearly contract for its cohort programme.
2. Uploads its cohort; each startup is verified.
3. Its startups receive introductions to matched investors.
4. Sees a dashboard of introductions, meetings and rounds closed for the cohort.
5. Uses the results in reports to sponsors and renews for the next cohort.

**Founder journey**
1. Joins free through an accelerator or the website.
2. Builds a profile and uploads a pitch deck (AI pre-fills the profile from v1).
3. Passes basic business verification (free).
4. Optional: pays for an investment-readiness check and gets a report, a score and, if she passes, an "Investment Ready" badge.
5. Gets introductions to matched investors, each with a short reason. Startups with the badge are shown first.
6. Shares documents and books meetings.
7. Closes the round, reports it, and pays the success fee.

**Investment-readiness check journey**
1. Founder chooses "Check if I'm investment ready" and pays the one-off fee.
2. Uploads the required documents: pitch deck, financial statements or management accounts, cap table, company registration (CAC) and key contracts.
3. AI runs a first pass for missing documents and obvious gaps.
4. A human reviewer checks the business against a standard checklist: team, market, traction, financials, legal and cap table, and the fundraising ask.
5. Founder receives a readiness score, a short report on gaps and how to fix them, and the badge if they pass.
6. Founders who don't pass can fix the gaps and get one free re-check within 90 days.

**Founder with no match**
1. Sees a clear "not matched yet" status, not an empty screen.
2. Gets told which fields stop matches (for example, a raise size above what most investors in their sector write).
3. Gets suggestions: fix the profile, take the investment-readiness check, look at grants or accelerators, or join the next demo day.
4. Is alerted when a new investor who fits joins.

**Investor journey**
1. Signs up free and passes identity verification.
2. Sets criteria: sector, stage, region, ticket size.
3. Receives a weekly email of up to 5 matched startups, each with a short summary.
4. Accepts or declines each introduction in one click, with an optional reason.
5. Meets founders and invites co-investors.

### 8. Release plan

| Phase | Timing | Scope | Move on when |
| --- | --- | --- | --- |
| **Phase 0: Concierge test** | Weeks 0–8 | Sign-up forms; manual verification; weekly email of 5 hand-picked matches per investor (rules filter plus human judgement); introductions by email; outside tools for scheduling and document sharing; spreadsheet tracking; manual investment-readiness checks for the first 10–20 paying startups; success-fee terms in the startup agreement | At least 15% of introductions become meetings for 4 weeks in a row; at least 2 accelerators willing to pay; at least 10 paid readiness checks |
| **Phase 1: Platform MVP** | Months 3–6 | F-01 to F-05, F-08, F-11 (Paystack only), F-12, F-16, F-17; AI-01, AI-02, AI-03, AI-10 | 30 active investors a week; 2 paying accelerators; first success fee collected |
| **Phase 2: Scale** | Months 7–12 | F-06, F-07, F-09, F-13; AI-04, AI-06, AI-07; Stripe for USD; Institutional plan | 10 paying accelerators; 20 rounds closed |
| **Phase 3: Verified data layer** | Year 2 | F-14: connected bank and payment accounts; verified traction badges | Investors use verified data in at least half of introductions |
| **Later** | When needed | AI-05 pitch feedback; AI-08 Q&A assistant; F-10 demo days | — |

### 9. Functional requirements

#### 9.1 Platform

| ID | Requirement | Phase |
| --- | --- | --- |
| F-01 | Sign-up and login for startups, investors and accelerators | 1 |
| F-02 | KYC for investors and KYB for startups before introductions | 1 (manual in Phase 0) |
| F-03 | Startup profile: team, sector, stage, traction, raise amount, deck | 1 |
| F-04 | Investor profile: sector, stage, region, ticket size, portfolio | 1 |
| F-05 | Secure document sharing with access control and view tracking | 1 |
| F-06 | Messaging inside the platform | 2 |
| F-07 | Meeting scheduling with calendar sync | 2 |
| F-08 | Introduction pipeline (statuses: suggested, accepted, declined, meeting, due diligence, term sheet, closed) | 1 |
| F-09 | Syndicates: lead investor invites co-investors | 2 |
| F-10 | Demo day and event hosting | Later |
| F-11 | Billing: accelerator contracts and Startup Pro | 1 |
| F-12 | Admin console: verification, matching tools, moderation | 1 |
| F-13 | Accelerator dashboard: cohort introductions, meetings and rounds closed | 2 |
| F-14 | Verified traction: founders connect bank or payment accounts; platform shows verified revenue and growth | 3 |
| F-15 | "Not matched yet" experience with reasons and suggestions | 1 |
| F-16 | Investment-readiness check: payment, document upload, reviewer checklist, score, report, "Investment Ready" badge, one free re-check within 90 days | 1 (manual in Phase 0) |
| F-17 | Success-fee tracking: founder reports a closed round, platform confirms with the investor, invoice is sent | 1 |

#### 9.2 AI features

| ID | AI feature | What it does | Phase |
| --- | --- | --- | --- |
| AI-01 | Smart matching | Rules filter first, then ranking by how closely startup and investor descriptions match | 1 |
| AI-02 | Match explanation | A plain-language reason for each match | 1 |
| AI-03 | Pitch deck parsing | Pulls key fields from the deck to pre-fill the profile | 1 |
| AI-10 | Readiness pre-check | Checks uploaded documents for missing items and obvious gaps before the human review; never gives the final result on its own | 1 |
| AI-04 | Startup summary | A short, neutral summary for investors, approved by the founder | 2 |
| AI-06 | Investor criteria builder | Turns an investor's free-text description into structured criteria | 2 |
| AI-07 | Fraud and risk signals | Flags suspicious profiles or data for admin review | 2 |
| AI-09 | Learning from decisions | Uses accept and decline reasons to improve ranking | 2 |
| AI-05 | Pitch feedback | Feedback on deck clarity | Later |
| AI-08 | Q&A assistant | Answers platform and fundraising questions | Later |

#### 9.3 AI behaviour requirements

1. **People decide:** AI suggests and summarises; people make every investment decision. The platform never says "invest" or "don't invest."
2. **Explainability:** Every match shows why it was made. Investors' accept and decline reasons feed back into matching.
3. **Grounding:** Summaries use only what the startup provided or what the platform has verified. AI-generated text is labelled, and the founder approves it before it is shown.
4. **Fairness:** Gender, ethnicity, religion and founder name are never used in ranking. Match rates across groups are audited every quarter.
5. **Cold start:** In Phase 0, people make the matches. Rule-based matching is used until there is enough accept and decline data.
6. **Fallback:** If the AI service is down, show matches based on filters only.
7. **Privacy:** Shared documents and connected financial data are never used to train shared models. Outside AI providers must offer zero data retention.

### 10. Non-functional requirements

| Area | Requirement |
| --- | --- |
| Performance | Match results load in under 2 seconds; deck parsing finishes in under 60 seconds |
| Availability | 99.5% uptime monthly |
| Security | Encryption in transit and at rest; role-based access; 2FA for investors and admins |
| Privacy and compliance | Follow the Nigeria Data Protection Act 2023 and GDPR for EU users; consent records; data deletion on request |
| Financial data (Phase 3) | Read-only access; explicit founder consent; founder can disconnect at any time |
| Mobile | Mobile-responsive web; works on low-bandwidth connections |
| Accessibility | WCAG 2.1 AA |
| Auditability | Logs of who viewed which documents and when |

### 11. Success targets

| Metric | Phase 0 (8 weeks) | 12 months |
| --- | --- | --- |
| Introductions that become meetings | 15% or more | 20% or more |
| Active investors per week | 20 | 60 |
| Verified investors | 40 | 150 |
| Verified startups | 100 | 1,000 |
| Paying accelerators | 2 willing to pay | 10 |
| Paid readiness checks | 10 | 100 |
| Rounds closed with platform involvement | 1 | 20 |
| Success fees collected on closed rounds | — | 90% or more |
| Startup Pro conversion | — | 5% |

These are targets to test, not results.

### 12. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Investors don't accept introductions | Concierge test answers this before any build spending; stop or change direction if under 15% after 8 weeks |
| Too few investors | Keep investors free; sign up angel networks first; limit each investor to 5 strong matches a week so the emails stay worth reading |
| Accelerators won't pay | Test willingness to pay in Phase 0; offer a pilot cohort at a discount |
| Startups leave after raising | Revenue comes mainly from accelerators, not individual startups |
| Startups close rounds but don't report them (success fee not paid) | Fee terms in the startup agreement; ask investors to confirm closed deals; readiness badge and Pro access depend on good standing |
| Revenue depends heavily on success fees | Grow accelerator contracts and readiness checks so the business can survive a slow fundraising year |
| Readiness check seen as a guarantee of investment | Clear wording: the badge means the startup is prepared, not that it will be funded or that we recommend it |
| Readiness reviews don't scale | Standard checklist, AI pre-check, trained reviewers paid per review |
| Poor match quality | Human matching first, then rules, then AI ranking trained on accept and decline data |
| AI summaries contain errors | Founder approval; AI labels; summaries based only on provided or verified data |
| Fake profiles | KYC/KYB, AI fraud signals, manual review |
| Financial data breach (Phase 3) | Read-only access, encryption, consent, security review before launch |

### 13. Open questions

- Which 2 to 3 accelerators will join the Phase 0 pilot?
- Should the success fee be a fixed percentage, or lower for larger rounds?
- Who reviews readiness checks: in-house staff or a panel of paid experts?
- Which bank and payment data provider can support verified traction in Nigeria (Phase 3)?
- Which KYC/KYB provider gives the best African coverage?
- Should debt and grant funding be included, not just equity?

---

## Part B: Business Model

### 1. Who pays and why

| Customer | Pays? | Why they pay or don't |
| --- | --- | --- |
| **Accelerators and hubs** | **Yes, main revenue** | They need investor access for their cohorts and results to show sponsors. They have budgets and renew yearly. |
| Startups: joining | **No, free** | Anyone can join and get basic verification, so the startup pool grows. |
| Startups: readiness check | **Yes, one-off fee** | Founders who want to know if they're ready, and want the "Investment Ready" badge so investors see them first. |
| Startups: Startup Pro | Optional | For founders who want more visibility and tools. Startups stop paying after they raise, so this is a secondary line. |
| Startups: success fee | **Yes, when a round closes** | Paid only when the platform helped them raise. Confirmed as allowed by SEC Nigeria. |
| Angel investors | **No, free** | Investors are the scarce side. Keeping them free grows the supply that makes the platform worth using. |
| VC funds | Optional (Institutional) | Pay for team seats, analytics and data export. |

### 2. Business Model Canvas

| Block | Details |
| --- | --- |
| **Customer segments** | Paying: accelerators, incubators, tech hubs, VC funds. Free users: angel investors and startups |
| **Value propositions** | Accelerators: investor access and measurable cohort results. Investors: vetted, relevant deals, and later verified data. Startups: introductions to the right investors without a network |
| **Channels** | Direct sales to accelerators; angel networks; weekly match email; LinkedIn and X content; startup events; referrals |
| **Customer relationships** | Account manager for each accelerator; hands-on matching in Phase 0; self-serve with AI later |
| **Revenue streams** | Success fees on closed rounds; accelerator contracts; investment-readiness checks; Startup Pro; Institutional plan; later: sponsored events |
| **Key resources** | Investor network; matching data (accept and decline history); verified user base; later, verified traction data |
| **Key activities** | Investor sign-up; matching; verification; accelerator sales |
| **Key partners** | Accelerators and hubs; angel networks; KYC/KYB providers; Paystack; AI model providers; bank and payment data providers (Phase 3); legal advisors |
| **Cost structure** | Team (matching and sales at first, engineering later); cloud and AI costs; KYC checks; events; legal |

### 3. Pricing

| Plan | For | Price | Includes |
| --- | --- | --- | --- |
| Accelerator | Accelerators and hubs | $1,500–5,000 per year per cohort programme (to test) | Cohort upload, priority introductions, cohort dashboard, outcome reports |
| Free | Startups | $0 | Profile, basic verification, matched introductions |
| Investment-readiness check | Startups | $49–99 one-off (to test; local NGN price to be set) | Document review, readiness score, gap report, "Investment Ready" badge if passed, one free re-check within 90 days |
| Startup Pro | Startups | $29–49/month (about ₦15,000–₦30,000) | Priority listing, more introductions a month, document view tracking |
| Free | Angel investors | $0 | Weekly matches, summaries, introduction pipeline |
| Institutional | VC funds | $299+/month | Team seats, analytics, data export, API access |
| Success fee | Startups | 1–3% of funds raised through the platform | Charged only when a round closes with an investor the platform introduced |

Accelerator and readiness-check prices are starting points to test in Phase 0.

### 4. Revenue estimate (12 months)

| Revenue line | Calculation | Yearly value |
| --- | --- | --- |
| Success fees | 20 rounds × $300K × 2% | $120,000 |
| Accelerator contracts | 10 × $3,000 | $30,000 |
| Startup Pro | 1,000 × 5% × $35 × 12 | $21,000 |
| Institutional plan | 5 funds × $300 × 12 | $18,000 |
| Investment-readiness checks | 100 checks × $75 | $7,500 |
| **Total** | | **about $196,500** |

Success fees are about 61% of this total and depend on rounds actually closing. Without them, the other lines bring in about $76,500. All figures are assumptions to test.

### 5. Unit economics (assumptions to validate)

| Item | Assumption |
| --- | --- |
| Average yearly value per accelerator | $3,000 |
| Accelerator renewal rate | 70% or more |
| Cost to win an accelerator | Direct sales by the founder; under $500 each |
| Reviewer cost per readiness check | Keep under 40% of the check price |
| Readiness check to closed round | Track how many badge holders go on to raise; this proves the badge's value |
| Startup Pro monthly churn | High (startups leave after raising); not relied on |
| AI cost per active user | Keep under 15% of revenue per user |

### 6. Competitors

| Competitor | What they do | How we differ |
| --- | --- | --- |
| AngelList | Global platform for startups, syndicates and fundraising | Focused on African early-stage deals, verified local users, local pricing |
| Gust | Global startup–investor directory and tools | Matching with reasons and hand-picked introductions, not a directory |
| VC4A | Platform for African startups, investors and support programmes | Focus on accepted introductions and verified traction data |
| Local angel networks | Members review pitches together | We work with them as partners and supply sources |
| WhatsApp groups and warm introductions | Informal, depends on who you know | Open to founders without a network; tracked and verified |

### 7. Competitive edge

- **Short term:** hand-picked, explained matches and a strict limit of 5 a week, so investors trust the emails. The "Investment Ready" badge helps investors spot prepared startups quickly.
- **Medium term:** accept and decline data that makes matching better over time.
- **Long term:** verified traction data from connected bank and payment accounts. Investors get facts they can't easily get anywhere else, and the data gets more useful as more startups join.

### 8. Go-to-market

1. **Investors first, free:** sign up 40 founding investors through angel networks in Phase 0.
2. **Accelerator pilots:** sign 2 to 3 Lagos accelerators for a discounted pilot cohort.
3. **Weekly match email:** the main product during Phase 0.
4. **Results as marketing:** publish (with consent) the number of meetings and rounds closed.
5. **Expansion:** Nigeria first, then Kenya, Egypt and South Africa.

### 9. Sources

- [What powered Africa's startup funding recovery in 2025, BusinessDay (Africa: The Big Deal data)](https://businessday.ng/technology/article/what-powered-africas-startup-funding-recovery-in-2025/)
- [Nigeria's startup funding falls 17% in 2025, BusinessDay (Africa: The Big Deal data)](https://businessday.ng/technology/article/nigerias-startup-funding-falls-17-in-2025-as-equity-pullback-currency-volatility-weigh/)
