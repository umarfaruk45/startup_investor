'use client';

import { FormEvent, useState } from 'react';
import { api, fmtDate, label } from '@/lib/api';
import { Badge, Card, ErrorText, Me, Shell, Status, useAction, useLoad } from '@/lib/ui';

const STAGES = ['pre_seed', 'seed', 'series_a', 'series_b_plus'];
const DOCS: [string, string][] = [
  ['pitch_deck', 'Pitch deck'],
  ['financials', 'Financial statements or management accounts'],
  ['cap_table', 'Cap table'],
  ['company_registration', 'Company registration (CAC)'],
  ['key_contracts', 'Key contracts'],
];
const BADGE_MONTHS = 6;

export default function StartupPage() {
  return <Shell need={['startup_owner', 'startup_member']}>{(me) => <StartupHome me={me} />}</Shell>;
}

function StartupHome({ me }: { me: Me }) {
  const startup = useLoad(() => api('/startups/mine').catch((e) => (/no startup/.test(e.message) ? null : Promise.reject(e))), []);
  if (startup.loading && !startup.data) return <p className="muted">Loading…</p>;
  if (startup.error) return <ErrorText error={startup.error} />;
  if (!startup.data) {
    return (
      <>
        <h1>Create your startup profile</h1>
        <ProfileForm onSaved={startup.reload} />
      </>
    );
  }
  const s = startup.data;
  const badgeValid = s.badgePassedAt && new Date(s.badgePassedAt).getTime() + BADGE_MONTHS * 30.4 * 864e5 > Date.now();
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{s.name}</h1>
          <div className="row small muted">
            {label(s.stage)} · {s.country} · raising ${s.raiseAmountUsd.toLocaleString('en-US')}
            {badgeValid && <Badge tone="good">Investment Ready</Badge>}
            {!s.goodStanding && <Badge tone="bad">Account not in good standing</Badge>}
          </div>
        </div>
        <Verification me={me} />
      </div>
      <MatchStatus startupId={s.id} />
      <Introductions />
      <div className="grid2">
        <Readiness startupId={s.id} isOwner={me.roles.includes('startup_owner')} />
        <Consents startupId={s.id} />
      </div>
      <Card title="Profile">
        <ProfileForm initial={s} onSaved={startup.reload} />
      </Card>
    </>
  );
}

function Verification({ me }: { me: Me }) {
  const action = useAction();
  const [status, setStatus] = useState(me.verificationStatus);
  if (status === 'verified') return <Badge tone="good">Verified</Badge>;
  return (
    <div className="row">
      <Status s={status} />
      {status !== 'pending' && (
        <button onClick={() => action.run(async () => setStatus((await api('/me/verification', { method: 'POST' })).status))} disabled={action.busy}>
          Verify identity
        </button>
      )}
      <ErrorText error={action.error} />
    </div>
  );
}

function ProfileForm({ initial, onSaved }: { initial?: any; onSaved: () => void }) {
  const action = useAction();
  const [deckText, setDeckText] = useState('');
  const [prefill, setPrefill] = useState<any>(null);
  const v = { ...initial, ...prefill };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      name: f.get('name'),
      country: f.get('country'),
      sectors: String(f.get('sectors')).split(',').map((x) => x.trim()).filter(Boolean),
      stage: f.get('stage'),
      raiseAmountUsd: Number(f.get('raiseAmountUsd')),
      description: f.get('description'),
      tractionSummary: f.get('tractionSummary'),
      website: f.get('website') || null,
    };
    action.run(() => api(initial ? `/startups/${initial.id}` : '/startups', { method: initial ? 'PUT' : 'POST', body }), onSaved);
  };

  const fromDeck = () =>
    action.run(async () => {
      const r = await api('/startups/prefill-from-deck', { body: { text: deckText } });
      if (!r.fields) throw new Error('The AI service is not available right now. Please fill the form by hand.');
      setPrefill({
        name: r.fields.company_name || undefined,
        description: r.fields.one_line_description,
        sectors: r.fields.sectors,
        country: r.fields.country || undefined,
        stage: r.fields.stage !== 'unknown' ? r.fields.stage : undefined,
        raiseAmountUsd: r.fields.raise_amount_usd ?? undefined,
        tractionSummary: r.fields.traction_summary,
      });
    });

  return (
    <div className="stack">
      {!initial && (
        <Card title="Start from your deck (optional)">
          <p className="muted small">Paste the text of your pitch deck. AI suggests values for the form; you check them before saving.</p>
          <textarea value={deckText} onChange={(e) => setDeckText(e.target.value)} placeholder="Paste deck text…" />
          <div><button onClick={fromDeck} disabled={action.busy || !deckText.trim()}>Suggest from deck</button></div>
          {prefill && <div className="note">AI-suggested values are filled in below. Please check each one.</div>}
        </Card>
      )}
      <form className="form" onSubmit={submit} key={JSON.stringify(v)}>
        <label>Company name<input name="name" required defaultValue={v.name ?? ''} /></label>
        <label>Country (2-letter code)<input name="country" required maxLength={2} defaultValue={v.country ?? 'NG'} /></label>
        <label>Sectors (comma separated)<input name="sectors" required defaultValue={(v.sectors ?? []).join(', ')} /></label>
        <label>Stage<select name="stage" defaultValue={v.stage ?? 'pre_seed'}>{STAGES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></label>
        <label>Raising (USD)<input name="raiseAmountUsd" type="number" min={1000} required defaultValue={v.raiseAmountUsd ?? ''} /></label>
        <label>Website<input name="website" type="url" defaultValue={v.website ?? ''} /></label>
        <label className="full">What you do<textarea name="description" defaultValue={v.description ?? ''} /></label>
        <label className="full">Traction<textarea name="tractionSummary" defaultValue={v.tractionSummary ?? ''} /></label>
        <div className="full row">
          <button className="primary" disabled={action.busy}>{initial ? 'Save changes' : 'Create profile'}</button>
          <ErrorText error={action.error} />
        </div>
      </form>
    </div>
  );
}

