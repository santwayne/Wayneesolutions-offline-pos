import { useEffect, useState } from 'react';
import { inr, post, printLines, toPaise } from '../api';
import { Field, Modal, attempt, toast } from './ui';

type Method = 'cash' | 'upi' | 'card';
interface Preview { subtotal: number; discount: number; taxable: number; cgst: number; sgst: number; taxTotal: number; roundOff: number; grandTotal: number }

export default function BillModal({ orderId, printerName, onClose, onDone }: { orderId: number; printerName: string; onClose: () => void; onDone: () => void }) {
  const [discMode, setDiscMode] = useState<'amt' | 'pct'>('amt');
  const [discInput, setDiscInput] = useState('');
  const [discReason, setDiscReason] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [split, setSplit] = useState(false);
  const [method, setMethod] = useState<Method>('cash');
  const [amounts, setAmounts] = useState<Record<Method, string>>({ cash: '', upi: '', card: '' });
  const [tendered, setTendered] = useState('');
  const [cust, setCust] = useState({ name: '', phone: '', gstin: '' });
  const [showCust, setShowCust] = useState(false);
  const [busy, setBusy] = useState(false);

  const discountPaise = (sub: number) => {
    if (!discInput) return 0;
    return discMode === 'amt' ? toPaise(discInput) : Math.round((sub * Math.min(100, Number(discInput) || 0)) / 100);
  };

  useEffect(() => {
    const t = setTimeout(async () => {
      const base = preview?.subtotal ?? 0;
      const p = await attempt(() => post<Preview>(`/pos/orders/${orderId}/preview`, { discount: preview ? discountPaise(base) : 0 }));
      if (p) setPreview(p);
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discInput, discMode, orderId]);

  const total = preview?.grandTotal ?? 0;
  const payments = split
    ? (Object.entries(amounts) as [Method, string][]).filter(([, v]) => toPaise(v) > 0).map(([m, v]) => ({ method: m, amount: toPaise(v) }))
    : [{ method, amount: total }];
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  const cashPart = payments.find((p) => p.method === 'cash')?.amount ?? 0;
  const change = cashPart && tendered ? toPaise(tendered) - cashPart : 0;

  const submit = async () => {
    if (!preview) return;
    if (paid !== total) return toast(`Payments add up to ${inr(paid)} but the bill is ${inr(total)}`, 'err');
    setBusy(true);
    const r = await attempt(() =>
      post(`/pos/orders/${orderId}/bill`, {
        discount: preview.discount || undefined,
        discountReason: preview.discount ? discReason : undefined,
        payments,
        customer: cust.name || cust.phone || cust.gstin ? cust : undefined,
      }),
    );
    setBusy(false);
    if (!r) return;
    toast(`Bill ${r.invoiceNumber} saved`);
    if (r.print?.printedBy === 'html') await printLines(r.print.lines, printerName);
    if (r.print?.printedBy === 'error') toast(`Bill saved, but printing failed: ${r.print.error}`, 'err');
    onDone();
  };

  return (
    <Modal title="Bill & payment" onClose={onClose} width={560}>
      {!preview ? (
        <p>Calculating…</p>
      ) : (
        <>
          <div className="sum">
            <div><span>Subtotal</span><span>{inr(preview.subtotal)}</span></div>
            {preview.discount > 0 && <div><span>Discount</span><span>−{inr(preview.discount)}</span></div>}
            <div><span>CGST</span><span>{inr(preview.cgst)}</span></div>
            <div><span>SGST</span><span>{inr(preview.sgst)}</span></div>
            {preview.roundOff !== 0 && <div><span>Round off</span><span>{inr(preview.roundOff)}</span></div>}
            <div className="grand"><span>Total</span><span>{inr(total)}</span></div>
          </div>

          <div className="row gap">
            <Field label="Discount">
              <div className="row gap">
                <input value={discInput} inputMode="decimal" onChange={(e) => setDiscInput(e.target.value)} placeholder="0" />
                <div className="seg sm">
                  <button className={discMode === 'amt' ? 'active' : ''} onClick={() => setDiscMode('amt')}>₹</button>
                  <button className={discMode === 'pct' ? 'active' : ''} onClick={() => setDiscMode('pct')}>%</button>
                </div>
              </div>
            </Field>
            {preview.discount > 0 && <Field label="Discount reason (required)"><input value={discReason} onChange={(e) => setDiscReason(e.target.value)} /></Field>}
          </div>

          <div className="pay-head">
            <h4>Payment</h4>
            <label className="check"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> Split payment</label>
          </div>
          {!split ? (
            <div className="methods">
              {(['cash', 'upi', 'card'] as Method[]).map((m) => (
                <button key={m} className={`method ${method === m ? 'active' : ''}`} onClick={() => setMethod(m)}>{m.toUpperCase()}</button>
              ))}
            </div>
          ) : (
            <div className="row gap">
              {(['cash', 'upi', 'card'] as Method[]).map((m) => (
                <Field key={m} label={m.toUpperCase()}><input inputMode="decimal" value={amounts[m]} onChange={(e) => setAmounts({ ...amounts, [m]: e.target.value })} /></Field>
              ))}
            </div>
          )}
          {cashPart > 0 && (
            <div className="row gap">
              <Field label="Cash received"><input inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} placeholder={String(cashPart / 100)} /></Field>
              <div className="change">{change > 0 ? <>Return <b>{inr(change)}</b></> : change < 0 ? <span className="danger-text">Short {inr(-change)}</span> : null}</div>
            </div>
          )}
          {split && paid !== total && <p className="danger-text">Entered {inr(paid)} of {inr(total)}</p>}

          <button className="btn ghost sm" onClick={() => setShowCust(!showCust)}>{showCust ? '− Hide customer' : '+ Customer details (optional)'}</button>
          {showCust && (
            <div className="row gap">
              <Field label="Name"><input value={cust.name} onChange={(e) => setCust({ ...cust, name: e.target.value })} /></Field>
              <Field label="Phone"><input value={cust.phone} onChange={(e) => setCust({ ...cust, phone: e.target.value })} /></Field>
              <Field label="GSTIN"><input value={cust.gstin} onChange={(e) => setCust({ ...cust, gstin: e.target.value.toUpperCase() })} /></Field>
            </div>
          )}
          <div className="modal-actions">
            <button className="btn" onClick={onClose}>Back</button>
            <button className="btn primary lg" disabled={busy || paid !== total || (preview.discount > 0 && !discReason.trim())} onClick={submit}>
              Save & print {inr(total)}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
