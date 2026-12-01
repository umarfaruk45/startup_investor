import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Paystack signs webhook bodies with HMAC-SHA512 of the raw body using the
 * secret key, sent in the `x-paystack-signature` header (hex).
 */
export function verifyPaystackSignature(rawBody: Buffer | string, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(createHmac('sha512', secret).update(rawBody).digest('hex'));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export interface ProviderTransaction {
  reference: string;
  amountMinor: number;
  currency: string;
  status: 'success' | 'failed' | 'pending' | string;
}

export interface LedgerPayment {
  providerReference: string;
  amountMinor: number;
  currency: string;
  status: 'succeeded' | 'failed' | 'pending';
}

export type ReconciliationIssue =
  | { kind: 'missing_in_ledger'; reference: string }
  | { kind: 'missing_at_provider'; reference: string }
  | { kind: 'amount_mismatch'; reference: string; ledger: number; provider: number }
  | { kind: 'status_mismatch'; reference: string; ledger: string; provider: string };

/** Daily check (ADR-020): compare our billing records with the provider's list; flag differences for finance. */
export function reconcile(ledger: readonly LedgerPayment[], provider: readonly ProviderTransaction[]): ReconciliationIssue[] {
  const issues: ReconciliationIssue[] = [];
  const byRef = new Map(ledger.map((l) => [l.providerReference, l]));
  const seen = new Set<string>();
  for (const t of provider) {
    seen.add(t.reference);
    const l = byRef.get(t.reference);
    if (!l) {
      if (t.status === 'success') issues.push({ kind: 'missing_in_ledger', reference: t.reference });
      continue;
    }
    if (l.amountMinor !== t.amountMinor || l.currency !== t.currency) {
      issues.push({ kind: 'amount_mismatch', reference: t.reference, ledger: l.amountMinor, provider: t.amountMinor });
    }
    const providerOk = t.status === 'success';
    if (providerOk !== (l.status === 'succeeded')) {
      issues.push({ kind: 'status_mismatch', reference: t.reference, ledger: l.status, provider: t.status });
    }
  }
  for (const l of ledger) {
    if (!seen.has(l.providerReference) && l.status === 'succeeded') {
      issues.push({ kind: 'missing_at_provider', reference: l.providerReference });
    }
  }
  return issues;
}
