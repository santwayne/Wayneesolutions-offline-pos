import { useState } from 'react';
import { get, inr, post, printLines, time, today, type SessionUser } from '../api';
import { Empty, Modal, attempt, useLoad } from '../components/ui';

export default function Bills({ user }: { user: SessionUser }) {
  const [date, setDate] = useState(today());
  const [sel, setSel] = useState<number | null>(null);
  const [list, reload] = useLoad(() => get(`/invoices?from=${date}&to=${date}&pageSize=100`), [date]);
  const canPickDate = user.role !== 'cashier';

  return (
    <div className="page">
      <div className="page-head">
        <h2>Bills</h2>
        {canPickDate && <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
      </div>
      <div className="panel">
        <table className="grid">
          <thead><tr><th>Bill no.</th><th>Time</th><th>Type</th><th>By</th><th>Paid by</th><th className="num">Amount</th><th>Status</th></tr></thead>
          <tbody>
            {list?.rows.map((r: any) => (
              <tr key={r.id} onClick={() => setSel(r.id)} className={r.status === 'cancelled' ? 'muted-row' : ''}>
                <td>{r.invoiceNumber}</td>
                <td>{time(r.createdAt)}</td>
                <td>{r.orderType === 'dine_in' ? `Table ${r.tableName}` : r.orderType}</td>
                <td>{r.createdBy}</td>
                <td>{(r.paymentMethods || '').toUpperCase()}</td>
                <td className="num">{inr(r.grandTotal)}</td>
                <td><span className={`badge ${r.status}`}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list && !list.rows.length && <Empty>No bills for this day.</Empty>}
      </div>
      {sel && <BillDetail id={sel} onClose={() => setSel(null)} onChanged={reload} />}
    </div>
  );
}

function BillDetail({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const [inv, reload] = useLoad(() => get(`/invoices/${id}`), [id]);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  const reprint = async () => {
    const r = await attempt(() => post(`/pos/invoices/${id}/reprint`), 'Duplicate copy sent to printer');
    if (r?.printedBy === 'html') {
      const me = await get('/auth/me');
      await printLines(r.lines, me.printerName);
    }
    reload();
  };
  const cancel = async () => {
    const r = await attempt(() => post(`/pos/invoices/${id}/cancel`, { reason }), 'Bill cancelled — credit note created');
    if (r) {
      setCancelling(false);
      reload();
      onChanged();
    }
  };

  return (
    <Modal title={inv ? `Bill ${inv.invoiceNumber}` : 'Bill'} onClose={onClose} width={560}>
      {!inv ? 'Loading…' : (
        <>
          <p className="muted">{new Date(inv.createdAt).toLocaleString('en-IN')} · {inv.createdBy} · {inv.orderType === 'dine_in' ? `Table ${inv.tableName}` : inv.orderType}</p>
          {inv.status === 'cancelled' && <div className="banner danger">Cancelled by {inv.cancelledBy}: “{inv.cancelReason}” · {inv.creditNote?.number}</div>}
          <table className="grid compact">
            <tbody>
              {inv.items.map((it: any, i: number) => (
                <tr key={i}><td>{it.qty} × {it.description}</td><td className="num">{inr(it.qty * it.unitPrice)}</td></tr>
              ))}
              {inv.discount > 0 && <tr><td>Discount ({inv.discountReason})</td><td className="num">−{inr(inv.discount)}</td></tr>}
              <tr><td>GST</td><td className="num">{inr(inv.taxTotal)}</td></tr>
              <tr className="strong"><td>Total</td><td className="num">{inr(inv.grandTotal)}</td></tr>
              <tr><td colSpan={2} className="muted">Paid: {inv.payments.map((p: any) => `${p.method.toUpperCase()} ${inr(p.amount)}`).join(', ')} {inv.reprintCount ? `· reprinted ${inv.reprintCount}×` : ''}</td></tr>
            </tbody>
          </table>
          {!cancelling ? (
            <div className="modal-actions">
              <button className="btn" onClick={reprint}>Reprint</button>
              {inv.status === 'paid' && <button className="btn danger" onClick={() => setCancelling(true)}>Cancel bill</button>}
            </div>
          ) : (
            <div className="cancel-box">
              <p>Cancelling keeps the bill on record and creates a credit note. The owner is notified.</p>
              <input autoFocus placeholder="Reason for cancelling" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="modal-actions">
                <button className="btn" onClick={() => setCancelling(false)}>Back</button>
                <button className="btn danger" disabled={reason.trim().length < 3} onClick={cancel}>Confirm cancel</button>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
