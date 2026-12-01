import { Inject, Injectable } from '@nestjs/common';
import { and, gte, inArray, lt } from 'drizzle-orm';
import { addDays, DomainEvent, EventType, meetsPhaseGate, startOfIsoWeek, weeklyReport } from '@sip/domain';
import { DB, Db, schema } from '../db/db.module';

const NORTH_STAR_TYPES: EventType[] = ['intro_sent', 'intro_accepted', 'intro_declined', 'meeting_held'];

/** North Star metric and supporting numbers, from the event log only (ADR-014). */
@Injectable()
export class ReportsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async weekly(weeks: number, until = new Date()) {
    const end = addDays(startOfIsoWeek(until), 7);
    const start = addDays(end, -7 * weeks);
    // Meetings can happen weeks after the intro; look further ahead for them.
    const rows = await this.db
      .select()
      .from(schema.events)
      .where(and(inArray(schema.events.type, NORTH_STAR_TYPES), gte(schema.events.occurredAt, start), lt(schema.events.occurredAt, addDays(end, 90))));
    const events: DomainEvent[] = rows.map((r) => ({
      type: r.type as EventType,
      occurredAt: r.occurredAt,
      introductionId: r.introductionId,
      investorId: r.investorId,
      startupId: r.startupId,
    }));
    const reports = Array.from({ length: weeks }, (_, k) => weeklyReport(events, addDays(start, 7 * k)));
    return { reports, phaseGateMet: meetsPhaseGate(reports) };
  }
}
