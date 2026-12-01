/**
 * Accelerator visibility (ADR-017, D-41). With consent: that startup's intros,
 * meetings and closed rounds. Without: cohort totals only, and only when at
 * least 5 startups contribute.
 */
export const MIN_AGGREGATE_GROUP = 5;

export interface StartupOutcome {
  startupId: string;
  introductions: number;
  meetings: number;
  roundsClosed: number;
}

export interface CohortView {
  /** Per-startup rows, only for startups that consented. */
  consented: StartupOutcome[];
  /** Totals over the whole cohort, or null if fewer than 5 startups contribute. */
  totals: { startups: number; introductions: number; meetings: number; roundsClosed: number } | null;
  hiddenStartups: number;
}

export function cohortView(
  outcomes: readonly StartupOutcome[],
  consentedStartupIds: ReadonlySet<string>,
  minGroup = MIN_AGGREGATE_GROUP,
): CohortView {
  const consented = outcomes.filter((o) => consentedStartupIds.has(o.startupId));
  const totals =
    outcomes.length >= minGroup
      ? {
          startups: outcomes.length,
          introductions: outcomes.reduce((a, o) => a + o.introductions, 0),
          meetings: outcomes.reduce((a, o) => a + o.meetings, 0),
          roundsClosed: outcomes.reduce((a, o) => a + o.roundsClosed, 0),
        }
      : null;
  return { consented, totals, hiddenStartups: outcomes.length - consented.length };
}
