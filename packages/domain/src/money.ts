/**
 * Money is always an integer in the smallest unit (kobo, cents) plus a
 * currency code. Never floats (ADR-015).
 */
export type Currency = 'NGN' | 'USD';
export const CURRENCIES: readonly Currency[] = ['NGN', 'USD'];

export interface Money {
  readonly amountMinor: number;
  readonly currency: Currency;
}

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function money(amountMinor: number, currency: Currency): Money {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new MoneyError(`amount must be a safe integer in minor units, got ${amountMinor}`);
  }
  if (amountMinor < 0) throw new MoneyError('amount cannot be negative');
  if (!CURRENCIES.includes(currency)) throw new MoneyError(`unsupported currency ${currency}`);
  return { amountMinor, currency };
}

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) throw new MoneyError(`cannot add ${a.currency} and ${b.currency}`);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function sumMoney(items: readonly Money[], currency: Currency): Money {
  return items.reduce((acc, m) => addMoney(acc, m), money(0, currency));
}

/** Basis points: 100 bps = 1%. Rounds half up, using BigInt so large rounds stay exact. */
export function percentageOf(amount: Money, basisPoints: number): Money {
  if (!Number.isInteger(basisPoints) || basisPoints < 0) {
    throw new MoneyError(`basis points must be a non-negative integer, got ${basisPoints}`);
  }
  const product = BigInt(amount.amountMinor) * BigInt(basisPoints);
  const result = (product + 5000n) / 10000n;
  return money(Number(result), amount.currency);
}

export function formatMoney(m: Money): string {
  const major = m.amountMinor / 100;
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: m.currency }).format(major);
}
