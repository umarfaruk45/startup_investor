import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  bigint,
  bigserial,
  jsonb,
  real,
  date,
  vector,
  primaryKey,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';

/** Embedding size of the configured model. Changing it needs a migration and a re-embed. */
export const EMBEDDING_DIMENSIONS = 1024;

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true });
/** Money: integer minor units (kobo/cents) as bigint, read as JS number (ADR-015). */
const minor = (name: string) => bigint(name, { mode: 'number' });

// ------------------------------------------------------------------ identity

export const users = pgTable('users', {
  id: id(),
  authSubject: text('auth_subject').notNull().unique(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  roles: text('roles').array().notNull().default(sql`'{}'::text[]`),
  verificationStatus: text('verification_status').notNull().default('unverified'), // unverified | pending | verified | failed
  verificationAttempts: integer('verification_attempts').notNull().default(0),
  verificationRef: text('verification_ref'),
  verifiedAt: ts('verified_at'),
  createdAt: createdAt(),
});

// ------------------------------------------------------------------ profiles

export const startups = pgTable(
  'startups',
  {
    id: id(),
    ownerUserId: uuid('owner_user_id').notNull().references(() => users.id),
    name: text('name').notNull(),
    country: text('country').notNull(),
    sectors: text('sectors').array().notNull(),
    stage: text('stage').notNull(),
    raiseAmountUsd: integer('raise_amount_usd').notNull(),
    description: text('description').notNull().default(''),
    tractionSummary: text('traction_summary').notNull().default(''),
    website: text('website'),
    // Readiness badge (D-43): pass date; validity is computed, never stored as a flag.
    badgePassedAt: ts('badge_passed_at'),
    goodStanding: boolean('good_standing').notNull().default(true),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
    embeddingModel: text('embedding_model'),
    embeddingVersion: text('embedding_version'),
    embeddingStale: boolean('embedding_stale').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('stage_valid', sql`${t.stage} in ('pre_seed','seed','series_a','series_b_plus')`)],
);

export const startupMembers = pgTable(
  'startup_members',
  {
    startupId: uuid('startup_id').notNull().references(() => startups.id),
    userId: uuid('user_id').notNull().references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.startupId, t.userId] })],
);

/**
 * Fairness-audit data (D-35): collected only with consent, kept apart from
 * profiles. The matching module never reads this table.
 */
export const founderDemographics = pgTable('founder_demographics', {
  startupId: uuid('startup_id').primaryKey().references(() => startups.id),
  consentedAt: ts('consented_at').notNull(),
  data: jsonb('data').notNull(),
});

export const investors = pgTable('investors', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id),
  displayName: text('display_name').notNull(),
  firm: text('firm'),
  sectors: text('sectors').array().notNull(),
  regions: text('regions').array().notNull(),
  stages: text('stages').array().notNull(),
  ticketMinUsd: integer('ticket_min_usd').notNull(),
  ticketMaxUsd: integer('ticket_max_usd').notNull(),
  thesis: text('thesis').notNull().default(''),
  portfolio: text('portfolio').notNull().default(''),
  active: boolean('active').notNull().default(true),
  embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
  embeddingModel: text('embedding_model'),
  embeddingVersion: text('embedding_version'),
  embeddingStale: boolean('embedding_stale').notNull().default(true),
  createdAt: createdAt(),
});

// ------------------------------------------------------------- introductions

export const introductions = pgTable(
  'introductions',
  {
    id: id(),
    startupId: uuid('startup_id').notNull().references(() => startups.id),
    investorId: uuid('investor_id').notNull().references(() => investors.id),
    status: text('status').notNull().default('suggested'),
    score: real('score').notNull(),
    reasons: jsonb('reasons').notNull(),
    weekStart: date('week_start').notNull(),
    declineReason: text('decline_reason'),
    declineNote: text('decline_note'),
    sentAt: ts('sent_at'),
    respondedAt: ts('responded_at'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('introductions_pair_unique').on(t.startupId, t.investorId),
    index('introductions_investor_week').on(t.investorId, t.weekStart),
  ],
);

/** Single-use one-click links (ADR-022). */
export const introLinkTokens = pgTable('intro_link_tokens', {
  jti: uuid('jti').primaryKey(),
  introductionId: uuid('introduction_id').notNull().references(() => introductions.id),
  action: text('action').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
});

// ------------------------------------------------------- events and auditing

/** Append-only (ADR-014). A trigger in the migration blocks UPDATE and DELETE. */
export const events = pgTable(
  'events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    type: text('type').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    actorUserId: uuid('actor_user_id'),
    startupId: uuid('startup_id'),
    investorId: uuid('investor_id'),
    introductionId: uuid('introduction_id'),
    data: jsonb('data').notNull().default({}),
  },
  (t) => [index('events_type_time').on(t.type, t.occurredAt)],
);

