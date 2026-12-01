'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { api } from '@/lib/api';
import { ErrorText, useAction } from '@/lib/ui';

/** Stand-in for the Paystack checkout in development. It fires the same signed webhook Paystack would. */
function Pay() {
  const params = useSearchParams();
  const router = useRouter();
  const action = useAction();
  const reference = params.get('reference') ?? '';
  return (
    <main className="center">
      <div className="card" style={{ width: 'min(420px, 100%)' }}>
        <h1>Test payment</h1>
        <p className="muted small">Development only. Reference {reference}</p>
        <ErrorText error={action.error} />
        <button className="primary" disabled={action.busy} onClick={() => action.run(() => api(`/dev/payments/${encodeURIComponent(reference)}/complete`, { method: 'POST', auth: false }), () => router.replace('/payments/return'))}>
          Pay successfully
        </button>
      </div>
    </main>
  );
}

export default function DevPay() {
  return <Suspense><Pay /></Suspense>;
}