function MatchStatus({ startupId }: { startupId: string }) {
  const r = useLoad(() => api(`/startups/${startupId}/match-status`), [startupId]);
  if (!r.data) return <ErrorText error={r.error} />;
  const d = r.data;
  if (d.status === 'not_eligible') {
    return <Card title="Matching paused"><p>{d.reason === 'verification_required' ? 'Verify your identity to start receiving introductions.' : 'Your account is not in good standing (an invoice is overdue). Matching resumes once it is settled.'}</p></Card>;
  }
  if (d.status === 'matchable') {
    return (
      <Card title="Matching">
        <p className="muted">{d.matchedInvestorCount} of {d.totalInvestorCount} investors fit your profile. Each investor sees at most 5 startups a week, so introductions arrive over time.</p>
      </Card>
    );
  }
  return (
    <Card title={<>Not matched yet <Badge tone="warn">No fitting investors</Badge></>}>
      <p className="muted">None of the {d.totalInvestorCount} active investors fit your profile today. What’s holding it back:</p>
      <ul className="reasons">
        {d.strictFilterCounts.map((c: any) => <li key={c.filter}>{c.investorsRemoved} investor(s) don’t cover your {c.filter}</li>)}
        {d.softMismatchCounts.map((c: any) => <li key={c.code}>{c.investors} investor(s): {label(c.code)}</li>)}
      </ul>
      <h3>What you can do</h3>
      <ul className="reasons">{d.suggestions.map((s: string) => <li key={s}>{s}</li>)}</ul>
    </Card>
  );
}

