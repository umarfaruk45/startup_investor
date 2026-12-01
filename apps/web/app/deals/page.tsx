'use client';

import { FormEvent, useState } from 'react';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { Card, ErrorText, Me, Shell, Status, useAction, useLoad } from '@/lib/ui';

export default function DealsPage() {
  return <Shell need={['startup_owner', 'investor', 'finance', 'admin']}>{(me) => <Deals me={me} />}</Shell>;
}

function Deals({ me }: { me: Me }) {
  const deals = useLoad(() => api('/deals'), []);
  const [open, setOpen] = useState<string | null>(null);
  const isFounder = me.roles.includes('startup_owner');
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Closed rounds</h1>
          <p className="muted">A success fee applies only to money from investors introduced here, for rounds closed within 18 months of the introduction.</p>
        </div>
      </div>
      <ErrorText error={deals.error} />
      {isFounder && <ReportDeal onDone={deals.reload} />}
      <Card title="Deals">
        {deals.data?.length === 0 && <p className="muted">No deals reported yet.</p>}
        {!!deals.data?.length && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Closed</th><th>Round</th><th>Fee rate</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {deals.data.map((d: any) => (
                  <tr key={d.id}>
                    <td>{fmtDate(d.closedAt)}</td>
                    <td className="num">{fmtMoney(d.roundAmountMinor, d.currency)}</td>
                    <td className="num">{(d.feeRateBps / 100).toFixed(2)}%</td>
                    <td><Status s={d.status} /></td>
                    <td><button className="link" onClick={() => setOpen(d.id)}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <Deal id={open} me={me} onChange={deals.reload} onClose={() => setOpen(null)} />}
    </>
  );
}

function ReportDeal({ onDone }: { onDone: () => void }) {
  const startup = useLoad(() => api('/startups/mine'), []);
  const intros = useLoad(() => api('/introductions'), []);
  const action = useAction();
  const [rows, setRows] = useState([{ investorId: '', investorName: '', amount: '' }]);
  const investors = (intros.data ?? []).map((i: any) => ({ id: i.investorId, name: i.investorName }));

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const toMinor = (v: string) => Math.round(Number(v) * 100);
    action.run(
      () =>
        api('/deals', {
          body: {
            startupId: startup.data.id,
            currency: f.get('currency'),
            roundAmountMinor: toMinor(String(f.get('round'))),
            closedAt: f.get('closedAt'),
            participations: rows
              .filter((r) => r.amount)
              .map((r) => ({ investorId: r.investorId || null, investorName: r.investorName || investors.find((i: any) => i.id === r.investorId)?.name || 'Investor', amountMinor: toMinor(r.amount) })),
          },
        }),
      onDone,
    );
  };

  return (
    <Card title="Report a closed round">
      <form className="stack" onSubmit={submit}>
        <div className="form">
          <label>Currency<select name="currency"><option>USD</option><option>NGN</option></select></label>
          <label>Total round<input name="round" type="number" step="0.01" min={1} required /></label>
          <label>Closing date<input name="closedAt" type="date" required /></label>
        </div>
        <h3>Who invested</h3>
        {rows.map((r, k) => (
          <div key={k} className="form">
            <label>Introduced here?
              <select value={r.investorId} onChange={(e) => setRows(rows.map((x, j) => (j === k ? { ...x, investorId: e.target.value } : x)))}>
                <option value="">No — someone else</option>
                {investors.map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
            {!r.investorId && <label>Name<input value={r.investorName} onChange={(e) => setRows(rows.map((x, j) => (j === k ? { ...x, investorName: e.target.value } : x)))} /></label>}
            <label>Amount<input type="number" step="0.01" min={0.01} value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === k ? { ...x, amount: e.target.value } : x)))} /></label>
          </div>
        ))}
        <div className="row">
          <button type="button" onClick={() => setRows([...rows, { investorId: '', investorName: '', amount: '' }])}>Add investor</button>
          <button className="primary" disabled={action.busy || !startup.data}>Report round</button>
        </div>
        <ErrorText error={action.error} />
      </form>
    </Card>
  );
}

function Deal({ id, me, onChange, onClose }: { id: string; me: Me; onChange: () => void; onClose: () => void }) {
  const d = useLoad(() => api(`/deals/${id}`), [id]);
  const action = useAction();
  const reload = () => { d.reload(); onChange(); };
  if (!d.data) return <ErrorText error={d.error} />;
  const deal = d.data;
  const isFinance = me.roles.includes('finance');
  return (
    <Card title={<>Deal <Status s={deal.status} /></>} actions={<button className="link" onClick={onClose}>Close</button>}>
      <ErrorText error={action.error} />
      {deal.disputeNote && <div className="note">{deal.disputeNote}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Investor</th><th>Amount</th><th>Introduced</th><th>Confirmed</th><th></th></tr></thead>
          <tbody>
            {deal.participations.map((p: any) => (
              <tr key={p.id}>
                <td>{p.investorName}</td>
                <td className="num">{fmtMoney(p.amountMinor, deal.currency)}</td>
                <td>{p.introSentAt ? fmtDate(p.introSentAt) : 'No'}</td>
                <td>{p.investorConfirmedAt ? fmtDate(p.investorConfirmedAt) : p.introSentAt ? 'Waiting' : '—'}</td>
                <td>
                  {me.roles.includes('investor') && p.introSentAt && !p.investorConfirmedAt && deal.status === 'reported' && (
                    <button onClick={() => action.run(() => api(`/deals/${id}/confirm`, { body: { amountMinor: p.amountMinor } }), reload)}>Confirm amount</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {deal.invoice && <p>Invoice {deal.invoice.number}: <b className="num">{fmtMoney(deal.invoice.amountMinor, deal.invoice.currency)}</b> <Status s={deal.invoice.status} /></p>}
      <div className="row">
        {me.roles.includes('startup_owner') && deal.reportedBy === 'investor' && !deal.founderConfirmedAt && (
          <button className="primary" onClick={() => {
            const v = prompt('Total round amount (in major units, e.g. 300000)');
            if (v) action.run(() => api(`/deals/${id}/founder-confirm`, { body: { roundAmountMinor: Math.round(Number(v) * 100) } }), reload);
          }}>Confirm this round</button>
        )}
        {isFinance && deal.status === 'investor_confirmed' && <button className="primary" onClick={() => action.run(() => api(`/deals/${id}/invoice`, { method: 'POST' }), reload)}>Issue invoice</button>}
        {!['paid', 'cancelled', 'disputed'].includes(deal.status) && !isFinance && (
          <button className="danger" onClick={() => {
            const note = prompt('What is wrong with this deal?');
            if (note) action.run(() => api(`/deals/${id}/dispute`, { body: { note } }), reload);
          }}>Dispute</button>
        )}
        {me.roles.includes('admin') && deal.status === 'disputed' && (
          <button onClick={() => {
            const to = prompt('Resolve to which status? (reported, investor_confirmed, invoiced, cancelled)', deal.statusBeforeDispute ?? 'reported');
            const note = to && prompt('Resolution note');
            if (to && note) action.run(() => api(`/deals/${id}/resolve`, { body: { to, note } }), reload);
          }}>Resolve dispute</button>
        )}
      </div>
    </Card>
  );
}
