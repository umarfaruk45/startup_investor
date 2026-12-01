import { Inject, Injectable } from '@nestjs/common';
import { EventType } from '@sip/domain';
import { DB, Db, schema, Tx } from '../db/db.module';

export interface EventInput {
  type: EventType;
  actorUserId?: string | null;
  startupId?: string | null;
  investorId?: string | null;
  introductionId?: string | null;
  data?: Record<string, unknown>;
  occurredAt?: Date;
}

/**
 * Writes to the two append-only tables: `events` (North Star metric, ADR-014)
 * and `audit_log` (sensitive actions, ADR-011). Pass the transaction so the
 * record commits or rolls back with the change it describes.
 */
@Injectable()
export class RecordsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async event(e: EventInput, tx: Tx = this.db) {
    await tx.insert(schema.events).values({
      type: e.type,
      actorUserId: e.actorUserId ?? null,
      startupId: e.startupId ?? null,
      investorId: e.investorId ?? null,
      introductionId: e.introductionId ?? null,
      data: e.data ?? {},
      occurredAt: e.occurredAt ?? new Date(),
    });
  }

  async audit(
    a: { actorUserId: string | null; action: string; entityType: string; entityId: string; before?: unknown; after?: unknown },
    tx: Tx = this.db,
  ) {
    await tx.insert(schema.auditLog).values({
      actorUserId: a.actorUserId,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      before: (a.before ?? null) as object | null,
      after: (a.after ?? null) as object | null,
    });
  }
}
