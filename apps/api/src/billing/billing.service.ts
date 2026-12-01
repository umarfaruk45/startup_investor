import { BadRequestException, Inject, Injectable, Logger, NotFoundException, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { randomUUID, createHmac } from 'node:crypto';
import { addDays, formatInvoiceNumber, reconcile, verifyPaystackSignature } from '@sip/domain';
import { AppConfig, CONFIG } from '../config';
import { AuthUser } from '../common/auth';
import { RecordsService } from '../common/records.service';
import { DB, Db, schema, Tx } from '../db/db.module';
import { JobsService } from '../jobs/jobs.service';
import { DevPaymentProvider, PaymentProvider, PaystackProvider } from './payment-providers';

type Payment = typeof schema.payments.$inferSelect;
type SucceededHandler = (tx: Tx, payment: Payment) => Promise<void>;

export const DEV_WEBHOOK_SECRET = 'dev-webhook-secret';

/**
 * One billing module that keeps its own record of every payment (ADR-020):
 * signed webhooks, stored once by provider event id, processed in a job,
 * a daily comparison with the provider, and numbered invoices.
 */
@Injectable()
export class BillingService implements OnModuleInit {
  private readonly logger = new Logger('Billing');
  readonly provider: PaymentProvider;
  private readonly onSucceeded = new Map<string, SucceededHandler>();
  private readonly onRefunded = new Map<string, SucceededHandler>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly jobs: JobsService,
    private readonly records: RecordsService,
  ) {
    this.provider = config.PAYMENTS_MODE === 'paystack' ? new PaystackProvider(config.PAYSTACK_SECRET_KEY) : new DevPaymentProvider(config.WEB_URL);
  }

  onModuleInit() {
    this.jobs.register('process-webhook', (d) => this.processWebhook(d.provider, d.eventId));
  }

  /** Other modules say what happens when a payment for their purpose succeeds. Runs inside the payment transaction. */
  registerPurpose(purpose: string, handlers: { succeeded: SucceededHandler; refunded?: SucceededHandler }) {
    this.onSucceeded.set(purpose, handlers.succeeded);
    if (handlers.refunded) this.onRefunded.set(purpose, handlers.refunded);
  }

  private get webhookSecret() {
    return this.config.PAYMENTS_MODE === 'paystack' ? this.config.PAYSTACK_SECRET_KEY : DEV_WEBHOOK_SECRET;
  }

  async startPayment(user: AuthUser, input: { startupId: string; purpose: string; amountMinor: number; currency: 'NGN'; metadata: Record<string, unknown> }) {
    const reference = `sip_${randomUUID().replace(/-/g, '')}`;
    const [p] = await this.db
      .insert(schema.payments)
      .values({
        provider: this.provider.name,
        providerReference: reference,
        purpose: input.purpose,
        startupId: input.startupId,
        userId: user.id,
        currency: input.currency,
        amountMinor: input.amountMinor,
        metadata: input.metadata,
      })
      .returning();
    const { authorizationUrl } = await this.provider.initialize({
      email: user.email,
      amountMinor: input.amountMinor,
      currency: input.currency,
      reference,
      metadata: { purpose: input.purpose, paymentId: p!.id },
      callbackUrl: `${this.config.WEB_URL}/payments/return`,
    });
    return { paymentId: p!.id, reference, authorizationUrl };
  }

  /** Webhook entry point: check the signature, store the event once, process it in a job. */
  async receiveWebhook(rawBody: Buffer, signature: string | undefined) {
    if (!verifyPaystackSignature(rawBody, signature, this.webhookSecret)) throw new UnauthorizedException('bad signature');
    const payload = JSON.parse(rawBody.toString('utf8')) as { event: string; data: { id?: number | string; reference?: string } };
    const eventId = `${payload.event}:${payload.data?.id ?? payload.data?.reference}`;
    const inserted = await this.db
      .insert(schema.webhookEvents)
      .values({ provider: 'paystack', providerEventId: eventId, payload })
      .onConflictDoNothing()
      .returning();
    if (inserted.length) await this.jobs.enqueue('process-webhook', { provider: 'paystack', eventId }, { jobId: `wh-${eventId.replace(/[:]/g, '_')}` });
    return { received: true, duplicate: inserted.length === 0 };
  }

  /** Dev only: what Paystack would send after a successful charge, signed the same way. */
  signedDevChargeSuccess(reference: string, amountMinor: number, currency = 'NGN') {
    const body = Buffer.from(JSON.stringify({ event: 'charge.success', data: { id: Date.now(), reference, amount: amountMinor, currency, status: 'success' } }));
    return { body, signature: createHmac('sha512', DEV_WEBHOOK_SECRET).update(body).digest('hex') };
  }

  async processWebhook(provider: string, eventId: string) {
    const [ev] = await this.db
      .select()
      .from(schema.webhookEvents)
      .where(and(eq(schema.webhookEvents.provider, provider), eq(schema.webhookEvents.providerEventId, eventId)));
    if (!ev || ev.processedAt) return;
    const { event, data } = ev.payload as { event: string; data: { reference: string; amount: number; currency: string; transaction?: { reference: string } } };
    try {
      await this.db.transaction(async (tx) => {
        if (event === 'charge.success') await this.applyChargeSuccess(tx, data.reference, data.amount, data.currency);
        else if (event === 'refund.processed') await this.applyRefund(tx, data.transaction?.reference ?? data.reference);
        // other events are stored but need no action
        await tx
          .update(schema.webhookEvents)
          .set({ processedAt: new Date(), error: null })
          .where(and(eq(schema.webhookEvents.provider, provider), eq(schema.webhookEvents.providerEventId, eventId)));
      });
    } catch (err) {
      await this.db
        .update(schema.webhookEvents)
        .set({ error: err instanceof Error ? err.message : String(err) })
        .where(and(eq(schema.webhookEvents.provider, provider), eq(schema.webhookEvents.providerEventId, eventId)));
      throw err;
    }
  }

  private async applyChargeSuccess(tx: Tx, reference: string, amount: number, currency: string) {
    const [p] = await tx.select().from(schema.payments).where(eq(schema.payments.providerReference, reference)).for('update');
    if (!p) throw new Error(`no payment for reference ${reference}`);
    if (p.status === 'succeeded' || p.status === 'refunded') return; // already applied: a repeat has no effect
    if (p.amountMinor !== amount || p.currency !== currency) throw new Error(`amount mismatch for ${reference}`);
    await tx.update(schema.payments).set({ status: 'succeeded', updatedAt: new Date() }).where(eq(schema.payments.id, p.id));
    const handler = this.onSucceeded.get(p.purpose);
    if (handler) await handler(tx, { ...p, status: 'succeeded' });
  }

  private async applyRefund(tx: Tx, reference: string) {
    const [p] = await tx.select().from(schema.payments).where(eq(schema.payments.providerReference, reference)).for('update');
    if (!p || p.status === 'refunded') return;
    await tx.update(schema.payments).set({ status: 'refunded', updatedAt: new Date() }).where(eq(schema.payments.id, p.id));
    await this.onRefunded.get(p.purpose)?.(tx, p);
  }

  async refund(paymentId: string) {
    const [p] = await this.db.select().from(schema.payments).where(eq(schema.payments.id, paymentId));
    if (!p) throw new NotFoundException('payment not found');
    if (p.status !== 'succeeded') return;
    await this.provider.refund(p.providerReference);
    // Status changes to refunded when the provider's refund.processed notification arrives.
  }

  /** Daily check against the provider (ADR-020). Differences go to finance. */
  async reconcileDaily(now = new Date()) {
    const from = addDays(now, -2);
    const ledger = await this.db
      .select()
      .from(schema.payments)
      .where(and(eq(schema.payments.provider, this.provider.name), gte(schema.payments.createdAt, from)));
    const remote = await this.provider.listTransactions(from, now);
    const issues = reconcile(
      ledger.map((l) => ({
        providerReference: l.providerReference,
        amountMinor: l.amountMinor,
        currency: l.currency,
        status: l.status === 'succeeded' || l.status === 'refunded' ? 'succeeded' : l.status === 'failed' ? 'failed' : 'pending',
      })),
      remote,
    );
    // Recent pending payments may simply be unfinished checkouts; only flag them after a day.
    const stale = issues.filter((i) => i.kind !== 'missing_at_provider' || ledger.find((l) => l.providerReference === i.reference)!.createdAt < addDays(now, -1));
    if (stale.length) {
      await this.db.insert(schema.reconciliationIssues).values(stale.map((i) => ({ kind: i.kind, reference: i.reference, details: i })));
      this.logger.warn(`reconciliation found ${stale.length} issue(s)`);
    }
    return stale;
  }

  // ------------------------------------------------------------------ invoices

  private async nextInvoiceNumber(tx: Tx, year: number) {
    const [row] = await tx
      .insert(schema.invoiceSequences)
      .values({ year, last: 1 })
      .onConflictDoUpdate({ target: schema.invoiceSequences.year, set: { last: sql`${schema.invoiceSequences.last} + 1` } })
      .returning();
    return formatInvoiceNumber(year, row!.last);
  }

  /** Issues an invoice once per idempotency key; a repeat returns the existing invoice. */
  async issueInvoice(
    tx: Tx,
    actor: AuthUser,
    input: Omit<typeof schema.invoices.$inferInsert, 'id' | 'number' | 'status' | 'issuedAt'>,
  ) {
    const [existing] = await tx.select().from(schema.invoices).where(eq(schema.invoices.idempotencyKey, input.idempotencyKey));
    if (existing) return { invoice: existing, created: false };
    const number = await this.nextInvoiceNumber(tx, new Date().getUTCFullYear());
    const [invoice] = await tx.insert(schema.invoices).values({ ...input, number }).returning();
    await this.records.audit({ actorUserId: actor.id, action: 'invoice.issue', entityType: 'invoice', entityId: invoice!.id, after: invoice }, tx);
    await this.records.event({ type: 'invoice_issued', actorUserId: actor.id, data: { invoiceId: invoice!.id, dealId: input.dealId ?? null, amountMinor: input.amountMinor, currency: input.currency } }, tx);
    return { invoice: invoice!, created: true };
  }

  async createAcceleratorInvoice(actor: AuthUser, body: { organisationId: string; cohortId: string; amountMinor: number; currency: 'NGN' | 'USD'; description: string }) {
    const [org] = await this.db.select().from(schema.organisations).where(eq(schema.organisations.id, body.organisationId));
    if (!org) throw new NotFoundException('organisation not found');
    const [cohort] = await this.db.select().from(schema.cohorts).where(eq(schema.cohorts.id, body.cohortId));
    if (!cohort || cohort.organisationId !== org.id) throw new BadRequestException('cohort does not belong to this organisation');
    return this.db.transaction(async (tx) =>
      this.issueInvoice(tx, actor, {
        kind: 'accelerator_contract',
        organisationId: org.id,
        cohortId: cohort.id,
        billToName: org.name,
        currency: body.currency,
        amountMinor: body.amountMinor,
        lines: [{ description: body.description, amountMinor: body.amountMinor }],
        idempotencyKey: `accelerator:${cohort.id}:${cohort.programmeYear}`,
      }),
    );
  }

  listInvoices(filter: { organisationIds?: string[] } = {}) {
    const q = this.db.select().from(schema.invoices);
    return filter.organisationIds ? q.where(inArray(schema.invoices.organisationId, filter.organisationIds)) : q;
  }

  openReconciliationIssues() {
    return this.db.select().from(schema.reconciliationIssues).where(sql`${schema.reconciliationIssues.resolvedAt} is null`);
  }
}
