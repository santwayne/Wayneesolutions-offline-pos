import { useState } from 'react';
import { get, inr, post, toPaise } from '../api';
import { Field, attempt, useLoad } from '../components/ui';

export default function Shift({ onChange }: { onChange: () => void }) {
  const [shift, reload] = useLoad(() => get('/pos/shift'), []);
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [move, setMove] = useState({ type: 'drawer_open_no_sale', amount: '', reason: '' });
  const [result, setResult] = useState<any>(null);

  const open = async () => {
    if (await attempt(() => post('/pos/shift/open', { openingCash: toPaise(opening) }), 'Shift opened')) {
      reload();
      onChange();
    }
  };
  const close = async () => {
    const r = await attempt(() => post('/pos/shift/close', { countedCash: toPaise(counted) }));
    if (r) {
      setResult(r);
      reload();
      onChange();
    }
  };
  const cash = async () => {
    if (await attempt(() => post('/pos/cash', { type: move.type, amount: toPaise(move.amount), reason: move.reason }), 'Saved')) {
      setMove({ ...move, amount: '', reason: '' });
      reload();
    }
  };

  return (
    <div className="page narrow-page">
      <h2>Shift & cash drawer</h2>
      {result && (
        <div className={`banner ${Math.abs(result.variance) > 0 ? 'warn' : 'ok'}`}>
          Shift closed. Expected {inr(result.expected)}, counted {inr(result.counted)}.{' '}
          {result.variance === 0 ? 'Cash matches.' : result.variance < 0 ? `Short by ${inr(-result.variance)}.` : `Excess ${inr(result.variance)}.`}
        </div>
      )}
      {!shift ? (
        <div className="card">
          <h3>Open shift</h3>
          <Field label="Cash in drawer now (₹)"><input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
          <button className="btn primary lg" onClick={open}>Open shift</button>
        </div>
      ) : (
        <>
          <div className="card">
            <h3>Current shift</h3>
            <div className="kv"><span>Opened</span><b>{new Date(shift.opened_at).toLocaleString('en-IN')}</b></div>
            <div className="kv"><span>Opening cash</span><b>{inr(shift.opening_cash)}</b></div>
            <div className="kv"><span>Cash expected in drawer</span><b>{inr(shift.expectedCash)}</b></div>
          </div>
          <div className="card">
            <h3>Cash drawer</h3>
            <div className="seg">
              {[['drawer_open_no_sale', 'Open drawer (no sale)'], ['cash_in', 'Cash in'], ['cash_out', 'Cash out / expense']].map(([k, l]) => (
                <button key={k} className={move.type === k ? 'active' : ''} onClick={() => setMove({ ...move, type: k })}>{l}</button>
              ))}
            </div>
            <div className="row gap">
              {move.type !== 'drawer_open_no_sale' && <Field label="Amount (₹)"><input inputMode="decimal" value={move.amount} onChange={(e) => setMove({ ...move, amount: e.target.value })} /></Field>}
              <Field label="Reason"><input value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value })} /></Field>
            </div>
            <p className="muted">Every drawer opening and cash movement is reported to the owner.</p>
            <button className="btn" disabled={!move.reason.trim()} onClick={cash}>Save</button>
          </div>
          <div className="card">
            <h3>Close shift</h3>
            <Field label="Count the cash in the drawer (₹)"><input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
            <button className="btn primary" disabled={counted === ''} onClick={close}>Close shift</button>
          </div>
        </>
      )}
    </div>
  );
}
