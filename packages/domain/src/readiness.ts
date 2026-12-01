import { defineMachine } from './state-machine';
import { addDays, addMonths, addWorkingDays } from './dates';

/** Investment-readiness check workflow (ADR-016, D-43, D-44). */
export const READINESS_STATUSES = [
  'paid',
  'documents_uploaded',
  'ai_prechecked',
  'reviewer_assigned',
  'in_review',
  'passed',
  'not_passed',
  'recheck_requested',
  'cancelled',
] as const;
export type ReadinessStatus = (typeof READINESS_STATUSES)[number];

export const readinessMachine = defineMachine<ReadinessStatus>('readiness_check', {
  paid: ['documents_uploaded', 'cancelled'],
  // documents_uploaded -> reviewer_assigned is the "AI provider down" path.
  documents_uploaded: ['ai_prechecked', 'reviewer_assigned', 'cancelled'],
  ai_prechecked: ['reviewer_assigned', 'cancelled'],
  reviewer_assigned: ['in_review', 'cancelled'],
  in_review: ['passed', 'not_passed'],
  passed: [],
  not_passed: ['recheck_requested'],
  recheck_requested: ['documents_uploaded'],
  cancelled: [],
});

export const REQUIRED_DOCUMENTS = [
  'pitch_deck',
  'financials',
  'cap_table',
  'company_registration',
  'key_contracts',
] as const;
export type ReadinessDocumentType = (typeof REQUIRED_DOCUMENTS)[number];

export type ScanStatus = 'scanning' | 'clean' | 'infected' | 'failed';

export const BADGE_VALID_MONTHS = 6;
export const BADGE_REMINDER_DAYS = 30;
export const RECHECK_WINDOW_DAYS = 90;
export const RESULT_TARGET_WORKING_DAYS = 10;
export const DOCUMENT_RETENTION_DAYS = 90;

/** All required documents are present and scanned clean (needed before ai_prechecked). */
export function missingDocuments(
  docs: readonly { type: string; scanStatus: ScanStatus }[],
): ReadinessDocumentType[] {
  return REQUIRED_DOCUMENTS.filter((t) => !docs.some((d) => d.type === t && d.scanStatus === 'clean'));
}

/** Full refund only if cancelled before review starts (ADR-016). */
export function isRefundable(status: ReadinessStatus): boolean {
  return ['paid', 'documents_uploaded', 'ai_prechecked', 'reviewer_assigned'].includes(status);
}

export function canRequestFreeRecheck(
  check: { status: ReadinessStatus; resultAt: Date | null; isRecheck: boolean },
  now: Date,
): boolean {
  if (check.status !== 'not_passed' || !check.resultAt) return false;
  if (check.isRecheck) return false; // one free re-check only
  return now.getTime() <= addDays(check.resultAt, RECHECK_WINDOW_DAYS).getTime();
}

export function badgeValidUntil(passedAt: Date): Date {
  return addMonths(passedAt, BADGE_VALID_MONTHS);
}

export function isBadgeValid(passedAt: Date | null, now: Date): boolean {
  return passedAt !== null && now.getTime() < badgeValidUntil(passedAt).getTime();
}

export function badgeReminderDate(passedAt: Date): Date {
  return addDays(badgeValidUntil(passedAt), -BADGE_REMINDER_DAYS);
}

export function resultDueDate(documentsCompleteAt: Date, holidays: readonly string[] = []): Date {
  return addWorkingDays(documentsCompleteAt, RESULT_TARGET_WORKING_DAYS, holidays);
}

/** Retention (ADR-007): delete 90 days after the final result unless the founder keeps them. */
export function documentDeletionDate(resultAt: Date): Date {
  return addDays(resultAt, DOCUMENT_RETENTION_DAYS);
}

// ---------------------------------------------------------------- checklist

export interface ChecklistSection {
  key: string;
  title: string;
  maxScore: number;
  /** A score of 0 in a critical section means "not passed" whatever the total. */
  critical: boolean;
  items: string[];
}

export interface Checklist {
  version: string;
  passMark: number; // percentage 0..100
  sections: ChecklistSection[];
}

/**
 * Checklist v1 (to be confirmed by the reviewers, D-44/D-47). Each check stores
 * the version used so results stay comparable.
 */
export const CHECKLIST_V1: Checklist = {
  version: '2026-12-v1',
  passMark: 70,
  sections: [
    { key: 'team', title: 'Team', maxScore: 15, critical: true, items: ['Founders full-time', 'Relevant experience', 'Key roles covered'] },
    { key: 'market', title: 'Market', maxScore: 15, critical: false, items: ['Clear customer and problem', 'Market size with sources', 'Competitors named'] },
    { key: 'traction', title: 'Traction', maxScore: 20, critical: false, items: ['Revenue or usage figures', 'Growth over 6 months', 'Figures match the financials'] },
    { key: 'financials', title: 'Financials', maxScore: 20, critical: true, items: ['Management accounts or statements', 'Burn and runway', 'Use of funds'] },
    { key: 'legal_cap_table', title: 'Legal and cap table', maxScore: 15, critical: true, items: ['CAC registration valid', 'Clean cap table', 'Key contracts and IP owned by company'] },
    { key: 'ask', title: 'Fundraising ask', maxScore: 15, critical: false, items: ['Amount and instrument clear', 'Valuation or cap reasonable', 'Milestones the round funds'] },
  ],
};

export interface ScoreResult {
  total: number;
  max: number;
  percentage: number;
  passed: boolean;
  failedCritical: string[];
}

export class ChecklistScoreError extends Error {}

export function scoreChecklist(checklist: Checklist, scores: Record<string, number>): ScoreResult {
  let total = 0;
  let max = 0;
  const failedCritical: string[] = [];
  for (const section of checklist.sections) {
    const s = scores[section.key];
    if (s === undefined) throw new ChecklistScoreError(`missing score for section ${section.key}`);
    if (!Number.isInteger(s) || s < 0 || s > section.maxScore) {
      throw new ChecklistScoreError(`score for ${section.key} must be an integer 0..${section.maxScore}`);
    }
    total += s;
    max += section.maxScore;
    if (section.critical && s === 0) failedCritical.push(section.key);
  }
  const extra = Object.keys(scores).filter((k) => !checklist.sections.some((s) => s.key === k));
  if (extra.length) throw new ChecklistScoreError(`unknown sections: ${extra.join(', ')}`);
  const percentage = Math.round((total / max) * 100);
  return { total, max, percentage, passed: percentage >= checklist.passMark && failedCritical.length === 0, failedCritical };
}

// ---------------------------------------------------------- reviewer assignment

export interface ReviewerCandidate {
  id: string;
  active: boolean;
  lastAssignedAt: Date | null;
  conflictStartupIds: ReadonlySet<string>;
}

/**
 * Round robin: the eligible reviewer who was assigned longest ago (never
 * assigned first). Reviewers with a conflict for this startup are skipped.
 */
export function pickReviewer(candidates: readonly ReviewerCandidate[], startupId: string): string | null {
  const eligible = candidates.filter((c) => c.active && !c.conflictStartupIds.has(startupId));
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    const at = a.lastAssignedAt?.getTime() ?? -Infinity;
    const bt = b.lastAssignedAt?.getTime() ?? -Infinity;
    return at - bt || a.id.localeCompare(b.id);
  });
  return eligible[0]!.id;
}
