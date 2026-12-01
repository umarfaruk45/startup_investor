import { describe, it, expect } from 'vitest';
import {
  money,
  percentageOf,
  addMoney,
  MoneyError,
  calculateSuccessFee,
  isIntroFeeEligible,
  FeeRateError,
  formatInvoiceNumber,
  addMonths,
} from '../src';

describe('money (ADR-015)', () => {
  it('rejects decimals, negatives and unsafe integers', () => {
    expect(() => money(10.5, 'NGN')).toThrow(MoneyError);
    expect(() => money(-1, 'NGN')).toThrow(MoneyError);
    expect(() => money(Number.MAX_SAFE_INTEGER + 2, 'USD')).toThrow(MoneyError);
  });

  it('refuses to add different currencies', () => {
    expect(() => addMoney(money(1, 'NGN'), money(1, 'USD'))).toThrow(MoneyError);
  });

  it('2% of a $300K round is $6,000 (PRD example)', () => {
    expect(percentageOf(money(30_000_000, 'USD'), 200)).toEqual(money(600_000, 'USD'));
  });

  it('rounds half up in minor units', () => {
    expect(percentageOf(money(25, 'NGN'), 200).amountMinor).toBe(1); // 0.5 -> 1
    expect(percentageOf(money(24, 'NGN'), 200).amountMinor).toBe(0); // 0.48 -> 0
  });

  it('stays exact for very large NGN amounts', () => {
    // ₦50 billion in kobo
    expect(percentageOf(money(5_000_000_000_000, 'NGN'), 300).amountMinor).toBe(150_000_000_000);
  });
});

describe('18-month attribution (D-42)', () => {
  const sent = new Date('2026-01-31T00:00:00Z');
  it('counts a round closed within 18 months of the intro', () => {
    expect(isIntroFeeEligible(sent, addMonths(sent, 18))).toBe(true);
  });
  it('does not count a round closed after 18 months', () => {
    expect(isIntroFeeEligible(sent, new Date(addMonths(sent, 18).getTime() + 24 * 3600 * 1000))).toBe(false);
  });
  it('counts an intro sent on the closing day (closing dates have no time)', () => {
    expect(isIntroFeeEligible(new Date('2026-12-01T11:15:00Z'), new Date('2026-12-01'))).toBe(true);
    expect(isIntroFeeEligible(new Date('2026-12-02T00:00:01Z'), new Date('2026-12-01'))).toBe(false);
  });
  it('does not count an intro sent after the round closed', () => {
    expect(isIntroFeeEligible(new Date('2026-03-01Z'), new Date('2026-02-01Z'))).toBe(false);
  });
});

describe('success fee calculation', () => {
  const closedAt = new Date('2026-12-01Z');
  const p = (investorId: string, usd: number, introSentAt: Date | null, investorConfirmed = true) => ({
    investorId,
    amount: money(usd * 100, 'USD'),
    introSentAt,
    investorConfirmed,
  });

  it('charges only introduced, confirmed investors within the window', () => {
    const r = calculateSuccessFee(
      [
        p('ours', 100_000, new Date('2026-06-01Z')),
        p('also-ours', 50_000, new Date('2026-09-01Z')),
        p('their-own', 150_000, null),
        p('stale', 50_000, new Date('2024-01-01Z')),
        p('unconfirmed', 25_000, new Date('2026-08-01Z'), false),
      ],
      closedAt,
      200,
      'USD',
    );
    expect(r.totalBase).toEqual(money(15_000_000, 'USD'));
    expect(r.totalFee).toEqual(money(300_000, 'USD'));
    expect(r.excluded.map((e) => e.reason).sort()).toEqual(['not_confirmed', 'not_introduced', 'outside_window']);
    expect(r.lines.reduce((a, l) => a + l.fee.amountMinor, 0)).toBe(r.totalFee.amountMinor);
  });

  it('only allows 1–3% (D-11)', () => {
    expect(() => calculateSuccessFee([], closedAt, 50, 'USD')).toThrow(FeeRateError);
    expect(() => calculateSuccessFee([], closedAt, 301, 'USD')).toThrow(FeeRateError);
    expect(calculateSuccessFee([], closedAt, 100, 'USD').totalFee.amountMinor).toBe(0);
  });

  it('formats invoice numbers in sequence', () => {
    expect(formatInvoiceNumber(2026, 42)).toBe('INV-2026-000042');
  });
});
