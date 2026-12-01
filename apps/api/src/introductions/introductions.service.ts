import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import {
  addDays,
  createIntroLinkToken,
  DECLINE_REASONS,
  INTRO_LINK_TTL_DAYS,
  INTRO_STATUS_EVENT,
  introMachine,
  IntroStatus,
  MatchResult,
  verifyIntroLinkToken,
} from '@sip/domain';
import { AppConfig, CONFIG } from '../config';
import { AuthUser } from '../common/auth';
import { RecordsService } from '../common/records.service';
import { DB, Db, schema, Tx } from '../db/db.module';
import { EmailService, escapeHtml } from '../notifications/email.service';
import { AccessService } from '../profiles/access.service';

export type DeclineReason = (typeof DECLINE_REASONS)[number];
const PROGRESS_STATUSES: IntroStatus[] = ['meeting_booked', 'meeting_held', 'due_diligence', 'term_sheet', 'closed', 'passed', 'accepted'];

@Injectable()
export class IntroductionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly records: RecordsService,
    private readonly email: EmailService,
    private readonly access: AccessService,
  ) {}

  /** Creates the week's introductions for one investor, marks them sent, and emails the investor once. */
  async createAndSend(investorId: string, picks: MatchResult[], weekStart: Date) {
    const now = new Date();
    const created: { intro: typeof schema.introductions.$inferSelect; accept: string; decline: string }[] = [];
    await this.db.transaction(async (tx) => {
      for (const m of picks) {
        const [intro] = await tx
          .insert(schema.introductions)
          .values({
            startupId: m.startupId,
            investorId,
            status: 'suggested',
            score: m.score,
            reasons: m.reasons,
            weekStart: weekStart.toISOString().slice(0, 10),
          })
          .onConflictDoNothing() // a pair is introduced at most once
          .returning();
        if (!intro) continue;
        await this.records.event({ type: 'intro_suggested', startupId: m.startupId, investorId, introductionId: intro.id, data: { score: m.score } }, tx);
        const sent = await this.transition(tx, intro.id, 'sent', null);
        const links = await this.issueLinks(tx, intro.id, investorId, now);
        created.push({ intro: sent, ...links });
      }
    });
    if (created.length) await this.sendWeeklyEmail(investorId, created);
    return created.map((c) => c.intro);
  }

  private async issueLinks(tx: Tx, introductionId: string, investorId: string, now: Date) {
    const out = {} as { accept: string; decline: string };
    for (const action of ['accept', 'decline'] as const) {
      const { token, payload } = createIntroLinkToken({ introductionId, investorId, action, now }, this.config.LINK_SIGNING_SECRET);
      await tx.insert(schema.introLinkTokens).values({ jti: payload.jti, introductionId, action, expiresAt: new Date(payload.exp * 1000) });
      out[action] = token;
    }
    return out;
  }

  private async sendWeeklyEmail(investorId: string, items: { intro: typeof schema.introductions.$inferSelect; accept: string; decline: string }[]) {
    const [inv] = await this.db
      .select({ email: schema.users.email, name: schema.investors.displayName })
      .from(schema.investors)
      .innerJoin(schema.users, eq(schema.users.id, schema.investors.userId))
      .where(eq(schema.investors.id, investorId));
    const startups = await this.db
      .select()
      .from(schema.startups)
      .where(inArray(schema.startups.id, items.map((i) => i.intro.startupId)));
    const byId = new Map(startups.map((s) => [s.id, s]));
    // Links open a page in the web app; the page POSTs. Email scanners that prefetch GET links can't accept by accident.
    const link = (t: string) => `${this.config.WEB_URL}/i/${encodeURIComponent(t)}`;
    const cards = items
      .map(({ intro, accept, decline }) => {
        const s = byId.get(intro.startupId)!;
        const reasons = (intro.reasons as { text: string }[]).map((r) => `<li>${escapeHtml(r.text)}</li>`).join('');
        return `<div style="border:1px solid #ddd;border-radius:8px;padding:16px;margin:12px 0">
<h3 style="margin:0">${escapeHtml(s.name)}</h3>
<p style="margin:4px 0;color:#555">${escapeHtml(s.stage.replace('_', '-'))} · ${escapeHtml(s.country)} · raising $${s.raiseAmountUsd.toLocaleString('en-US')}</p>
<p>${escapeHtml(s.description.slice(0, 300))}</p>
<p style="margin:8px 0 4px"><strong>Why this match</strong></p><ul>${reasons}</ul>
<a href="${link(accept)}">Accept introduction</a> &nbsp;·&nbsp; <a href="${link(decline)}">Decline</a>
</div>`;
      })
      .join('');
    const html = `<p>Hello ${escapeHtml(inv!.name)},</p><p>Here are this week's ${items.length} matches.</p>${cards}
<p style="color:#777;font-size:12px">Links expire in ${INTRO_LINK_TTL_DAYS} days. We never give investment advice; an "Investment Ready" badge means the startup is prepared, not that it will be funded.</p>`;
    await this.email.send(inv!.email, 'weekly_matches', `Your ${items.length} matches this week`, html);
  }

  /** Moves an introduction with a row lock, the state machine, an event, and updated timestamps. */
  async transition(tx: Tx, introId: string, to: IntroStatus, actorUserId: string | null, extra: Partial<typeof schema.introductions.$inferInsert> = {}) {
    const [cur] = await tx.select().from(schema.introductions).where(eq(schema.introductions.id, introId)).for('update');
    if (!cur) throw new NotFoundException('introduction not found');
    introMachine.assertTransition(cur.status as IntroStatus, to);
    const now = new Date();
    const [row] = await tx
      .update(schema.introductions)
      .set({
        ...extra,
        status: to,
        updatedAt: now,
        ...(to === 'sent' ? { sentAt: now } : {}),
        ...(to === 'accepted' || to === 'declined' ? { respondedAt: cur.respondedAt ?? now } : {}),
      })
      .where(eq(schema.introductions.id, introId))
      .returning();
    const type = INTRO_STATUS_EVENT[to];
    if (type) {
      await this.records.event(
        { type, actorUserId, startupId: cur.startupId, investorId: cur.investorId, introductionId: introId, data: extra.declineReason ? { reason: extra.declineReason } : {} },
        tx,
      );
    }
    return row!;
  }

  /** Peek at a one-click link without using it (the web page shows what it will do). */
  async describeLink(token: string) {
    const v = verifyIntroLinkToken(token, this.config.LINK_SIGNING_SECRET);
    if (!v.ok) return { valid: false as const, reason: v.reason };
    const [t] = await this.db.select().from(schema.introLinkTokens).where(eq(schema.introLinkTokens.jti, v.payload.jti));
    const [row] = await this.db
      .select({ status: schema.introductions.status, startupName: schema.startups.name })
      .from(schema.introductions)
      .innerJoin(schema.startups, eq(schema.startups.id, schema.introductions.startupId))
      .where(eq(schema.introductions.id, v.payload.introductionId));
    if (!t || !row) return { valid: false as const, reason: 'malformed' };
    if (t.usedAt || row.status !== 'sent') return { valid: false as const, reason: 'already_answered', status: row.status };
    return { valid: true as const, action: v.payload.action, startupName: row.startupName };
  }

  /** One-click accept or decline: signed, single-use, 14-day expiry (ADR-022). */
  async respondByToken(token: string, body: { reason?: DeclineReason; note?: string }) {
    const v = verifyIntroLinkToken(token, this.config.LINK_SIGNING_SECRET);
    if (!v.ok) throw new ForbiddenException({ code: `link_${v.reason}`, message: 'This link is invalid or has expired' });
    const { payload } = v;
    const intro = await this.db.transaction(async (tx) => {
      const used = await tx
        .update(schema.introLinkTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(schema.introLinkTokens.jti, payload.jti), isNull(schema.introLinkTokens.usedAt)))
        .returning();
      if (used.length === 0) throw new ConflictException({ code: 'link_used', message: 'This link has already been used' });
      const [inv] = await tx.select({ userId: schema.investors.userId }).from(schema.investors).where(eq(schema.investors.id, payload.investorId));
      return this.applyResponse(tx, payload.introductionId, payload.investorId, inv?.userId ?? null, payload.action, body);
    });
    if (intro.status === 'accepted') await this.sendDoubleOptInEmail(intro.id);
    return { id: intro.id, status: intro.status };
  }

  async respond(user: AuthUser, introId: string, action: 'accept' | 'decline', body: { reason?: DeclineReason; note?: string }) {
    const inv = await this.access.investorForUser(user);
    if (!inv) throw new ForbiddenException('not an investor');
    const intro = await this.db.transaction((tx) => this.applyResponse(tx, introId, inv.id, user.id, action, body));
    if (intro.status === 'accepted') await this.sendDoubleOptInEmail(intro.id);
    return intro;
  }

  private async applyResponse(tx: Tx, introId: string, investorId: string, actor: string | null, action: 'accept' | 'decline', body: { reason?: DeclineReason; note?: string }) {
    const [cur] = await tx.select().from(schema.introductions).where(eq(schema.introductions.id, introId));
    if (!cur || cur.investorId !== investorId) throw new NotFoundException('introduction not found');
    if (action === 'decline') {
      if (body.reason && !(DECLINE_REASONS as readonly string[]).includes(body.reason)) throw new BadRequestException('unknown decline reason');
      return this.transition(tx, introId, 'declined', actor, { declineReason: body.reason ?? null, declineNote: body.note?.slice(0, 500) ?? null });
    }
    return this.transition(tx, introId, 'accepted', actor);
  }

  /** Once the investor accepts, both sides get each other's contact details. */
  private async sendDoubleOptInEmail(introId: string) {
    const [r] = await this.db
      .select({
        startupName: schema.startups.name,
        founderEmail: schema.users.email,
        founderName: schema.users.name,
        investorName: schema.investors.displayName,
        investorUserId: schema.investors.userId,
      })
      .from(schema.introductions)
      .innerJoin(schema.startups, eq(schema.startups.id, schema.introductions.startupId))
      .innerJoin(schema.users, eq(schema.users.id, schema.startups.ownerUserId))
      .innerJoin(schema.investors, eq(schema.investors.id, schema.introductions.investorId))
      .where(eq(schema.introductions.id, introId));
    if (!r) return;
    const [invUser] = await this.db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, r.investorUserId));
    const html = `<p>${escapeHtml(r.investorName)} (${escapeHtml(invUser!.email)}) would like to meet ${escapeHtml(r.startupName)} (${escapeHtml(r.founderName)}, ${escapeHtml(r.founderEmail)}).</p>
<p>Please reply to each other to book a time. Let us know in the app once the meeting is booked.</p>`;
    await this.email.send(r.founderEmail, 'intro_accepted', `${r.investorName} accepted your introduction`, html);
    await this.email.send(invUser!.email, 'intro_accepted', `Introduction: ${r.startupName}`, html);
  }

  /** Investor or founder reports progress (meeting booked, held, ...). */
  async updateProgress(user: AuthUser, introId: string, to: IntroStatus) {
    if (!PROGRESS_STATUSES.includes(to)) throw new BadRequestException('use accept/decline for responses');
    const [cur] = await this.db.select().from(schema.introductions).where(eq(schema.introductions.id, introId));
    if (!cur) throw new NotFoundException('introduction not found');
    const inv = await this.access.investorForUser(user);
    const allowed = (inv && inv.id === cur.investorId) || (await this.access.isStartupEditor(user, cur.startupId)) || user.roles.includes('admin');
    if (!allowed) throw new NotFoundException('introduction not found');
    return this.db.transaction((tx) => this.transition(tx, introId, to, user.id));
  }

  async listForUser(user: AuthUser) {
    const inv = await this.access.investorForUser(user);
    const startupIds = await this.access.startupIdsForUser(user);
    const base = this.db
      .select({
        id: schema.introductions.id,
        status: schema.introductions.status,
        score: schema.introductions.score,
        reasons: schema.introductions.reasons,
        sentAt: schema.introductions.sentAt,
        respondedAt: schema.introductions.respondedAt,
        startupId: schema.introductions.startupId,
        startupName: schema.startups.name,
        investorId: schema.introductions.investorId,
        investorName: schema.investors.displayName,
      })
      .from(schema.introductions)
      .innerJoin(schema.startups, eq(schema.startups.id, schema.introductions.startupId))
      .innerJoin(schema.investors, eq(schema.investors.id, schema.introductions.investorId));
    if (inv) return base.where(eq(schema.introductions.investorId, inv.id)).orderBy(desc(schema.introductions.createdAt));
    if (startupIds.length) {
      // Founders see the introduction once the investor has answered; pending suggestions stay private to the investor.
      return base
        .where(and(inArray(schema.introductions.startupId, startupIds), inArray(schema.introductions.status, ['accepted', 'meeting_booked', 'meeting_held', 'due_diligence', 'term_sheet', 'closed', 'passed'])))
        .orderBy(desc(schema.introductions.createdAt));
    }
    return [];
  }

  /** Daily: introductions nobody answered before the links expired. */
  async expireUnanswered(now = new Date()) {
    const cutoff = addDays(now, -INTRO_LINK_TTL_DAYS);
    const stale = await this.db
      .select({ id: schema.introductions.id })
      .from(schema.introductions)
      .where(and(eq(schema.introductions.status, 'sent'), lt(schema.introductions.sentAt, cutoff)));
    for (const s of stale) await this.db.transaction((tx) => this.transition(tx, s.id, 'expired', null));
    return stale.length;
  }
}