/** Cannot be edited (ADR-011). A trigger in the migration blocks UPDATE and DELETE. */
export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  at: ts('at').notNull().defaultNow(),
  actorUserId: uuid('actor_user_id'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
});

// ---------------------------------------------------------------- documents

export const documents = pgTable('documents', {
  id: id(),
  startupId: uuid('startup_id').notNull().references(() => startups.id),
  readinessCheckId: uuid('readiness_check_id'),
  type: text('type').notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storageKey: text('storage_key').notNull(),
  scanStatus: text('scan_status').notNull().default('scanning'),
  allowDownload: boolean('allow_download').notNull().default(false),
  uploadedBy: uuid('uploaded_by').notNull().references(() => users.id),
  deleteAfter: ts('delete_after'),
  deletedAt: ts('deleted_at'),
  createdAt: createdAt(),
});

export const documentViews = pgTable('document_views', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  documentId: uuid('document_id').notNull().references(() => documents.id),
  viewerUserId: uuid('viewer_user_id').notNull().references(() => users.id),
  viewedAt: ts('viewed_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------- readiness

export const readinessChecks = pgTable(
  'readiness_checks',
  {
    id: id(),
    startupId: uuid('startup_id').notNull().references(() => startups.id),
    status: text('status').notNull().default('paid'),
    paymentId: uuid('payment_id').notNull().unique(),
    checklistVersion: text('checklist_version').notNull(),
    aiConsentAt: ts('ai_consent_at'),
    aiConsentWithdrawnAt: ts('ai_consent_withdrawn_at'),
    aiFindings: jsonb('ai_findings'),
    injectionFlags: jsonb('injection_flags'),
    precheckNote: text('precheck_note'),
    reviewerUserId: uuid('reviewer_user_id').references(() => users.id),
    documentsCompleteAt: ts('documents_complete_at'),
    dueAt: ts('due_at'),
    sectionScores: jsonb('section_scores'),
    scorePercent: integer('score_percent'),
    report: text('report'),
    resultAt: ts('result_at'),
    recheckUsed: boolean('recheck_used').notNull().default(false),
    keepDocuments: boolean('keep_documents').notNull().default(false),
    refundedAt: ts('refunded_at'),
    createdAt: createdAt(),
  },
  (t) => [index('readiness_status').on(t.status)],
);

export const reviewers = pgTable('reviewers', {
  userId: uuid('user_id').primaryKey().references(() => users.id),
  active: boolean('active').notNull().default(true),
  lastAssignedAt: ts('last_assigned_at'),
});

export const reviewerConflicts = pgTable(
  'reviewer_conflicts',
  {
    reviewerUserId: uuid('reviewer_user_id').notNull().references(() => users.id),
    startupId: uuid('startup_id').notNull().references(() => startups.id),
    reason: text('reason').notNull(),
  },
  (t) => [primaryKey({ columns: [t.reviewerUserId, t.startupId] })],
);

// ----------------------------------------------------------- deals and fees

export const deals = pgTable('deals', {
  id: id(),
  startupId: uuid('startup_id').notNull().references(() => startups.id),
  status: text('status').notNull().default('reported'),
  statusBeforeDispute: text('status_before_dispute'),
  currency: text('currency').notNull(),
  roundAmountMinor: minor('round_amount_minor').notNull(),
  closedAt: ts('closed_at').notNull(),
  /** Captured when the deal is created so later price changes never touch old deals. */
  feeRateBps: integer('fee_rate_bps').notNull(),
  reportedByUserId: uuid('reported_by_user_id').notNull().references(() => users.id),
  reportedBy: text('reported_by').notNull(), // founder | investor
  founderConfirmedAt: ts('founder_confirmed_at'),
  disputeNote: text('dispute_note'),
  createdAt: createdAt(),
});

export const dealParticipations = pgTable(
  'deal_participations',
  {
    id: id(),
    dealId: uuid('deal_id').notNull().references(() => deals.id),
    investorId: uuid('investor_id').references(() => investors.id),
    investorName: text('investor_name').notNull(),
    amountMinor: minor('amount_minor').notNull(),
    introductionId: uuid('introduction_id').references(() => introductions.id),
    introSentAt: ts('intro_sent_at'),
    investorConfirmedAt: ts('investor_confirmed_at'),
  },
  (t) => [uniqueIndex('participation_unique').on(t.dealId, t.investorName)],
);

export const invoiceSequences = pgTable('invoice_sequences', {
  year: integer('year').primaryKey(),
  last: integer('last').notNull(),
});

export const invoices = pgTable('invoices', {
  id: id(),
  number: text('number').notNull().unique(),
  kind: text('kind').notNull(), // success_fee | accelerator_contract
  /** One invoice per deal, enforced here (ADR-015). */
  dealId: uuid('deal_id').unique().references(() => deals.id),
  organisationId: uuid('organisation_id'),
  cohortId: uuid('cohort_id'),
  billToName: text('bill_to_name').notNull(),
  currency: text('currency').notNull(),
  amountMinor: minor('amount_minor').notNull(),
  lines: jsonb('lines').notNull(),
  status: text('status').notNull().default('issued'), // issued | paid | cancelled
  issuedAt: ts('issued_at').notNull().defaultNow(),
  paidAt: ts('paid_at'),
  bankReference: text('bank_reference'),
  /** Same request twice never creates two invoices. */
  idempotencyKey: text('idempotency_key').notNull().unique(),
});

// ----------------------------------------------------------------- payments

export const payments = pgTable('payments', {
  id: id(),
  provider: text('provider').notNull(), // paystack | bank_transfer | dev
  providerReference: text('provider_reference').notNull().unique(),
  purpose: text('purpose').notNull(), // readiness_check | startup_pro
  startupId: uuid('startup_id').notNull().references(() => startups.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  currency: text('currency').notNull(),
  amountMinor: minor('amount_minor').notNull(),
  status: text('status').notNull().default('pending'), // pending | succeeded | failed | refunded
  metadata: jsonb('metadata').notNull().default({}),
  createdAt: createdAt(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** Every provider notification is stored once; repeats are ignored (ADR-020). */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    receivedAt: ts('received_at').notNull().defaultNow(),
    processedAt: ts('processed_at'),
    error: text('error'),
    payload: jsonb('payload').notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerEventId] })],
);

export const reconciliationIssues = pgTable('reconciliation_issues', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  runAt: ts('run_at').notNull().defaultNow(),
  kind: text('kind').notNull(),
  reference: text('reference').notNull(),
  details: jsonb('details').notNull(),
  resolvedAt: ts('resolved_at'),
});

