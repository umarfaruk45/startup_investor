import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { AuthUser } from '../common/auth';
import { RecordsService } from '../common/records.service';
import { DB, Db, schema } from '../db/db.module';

export const MAX_SELF_SERVE_ATTEMPTS = 2;

/**
 * Identity verification (ADR-008 amended, D-39). It runs before a user's first
 * introduction or when a startup buys a readiness check, not at sign-up.
 *
 * The KYC/KYB provider is still undecided (D-33), so this version queues each
 * request for an admin to check by hand (BVN/NIN for people, CAC for companies)
 * and records only the result and a reference. A provider adapter replaces
 * `requestCheck` later; the rest stays the same.
 */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly records: RecordsService,
  ) {}

  async start(user: AuthUser) {
    const [u] = await this.db.select().from(schema.users).where(eq(schema.users.id, user.id));
    if (!u) throw new NotFoundException();
    if (u.verificationStatus === 'verified' || u.verificationStatus === 'pending') return { status: u.verificationStatus };
    if (u.verificationAttempts >= MAX_SELF_SERVE_ATTEMPTS) {
      throw new ForbiddenException({ code: 'verification_limit', message: 'Please contact support to try verification again' });
    }
    const ref = await this.requestCheck(u.id);
    await this.db
      .update(schema.users)
      .set({ verificationStatus: 'pending', verificationAttempts: u.verificationAttempts + 1, verificationRef: ref })
      .where(eq(schema.users.id, u.id));
    return { status: 'pending' };
  }

  /** Admin records the result of a manual check. */
  async decide(admin: AuthUser, userId: string, result: 'verified' | 'failed', reference: string, allowRetry = false) {
    const [u] = await this.db.select().from(schema.users).where(eq(schema.users.id, userId));
    if (!u) throw new NotFoundException('user not found');
    const after = {
      verificationStatus: result,
      verificationRef: reference,
      verifiedAt: result === 'verified' ? new Date() : null,
      // Admin approval lets a user past the 2-attempt limit.
      ...(allowRetry ? { verificationAttempts: 0 } : {}),
    };
    await this.db.transaction(async (tx) => {
      await tx.update(schema.users).set(after).where(eq(schema.users.id, userId));
      await this.records.audit(
        { actorUserId: admin.id, action: 'verification.decide', entityType: 'user', entityId: userId, before: { status: u.verificationStatus }, after: { status: result, reference } },
        tx,
      );
    });
    return { status: result };
  }

  pending() {
    return this.db
      .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, roles: schema.users.roles, ref: schema.users.verificationRef })
      .from(schema.users)
      .where(eq(schema.users.verificationStatus, 'pending'));
  }

  private async requestCheck(_userId: string): Promise<string> {
    return `manual-${randomUUID()}`;
  }
}