function Introductions() {
  const r = useLoad(() => api('/introductions'), []);
  const action = useAction();
  const move = (id: string, status: string) => action.run(() => api(`/introductions/${id}/progress`, { body: { status } }), r.reload);
  return (
    <Card title="Introductions">
      <ErrorText error={r.error ?? action.error} />
      {r.data?.length === 0 && <p className="muted">Introductions appear here once an investor accepts.</p>}
      {!!r.data?.length && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Investor</th><th>Status</th><th>Accepted</th><th></th></tr></thead>
            <tbody>
              {r.data.map((i: any) => (
                <tr key={i.id}>
                  <td>{i.investorName}</td>
                  <td><Status s={i.status} /></td>
                  <td>{fmtDate(i.respondedAt)}</td>
                  <td className="row">
                    {i.status === 'accepted' && <button onClick={() => move(i.id, 'meeting_booked')} disabled={action.busy}>Meeting booked</button>}
                    {i.status === 'meeting_booked' && <button onClick={() => move(i.id, 'meeting_held')} disabled={action.busy}>Meeting held</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Readiness({ startupId, isOwner }: { startupId: string; isOwner: boolean }) {
  const checks = useLoad(() => api('/readiness-checks'), []);
  const docs = useLoad(() => api(`/documents/startup/${startupId}`), [startupId]);
  const action = useAction();
  const [consent, setConsent] = useState(true);
  const current = checks.data?.[0];
  const reload = () => {
    checks.reload();
    docs.reload();
  };

  const buy = () => action.run(async () => {
    const r = await api('/readiness-checks', { body: { startupId, aiConsent: consent } });
    window.location.href = r.authorizationUrl;
  });
  const upload = (type: string, file: File) => {
    const form = new FormData();
    form.set('startupId', startupId);
    form.set('type', type);
    form.set('readinessCheckId', current.id);
    form.set('file', file);
    action.run(() => api('/documents', { form }), reload);
  };

  const accepting = current && ['paid', 'recheck_requested'].includes(current.status);
  const docsFor = (type: string) => (docs.data ?? []).filter((d: any) => d.readinessCheckId === current?.id && d.type === type);

  return (
    <Card title="Investment-readiness check">
      <ErrorText error={checks.error ?? action.error} />
      {!current || current.status === 'cancelled' ? (
        <div className="stack">
          <p className="muted">A reviewer checks your team, market, traction, financials, legal and cap table, and your ask. You get a score, a gap report, and the “Investment Ready” badge if you pass. Badge holders are shown to investors first.</p>
          <p className="muted small">The badge means you are prepared. It is not a promise of funding or a recommendation to invest.</p>
          <label className="row" style={{ display: 'flex' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            Let AI do a first pass on my documents for missing items (you can withdraw this later)
          </label>
          {isOwner && <div><button className="primary" onClick={buy} disabled={action.busy}>Buy a readiness check</button></div>}
        </div>
      ) : (
        <div className="stack">
          <div className="row"><Status s={current.status} />{current.dueAt && <span className="muted small">Result due by {fmtDate(current.dueAt)}</span>}</div>
          {accepting && (
            <div className="stack">
              <p className="muted small">Upload each document (PDF, PPTX, XLSX, DOCX, PNG or JPG, up to 25 MB).{current.status === 'recheck_requested' && ' Replace what you fixed, then submit.'}</p>
              {DOCS.map(([type, name]) => (
                <div key={type} className="row" style={{ justifyContent: 'space-between' }}>
                  <span>{name} {docsFor(type).map((d: any) => <Status key={d.id} s={d.scanStatus} />)}</span>
                  <input type="file" style={{ width: 'auto' }} accept=".pdf,.pptx,.xlsx,.docx,.png,.jpg,.jpeg" onChange={(e) => e.target.files?.[0] && upload(type, e.target.files[0])} disabled={action.busy} />
                </div>
              ))}
              {current.status === 'recheck_requested' && <button className="primary" onClick={() => action.run(() => api(`/readiness-checks/${current.id}/submit-recheck`, { method: 'POST' }), reload)}>Submit for re-check</button>}
            </div>
          )}
          {current.scorePercent != null && <p><b>Score: {current.scorePercent}%</b></p>}
          {current.report && <div className="note" style={{ whiteSpace: 'pre-wrap' }}>{current.report}</div>}
          {isOwner && (
            <div className="row">
              {current.status === 'not_passed' && !current.recheckUsed && <button onClick={() => action.run(() => api(`/readiness-checks/${current.id}/recheck`, { method: 'POST' }), reload)}>Request free re-check</button>}
              {['paid', 'documents_uploaded', 'ai_prechecked', 'reviewer_assigned'].includes(current.status) && (
                <button className="danger" onClick={() => confirm('Cancel and get a full refund?') && action.run(() => api(`/readiness-checks/${current.id}/cancel`, { method: 'POST' }), reload)}>Cancel for a refund</button>
              )}
              {current.aiConsentAt && !current.aiConsentWithdrawnAt && !['passed', 'not_passed', 'cancelled'].includes(current.status) && (
                <button onClick={() => action.run(() => api(`/readiness-checks/${current.id}/withdraw-ai-consent`, { method: 'POST' }), reload)}>Withdraw AI consent</button>
              )}
              {['passed', 'not_passed'].includes(current.status) && (current.recheckUsed || current.status === 'passed') && <button onClick={buy}>Book a new check</button>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Consents({ startupId }: { startupId: string }) {
  const r = useLoad(() => api(`/consents/${startupId}`), [startupId]);
  const action = useAction();
  return (
    <Card title="Accelerator access">
      <p className="muted small">Accelerators you joined can see your introductions, meetings and closed rounds only if you allow it. They never see your documents or messages.</p>
      <ErrorText error={r.error ?? action.error} />
      {r.data?.length === 0 && <p className="muted">You’re not in an accelerator cohort.</p>}
      {r.data?.map((c: any) => {
        const on = c.grantedAt && !c.withdrawnAt;
        return (
          <div key={c.organisationId} className="row" style={{ justifyContent: 'space-between' }}>
            <span>{c.name} {on ? <Badge tone="good">Sharing</Badge> : <Badge>Not sharing</Badge>}</span>
            <button onClick={() => action.run(() => api(`/consents/${startupId}`, { body: { organisationId: c.organisationId, granted: !on } }), r.reload)} disabled={action.busy}>
              {on ? 'Stop sharing' : 'Share my progress'}
            </button>
          </div>
        );
      })}
    </Card>
  );
}
