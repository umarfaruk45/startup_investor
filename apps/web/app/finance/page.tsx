'use client';

import { api, fmtDate, fmtMoney, label } from '@/lib/api';
import { Card, ErrorText, Shell, Status, useAction, useLoad } from '@/lib/ui';

export default function FinancePage() {
  return <Shell need={['finance']}>{() => <Finance />}</Shell>;
}

function Finance() {
  const invoices = useLoad(() => api('/invoices'), []);
  const issues = useLoad(() => api('/admin/reconciliation-issues'), []);
  const action = useAction();
  const markPaid = (id: string) => {
    const ref = prompt('Bank transfer reference');
    if (ref) action.run(() => api(`/invoices/${id}/mark-paid`, { body: { bankReference: ref } }), invoices.reload);
  };
  const cancel = (id: string) => {
    const reason = prompt('Why cancel this invoice?');
    if (reason) action.run(() => api(`/invoices/${id}/cancel`, { body: { reason } }), invoices.reload);
  };
  const open = (invoices.data ?? []).filter((i: any) => i.status === 'issued');
  return (
    <>
      <h1>Invoices</h1>
      <p className="muted">Success fees and accelerator contracts are paid by bank transfer. Match each transfer to its invoice here.</p>
      <ErrorText error={invoices.error ?? action.error} />
      <div className="kpis">
        <div className="kpi"><span className="muted small">Open invoices</span><b>{open.length}</b></div>
        <div className="kpi"><span className="muted small">Payment differences</span><b>{issues.data?.length ?? '—'}</b></div>
      </div>
      <Card title="All invoices">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Number</th><th>Kind</th><th>Bill to</th><th>Amount</th><th>Issued</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {(invoices.data ?? []).map((i: any) => (
                <tr key={i.id}>
                  <td>{i.number}</td>
                  <td>{label(i.kind)}</td>
                  <td>{i.billToName}</td>
                  <td className="num">{fmtMoney(i.amountMinor, i.currency)}</td>
                  <td>{fmtDate(i.issuedAt)}</td>
                  <td><Status s={i.status} /></td>
                  <td className="row">
                    {i.status === 'issued' && <button onClick={() => markPaid(i.id)} disabled={action.busy}>Mark paid</button>}
                    {i.status === 'issued' && <button className="danger" onClick={() => cancel(i.id)} disabled={action.busy}>Cancel</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Differences found by the daily payment check">
        {issues.data?.length === 0 && <p className="muted">None. Our records match the payment provider.</p>}
        {issues.data?.map((i: any) => <div key={i.id} className="small"><Status s="pending" /> {label(i.kind)} · {i.reference} · {fmtDate(i.runAt)}</div>)}
      </Card>
    </>
  );
}
