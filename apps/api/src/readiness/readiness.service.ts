import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm';
import {
  badgeReminderDate,
  badgeValidUntil,
  canRequestFreeRecheck,
  CHECKLIST_V1,
  documentDeletionDate,
  isRefundable,
  missingDocuments,
  pickReviewer,
  readinessMachine,
  ReadinessStatus,
  resultDueDate,
  ScanStatus,
  scoreChecklist,
} from '@sip/domain';
import { AiGateway, AiUnavailableError } from '../ai/ai.gateway';
import { AppConfig, CONFIG } from '../config';
import { AuthUser } from '../common/auth';
import { RecordsService } from '../common/records.service';
import { DB, Db, schema, Tx } from '../db/db.module';
import { BillingService } from '../billing/billing.service';
import { DocumentsService } from '../documents/documents.service';
import { VerificationService } from '../identity/verification.service';
import { JobsService } from '../jobs/jobs.service';
import { EmailService, escapeHtml } from '../notifications/email.service';
import { AccessService } from '../profiles/access.service';

type Check = typeof schema.readinessChecks.$inferSelect;
const OPEN: ReadinessStatus[] = ['paid', 'documents_uploaded', 'ai_prechecked', 'reviewer_assigned', 'in_review', 'recheck_requested'];

/** Investment-readiness check workflow (ADR-016, F-16, AI-10). */
@Injectable()
export class ReadinessService implements OnModuleInit {
  private readonly logger = new Logger('Readiness');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly access: AccessService,
    private readonly billing: BillingService,
    private readonly documents: DocumentsService,
    private readonly verification: VerificationService,
    private readonly records: RecordsService,
    private readonly jobs: JobsService,
    private readonly ai: AiGateway,
    private readonly email: EmailService,
  ) {}

  onModuleInit() {
    this.billing.registerPurpose('readiness_check', {
      succeeded: (tx, p) => this.createFromPayment(tx, p),
      refunded: async (tx, p) => {
        await tx.update(schema.readinessChecks).set({ refundedAt: new Date() }).where(eq(schema.readinessChecks.paymentId, p.id));
      },
    });
    this.documents.onScanned(async (doc) => {
      if (doc.readinessCheckId) await this.completeDocumentsIfReady(doc.readinessCheckId, 'paid');
    });
    this.jobs.register('readiness-precheck', (d) => this.precheck(d.checkId));
  }

  // ------------------------------------------------------------------ purchase

  async purchase(user: AuthUser, startupId: string, aiConsent: boolean) {
    await this.access.assertStartupOwner(user, startupId);
    const [open] = await this.db
      .select({ id: schema.readinessChecks.id })
      .from(schema.readinessChecks)
      .where(and(eq(schema.readinessChecks.startupId, startupId), inArray(schema.readinessChecks.status, OPEN)));
    if (open) throw new ConflictException('a readiness check is already in progress');
    // ADR-008: buying a check triggers verification if it has not happened yet.
    if (user.verificationStatus === 'unverified' || user.verificationStatus === 'failed') {
      await this.verification.start(user).catch(() => undefined);
    }
    return this.billing.startPayment(user, {
      startupId,
      purpose: 'readiness_check',
      amountMinor: this.config.READINESS_PRICE_NGN_KOBO,
      currency: 'NGN',
      metadata: { aiConsent, aiConsentAt: aiConsent ? new Date().toISOString() : null },
    });
  }

  private async createFromPayment(tx: Tx, p: typeof schema.payments.$inferSelect) {
    const meta = p.metadata as { aiConsent?: boolean; aiConsentAt?: string | null };
    const [check] = await tx
      .insert(schema.readinessChecks)
      .values({
        startupId: p.startupId,
        paymentId: p.id,
        status: 'paid',
        checklistVersion: CHECKLIST_V1.version,
        aiConsentAt: meta.aiConsent && meta.aiConsentAt ? new Date(meta.aiConsentAt) : null,
      })
      .onConflictDoNothing({ target: schema.readinessChecks.paymentId })
      .returning();
    if (!check) return;
    await this.records.event({ type: 'readiness_purchased', actorUserId: p.userId, startupId: p.startupId, data: { checkId: check.id, amountMinor: p.amountMinor, currency: p.currency } }, tx);
  }

  // ---------------------------------------------------------------- transitions

  private async move(tx: Tx, id: string, to: ReadinessStatus, set: Partial<typeof schema.readinessChecks.$inferInsert> = {}) {
    const [cur] = await tx.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.id, id)).for('update');
    if (!cur) throw new NotFoundException('readiness check not found');
    readinessMachine.assertTransition(cur.status as ReadinessStatus, to);
    const [row] = await tx.update(schema.readinessChecks).set({ ...set, status: to }).where(eq(schema.readinessChecks.id, id)).returning();
    return row!;
  }

  /** Once every required document is uploaded and scanned clean, the check moves on to the pre-check. */
  async completeDocumentsIfReady(checkId: string, from: 'paid' | 'recheck_requested') {
    const moved = await this.db.transaction(async (tx) => {
      const [check] = await tx.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.id, checkId)).for('update');
      if (!check || check.status !== from) return null;
      const docs = await tx
        .select({ type: schema.documents.type, scanStatus: schema.documents.scanStatus })
        .from(schema.documents)
        .where(and(eq(schema.documents.readinessCheckId, checkId), isNull(schema.documents.deletedAt)));
      const missing = missingDocuments(docs.map((d) => ({ type: d.type, scanStatus: d.scanStatus as ScanStatus })));
      if (missing.length) {
        if (from === 'recheck_requested') throw new BadRequestException({ code: 'documents_missing', missing });
        return null;
      }
      const now = new Date();
      return this.move(tx, checkId, 'documents_uploaded', { documentsCompleteAt: now, dueAt: resultDueDate(now) });
    });
    if (moved) await this.jobs.enqueue('readiness-precheck', { checkId });
    return moved;
  }

  /** AI-10 pre-check, then reviewer assignment. Without consent or with AI down, the reviewer works by hand. */
  async precheck(checkId: string) {
    const [check] = await this.db.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.id, checkId));
    if (!check || check.status !== 'documents_uploaded') return;
    const consent = check.aiConsentAt && !check.aiConsentWithdrawnAt;
    let update: Partial<Check> & { status?: never } = {};
    let next: 'ai_prechecked' | 'reviewer_assigned' = 'reviewer_assigned';
    if (!consent) {
      update = { precheckNote: 'Founder did not consent to the AI pre-check. Review by hand.' };
    } else {
      try {
        const docs = await this.db.select().from(schema.documents).where(and(eq(schema.documents.readinessCheckId, checkId), eq(schema.documents.scanStatus, 'clean')));
        const texts = await Promise.all(docs.map(async (d) => ({ type: d.type, text: await this.documents.textFor(d) })));
        const r = await this.ai.readinessPrecheck(texts);
        update = { aiFindings: r.findings, injectionFlags: r.flags };
        next = 'ai_prechecked';
      } catch (e) {
        if (!(e instanceof AiUnavailableError)) throw e;
        update = { precheckNote: `AI pre-check unavailable (${e.message}). Review by hand.` };
      }
    }
    await this.db.transaction(async (tx) => {
      if (next === 'ai_prechecked') await this.move(tx, checkId, 'ai_prechecked', update);
      else await tx.update(schema.readinessChecks).set(update).where(eq(schema.readinessChecks.id, checkId));
      await this.assignReviewer(tx, checkId);
    });
  }

  /** Round robin, skipping conflicts (D-44). If nobody is free, the daily job tries again. */
  private async assignReviewer(tx: Tx, checkId: string) {
    const [check] = await tx.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.id, checkId)).for('update');
    if (!check || !['documents_uploaded', 'ai_prechecked'].includes(check.status)) return null;
    const revs = await tx.select().from(schema.reviewers).where(eq(schema.reviewers.active, true));
    const conflicts = await tx.select().from(schema.reviewerConflicts).where(eq(schema.reviewerConflicts.startupId, check.startupId));
    const reviewerId = pickReviewer(
      revs.map((r) => ({
        id: r.userId,
        active: r.active,
        lastAssignedAt: r.lastAssignedAt,
        conflictStartupIds: new Set(conflicts.filter((c) => c.reviewerUserId === r.userId).map((c) => c.startupId)),
      })),
      check.startupId,
    );
    if (!reviewerId) {
      this.logger.warn(`no reviewer available for check ${checkId}`);
      return null;
    }
    await tx.update(schema.reviewers).set({ lastAssignedAt: new Date() }).where(eq(schema.reviewers.userId, reviewerId));
    return this.move(tx, checkId, 'reviewer_assigned', { reviewerUserId: reviewerId });
  }

  async startReview(user: AuthUser, id: string) {
    const check = await this.getForUser(user, id);
    if (check.reviewerUserId !== user.id) throw new ForbiddenException('only the assigned reviewer can start this review');
    return this.db.transaction((tx) => this.move(tx, id, 'in_review'));
  }

  /** Only a person sets the result (D-36): the assigned reviewer, or an admin. */
  async setResult(user: AuthUser, id: string, input: { scores: Record<string, number>; report: string; keepDocuments?: boolean }) {
    const check = await this.getForUser(user, id);
    if (check.reviewerUserId !== user.id && !user.roles.includes('admin')) throw new ForbiddenException('not assigned to this check');
    if (check.checklistVersion !== CHECKLIST_V1.version) throw new BadRequestException(`check uses checklist ${check.checklistVersion}`);
    const score = scoreChecklist(CHECKLIST_V1, input.scores);
    const now = new Date();
    const result = await this.db.transaction(async (tx) => {
      const row = await this.move(tx, id, score.passed ? 'passed' : 'not_passed', {
        sectionScores: input.scores,
        scorePercent: score.percentage,
        report: input.report,
        resultAt: now,
        keepDocuments: input.keepDocuments ?? check.keepDocuments,
      });
      if (score.passed) await tx.update(schema.startups).set({ badgePassedAt: now }).where(eq(schema.startups.id, check.startupId));
      if (!row.keepDocuments) {
        await tx.update(schema.documents).set({ deleteAfter: documentDeletionDate(now) }).where(eq(schema.documents.readinessCheckId, id));
      }
      await this.records.event({ type: 'readiness_result', actorUserId: user.id, startupId: check.startupId, data: { checkId: id, passed: score.passed, percentage: score.percentage } }, tx);
      await this.records.audit({ actorUserId: user.id, action: 'readiness.set_result', entityType: 'readiness_check', entityId: id, before: { status: check.status }, after: { status: row.status, scores: input.scores } }, tx);
      return row;
    });
    await this.notifyFounder(check.startupId, score.passed, score.percentage);
    return { ...result, score };
  }

  private async notifyFounder(startupId: string, passed: boolean, pct: number) {
    const [r] = await this.db
      .select({ email: schema.users.email, name: schema.startups.name })
      .from(schema.startups)
      .innerJoin(schema.users, eq(schema.users.id, schema.startups.ownerUserId))
      .where(eq(schema.startups.id, startupId));
    if (!r) return;
    const html = passed
      ? `<p>${escapeHtml(r.name)} passed the investment-readiness check (${pct}%). Your "Investment Ready" badge is valid for 6 months. It means you are prepared; it is not a promise of funding or a recommendation to invest.</p>`
      : `<p>${escapeHtml(r.name)} did not pass the readiness check this time (${pct}%). Your report lists the gaps. You can fix them and ask for one free re-check within 90 days.</p>`;
    await this.email.send(r.email, 'readiness_result', 'Your investment-readiness result', html);
  }

  async requestRecheck(user: AuthUser, id: string) {
    const check = await this.getForUser(user, id);
    await this.access.assertStartupOwner(user, check.startupId);
    if (!canRequestFreeRecheck({ status: check.status as ReadinessStatus, resultAt: check.resultAt, isRecheck: check.recheckUsed }, new Date())) {
      throw new BadRequestException('a free re-check is not available for this check');
    }
    return this.db.transaction(async (tx) => {
      await tx.update(schema.documents).set({ deleteAfter: null }).where(eq(schema.documents.readinessCheckId, id));
      return this.move(tx, id, 'recheck_requested', { recheckUsed: true, reviewerUserId: null, aiFindings: null, injectionFlags: null, precheckNote: null });
    });
  }

  /** After uploading fixed documents, the founder submits the re-check. */
  async submitRecheck(user: AuthUser, id: string) {
    const check = await this.getForUser(user, id);
    await this.access.assertStartupOwner(user, check.startupId);
    const moved = await this.completeDocumentsIfReady(id, 'recheck_requested');
    if (!moved) throw new ConflictException('this check is not waiting for a re-check');
    return moved;
  }

  async cancel(user: AuthUser, id: string) {
    const check = await this.getForUser(user, id);
    const isOwner = await this.access.isStartupOwner(user, check.startupId);
    if (!isOwner && !user.roles.includes('admin')) throw new ForbiddenException();
    if (!isRefundable(check.status as ReadinessStatus)) throw new BadRequestException('the review has started; this check can no longer be cancelled');
    const row = await this.db.transaction(async (tx) => {
      const r = await this.move(tx, id, 'cancelled');
      await this.records.audit({ actorUserId: user.id, action: 'readiness.cancel', entityType: 'readiness_check', entityId: id, before: { status: check.status } }, tx);
      return r;
    });
    await this.billing.refund(check.paymentId); // full refund before review starts
    return row;
  }

  async withdrawAiConsent(user: AuthUser, id: string) {
    const check = await this.getForUser(user, id);
    await this.access.assertStartupOwner(user, check.startupId);
    const [row] = await this.db
      .update(schema.readinessChecks)
      .set({ aiConsentWithdrawnAt: new Date() })
      .where(eq(schema.readinessChecks.id, id))
      .returning();
    await this.records.audit({ actorUserId: user.id, action: 'readiness.ai_consent_withdrawn', entityType: 'readiness_check', entityId: id });
    return row!;
  }

  // ------------------------------------------------------------------- reading

  async getForUser(user: AuthUser, id: string): Promise<Check> {
    const [check] = await this.db.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.id, id));
    if (!check) throw new NotFoundException('readiness check not found');
    if (user.roles.includes('admin')) return check;
    if (user.roles.includes('reviewer') && check.reviewerUserId === user.id) return check;
    if (await this.access.isStartupEditor(user, check.startupId)) return check;
    throw new NotFoundException('readiness check not found');
  }

  /** Founders never see AI findings or injection flags; those are notes for the reviewer. */
  present(user: AuthUser, c: Check) {
    const staff = user.roles.includes('admin') || (user.roles.includes('reviewer') && c.reviewerUserId === user.id);
    const { aiFindings, injectionFlags, precheckNote, reviewerUserId, ...pub } = c;
    return staff ? { ...c, checklist: CHECKLIST_V1 } : pub;
  }

  async list(user: AuthUser) {
    if (user.roles.includes('admin')) return this.db.select().from(schema.readinessChecks).orderBy(desc(schema.readinessChecks.createdAt));
    if (user.roles.includes('reviewer')) {
      return this.db.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.reviewerUserId, user.id)).orderBy(desc(schema.readinessChecks.createdAt));
    }
    const ids = await this.access.startupIdsForUser(user);
    if (!ids.length) return [];
    const rows = await this.db.select().from(schema.readinessChecks).where(inArray(schema.readinessChecks.startupId, ids)).orderBy(desc(schema.readinessChecks.createdAt));
    return rows.map((r) => this.present(user, r));
  }

  // --------------------------------------------------------------- maintenance

  /** Daily: expired badges, reminders, overdue reviews, unassigned checks. */
  async daily(now = new Date()) {
    const withBadge = await this.db
      .select({ id: schema.startups.id, passedAt: schema.startups.badgePassedAt, email: schema.users.email, name: schema.startups.name })
      .from(schema.startups)
      .innerJoin(schema.users, eq(schema.users.id, schema.startups.ownerUserId))
      .where(sql`${schema.startups.badgePassedAt} is not null`);
    let expired = 0;
    for (const s of withBadge) {
      const passedAt = s.passedAt!;
      if (badgeValidUntil(passedAt) <= now) {
        const [already] = await this.db
          .select({ id: schema.events.id })
          .from(schema.events)
          .where(and(eq(schema.events.type, 'badge_expired'), eq(schema.events.startupId, s.id), sql`${schema.events.data}->>'passedAt' = ${passedAt.toISOString()}`));
        if (!already) {
          await this.records.event({ type: 'badge_expired', startupId: s.id, data: { passedAt: passedAt.toISOString() } });
          expired++;
        }
      } else if (badgeReminderDate(passedAt).toISOString().slice(0, 10) === now.toISOString().slice(0, 10)) {
        await this.email.send(s.email, 'badge_reminder', 'Your Investment Ready badge expires in 30 days', `<p>The badge for ${escapeHtml(s.name)} expires on ${badgeValidUntil(passedAt).toISOString().slice(0, 10)}. You can book a new check to renew it.</p>`);
      }
    }
    const overdue = await this.db
      .select({ id: schema.readinessChecks.id })
      .from(schema.readinessChecks)
      .where(and(lt(schema.readinessChecks.dueAt, now), notInArray(schema.readinessChecks.status, ['passed', 'not_passed', 'cancelled', 'recheck_requested'])));
    if (overdue.length) this.logger.warn(`ALERT: ${overdue.length} readiness check(s) past the 10-working-day target`);
    const unassigned = await this.db
      .select({ id: schema.readinessChecks.id })
      .from(schema.readinessChecks)
      .where(inArray(schema.readinessChecks.status, ['documents_uploaded', 'ai_prechecked']));
    for (const u of unassigned) await this.db.transaction((tx) => this.assignReviewer(tx, u.id));
    return { expired, overdue: overdue.length };
  }
}
