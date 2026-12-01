'use client';

import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Card, ErrorText, Shell, useAction } from '@/lib/ui';

export default function Onboard() {
  const router = useRouter();
  const action = useAction();
  const pick = (role: string) => action.run(() => api('/me/onboard', { body: { role } }), () => router.replace('/'));
  return (
    <Shell>
      {() => (
        <Card title="How will you use the platform?">
          <ErrorText error={action.error} />
          <div className="grid2">
            <button onClick={() => pick('startup_owner')} disabled={action.busy}>
              <b>I’m raising for my startup</b>
              <div className="muted small">Free to join. Get matched with investors who fit.</div>
            </button>
            <button onClick={() => pick('investor')} disabled={action.busy}>
              <b>I invest in startups</b>
              <div className="muted small">Free. Up to 5 vetted matches a week.</div>
            </button>
          </div>
          <p className="muted small">Accelerators, reviewers and staff accounts are set up by our team.</p>
        </Card>
      )}
    </Shell>
  );
}
