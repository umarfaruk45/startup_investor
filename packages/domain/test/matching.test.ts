import { describe, it, expect } from 'vitest';
import {
  scorePair,
  rankStartupsForInvestor,
  selectWeeklyMatches,
  explainNoMatch,
  toMatchingStartup,
  failedStrictFilters,
  ticketFit,
  MatchingInvestor,
  MatchingStartup,
  BADGE_BOOST,
} from '../src';

const investor: MatchingInvestor = {
  id: 'inv-1',
  sectors: ['fintech', 'health tech'],
  regions: ['WEST_AFRICA'],
  stages: ['pre_seed', 'seed'],
  ticketMinUsd: 25_000,
  ticketMaxUsd: 100_000,
};

const startup = (over: Partial<MatchingStartup> = {}): MatchingStartup => ({
  id: 's-1',
  sectors: ['Fintech'],
  country: 'NG',
  stage: 'pre_seed',
  raiseAmountUsd: 300_000,
  hasValidBadge: false,
  ...over,
});

describe('strict filters (D-34)', () => {
  it('removes a startup outside the investor sectors', () => {
    expect(scorePair(startup({ sectors: ['agritech'] }), investor)).toBeNull();
    expect(failedStrictFilters(startup({ sectors: ['agritech'] }), investor)).toEqual(['sector']);
  });

  it('removes a startup outside the investor regions', () => {
    expect(scorePair(startup({ country: 'KE' }), investor)).toBeNull();
  });

  it('accepts a country covered by a region code, case-insensitively, and normalises sectors', () => {
    expect(scorePair(startup({ country: 'gh', sectors: ['Health-Tech'] }), investor)).not.toBeNull();
    expect(scorePair(startup({ country: 'KE' }), { ...investor, regions: ['AFRICA'] })).not.toBeNull();
  });
});

describe('soft filters (D-34)', () => {
  it('a stage mismatch lowers the score but keeps the match, with an explanation', () => {
    const exact = scorePair(startup(), investor)!;
    const off = scorePair(startup({ stage: 'series_a' }), investor)!;
    expect(off).not.toBeNull();
    expect(off.score).toBeLessThan(exact.score);
    expect(off.reasons.some((r) => r.code === 'stage_mismatch' && r.effect < 0)).toBe(true);
  });

  it('a typical angel ticket into a $300K round fits', () => {
    expect(ticketFit(300_000, investor).code).toBe('ticket_fit');
  });

  it('flags a raise too big for the ticket, without removing the match', () => {
    const m = scorePair(startup({ raiseAmountUsd: 5_000_000 }), investor)!;
    expect(m.reasons.find((r) => r.code === 'raise_above_ticket')?.text).toMatch(/above this investor's usual ticket/);
  });

  it('flags a raise smaller than the minimum ticket', () => {
    expect(ticketFit(10_000, investor).code).toBe('raise_below_ticket');
  });
});

describe('badge boost', () => {
  it('ranks a badge holder higher, but never turns a non-match into a match', () => {
    const a = scorePair(startup({ id: 'a' }), investor)!;
    const b = scorePair(startup({ id: 'b', hasValidBadge: true }), investor)!;
    expect(b.score - a.score).toBeCloseTo(BADGE_BOOST);
    expect(scorePair(startup({ hasValidBadge: true, sectors: ['agritech'] }), investor)).toBeNull();
  });
});

describe('embeddings (ADR-004)', () => {
  it('uses embeddings only when both are on the current version', () => {
    const s = startup({ embedding: [1, 0], embeddingVersion: 'v2' });
    const i = { ...investor, embedding: [1, 0], embeddingVersion: 'v2' };
    expect(scorePair(s, i, 'v2')!.score).toBe(1);
    // Investor still on old version -> neutral 0.5, not compared.
    expect(scorePair(s, { ...i, embeddingVersion: 'v1' }, 'v2')!.score).toBe(0.5);
  });
});

describe('ranking and weekly cap (D-04)', () => {
  const pool = Array.from({ length: 8 }, (_, k) => startup({ id: `s-${k}`, hasValidBadge: k % 2 === 0 }));

  it('returns at most 5 per week, counting ones already sent', () => {
    const ranked = rankStartupsForInvestor(investor, pool);
    expect(selectWeeklyMatches(ranked, { alreadySentThisWeek: 0, previouslyIntroducedStartupIds: new Set() })).toHaveLength(5);
    expect(selectWeeklyMatches(ranked, { alreadySentThisWeek: 3, previouslyIntroducedStartupIds: new Set() })).toHaveLength(2);
    expect(selectWeeklyMatches(ranked, { alreadySentThisWeek: 7, previouslyIntroducedStartupIds: new Set() })).toHaveLength(0);
  });

  it('never re-suggests a startup already introduced to this investor', () => {
    const ranked = rankStartupsForInvestor(investor, pool);
    const picked = selectWeeklyMatches(ranked, { alreadySentThisWeek: 0, previouslyIntroducedStartupIds: new Set(['s-0']) });
    expect(picked.map((m) => m.startupId)).not.toContain('s-0');
  });

  it('orders badge holders first among equal matches', () => {
    const ranked = rankStartupsForInvestor(investor, pool);
    expect(ranked.slice(0, 4).every((m) => m.reasons.some((r) => r.code === 'investment_ready_badge'))).toBe(true);
  });
});

describe('fairness (D-35)', () => {
  it('drops protected attributes before matching', () => {
    const input = toMatchingStartup({ ...startup(), gender: 'female', ethnicity: 'x', religion: 'y', founderName: 'Amaka', photoUrl: 'p' });
    expect(Object.keys(input).sort()).toEqual(['country', 'hasValidBadge', 'id', 'raiseAmountUsd', 'sectors', 'stage']);
  });

  it('gives identical scores whatever the protected attributes', () => {
    const a = scorePair(toMatchingStartup({ ...startup(), gender: 'female' }), investor);
    const b = scorePair(toMatchingStartup({ ...startup(), gender: 'male' }), investor);
    expect(a).toEqual(b);
  });
});

describe('not matched yet (F-15)', () => {
  it('reports which filters removed the most investors and suggests next steps', () => {
    const investors: MatchingInvestor[] = [
      { ...investor, id: 'a', sectors: ['agritech'] },
      { ...investor, id: 'b', sectors: ['edtech'] },
      { ...investor, id: 'c', regions: ['KE'] },
    ];
    const r = explainNoMatch(startup(), investors);
    expect(r.matchedInvestorCount).toBe(0);
    expect(r.strictFilterCounts[0]).toEqual({ filter: 'sector', investorsRemoved: 2 });
    expect(r.suggestions.join(' ')).toMatch(/readiness check/);
  });
});
