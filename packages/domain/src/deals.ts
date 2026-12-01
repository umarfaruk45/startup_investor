import { defineMachine } from './state-machine';
import { addMonths } from './dates';
import { Money, money, percentageOf, sumMoney, Currency } from './money';

/** Success-fee deal tracking (ADR-015, D-11, D-42). */
export const DEAL_STATUSES = ['reported', 'investor_confirmed', 'invoiced', 'paid', 'disputed', 'cancelled'] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export const dealMachine = defineMachine<DealStatus>('deal', {
  reported: ['investor_confirmed', 'disputed', 'cancelled'],
  investor_confirmed: ['invoiced', 'disputed'],
  invoiced: ['paid', 'disputed', 'cancelled'],
  paid: [],
  // Resolved disputes go back to the right state, or the deal is cancelled.
  disputed: ['reported', 'investor_confirmed', 'invoiced', 'cancelled'],
  cancelled: [],
});

export const ATTRIBUTION_MONTHS = 18;
/** D-11: 1–3%. D-17 (fixed vs sliding rate) is still open, so the rate is a parameter. */
export const MIN_FEE_BPS = 100;
export const MAX_FEE_BPS = 300;
export const DEFAULT_FEE_BPS = 200;

export class FeeRateError extends Error {}

export function assertFeeRate(bps: number): void {
  if (!Number.isInteger(bps) || bps < MIN_FEE_BPS || bps > MAX_FEE_BPS) {
    throw new FeeRateError(`fee rate must be an integer between ${MIN_FEE_BPS} and ${MAX_FEE_BPS} bps, got ${bps}`);
  }
}

/**
 * An introduction earns a fee only if it was sent before the round closed and
 * the round closed within 18 months of the intro being sent.
 */
export function isIntroFeeEligible(introSentAt: Date, roundClosedAt: Date): boolean {
  // Compare calendar days (UTC): founders report a closing date, not a time,
  // so an intro sent on the closing day itself still counts.
  const introDay = utcDay(introSentAt);
  const closeDay = utcDay(roundClosedAt);
  if (introDay > closeDay) return false;
  return closeDay <= utcDay(addMonths(introSentAt, ATTRIBUTION_MONTHS));
}

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export interface DealParticipation {
  investorId: string;
  amount: Money;
  /** When the platform's introduction to this investor was sent; null = not introduced by us. */
  introSentAt: Date | null;
  investorConfirmed: boolean;
}

export interface FeeLine {
  investorId: string;
  base: Money;
  fee: Money;
}

export interface FeeCalculation {
  rateBps: number;
  lines: FeeLine[];
  excluded: { investorId: string; reason: 'not_introduced' | 'outside_window' | 'not_confirmed' }[];
  totalBase: Money;
  totalFee: Money;
}

/**
 * Fee = rate × money from introduced, confirmed investors within the window.
 * The fee is calculated per line and summed, so each line on the invoice adds up.
 */
export function calculateSuccessFee(
  participations: readonly DealParticipation[],
  roundClosedAt: Date,
  rateBps: number,
  currency: Currency,
): FeeCalculation {
  assertFeeRate(rateBps);
  const lines: FeeLine[] = [];
  const excluded: FeeCalculation['excluded'] = [];
  for (const p of participations) {
    if (p.amount.currency !== currency) throw new Error(`participation currency ${p.amount.currency} != deal currency ${currency}`);
    if (!p.introSentAt) excluded.push({ investorId: p.investorId, reason: 'not_introduced' });
    else if (!isIntroFeeEligible(p.introSentAt, roundClosedAt)) excluded.push({ investorId: p.investorId, reason: 'outside_window' });
    else if (!p.investorConfirmed) excluded.push({ investorId: p.investorId, reason: 'not_confirmed' });
    else lines.push({ investorId: p.investorId, base: p.amount, fee: percentageOf(p.amount, rateBps) });
  }
  return {
    rateBps,
    lines,
    excluded,
    totalBase: sumMoney(lines.map((l) => l.base), currency),
    totalFee: lines.length ? sumMoney(lines.map((l) => l.fee), currency) : money(0, currency),
  };
}

/** INV-2026-000042 */
export function formatInvoiceNumber(year: number, sequence: number): string {
  return `INV-${year}-${String(sequence).padStart(6, '0')}`;
}
