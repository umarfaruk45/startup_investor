import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { AuthUser } from '../common/auth';
import { DB, Db, schema } from '../db/db.module';

/** Statuses after which an investor may see a startup's data room. */
export const DATA_ROOM_STATUSES = ['accepted', 'meeting_booked', 'meeting_held', 'due_diligence', 'term_sheet', 'closed'];

/** Record-level access rules shared by modules (roles alone are not enough). */
@Injectable()
export class AccessService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async startup(id: string) {
    const [s] = await this.db.select().from(schema.startups).where(eq(schema.startups.id, id));
    if (!s) throw new NotFoundException('startup not found');
    return s;
  }

  async isStartupOwner(user: AuthUser, startupId: string) {
    if (!user.roles.includes('startup_owner')) return false;
    return (await this.startup(startupId)).ownerUserId === user.id;
  }

  async isStartupEditor(user: AuthUser, startupId: string) {
    if (await this.isStartupOwner(user, startupId)) return true;
    if (!user.roles.includes('startup_member')) return false;
    const [m] = await this.db
      .select()
      .from(schema.startupMembers)
      .where(and(eq(schema.startupMembers.startupId, startupId), eq(schema.startupMembers.userId, user.id)));
    return !!m;
  }

  async assertStartupOwner(user: AuthUser, startupId: string) {
    if (!(await this.isStartupOwner(user, startupId))) throw new ForbiddenException('only the startup owner can do this');
  }

  async assertStartupEditor(user: AuthUser, startupId: string) {
    if (!(await this.isStartupEditor(user, startupId))) throw new ForbiddenException('not a member of this startup');
  }

  async assertStartupViewer(user: AuthUser, startupId: string) {
    if (user.roles.includes('admin')) return;
    await this.assertStartupEditor(user, startupId);
  }

  async startupIdsForUser(user: AuthUser): Promise<string[]> {
    const owned = await this.db.select({ id: schema.startups.id }).from(schema.startups).where(eq(schema.startups.ownerUserId, user.id));
    const member = await this.db
      .select({ id: schema.startupMembers.startupId })
      .from(schema.startupMembers)
      .where(eq(schema.startupMembers.userId, user.id));
    return [...new Set([...owned, ...member].map((r) => r.id))];
  }

  async investorForUser(user: AuthUser) {
    if (!user.roles.includes('investor')) return null;
    const [inv] = await this.db.select().from(schema.investors).where(eq(schema.investors.userId, user.id));
    return inv ?? null;
  }

  async assertDocumentViewer(user: AuthUser, doc: typeof schema.documents.$inferSelect) {
    if (await this.isStartupEditor(user, doc.startupId)) return;
    if (user.roles.includes('admin')) return;
    if (doc.readinessCheckId) {
      // Readiness documents: only the assigned reviewer, never investors.
      if (user.roles.includes('reviewer')) {
        const [c] = await this.db.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.id, doc.readinessCheckId));
        if (c?.reviewerUserId === user.id) return;
      }
      throw new ForbiddenException('no access to this document');
    }
    const inv = await this.investorForUser(user);
    if (inv) {
      const [intro] = await this.db
        .select({ id: schema.introductions.id })
        .from(schema.introductions)
        .where(
          and(
            eq(schema.introductions.startupId, doc.startupId),
            eq(schema.introductions.investorId, inv.id),
            inArray(schema.introductions.status, DATA_ROOM_STATUSES),
          ),
        );
      if (intro) return;
    }
    throw new ForbiddenException('no access to this document');
  }
}
