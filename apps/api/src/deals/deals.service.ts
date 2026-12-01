import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { z } from 'zod/v4';
import { addDays, assertFeeRate, calculateSuccessFee, Currency, CURRENCIES, dealMachine, DealStatus, money } from '@sip/domain';
import { AppConfig, CONFIG } from '../config';
import { AuthUser } from '../common/auth';
import { RecordsService } from '../common/records.service';
import { DB, Db, schema, Tx } from '../db/db.module';
import { BillingService } from '../billing/billing.service';
import { EmailService, escapeHtml } from '../notifications/email.service';
import { AccessService } from '../profiles/access.service';

const minorAmount = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export const FounderReportInput = z.object({
  startupId: z.uuid(),
  currency: z.enum(CURRENCIES as unknown as [Currency, ...Currency[]]),
  roundAmountMinor: minorAmount,
  closedAt: z.coerce.date(),
  participations: z
    .array(z.object({ investorId: z.uuid().nullish(), investorName: z.string().trim().min(1).max(120), amountMinor: minorAmount }))
    .min(1)
    .max(50),
});

export const InvestorReportInput = z.object({
  startupId: z.uuid(),
  currency: z.enum(CURRENCIES as unknown as [Currency, ...Currency[]]),
  amountMinor: minorAmount,
  closedAt: z.coerce.date(),
});

/** Invoices unpaid this long put the startup out of good standing (PRD §12). Assumption to confirm. */
export const GOOD_STANDING_GRACE_DAYS = 60;

