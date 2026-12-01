import { ProviderTransaction } from '@sip/domain';

export interface InitPaymentInput {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  metadata: Record<string, unknown>;
  callbackUrl: string;
}

export interface PaymentProvider {
  readonly name: 'paystack' | 'dev';
  initialize(input: InitPaymentInput): Promise<{ authorizationUrl: string }>;
  refund(reference: string): Promise<void>;
  listTransactions(from: Date, to: Date): Promise<ProviderTransaction[]>;
}

/** Paystack (NGN) first (ADR-020). Stripe (USD) comes in Phase 2 behind the same interface. */
export class PaystackProvider implements PaymentProvider {
  readonly name = 'paystack' as const;
  constructor(private readonly secretKey: string) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`https://api.paystack.co${path}`, {
      ...init,
      headers: { authorization: `Bearer ${this.secretKey}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json()) as { status: boolean; message: string; data: T };
    if (!res.ok || !body.status) throw new Error(`Paystack ${path} failed: ${body.message}`);
    return body.data;
  }

  async initialize(i: InitPaymentInput) {
    const data = await this.call<{ authorization_url: string }>('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: i.email,
        amount: i.amountMinor, // Paystack takes kobo
        currency: i.currency,
        reference: i.reference,
        callback_url: i.callbackUrl,
        metadata: i.metadata,
      }),
    });
    return { authorizationUrl: data.authorization_url };
  }

  async refund(reference: string) {
    await this.call('/refund', { method: 'POST', body: JSON.stringify({ transaction: reference }) });
  }

  async listTransactions(from: Date, to: Date): Promise<ProviderTransaction[]> {
    const out: ProviderTransaction[] = [];
    for (let page = 1; page < 50; page++) {
      const data = await this.call<{ reference: string; amount: number; currency: string; status: string }[]>(
        `/transaction?perPage=100&page=${page}&from=${from.toISOString()}&to=${to.toISOString()}`,
      );
      out.push(...data.map((t) => ({ reference: t.reference, amountMinor: t.amount, currency: t.currency, status: t.status })));
      if (data.length < 100) break;
    }
    return out;
  }
}

/** Development stand-in: "paying" is a button in the web app that fires a simulated webhook. */
export class DevPaymentProvider implements PaymentProvider {
  readonly name = 'dev' as const;
  readonly refunds: string[] = [];
  constructor(private readonly webUrl: string) {}
  async initialize(i: InitPaymentInput) {
    return { authorizationUrl: `${this.webUrl}/dev/pay?reference=${encodeURIComponent(i.reference)}` };
  }
  async refund(reference: string) {
    this.refunds.push(reference);
  }
  async listTransactions(): Promise<ProviderTransaction[]> {
    return [];
  }
}
