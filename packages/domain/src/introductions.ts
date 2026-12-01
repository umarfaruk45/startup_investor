import { defineMachine } from './state-machine';
import type { EventType } from './events';

/**
 * Introduction pipeline (PRD F-08). "passed" = investor stopped after a meeting
 * or diligence; "expired" = no answer before the accept/decline link expired.
 */
export const INTRO_STATUSES = [
  'suggested',
  'sent',
  'accepted',
  'declined',
  'expired',
  'cancelled',
  'meeting_booked',
  'meeting_held',
  'due_diligence',
  'term_sheet',
  'closed',
  'passed',
] as const;
export type IntroStatus = (typeof INTRO_STATUSES)[number];

export const introMachine = defineMachine<IntroStatus>('introduction', {
  suggested: ['sent', 'cancelled'],
  sent: ['accepted', 'declined', 'expired'],
  accepted: ['meeting_booked', 'passed'],
  declined: [],
  expired: [],
  cancelled: [],
  meeting_booked: ['meeting_held', 'accepted', 'passed'],
  meeting_held: ['due_diligence', 'term_sheet', 'closed', 'passed'],
  due_diligence: ['term_sheet', 'passed'],
  term_sheet: ['closed', 'passed'],
  closed: [],
  passed: [],
});

/** The event recorded when an introduction enters a status (ADR-014). */
export const INTRO_STATUS_EVENT: Partial<Record<IntroStatus, EventType>> = {
  suggested: 'intro_suggested',
  sent: 'intro_sent',
  accepted: 'intro_accepted',
  declined: 'intro_declined',
  meeting_booked: 'meeting_booked',
  meeting_held: 'meeting_held',
};

export const DECLINE_REASONS = [
  'sector_not_a_fit',
  'stage_not_a_fit',
  'ticket_not_a_fit',
  'traction_too_early',
  'team',
  'no_capacity_now',
  'other',
] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

export const INTRO_LINK_TTL_DAYS = 14;
