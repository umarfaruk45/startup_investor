/**
 * Hybrid matching (ADR-005, amended in v2.0; decisions D-04, D-34, D-35).
 *
 *  1. Strict filters: sector and region. A miss removes the pair.
 *  2. Soft filters: stage and ticket size. A miss lowers the score and is
 *     explained; it never removes the pair.
 *  3. Semantic similarity from embeddings (current embedding version only).
 *  4. Badge boost inside the matches that already pass the filters.
 *  5. At most 5 matches per investor per week.
 *
 * Protected attributes (gender, ethnicity, religion, founder name, photo) are
 * not part of these types. Use `toMatchingStartup` to strip any profile down
 * to the allowed fields before matching.
 */

export const STAGES = ['pre_seed', 'seed', 'series_a', 'series_b_plus'] as const;
export type Stage = (typeof STAGES)[number];

export const WEEKLY_MATCH_CAP = 5;
export const BADGE_BOOST = 0.05;
/** An investor's largest ticket should be at least this share of the round. */
export const MIN_MEANINGFUL_SHARE = 0.05;

export const COUNTRY_REGIONS: Readonly<Record<string, readonly string[]>> = {
  NG: ['WEST_AFRICA', 'AFRICA'],
  GH: ['WEST_AFRICA', 'AFRICA'],
  SN: ['WEST_AFRICA', 'AFRICA'],
  CI: ['WEST_AFRICA', 'AFRICA'],
  KE: ['EAST_AFRICA', 'AFRICA'],
  UG: ['EAST_AFRICA', 'AFRICA'],
  TZ: ['EAST_AFRICA', 'AFRICA'],
  RW: ['EAST_AFRICA', 'AFRICA'],
  EG: ['NORTH_AFRICA', 'AFRICA'],
  MA: ['NORTH_AFRICA', 'AFRICA'],
  ZA: ['SOUTHERN_AFRICA', 'AFRICA'],
};

export interface MatchingStartup {
  id: string;
  sectors: readonly string[];
  country: string;
  stage: Stage;
  raiseAmountUsd: number;
  hasValidBadge: boolean;
  embedding?: readonly number[] | null;
  embeddingVersion?: string | null;
}

export interface MatchingInvestor {
  id: string;
  sectors: readonly string[];
  /** ISO country codes (e.g. "NG") or region codes (e.g. "WEST_AFRICA", "AFRICA"). */
  regions: readonly string[];
  stages: readonly Stage[];
  ticketMinUsd: number;
  ticketMaxUsd: number;
  embedding?: readonly number[] | null;
  embeddingVersion?: string | null;
}

export type ReasonCode =
  | 'sector_match'
  | 'region_match'
  | 'stage_match'
  | 'stage_mismatch'
  | 'ticket_fit'
  | 'raise_below_ticket'
  | 'raise_above_ticket'
  | 'semantic_similarity'
  | 'investment_ready_badge';

export interface MatchReason {
  code: ReasonCode;
  text: string;
  /** Effect on score: positive boosts, negative penalties, 0 informational. */
  effect: number;
}

export interface MatchResult {
  startupId: string;
  investorId: string;
  score: number;
  reasons: MatchReason[];
}

export type StrictFilter = 'sector' | 'region';

const allowedKeys = [
  'id',
  'sectors',
  'country',
  'stage',
  'raiseAmountUsd',
  'hasValidBadge',
  'embedding',
  'embeddingVersion',
] as const;

/** Picks only the fields matching may use. Anything else (e.g. gender) is dropped. */
export function toMatchingStartup(profile: Record<string, unknown>): MatchingStartup {
  const out: Record<string, unknown> = {};
  for (const key of allowedKeys) if (key in profile) out[key] = profile[key];
  return out as unknown as MatchingStartup;
}

