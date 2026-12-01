'use client';

import { useState } from 'react';
import { api, fmtDate, label } from '@/lib/api';
import { Badge, Card, ErrorText, Shell, useAction, useLoad } from '@/lib/ui';

export default function AdminPage() {
  return <Shell need={['admin']}>{() => <Admin />}</Shell>;
}

const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);

function Admin() {
  const report = useLoad(() => api('/admin/reports/weekly?weeks=8'), []);
  const verifications = useLoad(() => api('/admin/verifications'), []);
  const audit = useLoad(() => api('/admin/audit-log'), []);
  const action = useAction();
  const [last, setLast] = useState<string | null>(null);
  const latest = report.data?.reports.at(-1);

  const decide = (userId: string, result: 'verified' | 'failed') => {
    const reference = prompt(`Reference for this check (e.g. BVN/NIN/CAC lookup ID)`);
    if (reference) action.run(() => api(`/admin/verifications/${userId}`, { body: { result, reference } }), verifications.reload);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Operations</h1>
          <p className="muted">North Star: accepted introductions that become meetings, each week.</p>
        </div>
        <div className="row">
          <button onClick={() => action.run(async () => setLast(JSON.stringify(await api('/admin/matching/run-weekly', { method: 'POST' }))), report.reload)} disabled={action.busy}>Run this week’s matching</button>
          <button onClick={() => action.run(async () => setLast(JSON.stringify(await api('/admin/matching/reembed', { method: 'POST' }))))} disabled={action.busy}>Refresh embeddings</button>
          <button onClick={() => action.run(async () => setLast(JSON.stringify(await api('/admin/maintenance/run', { method: 'POST' }))))} disabled={action.busy}>Run daily jobs</button>
        </div>
      </div>
      <ErrorText error={action.error ?? report.error} />
      {last && <div className="note small">{last}</div>}
      {latest && (
        <div className="kpis">
          <div className="kpi"><span className="muted small">Meetings held this week</span><b>{latest.meetingsHeld}</b></div>
          <div className="kpi"><span className="muted small">Intros sent</span><b>{latest.introsSent}</b></div>
          <div className="kpi"><span className="muted small">Acceptance rate</span><b>{pct(latest.acceptanceRate)}</b></div>
          <div className="kpi"><span className="muted small">Intro → meeting</span><b>{pct(latest.sentToMeetingRate)}</b></div>
          <div className="kpi"><span className="muted small">Active investors</span><b>{latest.activeInvestors}</b></div>
        </div>
      )}
      <Card title={<>Last 8 weeks {report.data && (report.data.phaseGateMet ? <Badge tone="good">15% for 4 weeks: met</Badge> : <Badge tone="warn">15% for 4 weeks: not yet</Badge>)}</>}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Week of</th><th>Sent</th><th>Accepted</th><th>Declined</th><th>Acceptance</th><th>Intro → meeting</th><th>Meetings held</th></tr></thead>
            <tbody>
              {report.data?.reports.map((r: any) => (
                <tr key={r.weekStart} className="num">
                  <td>{fmtDate(r.weekStart)}</td><td>{r.introsSent}</td><td>{r.introsAccepted}</td><td>{r.introsDeclined}</td>
                  <td>{pct(r.acceptanceRate)}</td><td>{pct(r.sentToMeetingRate)}</td><td>{r.meetingsHeld}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title={`Identity checks waiting (${verifications.data?.length ?? 0})`}>
        <p className="muted small">Manual checks until a KYC/KYB provider is chosen (D-33): BVN or NIN for people, CAC for companies.</p>
        {verifications.data?.map((u: any) => (
          <div key={u.id} className="row" style={{ justifyContent: 'space-between' }}>
            <span>{u.name} · {u.email} · {u.roles.map(label).join(', ')}</span>
            <span className="row">
              <button className="primary" onClick={() => decide(u.id, 'verified')}>Verified</button>
              <button className="danger" onClick={() => decide(u.id, 'failed')}>Failed</button>
            </span>
          </div>
        ))}
      </Card>
      <Card title="Audit log (latest 200)">
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Action</th><th>Entity</th></tr></thead>
            <tbody>
              {audit.data?.map((a: any) => (
                <tr key={a.id}><td>{new Date(a.at).toLocaleString('en-GB')}</td><td>{a.action}</td><td className="small">{a.entityType} {a.entityId.slice(0, 8)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
