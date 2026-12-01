'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ErrorText, useAction } from '@/lib/ui';

const REASONS: [string, string][] = [
  ['sector_not_a_fit', 'Sector is not a fit'],
  ['stage_not_a_fit', 'Stage is not a fit'],
  ['ticket_not_a_fit', 'Raise or ticket size is not a fit'],
  ['traction_too_early', 'Too early on traction'],
  ['team', 'Team'],
  ['no_capacity_now', 'No capacity right now'],
  ['other', 'Other'],
];

/**
 * One-click page from the weekly email (ADR-022). Opening the link only shows
 * what will happen; the button sends the POST, so mail scanners that open
 * links can't accept or decline by accident. No login needed.
 */
export default function IntroLink({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [info, setInfo] = useState<{ valid: boolean; action?: string; startupName?: string; reason?: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const action = useAction();

  useEffect(() => {
    api(`/intro-links/${encodeURIComponent(token)}`, { auth: false }).then(setInfo).catch((e) => setInfo({ valid: false, reason: e.message }));
  }, [token]);

  const submit = () =>
    action.run(async () => {
      const r = await api(`/intro-links/${encodeURIComponent(token)}`, { auth: false, body: reason ? { reason } : {} });
      setDone(r.status);
    });

  return (
    <main className="center">
      <div className="card" style={{ width: 'min(460px, 100%)' }}>
        {!info && <p className="muted">Checking your link…</p>}
        {info && !info.valid && !done && (
          <>
            <h1>This link can’t be used</h1>
            <p className="muted">
              {info.reason === 'expired' ? 'It has expired (links last 14 days).' : info.reason === 'already_answered' ? 'This introduction has already been answered.' : 'It is not valid.'} You can still answer from your matches page after signing in.
            </p>
          </>
        )}
        {info?.valid && !done && (
          <>
            <h1>{info.action === 'accept' ? `Accept introduction to ${info.startupName}?` : `Decline ${info.startupName}?`}</h1>
            {info.action === 'accept' ? (
              <p className="muted">We’ll email you and the founder so you can book a meeting.</p>
            ) : (
              <label>
                Reason (optional, helps us improve your matches)
                <select value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Prefer not to say</option>
                  {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            )}
            <ErrorText error={action.error} />
            <button className="primary" onClick={submit} disabled={action.busy}>
              {info.action === 'accept' ? 'Accept introduction' : 'Decline'}
            </button>
          </>
        )}
        {done && (
          <>
            <h1>{done === 'accepted' ? 'Introduction accepted' : 'Thanks, noted'}</h1>
            <p className="muted">{done === 'accepted' ? 'Check your inbox for the founder’s details.' : 'We’ll use your feedback to improve next week’s matches.'}</p>
          </>
        )}
      </div>
    </main>
  );
}
