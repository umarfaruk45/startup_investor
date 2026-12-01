import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { cohortView } from '@sip/domain';
import { AuthUser } from '../common/auth';
import { RecordsService } from '../common/records.service';
import { DB, Db, schema } from '../db/db.module';
import { AccessService } from '../profiles/access.service';

/** Accelerators, cohorts and founder consent (ADR-017, D-41). */
@Injectable()
export class OrganisationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly records: RecordsService,
  ) {}

  async create(admin: AuthUser, name: string) {
    const [org] = await this.db.insert(schema.organisations).values({ name }).returning();
    await this.records.audit({ actorUserId: admin.id, action: 'org.create', entityType: 'organisation', entityId: org!.id, after: org });
    return org!;
  }

  /** Admin adds a person to an accelerator and grants the matching role. */
  async addMember(admin: AuthUser, orgId: string, email: string, role: 'accelerator_admin' | 'accelerator_member') {
    const [u] = await this.db.select().from(schema.users).where(eq(schema.users.email, email.toLowerCase()));
    if (!u) throw new NotFoundException('no user with that email has signed in yet');
    await this.db.transaction(async (tx) => {
      await tx.insert(schema.organisationMembers).values({ organisationId: orgId, userId: u.id }).onConflictDoNothing();
      if (!u.roles.includes(role)) await tx.update(schema.users).set({ roles: [...u.roles, role] }).where(eq(schema.users.id, u.id));
      await this.records.audit({ actorUserId: admin.id, action: 'org.add_member', entityType: 'organisation', entityId: orgId, after: { userId: u.id, role } }, tx);
    });
    return { userId: u.id, role };
  }

  private async assertMember(user: AuthUser, orgId: string, needAdmin = false) {
    if (needAdmin && !user.roles.includes('accelerator_admin')) throw new ForbiddenException();
    const [m] = await this.db
      .select()
      .from(schema.organisationMembers)
      .where(and(eq(schema.organisationMembers.organisationId, orgId), eq(schema.organisationMembers.userId, user.id)));
    if (!m) throw new NotFoundException('organisation not found');
  }

  async mine(user: AuthUser) {
    return this.db
      .select({ id: schema.organisations.id, name: schema.organisations.name })
      .from(schema.organisationMembers)
      .innerJoin(schema.organisations, eq(schema.organisations.id, schema.organisationMembers.organisationId))
      .where(eq(schema.organisationMembers.userId, user.id));
  }

  async createCohort(user: AuthUser, orgId: string, name: string, programmeYear: number) {
    await this.assertMember(user, orgId, true);
    const [c] = await this.db.insert(schema.cohorts).values({ organisationId: orgId, name, programmeYear }).returning();
    return c!;
  }

  async cohorts(user: AuthUser, orgId: string) {
    await this.assertMember(user, orgId);
    return this.db.select().from(schema.cohorts).where(eq(schema.cohorts.organisationId, orgId));
  }

  async addStartupToCohort(user: AuthUser, cohortId: string, startupId: string) {
    const [c] = await this.db.select().from(schema.cohorts).where(eq(schema.cohorts.id, cohortId));
    if (!c) throw new NotFoundException('cohort not found');
    await this.assertMember(user, c.organisationId, true);
    await this.access.startup(startupId);
    await this.db.insert(schema.cohortMemberships).values({ cohortId, startupId }).onConflictDoNothing();
    return { cohortId, startupId };
  }

  /** The founder decides whether an accelerator may see this startup's progress. */
  async setConsent(user: AuthUser, startupId: string, orgId: string, granted: boolean) {
    await this.access.assertStartupOwner(user, startupId);
    const [inCohort] = await this.db
      .select({ c: schema.cohorts.id })
      .from(schema.cohortMemberships)
      .innerJoin(schema.cohorts, eq(schema.cohorts.id, schema.cohortMemberships.cohortId))
      .where(and(eq(schema.cohortMemberships.startupId, startupId), eq(schema.cohorts.organisationId, orgId)));
    if (!inCohort) throw new ConflictException('your startup is not in a cohort of this organisation');
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .insert(schema.acceleratorConsents)
        .values({ startupId, organisationId: orgId, grantedAt: now, withdrawnAt: granted ? null : now })
        .onConflictDoUpdate({
          target: [schema.acceleratorConsents.startupId, schema.acceleratorConsents.organisationId],
          set: granted ? { grantedAt: now, withdrawnAt: null } : { withdrawnAt: now },
        });
      await this.records.audit({ actorUserId: user.id, action: granted ? 'consent.grant' : 'consent.withdraw', entityType: 'startup', entityId: startupId, after: { organisationId: orgId } }, tx);
    });
    return { startupId, organisationId: orgId, granted };
  }

  async consentsForStartup(user: AuthUser, startupId: string) {
    await this.access.assertStartupViewer(user, startupId);
    return this.db
      .select({ organisationId: schema.organisations.id, name: schema.organisations.name, grantedAt: schema.acceleratorConsents.grantedAt, withdrawnAt: schema.acceleratorConsents.withdrawnAt })
      .from(schema.cohortMemberships)
      .innerJoin(schema.cohorts, eq(schema.cohorts.id, schema.cohortMemberships.cohortId))
      .innerJoin(schema.organisations, eq(schema.organisations.id, schema.cohorts.organisationId))
      .leftJoin(
        schema.acceleratorConsents,
        and(eq(schema.acceleratorConsents.organisationId, schema.organisations.id), eq(schema.acceleratorConsents.startupId, startupId)),
      )
      .where(eq(schema.cohortMemberships.startupId, startupId));
  }

  /**
   * Cohort dashboard (F-13). With consent: that startup's introductions,
   * meetings and closed rounds (never documents or messages). Without: only
   * totals across 5 or more startups. The consent check is part of this query path.
   */
  async dashboard(user: AuthUser, cohortId: string) {
    const [c] = await this.db.select().from(schema.cohorts).where(eq(schema.cohorts.id, cohortId));
    if (!c) throw new NotFoundException('cohort not found');
    await this.assertMember(user, c.organisationId);
    const members = await this.db
      .select({ id: schema.startups.id, name: schema.startups.name })
      .from(schema.cohortMemberships)
      .innerJoin(schema.startups, eq(schema.startups.id, schema.cohortMemberships.startupId))
      .where(eq(schema.cohortMemberships.cohortId, cohortId));
    const ids = members.map((m) => m.id);
    if (!ids.length) return { cohort: c, consented: [], totals: null, hiddenStartups: 0 };

    const introCounts = await this.db
      .select({
        startupId: schema.introductions.startupId,
        intros: sql<number>`count(*) filter (where ${schema.introductions.sentAt} is not null)::int`,
        meetings: sql<number>`count(*) filter (where ${schema.introductions.status} in ('meeting_held','due_diligence','term_sheet','closed'))::int`,
      })
      .from(schema.introductions)
      .where(inArray(schema.introductions.startupId, ids))
      .groupBy(schema.introductions.startupId);
    const rounds = await this.db
      .select({ startupId: schema.deals.startupId, n: sql<number>`count(*)::int` })
      .from(schema.deals)
      .where(and(inArray(schema.deals.startupId, ids), sql`${schema.deals.status} <> 'cancelled'`))
      .groupBy(schema.deals.startupId);
    const consents = await this.db
      .select({ startupId: schema.acceleratorConsents.startupId })
      .from(schema.acceleratorConsents)
      .where(and(eq(schema.acceleratorConsents.organisationId, c.organisationId), inArray(schema.acceleratorConsents.startupId, ids), isNull(schema.acceleratorConsents.withdrawnAt)));

    const outcomes = ids.map((id) => ({
      startupId: id,
      introductions: introCounts.find((r) => r.startupId === id)?.intros ?? 0,
      meetings: introCounts.find((r) => r.startupId === id)?.meetings ?? 0,
      roundsClosed: rounds.find((r) => r.startupId === id)?.n ?? 0,
    }));
    const view = cohortView(outcomes, new Set(consents.map((x) => x.startupId)));
    const names = new Map(members.map((m) => [m.id, m.name]));
    return { cohort: c, ...view, consented: view.consented.map((o) => ({ ...o, name: names.get(o.startupId) })) };
  }
}