/** Success-fee deal tracking (ADR-015, F-17, D-42). */
@Injectable()
export class DealsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly access: AccessService,
    private readonly records: RecordsService,
    private readonly billing: BillingService,
    private readonly email: EmailService,
  ) {}

  private async move(tx: Tx, dealId: string, to: DealStatus, actor: string, set: Partial<typeof schema.deals.$inferInsert> = {}) {
    const [cur] = await tx.select().from(schema.deals).where(eq(schema.deals.id, dealId)).for('update');
    if (!cur) throw new NotFoundException('deal not found');
    dealMachine.assertTransition(cur.status as DealStatus, to);
    const [row] = await tx
      .update(schema.deals)
      .set({ ...set, status: to, ...(to === 'disputed' ? { statusBeforeDispute: cur.status } : {}) })
      .where(eq(schema.deals.id, dealId))
      .returning();
    await this.records.audit({ actorUserId: actor, action: `deal.${to}`, entityType: 'deal', entityId: dealId, before: { status: cur.status }, after: { status: to, ...set } }, tx);
    return row!;
  }

  /** Links an investor to the platform introduction (if any), so the 18-month rule can be applied. */
  private async introFor(tx: Tx, startupId: string, investorId: string | null | undefined) {
    if (!investorId) return null;
    const [intro] = await tx
      .select({ id: schema.introductions.id, sentAt: schema.introductions.sentAt })
      .from(schema.introductions)
      .where(and(eq(schema.introductions.startupId, startupId), eq(schema.introductions.investorId, investorId), isNotNull(schema.introductions.sentAt)));
    return intro ?? null;
  }

  async reportByFounder(user: AuthUser, body: unknown) {
    const input = FounderReportInput.parse(body);
    await this.access.assertStartupOwner(user, input.startupId);
    const sum = input.participations.reduce((a, p) => a + p.amountMinor, 0);
    if (sum > input.roundAmountMinor) throw new BadRequestException('participations add up to more than the round');
    const rate = this.config.SUCCESS_FEE_BPS;
    assertFeeRate(rate);
    const deal = await this.db.transaction(async (tx) => {
      const [d] = await tx
        .insert(schema.deals)
        .values({
          startupId: input.startupId,
          currency: input.currency,
          roundAmountMinor: input.roundAmountMinor,
          closedAt: input.closedAt,
          feeRateBps: rate, // stored on the deal: later price changes never change it
          reportedByUserId: user.id,
          reportedBy: 'founder',
          founderConfirmedAt: new Date(),
        })
        .returning();
      for (const p of input.participations) {
        const intro = await this.introFor(tx, input.startupId, p.investorId);
        await tx.insert(schema.dealParticipations).values({
          dealId: d!.id,
          investorId: p.investorId ?? null,
          investorName: p.investorName,
          amountMinor: p.amountMinor,
          introductionId: intro?.id ?? null,
          introSentAt: intro?.sentAt ?? null,
        });
      }
      await this.records.event({ type: 'deal_reported', actorUserId: user.id, startupId: input.startupId, data: { dealId: d!.id, by: 'founder' } }, tx);
      await this.records.audit({ actorUserId: user.id, action: 'deal.report', entityType: 'deal', entityId: d!.id, after: input }, tx);
      return d!;
    });
    await this.askInvestorsToConfirm(deal.id);
    return this.get(user, deal.id);
  }

  /** An investor reports a deal the founder hasn't: it starts as `reported` and the founder is asked to confirm. */
  async reportByInvestor(user: AuthUser, body: unknown) {
    const input = InvestorReportInput.parse(body);
    const inv = await this.access.investorForUser(user);
    if (!inv) throw new ForbiddenException('not an investor');
    const deal = await this.db.transaction(async (tx) => {
      const intro = await this.introFor(tx, input.startupId, inv.id);
      if (!intro) throw new BadRequestException('you were not introduced to this startup through the platform');
      const [d] = await tx
        .insert(schema.deals)
        .values({
          startupId: input.startupId,
          currency: input.currency,
          roundAmountMinor: input.amountMinor,
          closedAt: input.closedAt,
          feeRateBps: this.config.SUCCESS_FEE_BPS,
          reportedByUserId: user.id,
          reportedBy: 'investor',
        })
        .returning();
      await tx.insert(schema.dealParticipations).values({
        dealId: d!.id,
        investorId: inv.id,
        investorName: inv.displayName,
        amountMinor: input.amountMinor,
        introductionId: intro.id,
        introSentAt: intro.sentAt,
        investorConfirmedAt: new Date(),
      });
      await this.records.event({ type: 'deal_reported', actorUserId: user.id, startupId: input.startupId, investorId: inv.id, data: { dealId: d!.id, by: 'investor' } }, tx);
      return d!;
    });
    const [founder] = await this.db
      .select({ email: schema.users.email })
      .from(schema.startups)
      .innerJoin(schema.users, eq(schema.users.id, schema.startups.ownerUserId))
      .where(eq(schema.startups.id, input.startupId));
    if (founder) await this.email.send(founder.email, 'deal_confirm_request', 'Please confirm your closed round', `<p>${escapeHtml(inv.displayName)} reported investing in your round. Please confirm the round details in the app.</p>`);
    return deal;
  }

  /** Founder confirms an investor-reported deal, adding the full round amount and any other investors. */
  async founderConfirm(user: AuthUser, dealId: string, body: unknown) {
    const deal = await this.getRow(dealId);
    await this.access.assertStartupOwner(user, deal.startupId);
    if (deal.founderConfirmedAt) return deal;
    const input = z
      .object({
        roundAmountMinor: minorAmount,
        otherParticipations: z.array(z.object({ investorId: z.uuid().nullish(), investorName: z.string().min(1).max(120), amountMinor: minorAmount })).max(50).default([]),
      })
      .parse(body);
    await this.db.transaction(async (tx) => {
      await tx.update(schema.deals).set({ founderConfirmedAt: new Date(), roundAmountMinor: input.roundAmountMinor }).where(eq(schema.deals.id, dealId));
      for (const p of input.otherParticipations) {
        const intro = await this.introFor(tx, deal.startupId, p.investorId);
        await tx
          .insert(schema.dealParticipations)
          .values({ dealId, investorId: p.investorId ?? null, investorName: p.investorName, amountMinor: p.amountMinor, introductionId: intro?.id ?? null, introSentAt: intro?.sentAt ?? null })
          .onConflictDoNothing();
      }
      await this.records.audit({ actorUserId: user.id, action: 'deal.founder_confirm', entityType: 'deal', entityId: dealId, after: input }, tx);
    });
    await this.maybeConfirmed(dealId, user.id);
    await this.askInvestorsToConfirm(dealId);
    return this.get(user, dealId);
  }

  /** Each introduced investor confirms their part. A different amount opens a dispute instead. */
  async investorConfirm(user: AuthUser, dealId: string, body: unknown) {
    const { amountMinor } = z.object({ amountMinor: minorAmount }).parse(body);
    const inv = await this.access.investorForUser(user);
    if (!inv) throw new ForbiddenException('not an investor');
    const [part] = await this.db
      .select()
      .from(schema.dealParticipations)
      .where(and(eq(schema.dealParticipations.dealId, dealId), eq(schema.dealParticipations.investorId, inv.id)));
    if (!part) throw new NotFoundException('you are not listed on this deal');
    if (part.amountMinor !== amountMinor) {
      await this.db.transaction((tx) => this.move(tx, dealId, 'disputed', user.id, { disputeNote: `Investor confirmed ${amountMinor} instead of ${part.amountMinor}` }));
      return this.get(user, dealId);
    }
    await this.db.update(schema.dealParticipations).set({ investorConfirmedAt: new Date() }).where(eq(schema.dealParticipations.id, part.id));
    await this.maybeConfirmed(dealId, user.id);
    return this.get(user, dealId);
  }

  /** Moves to investor_confirmed once the founder and every introduced investor have confirmed. */
  private async maybeConfirmed(dealId: string, actor: string) {
    await this.db.transaction(async (tx) => {
      const [deal] = await tx.select().from(schema.deals).where(eq(schema.deals.id, dealId)).for('update');
      if (!deal || deal.status !== 'reported' || !deal.founderConfirmedAt) return;
      const parts = await tx.select().from(schema.dealParticipations).where(eq(schema.dealParticipations.dealId, dealId));
      const introduced = parts.filter((p) => p.introSentAt);
      if (introduced.length === 0 || introduced.some((p) => !p.investorConfirmedAt)) return;
      await this.move(tx, dealId, 'investor_confirmed', actor);
      await this.records.event({ type: 'deal_confirmed', actorUserId: actor, startupId: deal.startupId, data: { dealId } }, tx);
    });
  }

  private async askInvestorsToConfirm(dealId: string) {
    const rows = await this.db
      .select({ email: schema.users.email, confirmed: schema.dealParticipations.investorConfirmedAt, startup: schema.startups.name })
      .from(schema.dealParticipations)
      .innerJoin(schema.deals, eq(schema.deals.id, schema.dealParticipations.dealId))
      .innerJoin(schema.startups, eq(schema.startups.id, schema.deals.startupId))
      .innerJoin(schema.investors, eq(schema.investors.id, schema.dealParticipations.investorId))
      .innerJoin(schema.users, eq(schema.users.id, schema.investors.userId))
      .where(and(eq(schema.dealParticipations.dealId, dealId), isNotNull(schema.dealParticipations.introSentAt)));
    for (const r of rows.filter((r) => !r.confirmed)) {
      await this.email.send(r.email, 'deal_confirm_request', `Please confirm your investment in ${r.startup}`, `<p>${escapeHtml(r.startup)} reported that you invested in their round. Please confirm the amount in the app.</p>`);
    }
  }

  async dispute(user: AuthUser, dealId: string, note: string) {
    const deal = await this.getRow(dealId);
    const isParty = (await this.access.isStartupOwner(user, deal.startupId)) || (await this.isListedInvestor(user, dealId)) || user.roles.includes('admin');
    if (!isParty) throw new NotFoundException('deal not found');
    return this.db.transaction((tx) => this.move(tx, dealId, 'disputed', user.id, { disputeNote: note.slice(0, 1000) }));
  }

  /** Admin resolves a dispute back to the right state, or cancels the deal. */
  async resolve(user: AuthUser, dealId: string, to: DealStatus, note: string) {
    return this.db.transaction((tx) => this.move(tx, dealId, to, user.id, { disputeNote: note.slice(0, 1000) }));
  }

  /** Finance issues the success-fee invoice. One per deal; repeating the call returns the same invoice. */
  async invoice(user: AuthUser, dealId: string) {
    return this.db.transaction(async (tx) => {
      const [deal] = await tx.select().from(schema.deals).where(eq(schema.deals.id, dealId)).for('update');
      if (!deal) throw new NotFoundException('deal not found');
      const [existing] = await tx.select().from(schema.invoices).where(eq(schema.invoices.dealId, dealId));
      if (existing) return { invoice: existing, created: false };
      if (deal.status !== 'investor_confirmed') throw new BadRequestException(`deal is ${deal.status}; it must be investor_confirmed`);
      const parts = await tx.select().from(schema.dealParticipations).where(eq(schema.dealParticipations.dealId, dealId));
      const currency = deal.currency as Currency;
      const fee = calculateSuccessFee(
        parts.map((p) => ({
          investorId: p.investorName,
          amount: money(p.amountMinor, currency),
          introSentAt: p.introSentAt,
          investorConfirmed: !!p.investorConfirmedAt,
        })),
        deal.closedAt,
        deal.feeRateBps,
        currency,
      );
      if (fee.totalFee.amountMinor === 0) throw new BadRequestException('no introduced, confirmed investment within 18 months: nothing to invoice');
      const [startup] = await tx.select({ name: schema.startups.name }).from(schema.startups).where(eq(schema.startups.id, deal.startupId));
      const result = await this.billing.issueInvoice(tx, user, {
        kind: 'success_fee',
        dealId,
        billToName: startup!.name,
        currency,
        amountMinor: fee.totalFee.amountMinor,
        lines: fee.lines.map((l) => ({
          description: `Success fee ${(fee.rateBps / 100).toFixed(2)}% on investment by ${l.investorId}`,
          baseMinor: l.base.amountMinor,
          amountMinor: l.fee.amountMinor,
        })),
        idempotencyKey: `deal:${dealId}`,
      });
      await this.move(tx, dealId, 'invoiced', user.id);
      return result;
    });
  }

  /** Only finance marks an invoice paid, after matching the bank transfer (ADR-020). */
  async markInvoicePaid(user: AuthUser, invoiceId: string, bankReference: string) {
    return this.db.transaction(async (tx) => {
      const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, invoiceId)).for('update');
      if (!inv) throw new NotFoundException('invoice not found');
      if (inv.status === 'paid') return inv;
      if (inv.status !== 'issued') throw new BadRequestException(`invoice is ${inv.status}`);
      const [row] = await tx
        .update(schema.invoices)
        .set({ status: 'paid', paidAt: new Date(), bankReference })
        .where(eq(schema.invoices.id, invoiceId))
        .returning();
      if (inv.dealId) {
        await this.move(tx, inv.dealId, 'paid', user.id);
        const [deal] = await tx.select({ startupId: schema.deals.startupId }).from(schema.deals).where(eq(schema.deals.id, inv.dealId));
        await tx.update(schema.startups).set({ goodStanding: true }).where(eq(schema.startups.id, deal!.startupId));
      }
      await this.records.audit({ actorUserId: user.id, action: 'invoice.mark_paid', entityType: 'invoice', entityId: invoiceId, before: { status: inv.status }, after: { status: 'paid', bankReference } }, tx);
      await this.records.event({ type: 'invoice_paid', actorUserId: user.id, data: { invoiceId, dealId: inv.dealId, amountMinor: inv.amountMinor, currency: inv.currency } }, tx);
      return row!;
    });
  }

  async cancelInvoice(user: AuthUser, invoiceId: string, reason: string) {
    return this.db.transaction(async (tx) => {
      const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, invoiceId)).for('update');
      if (!inv) throw new NotFoundException('invoice not found');
      if (inv.status !== 'issued') throw new BadRequestException(`invoice is ${inv.status}`);
      const [row] = await tx.update(schema.invoices).set({ status: 'cancelled' }).where(eq(schema.invoices.id, invoiceId)).returning();
      if (inv.dealId) await this.move(tx, inv.dealId, 'cancelled', user.id, { disputeNote: reason });
      await this.records.audit({ actorUserId: user.id, action: 'invoice.cancel', entityType: 'invoice', entityId: invoiceId, before: { status: inv.status }, after: { status: 'cancelled', reason } }, tx);
      return row!;
    });
  }

  private async isListedInvestor(user: AuthUser, dealId: string) {
    const inv = await this.access.investorForUser(user);
    if (!inv) return false;
    const [p] = await this.db
      .select({ id: schema.dealParticipations.id })
      .from(schema.dealParticipations)
      .where(and(eq(schema.dealParticipations.dealId, dealId), eq(schema.dealParticipations.investorId, inv.id)));
    return !!p;
  }

  private async getRow(id: string) {
    const [d] = await this.db.select().from(schema.deals).where(eq(schema.deals.id, id));
    if (!d) throw new NotFoundException('deal not found');
    return d;
  }

  async get(user: AuthUser, id: string) {
    const deal = await this.getRow(id);
    const allowed =
      (await this.access.isStartupEditor(user, deal.startupId)) ||
      (await this.isListedInvestor(user, id)) ||
      user.roles.some((r) => r === 'admin' || r === 'finance');
    if (!allowed) throw new NotFoundException('deal not found');
    const participations = await this.db.select().from(schema.dealParticipations).where(eq(schema.dealParticipations.dealId, id));
    const [invoice] = await this.db.select().from(schema.invoices).where(eq(schema.invoices.dealId, id));
    return { ...deal, participations, invoice: invoice ?? null };
  }

  async list(user: AuthUser) {
    if (user.roles.some((r) => r === 'admin' || r === 'finance')) return this.db.select().from(schema.deals).orderBy(desc(schema.deals.createdAt));
    const ids = await this.access.startupIdsForUser(user);
    const inv = await this.access.investorForUser(user);
    const fromInvestor = inv
      ? (await this.db.select({ id: schema.dealParticipations.dealId }).from(schema.dealParticipations).where(eq(schema.dealParticipations.investorId, inv.id))).map((r) => r.id)
      : [];
    const byStartup = ids.length ? await this.db.select().from(schema.deals).where(inArray(schema.deals.startupId, ids)) : [];
    const byInvestor = fromInvestor.length ? await this.db.select().from(schema.deals).where(inArray(schema.deals.id, fromInvestor)) : [];
    const all = new Map([...byStartup, ...byInvestor].map((d) => [d.id, d]));
    return [...all.values()];
  }

  /** Daily: startups with long-unpaid success-fee invoices lose good standing (badge ranking and matching pause). */
  async updateGoodStanding(now = new Date()) {
    const overdue = await this.db
      .select({ startupId: schema.deals.startupId })
      .from(schema.invoices)
      .innerJoin(schema.deals, eq(schema.deals.id, schema.invoices.dealId))
      .where(and(eq(schema.invoices.status, 'issued'), lt(schema.invoices.issuedAt, addDays(now, -GOOD_STANDING_GRACE_DAYS))));
    const ids = [...new Set(overdue.map((o) => o.startupId))];
    if (ids.length) await this.db.update(schema.startups).set({ goodStanding: false }).where(inArray(schema.startups.id, ids));
    return ids.length;
  }

  /** Monthly (ADR-015): ask investors to update accepted introductions, to find unreported deals. */
  async monthlyInvestorCheck() {
    const rows = await this.db
      .select({ email: schema.users.email, startup: schema.startups.name, status: schema.introductions.status })
      .from(schema.introductions)
      .innerJoin(schema.investors, eq(schema.investors.id, schema.introductions.investorId))
      .innerJoin(schema.users, eq(schema.users.id, schema.investors.userId))
      .innerJoin(schema.startups, eq(schema.startups.id, schema.introductions.startupId))
      .where(inArray(schema.introductions.status, ['accepted', 'meeting_booked', 'meeting_held', 'due_diligence', 'term_sheet']));
    const byEmail = new Map<string, string[]>();
    for (const r of rows) byEmail.set(r.email, [...(byEmail.get(r.email) ?? []), `${escapeHtml(r.startup)} (${r.status.replace('_', ' ')})`]);
    for (const [email, items] of byEmail) {
      await this.email.send(email, 'monthly_update', 'Any updates on your introductions?', `<p>Please update the status of these introductions:</p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`);
    }
    return byEmail.size;
  }
}
