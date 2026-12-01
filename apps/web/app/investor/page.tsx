'use client';

import { FormEvent, useState } from 'react';
import { api, fmtDate, label } from '@/lib/api';
import { Card, ErrorText, Shell, Status, useAction, useLoad } from '@/lib/ui';

const STAGES = ['pre_seed', 'seed', 'series_a', 'series_b_plus'];
const REASONS = ['sector_not_a_fit', 'stage_not_a_fit', 'ticket_not_a_fit', 'traction_too_early', 'team', 'no_capacity_now', 'other'];
const NEXT: Record<string, [string, string][]> = {
  accepted: [['meeting_booked', 'Meeting booked'], ['passed', 'Pass']],
  meeting_booked: [['meeting_held', 'Meeting held'], ['passed', 'Pass']],
  meeting_held: [['due_diligence', 'Due diligence'], ['term_sheet', 'Term sheet'], ['passed', 'Pass']],
  due_diligence: [['term_sheet', 'Term sheet'], ['passed', 'Pass']],
  term_sheet: [['closed', 'Invested'], ['passed', 'Pass']],
};

export default function InvestorPage() {
  return <Shell need={['investor', 'investor_team']}>{() => <InvestorHome />}</Shell>;
}

function InvestorHome() {
  const profile = useLoad(() => api('/investors/me').catch((e) => (/no investor/.test(e.message) ? null : Promise.reject(e))), []);
  const intros = useLoad(() => api('/introductions'), []);
  if (profile.loading && !profile.data) return <p className="muted">Loading…</p>;
  const pending = intros.data?.filter((i: any) => i.status === 'sent') ?? [];
  const active = intros.data?.filter((i: any) => i.status !== 'sent') ?? [];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your matches</h1>
          <p className="muted">Up to 5 new startups each Monday, each with the reasons it fits.</p>
        </div>
      </div>
      {!profile.data && <div className="note">Set your criteria below to start receiving matches.</div>}
      <ErrorText error={intros.error} />
      <Card title={`This week (${pending.length})`}>
        {pending.length === 0 && <p className="muted">Nothing waiting. New matches arrive on Monday.</p>}
        {pending.map((i: any) => <MatchCard key={i.id} intro={i} onDone={intros.reload} />)}
      </Card>
      <Card title="Pipeline">
        {active.length === 0 ? <p className="muted">Accepted introductions show here.</p> : <Pipeline rows={active} onDone={intros.reload} />}
      </Card>
      <Card title="Your criteria">
        <CriteriaForm initial={profile.data} onSaved={profile.reload} />
      </Card>
    </>
  );
}

function MatchCard({ intro, onDone }: { intro: any; onDone: () => void }) {
  const action = useAction();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <div className="match">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>{intro.startupName}</h3>
        <span className="muted small num">Fit {Math.round(intro.score * 100)}%</span>
      </div>
      <ul className="reasons small">
        {intro.reasons.map((r: any) => <li key={r.code} className={r.effect < 0 ? 'neg' : ''}>{r.text}</li>)}
      </ul>
      <ErrorText error={action.error} />
      {!declining ? (
        <div className="row">
          <button className="primary" disabled={action.busy} onClick={() => action.run(() => api(`/introductions/${intro.id}/accept`, { method: 'POST' }), onDone)}>Accept introduction</button>
          <button disabled={action.busy} onClick={() => setDeclining(true)}>Decline</button>
        </div>
      ) : (
        <div className="row">
          <select value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: 'auto' }}>
            <option value="">Reason (optional)</option>
            {REASONS.map((r) => <option key={r} value={r}>{label(r)}</option>)}
          </select>
          <button disabled={action.busy} onClick={() => action.run(() => api(`/introductions/${intro.id}/decline`, { body: reason ? { reason } : {} }), onDone)}>Confirm decline</button>
          <button className="link" onClick={() => setDeclining(false)}>Back</button>
        </div>
      )}
    </div>
  );
}

function Pipeline({ rows, onDone }: { rows: any[]; onDone: () => void }) {
  const action = useAction();
  return (
    <div className="table-wrap">
      <ErrorText error={action.error} />
      <table>
        <thead><tr><th>Startup</th><th>Status</th><th>Answered</th><th>Update</th></tr></thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id}>
              <td>{i.startupName}</td>
              <td><Status s={i.status} /></td>
              <td>{fmtDate(i.respondedAt)}</td>
              <td className="row">
                {(NEXT[i.status] ?? []).map(([s, l]) => (
                  <button key={s} disabled={action.busy} onClick={() => action.run(() => api(`/introductions/${i.id}/progress`, { body: { status: s } }), onDone)}>{l}</button>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CriteriaForm({ initial, onSaved }: { initial: any; onSaved: () => void }) {
  const action = useAction();
  const v = initial ?? {};
  const list = (s: FormDataEntryValue | null) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    action.run(
      () =>
        api('/investors/me', {
          method: 'PUT',
          body: {
            displayName: f.get('displayName'),
            firm: f.get('firm') || null,
            sectors: list(f.get('sectors')),
            regions: list(f.get('regions')).map((r) => r.toUpperCase()),
            stages: f.getAll('stages'),
            ticketMinUsd: Number(f.get('ticketMinUsd')),
            ticketMaxUsd: Number(f.get('ticketMaxUsd')),
            thesis: f.get('thesis'),
            portfolio: f.get('portfolio'),
          },
        }),
      onSaved,
    );
  };
  return (
    <form className="form" onSubmit={submit}>
      <label>Name shown to founders<input name="displayName" required defaultValue={v.displayName ?? ''} /></label>
      <label>Firm or network<input name="firm" defaultValue={v.firm ?? ''} /></label>
      <label>Sectors (comma separated)<input name="sectors" required defaultValue={(v.sectors ?? []).join(', ')} placeholder="fintech, health_tech" /></label>
      <label>Regions or countries<input name="regions" required defaultValue={(v.regions ?? ['WEST_AFRICA']).join(', ')} placeholder="NG, WEST_AFRICA, AFRICA" /></label>
      <label>Smallest ticket (USD)<input name="ticketMinUsd" type="number" required defaultValue={v.ticketMinUsd ?? 25000} /></label>
      <label>Largest ticket (USD)<input name="ticketMaxUsd" type="number" required defaultValue={v.ticketMaxUsd ?? 100000} /></label>
      <fieldset className="full row" style={{ border: 'none', padding: 0 }}>
        {STAGES.map((s) => (
          <label key={s} className="row" style={{ display: 'flex' }}>
            <input type="checkbox" name="stages" value={s} style={{ width: 'auto' }} defaultChecked={(v.stages ?? ['pre_seed', 'seed']).includes(s)} /> {label(s)}
          </label>
        ))}
      </fieldset>
      <label className="full">Thesis<textarea name="thesis" defaultValue={v.thesis ?? ''} /></label>
      <label className="full">Portfolio<textarea name="portfolio" defaultValue={v.portfolio ?? ''} /></label>
      <div className="full row">
        <button className="primary" disabled={action.busy}>Save criteria</button>
        <ErrorText error={action.error} />
      </div>
    </form>
  );
}
