import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import {
  explainNoMatch,
  isBadgeValid,
  MatchingInvestor,
  MatchingStartup,
  rankStartupsForInvestor,
  selectWeeklyMatches,
  Stage,
  startOfIsoWeek,
  toMatchingStartup,
} from '@sip/domain';
import { AiGateway } from '../ai/ai.gateway';
import { AuthUser } from '../common/auth';
import { DB, Db, schema } from '../db/db.module';
import { IntroductionsService } from '../introductions/introductions.service';
import { JobsService } from '../jobs/jobs.service';
import { AccessService } from '../profiles/access.service';

/**
 * Runs matching (ADR-005). It reads only the allowed matching fields: the
 * select lists below never include founder names, photos or the separate
 * founder_demographics table (D-35).
 */
@Injectable()
export class MatchingService implements OnModuleInit {
  private readonly logger = new Logger('Matching');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ai: AiGateway,
    private readonly intros: IntroductionsService,
    private readonly jobs: JobsService,
    private readonly access: AccessService,
  ) {}

  onModuleInit() {
    this.jobs.register('weekly-matching', async () => {
      await this.runWeekly(new Date());
    });
  }

  private async eligibleStartups(now: Date): Promise<MatchingStartup[]> {
    const rows = await this.db
      .select({
        id: schema.startups.id,
        sectors: schema.startups.sectors,
        country: schema.startups.country,
        stage: schema.startups.stage,
        raiseAmountUsd: schema.startups.raiseAmountUsd,
        badgePassedAt: schema.startups.badgePassedAt,
        embedding: schema.startups.embedding,
        embeddingVersion: schema.startups.embeddingVersion,
      })
      .from(schema.startups)
      .innerJoin(schema.users, eq(schema.users.id, schema.startups.ownerUserId))
      // Verified before the first introduction (D-39); badge and visibility depend on good standing.
      .where(and(eq(schema.users.verificationStatus, 'verified'), eq(schema.startups.goodStanding, true)));
    return rows.map((r) =>
      toMatchingStartup({ ...r, stage: r.stage as Stage, hasValidBadge: isBadgeValid(r.badgePassedAt, now) }),
    );
  }

  private async activeInvestors(): Promise<(MatchingInvestor & { userId: string })[]> {
    const rows = await this.db
      .select({
        id: schema.investors.id,
        userId: schema.investors.userId,
        sectors: schema.investors.sectors,
        regions: schema.investors.regions,
        stages: schema.investors.stages,
        ticketMinUsd: schema.investors.ticketMinUsd,
        ticketMaxUsd: schema.investors.ticketMaxUsd,
        embedding: schema.investors.embedding,
        embeddingVersion: schema.investors.embeddingVersion,
      })
      .from(schema.investors)
      .innerJoin(schema.users, eq(schema.users.id, schema.investors.userId))
      .where(and(eq(schema.investors.active, true), eq(schema.users.verificationStatus, 'verified')));
    return rows.map((r) => ({ ...r, stages: r.stages as Stage[] }));
  }

  /**
   * Weekly run: up to 5 new matches per investor, sent as one email.
   * Safe to run twice in a week: it counts what was already sent.
   */
  async runWeekly(now: Date) {
    const weekStart = startOfIsoWeek(now);
    const startups = await this.eligibleStartups(now);
    const investors = await this.activeInvestors();
    let sent = 0;
    for (const inv of investors) {
      const previous = await this.db
        .select({ startupId: schema.introductions.startupId, weekStart: schema.introductions.weekStart })
        .from(schema.introductions)
        .where(eq(schema.introductions.investorId, inv.id));
      const weekKey = weekStart.toISOString().slice(0, 10);
      const ranked = rankStartupsForInvestor(inv, startups, this.ai.embeddingVersion);
      const picks = selectWeeklyMatches(ranked, {
        alreadySentThisWeek: previous.filter((p) => p.weekStart === weekKey).length,
        previouslyIntroducedStartupIds: new Set(previous.map((p) => p.startupId)),
      });
      if (picks.length === 0) continue;
      const created = await this.intros.createAndSend(inv.id, picks, weekStart);
      sent += created.length;
    }
    this.logger.log(`weekly matching: ${sent} introductions to ${investors.length} investors`);
    return { weekStart, investors: investors.length, introductionsSent: sent };
  }

  /** "Not matched yet" (F-15) for a startup the user can see. */
  async matchStatus(user: AuthUser, startupId: string) {
    await this.access.assertStartupViewer(user, startupId);
    const now = new Date();
    const [s] = (await this.eligibleStartups(now)).filter((x) => x.id === startupId);
    const [counts] = await this.db
      .select({
        total: sql<number>`count(*)::int`,
        recent: sql<number>`count(*) filter (where ${schema.introductions.createdAt} >= now() - interval '28 days')::int`,
      })
      .from(schema.introductions)
      .where(eq(schema.introductions.startupId, startupId));
    if (!s) {
      const [owner] = await this.db
        .select({ v: schema.users.verificationStatus, g: schema.startups.goodStanding })
        .from(schema.startups)
        .innerJoin(schema.users, eq(schema.users.id, schema.startups.ownerUserId))
        .where(eq(schema.startups.id, startupId));
      return {
        status: 'not_eligible' as const,
        reason: owner?.v !== 'verified' ? 'verification_required' : 'account_not_in_good_standing',
        introductions: counts,
      };
    }
    const report = explainNoMatch(s, await this.activeInvestors());
    return {
      status: report.matchedInvestorCount > 0 ? ('matchable' as const) : ('not_matched_yet' as const),
      introductions: counts,
      ...report,
    };
  }
}