export function normaliseSector(s: string): string {
  return s.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function regionCovers(investorRegions: readonly string[], country: string): boolean {
  const c = country.toUpperCase();
  const startupRegions = [c, ...(COUNTRY_REGIONS[c] ?? [])];
  return investorRegions.some((r) => startupRegions.includes(r.toUpperCase()));
}

export function sharedSectors(a: readonly string[], b: readonly string[]): string[] {
  const set = new Set(b.map(normaliseSector));
  return a.map(normaliseSector).filter((s) => set.has(s));
}

/** Returns the strict filters this pair fails (empty = passes). */
export function failedStrictFilters(s: MatchingStartup, i: MatchingInvestor): StrictFilter[] {
  const failed: StrictFilter[] = [];
  if (sharedSectors(s.sectors, i.sectors).length === 0) failed.push('sector');
  if (!regionCovers(i.regions, s.country)) failed.push('region');
  return failed;
}

export function stageDistance(stage: Stage, accepted: readonly Stage[]): number {
  if (accepted.length === 0) return 0;
  const idx = STAGES.indexOf(stage);
  return Math.min(...accepted.map((a) => Math.abs(STAGES.indexOf(a) - idx)));
}

export function stagePenalty(distance: number): number {
  if (distance === 0) return 0;
  if (distance === 1) return 0.1;
  if (distance === 2) return 0.25;
  return 0.4;
}

/**
 * Ticket fit: the investor can join the round (min ticket <= raise) and their
 * largest ticket is a meaningful share of the round (>= 5%).
 */
export function ticketFit(
  raiseUsd: number,
  i: Pick<MatchingInvestor, 'ticketMinUsd' | 'ticketMaxUsd'>,
): { code: 'ticket_fit' | 'raise_below_ticket' | 'raise_above_ticket'; penalty: number } {
  if (raiseUsd < i.ticketMinUsd) {
    const ratio = i.ticketMinUsd / Math.max(raiseUsd, 1);
    return { code: 'raise_below_ticket', penalty: Math.min(0.3, 0.1 * Math.log2(1 + ratio)) };
  }
  const neededShare = raiseUsd * MIN_MEANINGFUL_SHARE;
  if (i.ticketMaxUsd < neededShare) {
    const ratio = neededShare / Math.max(i.ticketMaxUsd, 1);
    return { code: 'raise_above_ticket', penalty: Math.min(0.3, 0.1 * Math.log2(1 + ratio)) };
  }
  return { code: 'ticket_fit', penalty: 0 };
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) throw new Error('vectors must have the same non-zero length');
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let k = 0; k < a.length; k++) {
    dot += a[k]! * b[k]!;
    na += a[k]! * a[k]!;
    nb += b[k]! * b[k]!;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

const STAGE_LABEL: Record<Stage, string> = {
  pre_seed: 'pre-seed',
  seed: 'seed',
  series_a: 'Series A',
  series_b_plus: 'Series B+',
};

/**
 * Scores one pair. Returns null when a strict filter fails. Embeddings are
 * used only when both sides carry `currentEmbeddingVersion` (ADR-004 amendment:
 * old and new embeddings are never compared).
 */
export function scorePair(
  s: MatchingStartup,
  i: MatchingInvestor,
  currentEmbeddingVersion?: string,
): MatchResult | null {
  if (failedStrictFilters(s, i).length > 0) return null;
  const reasons: MatchReason[] = [];

  const sectors = sharedSectors(s.sectors, i.sectors);
  reasons.push({ code: 'sector_match', text: `Invests in ${sectors.join(', ').replace(/_/g, ' ')}`, effect: 0 });
  reasons.push({ code: 'region_match', text: `Covers ${s.country.toUpperCase()}`, effect: 0 });

  let semantic = 0.5;
  const usable =
    currentEmbeddingVersion !== undefined &&
    s.embedding &&
    i.embedding &&
    s.embeddingVersion === currentEmbeddingVersion &&
    i.embeddingVersion === currentEmbeddingVersion;
  if (usable) {
    semantic = (cosineSimilarity(s.embedding!, i.embedding!) + 1) / 2;
    reasons.push({
      code: 'semantic_similarity',
      text: `Description is ${Math.round(semantic * 100)}% similar to this investor's focus and portfolio`,
      effect: 0,
    });
  }

  let score = semantic;

  const dist = stageDistance(s.stage, i.stages);
  if (dist === 0) {
    reasons.push({ code: 'stage_match', text: `Invests at ${STAGE_LABEL[s.stage]} stage`, effect: 0 });
  } else {
    const p = stagePenalty(dist);
    score -= p;
    reasons.push({
      code: 'stage_mismatch',
      text: `${STAGE_LABEL[s.stage]} is ${dist === 1 ? 'one stage' : `${dist} stages`} away from this investor's usual stages`,
      effect: -p,
    });
  }

  const ticket = ticketFit(s.raiseAmountUsd, i);
  if (ticket.code === 'ticket_fit') {
    reasons.push({ code: 'ticket_fit', text: "Raise fits this investor's usual ticket", effect: 0 });
  } else {
    score -= ticket.penalty;
    reasons.push({
      code: ticket.code,
      text:
        ticket.code === 'raise_above_ticket'
          ? "Raise is above this investor's usual ticket"
          : "Raise is below this investor's minimum ticket",
      effect: -ticket.penalty,
    });
  }

  if (s.hasValidBadge) {
    score += BADGE_BOOST;
    reasons.push({ code: 'investment_ready_badge', text: 'Holds a valid "Investment Ready" badge', effect: BADGE_BOOST });
  }

  return { startupId: s.id, investorId: i.id, score: Math.max(0, Math.min(1, round4(score))), reasons };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Ranks every startup that passes the strict filters for one investor, best first. Ties break on id for stable output. */
export function rankStartupsForInvestor(
  investor: MatchingInvestor,
  startups: readonly MatchingStartup[],
  currentEmbeddingVersion?: string,
): MatchResult[] {
  return startups
    .map((s) => scorePair(s, investor, currentEmbeddingVersion))
    .filter((m): m is MatchResult => m !== null)
    .sort((a, b) => b.score - a.score || a.startupId.localeCompare(b.startupId));
}

/**
 * Picks this week's matches: removes startups already introduced to the
 * investor and respects the weekly cap, counting matches already sent this week.
 */
export function selectWeeklyMatches(
  ranked: readonly MatchResult[],
  opts: { alreadySentThisWeek: number; previouslyIntroducedStartupIds: ReadonlySet<string>; cap?: number },
): MatchResult[] {
  const cap = opts.cap ?? WEEKLY_MATCH_CAP;
  const remaining = Math.max(0, cap - opts.alreadySentThisWeek);
  return ranked.filter((m) => !opts.previouslyIntroducedStartupIds.has(m.startupId)).slice(0, remaining);
}

export interface NoMatchReport {
  matchedInvestorCount: number;
  totalInvestorCount: number;
  /** How many investors each strict filter removed, most first. */
  strictFilterCounts: { filter: StrictFilter; investorsRemoved: number }[];
  /** Among investors that passed, how many had soft mismatches. */
  softMismatchCounts: { code: 'stage_mismatch' | 'raise_above_ticket' | 'raise_below_ticket'; investors: number }[];
  suggestions: string[];
}

/** Powers the "not matched yet" screen (PRD F-15). */
export function explainNoMatch(s: MatchingStartup, investors: readonly MatchingInvestor[]): NoMatchReport {
  const strict: Record<StrictFilter, number> = { sector: 0, region: 0 };
  const soft = { stage_mismatch: 0, raise_above_ticket: 0, raise_below_ticket: 0 };
  let matched = 0;
  for (const i of investors) {
    const failed = failedStrictFilters(s, i);
    failed.forEach((f) => strict[f]++);
    if (failed.length > 0) continue;
    matched++;
    if (stageDistance(s.stage, i.stages) > 0) soft.stage_mismatch++;
    const t = ticketFit(s.raiseAmountUsd, i);
    if (t.code !== 'ticket_fit') soft[t.code]++;
  }
  const strictFilterCounts = (Object.keys(strict) as StrictFilter[])
    .map((filter) => ({ filter, investorsRemoved: strict[filter] }))
    .filter((x) => x.investorsRemoved > 0)
    .sort((a, b) => b.investorsRemoved - a.investorsRemoved);
  const softMismatchCounts = (Object.keys(soft) as (keyof typeof soft)[])
    .map((code) => ({ code, investors: soft[code] }))
    .filter((x) => x.investors > 0)
    .sort((a, b) => b.investors - a.investors);

  const suggestions: string[] = [];
  if (strict.sector > 0) suggestions.push('Check your sectors: add any other sector your business genuinely serves.');
  if (strict.region > 0) suggestions.push('Few investors cover your country yet. We will alert you when one joins.');
  if (soft.raise_above_ticket > 0) suggestions.push("Your raise is large for most investors' tickets. Consider a smaller first close.");
  if (!s.hasValidBadge) suggestions.push('Take the investment-readiness check: badge holders are shown first.');
  suggestions.push('Look at grants and accelerator programmes, or join the next demo day.');

  return {
    matchedInvestorCount: matched,
    totalInvestorCount: investors.length,
    strictFilterCounts,
    softMismatchCounts,
    suggestions,
  };
}
