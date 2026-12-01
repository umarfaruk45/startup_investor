import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod/v4';
import { STAGES } from '@sip/domain';
import { AiGateway, AiUnavailableError } from '../ai/ai.gateway';
import { AuthUser } from '../common/auth';
import { RecordsService } from '../common/records.service';
import { DB, Db, schema } from '../db/db.module';
import { JobsService } from '../jobs/jobs.service';
import { AccessService } from './access.service';

const country = z.string().regex(/^[A-Za-z]{2}$/).transform((c) => c.toUpperCase());
const sectors = z.array(z.string().trim().min(2).max(40)).min(1).max(5);

export const StartupInput = z.object({
  name: z.string().trim().min(2).max(120),
  country,
  sectors,
  stage: z.enum(STAGES),
  raiseAmountUsd: z.number().int().min(1_000).max(100_000_000),
  description: z.string().max(2000).default(''),
  tractionSummary: z.string().max(2000).default(''),
  website: z.url().nullish(),
});

export const InvestorInput = z
  .object({
    displayName: z.string().trim().min(2).max(120),
    firm: z.string().max(120).nullish(),
    sectors,
    regions: z.array(z.string().regex(/^[A-Z_]{2,20}$/)).min(1).max(20),
    stages: z.array(z.enum(STAGES)).min(1),
    ticketMinUsd: z.number().int().min(100),
    ticketMaxUsd: z.number().int().max(50_000_000),
    thesis: z.string().max(2000).default(''),
    portfolio: z.string().max(2000).default(''),
  })
  .refine((v) => v.ticketMinUsd <= v.ticketMaxUsd, { message: 'ticketMinUsd must be <= ticketMaxUsd', path: ['ticketMinUsd'] });

/** Roles a person can pick for themselves at onboarding. Others are granted by an admin. */
export const SELF_SERVE_ROLES = ['startup_owner', 'investor'] as const;

const normalise = (xs: string[]) => [...new Set(xs.map((s) => s.trim().toLowerCase().replace(/[\s-]+/g, '_')))];

@Injectable()
export class ProfilesService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly jobs: JobsService,
    private readonly ai: AiGateway,
    private readonly records: RecordsService,
  ) {}

  onModuleInit() {
    this.jobs.register('embed-startup', (d) => this.embedStartup(d.startupId));
    this.jobs.register('embed-investor', (d) => this.embedInvestor(d.investorId));
  }

  async onboard(user: AuthUser, role: (typeof SELF_SERVE_ROLES)[number]) {
    if (user.roles.length > 0) throw new ConflictException('this account already has a role');
    await this.db.update(schema.users).set({ roles: [role] }).where(eq(schema.users.id, user.id));
    await this.records.audit({ actorUserId: user.id, action: 'user.onboard', entityType: 'user', entityId: user.id, after: { role } });
    return { roles: [role] };
  }

  async createStartup(user: AuthUser, body: unknown) {
    const input = StartupInput.parse(body);
    const existing = await this.access.startupIdsForUser(user);
    if (existing.length > 0) throw new ConflictException('you already have a startup profile');
    const [s] = await this.db
      .insert(schema.startups)
      .values({ ...input, sectors: normalise(input.sectors), website: input.website ?? null, ownerUserId: user.id })
      .returning();
    await this.jobs.enqueue('embed-startup', { startupId: s!.id });
    return s!;
  }

  async updateStartup(user: AuthUser, id: string, body: unknown) {
    await this.access.assertStartupEditor(user, id);
    const input = StartupInput.partial().parse(body);
    const [s] = await this.db
      .update(schema.startups)
      .set({
        ...input,
        ...(input.sectors ? { sectors: normalise(input.sectors) } : {}),
        embeddingStale: true, // ADR-004: an edit marks the embedding out of date
        updatedAt: new Date(),
      })
      .where(eq(schema.startups.id, id))
      .returning();
    await this.jobs.enqueue('embed-startup', { startupId: id });
    return s!;
  }

  async getStartup(user: AuthUser, id: string) {
    await this.access.assertStartupViewer(user, id);
    const { embedding: _e, ...rest } = await this.access.startup(id);
    return rest;
  }

  async myStartup(user: AuthUser) {
    const [id] = await this.access.startupIdsForUser(user);
    if (!id) throw new NotFoundException('no startup profile yet');
    return this.getStartup(user, id);
  }

  async upsertInvestor(user: AuthUser, body: unknown) {
    const input = InvestorInput.parse(body);
    const values = { ...input, firm: input.firm ?? null, sectors: normalise(input.sectors), userId: user.id, embeddingStale: true };
    const [inv] = await this.db
      .insert(schema.investors)
      .values(values)
      .onConflictDoUpdate({ target: schema.investors.userId, set: values })
      .returning();
    await this.jobs.enqueue('embed-investor', { investorId: inv!.id });
    const { embedding: _e, ...rest } = inv!;
    return rest;
  }

  async myInvestor(user: AuthUser) {
    const inv = await this.access.investorForUser(user);
    if (!inv) throw new NotFoundException('no investor profile yet');
    const { embedding: _e, ...rest } = inv;
    return rest;
  }

  /** AI-03: suggested fields from a deck. Nothing is saved; the founder reviews and submits. */
  async prefillFromDeck(deckText: string) {
    if (!deckText.trim()) throw new BadRequestException('deck text is empty');
    try {
      return await this.ai.parseDeck(deckText);
    } catch (e) {
      if (e instanceof AiUnavailableError) return { fields: null, flags: [], unavailable: true };
      throw e;
    }
  }

  async embedStartup(startupId: string) {
    const [s] = await this.db.select().from(schema.startups).where(eq(schema.startups.id, startupId));
    if (!s) return;
    const text = [s.description, s.sectors.join(', '), s.tractionSummary].join('\n');
    const vector = await this.ai.embed(text);
    await this.db
      .update(schema.startups)
      .set({ embedding: vector, embeddingModel: this.ai.embeddingModel, embeddingVersion: this.ai.embeddingVersion, embeddingStale: false })
      .where(eq(schema.startups.id, startupId));
  }

  async embedInvestor(investorId: string) {
    const [i] = await this.db.select().from(schema.investors).where(eq(schema.investors.id, investorId));
    if (!i) return;
    const text = [i.thesis, i.sectors.join(', '), i.portfolio].join('\n');
    const vector = await this.ai.embed(text);
    await this.db
      .update(schema.investors)
      .set({ embedding: vector, embeddingModel: this.ai.embeddingModel, embeddingVersion: this.ai.embeddingVersion, embeddingStale: false })
      .where(eq(schema.investors.id, investorId));
  }

  /** After an embedding model change: re-embed everything not on the current version (ADR-004). */
  async reembedOutdated() {
    const v = this.ai.embeddingVersion;
    const s = await this.db
      .select({ id: schema.startups.id })
      .from(schema.startups)
      .where(sql`${schema.startups.embeddingVersion} is distinct from ${v} or ${schema.startups.embeddingStale}`);
    const i = await this.db
      .select({ id: schema.investors.id })
      .from(schema.investors)
      .where(sql`${schema.investors.embeddingVersion} is distinct from ${v} or ${schema.investors.embeddingStale}`);
    for (const r of s) await this.jobs.enqueue('embed-startup', { startupId: r.id });
    for (const r of i) await this.jobs.enqueue('embed-investor', { investorId: r.id });
    return { startups: s.length, investors: i.length };
  }
}