// ------------------------------------------------------------ organisations

export const organisations = pgTable('organisations', {
  id: id(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const organisationMembers = pgTable(
  'organisation_members',
  {
    organisationId: uuid('organisation_id').notNull().references(() => organisations.id),
    userId: uuid('user_id').notNull().references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.userId] })],
);

export const cohorts = pgTable('cohorts', {
  id: id(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id),
  name: text('name').notNull(),
  programmeYear: integer('programme_year').notNull(),
  createdAt: createdAt(),
});

export const cohortMemberships = pgTable(
  'cohort_memberships',
  {
    cohortId: uuid('cohort_id').notNull().references(() => cohorts.id),
    startupId: uuid('startup_id').notNull().references(() => startups.id),
  },
  (t) => [primaryKey({ columns: [t.cohortId, t.startupId] })],
);

/** Founder consent per organisation (ADR-017, D-41). Withdrawal keeps the row for history. */
export const acceleratorConsents = pgTable(
  'accelerator_consents',
  {
    startupId: uuid('startup_id').notNull().references(() => startups.id),
    organisationId: uuid('organisation_id').notNull().references(() => organisations.id),
    grantedAt: ts('granted_at').notNull(),
    withdrawnAt: ts('withdrawn_at'),
  },
  (t) => [primaryKey({ columns: [t.startupId, t.organisationId] })],
);

// ------------------------------------------------------------- notifications

export const emailOutbox = pgTable('email_outbox', {
  id: id(),
  toEmail: text('to_email').notNull(),
  template: text('template').notNull(),
  subject: text('subject').notNull(),
  html: text('html').notNull(),
  status: text('status').notNull().default('queued'), // queued | sent | failed
  providerMessageId: text('provider_message_id'),
  error: text('error'),
  createdAt: createdAt(),
  sentAt: ts('sent_at'),
});
