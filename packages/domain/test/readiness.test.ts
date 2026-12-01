import { describe, it, expect } from 'vitest';
import {
  missingDocuments,
  isRefundable,
  canRequestFreeRecheck,
  isBadgeValid,
  badgeValidUntil,
  badgeReminderDate,
  resultDueDate,
  scoreChecklist,
  CHECKLIST_V1,
  ChecklistScoreError,
  pickReviewer,
  REQUIRED_DOCUMENTS,
} from '../src';

describe('documents before AI pre-check', () => {
  it('needs every required document scanned clean', () => {
    const docs = REQUIRED_DOCUMENTS.map((type) => ({ type, scanStatus: 'clean' as const }));
    expect(missingDocuments(docs)).toEqual([]);
    expect(missingDocuments([...docs.slice(1), { type: 'pitch_deck', scanStatus: 'scanning' }])).toEqual(['pitch_deck']);
    expect(missingDocuments([...docs.slice(1), { type: 'pitch_deck', scanStatus: 'infected' }])).toEqual(['pitch_deck']);
  });
});

describe('refunds', () => {
  it('full refund only before review starts', () => {
    expect(isRefundable('reviewer_assigned')).toBe(true);
    expect(isRefundable('in_review')).toBe(false);
    expect(isRefundable('passed')).toBe(false);
  });
});

describe('free re-check (D-43)', () => {
  const resultAt = new Date('2026-12-01Z');
  it('allowed once within 90 days of not passing', () => {
    expect(canRequestFreeRecheck({ status: 'not_passed', resultAt, isRecheck: false }, new Date('2027-02-28Z'))).toBe(true);
    expect(canRequestFreeRecheck({ status: 'not_passed', resultAt, isRecheck: false }, new Date('2027-03-02Z'))).toBe(false);
    expect(canRequestFreeRecheck({ status: 'not_passed', resultAt, isRecheck: true }, new Date('2026-12-02Z'))).toBe(false);
    expect(canRequestFreeRecheck({ status: 'passed', resultAt, isRecheck: false }, new Date('2026-12-02Z'))).toBe(false);
  });
});

describe('badge (D-43)', () => {
  const passedAt = new Date('2026-08-31T12:00:00Z');
  it('lasts 6 months, with a reminder 30 days before', () => {
    expect(badgeValidUntil(passedAt).toISOString()).toBe('2027-02-28T12:00:00.000Z');
    expect(isBadgeValid(passedAt, new Date('2027-02-28T11:59:59Z'))).toBe(true);
    expect(isBadgeValid(passedAt, new Date('2027-02-28T12:00:00Z'))).toBe(false);
    expect(badgeReminderDate(passedAt).toISOString()).toBe('2027-01-29T12:00:00.000Z');
    expect(isBadgeValid(null, passedAt)).toBe(false);
  });
});

describe('result target', () => {
  it('is 10 working days, skipping weekends and given holidays', () => {
    // Tue 1 Dec 2026 + 10 working days = Tue 15 Dec 2026
    expect(resultDueDate(new Date('2026-12-01Z')).toISOString().slice(0, 10)).toBe('2026-12-15');
    expect(resultDueDate(new Date('2026-12-01Z'), ['2026-12-03']).toISOString().slice(0, 10)).toBe('2026-12-16');
  });
});

describe('checklist scoring', () => {
  const full = Object.fromEntries(CHECKLIST_V1.sections.map((s) => [s.key, s.maxScore]));
  it('passes at or above the pass mark', () => {
    expect(scoreChecklist(CHECKLIST_V1, full)).toMatchObject({ percentage: 100, passed: true });
  });
  it('fails if a critical section scores 0, even with a high total', () => {
    const r = scoreChecklist(CHECKLIST_V1, { ...full, legal_cap_table: 0 });
    expect(r.percentage).toBeGreaterThanOrEqual(70);
    expect(r.passed).toBe(false);
    expect(r.failedCritical).toEqual(['legal_cap_table']);
  });
  it('rejects missing, unknown and out-of-range scores', () => {
    const { team: _t, ...missing } = full;
    expect(() => scoreChecklist(CHECKLIST_V1, missing)).toThrow(ChecklistScoreError);
    expect(() => scoreChecklist(CHECKLIST_V1, { ...full, vibes: 3 })).toThrow(ChecklistScoreError);
    expect(() => scoreChecklist(CHECKLIST_V1, { ...full, team: 99 })).toThrow(ChecklistScoreError);
  });
});

describe('reviewer assignment (D-44)', () => {
  const r = (id: string, last: string | null, conflicts: string[] = [], active = true) => ({
    id,
    active,
    lastAssignedAt: last ? new Date(last) : null,
    conflictStartupIds: new Set(conflicts),
  });
  it('assigns in turn: never-assigned first, then the longest waiting', () => {
    expect(pickReviewer([r('a', '2026-11-02Z'), r('b', null), r('c', '2026-11-01Z')], 's')).toBe('b');
    expect(pickReviewer([r('a', '2026-11-02Z'), r('c', '2026-11-01Z')], 's')).toBe('c');
  });
  it('skips reviewers with a conflict or who are inactive', () => {
    expect(pickReviewer([r('a', null, ['s']), r('b', null, [], false), r('c', '2026-11-30Z')], 's')).toBe('c');
    expect(pickReviewer([r('a', null, ['s'])], 's')).toBeNull();
  });
});
