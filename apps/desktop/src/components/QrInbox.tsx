import { useCallback, useEffect, useRef, useState } from 'react';
import { get, inr, post, printLines, time } from '../api';
import { attempt, toast } from './ui';

/**
 * Loopdesk table QR orders at the counter. Shows on every screen when something
 * is waiting (with a ring). Accept puts the order on its table and prints the KOT;
 * Reject tells the diner. Waiter / bill requests just need "Done".
 */

interface QrItem { productId: number | null; name: string; qty: number; unitPrice: number; note: string | null }
interface QrEntry {
  id: number; no: number; kind: 'ORDER' | 'WAITER' | 'BILL'; table: string; tableId: number | null; state: string;
  items: QrItem[]; note: string | null; customerName: string | null; total: number; acceptedInLoopdesk: boolean; receivedAt: string;
}

function ring() {
  try {
    const ctx = new AudioContext();
    [0, 0.3, 0.6].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 988;
      g.gain.setValueAtTime(0.3, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.25);
    });
  } catch {
    /* no sound */
  }
}

export default function QrInbox({ printerName }: { printerName?: string }) {
  const [pending, setPending] = useState<QrEntry[]>([]);
  const [linked, setLinked] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const known = useRef<Set<number> | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await get<{ linked: boolean; pending: QrEntry[] }>('/pos/qr-inbox');
      setLinked(d.linked);
      setPending(d.pending);
      const ids = d.pending.map((p) => p.id);
      if (known.current && ids.some((id) => !known.current!.has(id))) {
        ring();
        setOpen(true);
      }
      known.current = new Set(ids);
    } catch {
      /* API restarting; next tick */
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  if (!linked || (!pending.length && !open)) return null;

  const accept = async (e: QrEntry) => {
    setBusy(e.id);
    const r = await attempt(() => post(`/pos/qr-inbox/${e.id}/accept`), `Table ${e.table}: order accepted, KOT sent`);
    if (r?.print?.printedBy === 'html') await printLines(r.print.lines, printerName);
    if (r?.print?.printedBy === 'error') toast(`KOT saved, but printing failed: ${r.print.error}`, 'err');
    setBusy(null);
    load();
  };
  const reject = async (e: QrEntry) => {
    const reason = window.prompt(`Reject order #${e.no} from table ${e.table}? Reason for the diner:`, 'Item finished');
    if (reason === null) return;
    setBusy(e.id);
    await attempt(() => post(`/pos/qr-inbox/${e.id}/reject`, { reason }), 'Order rejected');
    setBusy(null);
    load();
  };
  const done = async (e: QrEntry) => {
    setBusy(e.id);
    await attempt(() => post(`/pos/qr-inbox/${e.id}/seen`));
    setBusy(null);
    load();
  };

  return (
    <>
      <button className={`qr-pill ${pending.length ? 'hot' : ''}`} onClick={() => setOpen((o) => !o)}>
        QR orders {pending.length ? `(${pending.length})` : ''}
      </button>
      {open && (
        <div className="qr-drawer" role="dialog" aria-label="Table QR orders">
          <div className="qr-head">
            <strong>Table QR orders</strong>
            <button className="btn ghost sm" onClick={() => setOpen(false)}>Close</button>
          </div>
          {pending.length === 0 && <p className="muted">Nothing waiting.</p>}
          {pending.map((e) => (
            <div key={e.id} className={`qr-card ${e.kind !== 'ORDER' ? 'req' : ''}`}>
              <div className="qr-title">
                <span>Table {e.table}</span>
                <span>
                  {e.kind === 'ORDER' ? `#${e.no} · ${inr(e.total)}` : e.kind === 'WAITER' ? 'Call waiter' : 'Bill please'}
                </span>
              </div>
              <div className="muted small">
                {time(e.receivedAt)}
                {e.customerName ? ` · ${e.customerName}` : ''}
                {e.acceptedInLoopdesk ? ' · accepted on Loopdesk' : ''}
                {!e.tableId ? ' · table not in this POS' : ''}
              </div>
              {e.kind === 'ORDER' && (
                <ul className="qr-items">
                  {e.items.map((i, k) => (
                    <li key={k}><b>{i.qty} ×</b> {i.name}{i.note ? <em> ({i.note})</em> : null}</li>
                  ))}
                </ul>
              )}
              {e.note && <div className="qr-note">Note: {e.note}</div>}
              <div className="row gap wrap">
                {e.kind === 'ORDER' ? (
                  <>
                    <button className="btn primary" disabled={busy === e.id} onClick={() => accept(e)}>Accept &amp; send KOT</button>
                    <button className="btn" disabled={busy === e.id} onClick={() => reject(e)}>Reject</button>
                  </>
                ) : (
                  <button className="btn primary" disabled={busy === e.id} onClick={() => done(e)}>Done</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
