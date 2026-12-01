import { startOfIsoWeek, addDays } from './dates';

/** Append-only event types (ADR-014, plus email events from ADR-022). */
export const EVENT_TYPES = [
  'intro_suggested',
  'intro_sent',
  'intro_accepted',
  'intro_declined',
  'meeting_booked',
  'meeting_held',
  'deal_reported',
  'deal_confirmed',
  'readiness_purchased',
  'readiness_result',
  'badge_expired',
  'invoice_issued',
  'invoice_paid',
  'email_delivered',
  'email_bounced',
  'email_complained',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface DomainEvent {
  type: EventType;
  occurredAt: Date;
  introductionId?: string | null;
  investorId?: string | null;
  startupId?: string | null;
}

export interface WeeklyReport {
  weekStart: Date;
  /** North Star: accepted introductions that became meetings, this week. */
  meetingsHeld: number;
  introsSent: number;
  introsAccepted: number;
  introsDeclined: number;
  acceptanceRate: number | null;
  /** Of introductions sent this week, the share that reached a meeting (so far). The D-03 go/no-go rule uses this. */
  sentToMeetingRate: number | null;
  activeInvestors: number;
}

/**
 * Builds the weekly report from the event log only, so it matches the database
 * exactly. "Active investor" = accepted or declined at least one intro this week.
 */
export function weeklyReport(events: readonly DomainEvent[], anyDateInWeek: Date): WeeklyReport {
  const weekStart = startOfIsoWeek(anyDateInWeek);
  const weekEnd = addDays(weekStart, 7);
  const inWeek = (e: DomainEvent) => e.occurredAt >= weekStart && e.occurredAt < weekEnd;
  const week = events.filter(inWeek);
  const count = (t: EventType) => week.filter((e) => e.type === t).length;

  const sentThisWeek = new Set(week.filter((e) => e.type === 'intro_sent').map((e) => e.introductionId));
  const reachedMeeting = new Set(
    events.filter((e) => e.type === 'meeting_held' && sentThisWeek.has(e.introductionId)).map((e) => e.introductionId),
  );
  const accepted = count('intro_accepted');
  const declined = count('intro_declined');
  const activeInvestors = new Set(
    week.filter((e) => e.type === 'intro_accepted' || e.type === 'intro_declined').map((e) => e.investorId),
  ).size;

  return {
    weekStart,
    meetingsHeld: new Set(week.filter((e) => e.type === 'meeting_held').map((e) => e.introductionId)).size,
    introsSent: sentThisWeek.size,
    introsAccepted: accepted,
    introsDeclined: declined,
    acceptanceRate: accepted + declined === 0 ? null : accepted / (accepted + declined),
    sentToMeetingRate: sentThisWeek.size === 0 ? null : reachedMeeting.size / sentThisWeek.size,
    activeInvestors,
  };
}

/** D-03: at least 15% of introductions become meetings, 4 weeks in a row. */
export function meetsPhaseGate(reports: readonly WeeklyReport[], threshold = 0.15, weeks = 4): boolean {
  const sorted = [...reports].sort((a, b) => a.weekStart.getTime() - b.weekStart.getTime());
  let streak = 0;
  for (const r of sorted) {
    streak = r.sentToMeetingRate !== null && r.sentToMeetingRate >= threshold ? streak + 1 : 0;
    if (streak >= weeks) return true;
  }
  return false;
}
