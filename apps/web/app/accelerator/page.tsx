'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { Card, ErrorText, Shell, useAction, useLoad } from '@/lib/ui';

export default function AcceleratorPage() {
  return <Shell need={['accelerator_admin', 'accelerator_member']}>{(me) => <Accelerator isAdmin={me.roles.includes('accelerator_admin')} />}</Shell>;
}

function Accelerator({ isAdmin }: { isAdmin: boolean }) {
  const orgs = useLoad(() => api('/organisations/mine'), []);
  const org = orgs.data?.[0];
  const cohorts = useLoad(async () => (org ? api(`/organisations/${org.id}/cohorts`) : []), [org?.id]);
  const [cohortId, setCohortId] = useState<string | null>(null);
  const action = useAction();
  const selected = cohortId ?? cohorts.data?.[0]?.id ?? null;

  if (orgs.data && !org) return <p className="muted">Your account is not linked to an accelerator yet.</p>;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{org?.name ?? 'Cohorts'}</h1>
          <p className="muted">Introductions, meetings and rounds for your cohorts.</p>
        </div>
        <div className="row">
          <select value={selected ?? ''} onChange={(e) => setCohortId(e.target.value)} style={{ width: 'auto' }}>
            {(cohorts.data ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name} ({c.programmeYear})</option>)}
          </select>
          {isAdmin && org && (
            <button onClick={() => {
              const name = prompt('Cohort name');
              if (name) action.run(() => api(`/organisations/${org.id}/cohorts`, { body: { name, programmeYear: new Date().getFullYear() } }), cohorts.reload);
            }}>New cohort</button>
          )}
        </div>
      </div>
      <ErrorText error={orgs.error ?? cohorts.error ?? action.error} />
      {selected && <Dashboard cohortId={selected} isAdmin={isAdmin} />}
    </>
  );
}

function Dashboard({ cohortId, isAdmin }: { cohortId: string; isAdmin: boolean }) {
  const d = useLoad(() => api(`/organisations/cohorts/${cohortId}/dashboard`), [cohortId]);
  const action = useAction();
  if (!d.data) return <ErrorText error={d.error} />;
  const { totals, consented, hiddenStartups } = d.data;
  return (
    <>
      <div className="kpis">
        <div className="kpi"><span className="muted small">Startups</span><b>{totals?.startups ?? '—'}</b></div>
        <div className="kpi"><span className="muted small">Introductions</span><b>{totals?.introductions ?? '—'}</b></div>
        <div className="kpi"><span className="muted small">Meetings</span><b>{totals?.meetings ?? '—'}</b></div>
        <div className="kpi"><span className="muted small">Rounds closed</span><b>{totals?.roundsClosed ?? '—'}</b></div>
      </div>
      {!totals && <div className="note">Cohort totals appear once at least 5 startups are in the cohort, so no single startup can be identified.</div>}
      <Card title="Startups sharing their progress">
        {consented.length === 0 && <p className="muted">No founder has chosen to share yet. Founders control this from their own page.</p>}
        {consented.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Startup</th><th>Introductions</th><th>Meetings</th><th>Rounds closed</th></tr></thead>
              <tbody>
                {consented.map((c: any) => (
                  <tr key={c.startupId}><td>{c.name}</td><td className="num">{c.introductions}</td><td className="num">{c.meetings}</td><td className="num">{c.roundsClosed}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hiddenStartups > 0 && <p className="muted small">{hiddenStartups} startup(s) in this cohort are not sharing.</p>}
        {isAdmin && (
          <div>
            <ErrorText error={action.error} />
            <button onClick={() => {
              const startupId = prompt('Startup ID to add to this cohort');
              if (startupId) action.run(() => api(`/organisations/cohorts/${cohortId}/startups`, { body: { startupId } }), d.reload);
            }}>Add startup</button>
          </div>
        )}
      </Card>
    </>
  );
}
