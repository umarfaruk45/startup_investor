'use client';

import { FormEvent, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { Badge, Card, ErrorText, Me, Shell, Status, useAction, useLoad } from '@/lib/ui';

export default function ReviewPage() {
  return <Shell need={['reviewer', 'admin']}>{(me) => <Queue me={me} />}</Shell>;
}

function Queue({ me }: { me: Me }) {
  const list = useLoad(() => api('/readiness-checks'), []);
  const [open, setOpen] = useState<string | null>(null);
  const active = (list.data ?? []).filter((c: any) => ['reviewer_assigned', 'in_review'].includes(c.status));
  const rest = (list.data ?? []).filter((c: any) => !['reviewer_assigned', 'in_review'].includes(c.status));
  return (
    <>
      <h1>Readiness reviews</h1>
      <ErrorText error={list.error} />
      <Card title={`To review (${active.length})`}>
        {active.length === 0 && <p className="muted">No checks waiting for you.</p>}
        <Rows rows={active} onOpen={setOpen} />
      </Card>
      {open && <Review id={open} me={me} onDone={() => { setOpen(null); list.reload(); }} />}
      <Card title="Other checks">
        <Rows rows={rest} onOpen={setOpen} />
      </Card>
    </>
  );
}

function Rows({ rows, onOpen }: { rows: any[]; onOpen: (id: string) => void }) {
  if (!rows.length) return null;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Check</th><th>Status</th><th>Due</th><th>Score</th><th></th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td className="small">{c.id.slice(0, 8)}</td>
              <td><Status s={c.status} /></td>
              <td>{fmtDate(c.dueAt)}{c.dueAt && new Date(c.dueAt) < new Date() && !c.resultAt && <> <Badge tone="bad">Overdue</Badge></>}</td>
              <td className="num">{c.scorePercent != null ? `${c.scorePercent}%` : '—'}</td>
              <td><button className="link" onClick={() => onOpen(c.id)}>Open</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Review({ id, me, onDone }: { id: string; me: Me; onDone: () => void }) {
  const r = useLoad(() => api(`/readiness-checks/${id}`), [id]);
  const docs = useLoad(async () => (r.data ? api(`/documents/startup/${r.data.startupId}`) : []), [r.data?.startupId]);
  const action = useAction();
  if (!r.data) return <ErrorText error={r.error} />;
  const c = r.data;
  const checklist = c.checklist;
  const mine = c.reviewerUserId === me.id || me.roles.includes('admin');

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const scores = Object.fromEntries(checklist.sections.map((s: any) => [s.key, Number(f.get(s.key))]));
    action.run(() => api(`/readiness-checks/${id}/result`, { body: { scores, report: f.get('report') } }), onDone);
  };
  const openDoc = (docId: string) =>
    action.run(async () => {
      const { url } = await api(`/documents/${docId}/view-url`, { method: 'POST' });
      window.open(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'}${url}`, '_blank', 'noopener');
    });

  return (
    <Card title={<>Check {c.id.slice(0, 8)} <Status s={c.status} /></>} actions={<button className="link" onClick={onDone}>Close</button>}>
      <ErrorText error={action.error} />
      <div className="grid2">
        <div className="stack">
          <h3>Documents</h3>
          {(docs.data ?? []).filter((d: any) => d.readinessCheckId === c.id).map((d: any) => (
            <div key={d.id} className="row"><button className="link" onClick={() => openDoc(d.id)} disabled={d.scanStatus !== 'clean'}>{d.filename}</button> <Status s={d.scanStatus} /></div>
          ))}
        </div>
        <div className="stack">
          <h3>AI pre-check <span className="muted small">(advice only — you decide)</span></h3>
          {c.precheckNote && <div className="note">{c.precheckNote}</div>}
          {c.injectionFlags?.length > 0 && (
            <div className="alert">
              <b>Suspicious text found in the documents.</b> It may be an attempt to steer the review. Read these parts yourself:
              <ul className="reasons small">{c.injectionFlags.map((f: any, k: number) => <li key={k}>“{f.excerpt}”</li>)}</ul>
            </div>
          )}
          {c.aiFindings && (
            <>
              {c.aiFindings.missing_items?.length > 0 && <ul className="reasons small">{c.aiFindings.missing_items.map((m: string) => <li key={m}>{m}</li>)}</ul>}
              {c.aiFindings.section_findings?.map((s: any) => (
                <div key={s.section} className="small"><b>{s.section}</b>: {[...s.gaps, ...s.inconsistencies].join('; ') || 'no notes'}</div>
              ))}
            </>
          )}
        </div>
      </div>
      {c.status === 'reviewer_assigned' && mine && (
        <div><button className="primary" onClick={() => action.run(() => api(`/readiness-checks/${id}/start-review`, { method: 'POST' }), r.reload)}>Start review</button></div>
      )}
      {c.status === 'in_review' && mine && (
        <form className="stack" onSubmit={submit}>
          <h3>Checklist {checklist.version} · pass mark {checklist.passMark}% · a 0 in a critical section fails the check</h3>
          <div className="form">
            {checklist.sections.map((s: any) => (
              <label key={s.key}>
                {s.title} (0–{s.maxScore}){s.critical ? ' · critical' : ''}
                <input name={s.key} type="number" min={0} max={s.maxScore} required />
                <span className="small">{s.items.join(' · ')}</span>
              </label>
            ))}
          </div>
          <label>Report for the founder: gaps and how to fix them<textarea name="report" required minLength={20} /></label>
          <div><button className="primary" disabled={action.busy}>Submit result</button></div>
        </form>
      )}
    </Card>
  );
}
