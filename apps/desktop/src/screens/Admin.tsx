import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { get, inr, patch, post, put, toPaise, today, type SessionUser } from '../api';
import { Empty, Field, Modal, attempt, toast, useLoad } from '../components/ui';

type Tab = 'reports' | 'menu' | 'tables' | 'stock' | 'users' | 'phones' | 'loopdesk' | 'backups' | 'settings';
const TABS: [Tab, string][] = [
  ['reports', 'Reports'],
  ['menu', 'Menu'],
  ['tables', 'Tables'],
  ['stock', 'Stock & purchases'],
  ['users', 'Staff'],
  ['phones', 'Owner phones'],
  ['loopdesk', 'Loopdesk QR orders'],
  ['backups', 'Backups'],
  ['settings', 'Settings'],
];

export default function Admin({ user }: { user: SessionUser }) {
  const [tab, setTab] = useState<Tab>('reports');
  return (
    <div className="admin">
      <aside className="side">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </aside>
      <div className="admin-body">
        {tab === 'reports' && <Reports />}
        {tab === 'menu' && <Menu />}
        {tab === 'tables' && <Tables />}
        {tab === 'stock' && <Stock />}
        {tab === 'users' && <Users me={user} />}
        {tab === 'phones' && <Phones />}
        {tab === 'loopdesk' && <LoopdeskLink />}
        {tab === 'backups' && <Backups />}
        {tab === 'settings' && <Settings />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Loopdesk table QR orders

function LoopdeskLink() {
  const [st, reload] = useLoad(() => get('/admin/loopdesk'), []);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (st?.url) setUrl(st.url);
  }, [st?.url]);
  if (!st) return <p>Loading…</p>;
  const save = async () => {
    setBusy(true);
    if (await attempt(() => put('/admin/loopdesk', { url, key: key || null }), 'Saved')) {
      setKey('');
      await attempt(() => post('/admin/loopdesk/sync'));
      reload();
    }
    setBusy(false);
  };
  const sync = async () => {
    setBusy(true);
    const r = await attempt(() => post('/admin/loopdesk/sync'));
    if (r?.result?.ok) toast('Connected to Loopdesk');
    else if (r?.result?.error) toast(r.result.error, 'err');
    reload();
    setBusy(false);
  };
  const unlink = async () => {
    if (!window.confirm('Stop taking table QR orders on this computer?')) return;
    await attempt(() => post('/admin/loopdesk/unlink'), 'Unlinked');
    setKey('');
    reload();
  };
  const ok = st.lastOkAt && Date.now() - new Date(st.lastOkAt).getTime() < 2 * 60_000;
  return (
    <div className="narrow-page">
      <h2>Loopdesk QR orders</h2>
      <div className="panel">
        <p className="muted">
          Diners scan the QR on their table and order from their phone (Loopdesk AI). The order pops up here with a ring:
          <b> Accept</b> puts it on the table and prints the KOT. Your menu and tables are sent to Loopdesk automatically.
          Billing never needs the internet; only QR orders wait when it's down.
        </p>
        <Field label="Loopdesk address" hint="From Loopdesk → Table orders → POS link">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://app.loopdeskai.wayneesolutions.com" />
        </Field>
        <Field label="POS key" hint={st.linked ? `Saved (${st.keyPrefix}…). Paste a new key only to replace it.` : 'Starts with lpos_'}>
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder={st.linked ? 'lpos_… (leave empty to keep)' : 'lpos_…'} autoComplete="off" />
        </Field>
        <div className="row gap">
          <button className="btn primary" disabled={busy || !url.trim() || (!st.linked && !key.trim())} onClick={save}>Save & connect</button>
          {st.linked && <button className="btn" disabled={busy} onClick={sync}>Check now</button>}
          {st.linked && <button className="btn ghost" onClick={unlink}>Unlink</button>}
        </div>
      </div>
      {st.linked && (
        <div className="panel">
          <h3>Status</h3>
          <p>
            {ok ? <span className="ok-text">● Connected</span> : <span className="err-text">● Not connected</span>}
            {st.lastOkAt && <span className="muted"> · last contact {new Date(st.lastOkAt).toLocaleString('en-IN')}</span>}
          </p>
          {st.lastError && <p className="err-text">{st.lastError}</p>}
          <p className="muted">Menu sent: {st.menuSentAt ? new Date(st.menuSentAt).toLocaleString('en-IN') : 'not yet'} · Waiting at the counter: {st.pending}</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- reports

function Reports() {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [sales] = useLoad(() => get(`/reports/sales?from=${from}&to=${to}`), [from, to]);
  const [items] = useLoad(() => get(`/reports/items?from=${from}&to=${to}`), [from, to]);
  const [staff] = useLoad(() => get(`/staff/sales?from=${from}&to=${to}`), [from, to]);
  const [alerts] = useLoad(() => get(`/alerts?from=${from}&to=${to}&limit=50`), [from, to]);
  const t = sales?.totals;
  return (
    <div>
      <div className="page-head">
        <h2>Reports</h2>
        <div className="row gap">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      {t && (
        <div className="stats">
          <div className="stat"><span>Net sales</span><b>{inr(t.netSales)}</b></div>
          <div className="stat"><span>Bills</span><b>{t.invoiceCount}</b></div>
          <div className="stat"><span>GST</span><b>{inr(t.taxTotal)}</b></div>
          <div className="stat"><span>Discounts</span><b>{inr(t.discounts)}</b></div>
          <div className={`stat ${t.cancelledCount ? 'warn' : ''}`}><span>Cancelled</span><b>{t.cancelledCount} · {inr(t.cancelledValue)}</b></div>
        </div>
      )}
      <div className="two-col">
        <div className="panel">
          <h3>Staff activity</h3>
          <table className="grid compact">
            <thead><tr><th>Staff</th><th className="num">Sales</th><th className="num">Cancel</th><th className="num">Voids</th><th className="num">Reprints</th><th className="num">Drawer</th><th className="num">Cash ±</th></tr></thead>
            <tbody>
              {staff?.map((s: any) => (
                <tr key={s.id}>
                  <td>{s.name}</td><td className="num">{inr(s.netSales)}</td>
                  <td className={`num ${s.cancellations ? 'danger-text' : ''}`}>{s.cancellations}</td>
                  <td className={`num ${s.voidsAfterKot ? 'danger-text' : ''}`}>{s.voidsAfterKot}</td>
                  <td className="num">{s.reprints}</td><td className="num">{s.drawerNoSale}</td>
                  <td className={`num ${s.cashVariance < 0 ? 'danger-text' : ''}`}>{inr(s.cashVariance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Top items</h3>
          <table className="grid compact">
            <tbody>
              {items?.slice(0, 15).map((i: any) => (
                <tr key={i.name}><td>{i.name}</td><td className="num">{i.qty}</td><td className="num">{inr(i.amount)}</td></tr>
              ))}
            </tbody>
          </table>
          {items && !items.length && <Empty>No sales in this period.</Empty>}
        </div>
        <div className="panel">
          <h3>Alerts</h3>
          {alerts?.map((a: any) => (
            <div key={a.id} className={`alert ${a.severity}`}>
              <div>{a.message}</div>
              <small>{new Date(a.occurredAt).toLocaleString('en-IN')}</small>
            </div>
          ))}
          {alerts && !alerts.length && <Empty>No alerts. 👍</Empty>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- menu

const GST_RATES = [0, 500, 1200, 1800, 2800];

function Menu() {
  const [cats, reloadCats] = useLoad(() => get('/admin/categories'), []);
  const [products, reloadProducts] = useLoad(() => get('/admin/products'), []);
  const [edit, setEdit] = useState<any | null>(null);
  const [newCat, setNewCat] = useState('');
  const [q, setQ] = useState('');

  const addCat = async () => {
    if (await attempt(() => post('/admin/categories', { name: newCat, sort: (cats?.length ?? 0) + 1 }), 'Category added')) {
      setNewCat('');
      reloadCats();
    }
  };
  const list = (products ?? []).filter((p: any) => !q || p.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <div className="page-head">
        <h2>Menu</h2>
        <div className="row gap">
          <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn primary" onClick={() => setEdit({ name: '', sellingPrice: 0, taxRate: 500, categoryId: cats?.[0]?.id ?? null, trackStock: false, active: true })}>+ Add item</button>
        </div>
      </div>
      <div className="panel">
        <div className="row gap wrap">
          {cats?.map((c: any) => <span key={c.id} className={`chip ${c.active ? '' : 'off'}`}>{c.name}</span>)}
          <input className="sm-input" placeholder="New category" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
          <button className="btn sm" disabled={!newCat.trim()} onClick={addCat}>Add</button>
        </div>
      </div>
      <div className="panel">
        <table className="grid">
          <thead><tr><th>Item</th><th>Category</th><th className="num">Price</th><th className="num">GST</th><th>Stock</th><th>Status</th></tr></thead>
          <tbody>
            {list.map((p: any) => (
              <tr key={p.id} onClick={() => setEdit(p)} className={p.active ? '' : 'muted-row'}>
                <td>{p.name}</td><td>{p.categoryName}</td><td className="num">{inr(p.sellingPrice)}</td>
                <td className="num">{p.taxRate / 100}%</td><td>{p.trackStock ? 'tracked' : '—'}</td>
                <td>{p.active ? 'on menu' : 'hidden'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <ProductModal p={edit} cats={cats ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reloadProducts(); }} />}
    </div>
  );
}

function ProductModal({ p, cats, onClose, onSaved }: { p: any; cats: any[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: p.name,
    categoryId: p.categoryId ?? '',
    price: p.sellingPrice ? String(p.sellingPrice / 100) : '',
    taxRate: p.taxRate,
    hsn: p.hsn ?? '',
    trackStock: !!p.trackStock,
    lowStockLevel: String(p.lowStockLevel ?? 0),
    active: p.active !== 0 && p.active !== false,
  });
  const save = async () => {
    const body = {
      name: f.name,
      categoryId: f.categoryId ? Number(f.categoryId) : null,
      sellingPrice: toPaise(f.price),
      taxRate: Number(f.taxRate),
      hsn: f.hsn || null,
      trackStock: f.trackStock,
      lowStockLevel: Number(f.lowStockLevel) || 0,
      active: f.active,
    };
    const ok = await attempt(() => (p.id ? patch(`/admin/products/${p.id}`, body) : post('/admin/products', body)), 'Saved');
    if (ok) onSaved();
  };
  return (
    <Modal title={p.id ? `Edit ${p.name}` : 'Add item'} onClose={onClose}>
      <Field label="Name"><input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="row gap">
        <Field label="Category">
          <select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
            <option value="">—</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Price (₹)"><input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label="GST">
          <select value={f.taxRate} onChange={(e) => setF({ ...f, taxRate: Number(e.target.value) })}>
            {GST_RATES.map((r) => <option key={r} value={r}>{r / 100}%</option>)}
          </select>
        </Field>
      </div>
      <div className="row gap">
        <Field label="HSN/SAC"><input value={f.hsn} onChange={(e) => setF({ ...f, hsn: e.target.value })} /></Field>
        <Field label="Low-stock alert at"><input inputMode="numeric" disabled={!f.trackStock} value={f.lowStockLevel} onChange={(e) => setF({ ...f, lowStockLevel: e.target.value })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={f.trackStock} onChange={(e) => setF({ ...f, trackStock: e.target.checked })} /> Track stock (bottles, packed items, sweets by piece)</label>
      <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Show on menu</label>
      {p.id && <p className="muted">Price changes are reported to the owner. Old bills keep their old price.</p>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!f.name.trim() || !f.price} onClick={save}>Save</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- tables

function Tables() {
  const [tables, reload] = useLoad(() => get('/admin/tables'), []);
  const [f, setF] = useState({ name: '', area: 'Main', seats: '4' });
  const add = async () => {
    if (await attempt(() => post('/admin/tables', { name: f.name, area: f.area, seats: Number(f.seats) || 4 }), 'Table added')) {
      setF({ ...f, name: '' });
      reload();
    }
  };
  const toggle = (t: any) => attempt(() => post('/admin/tables', { id: t.id, name: t.name, active: !t.active })).then(reload);
  return (
    <div>
      <h2>Tables</h2>
      <div className="panel row gap">
        <Field label="Table name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="T9" /></Field>
        <Field label="Area"><input value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
        <Field label="Seats"><input inputMode="numeric" value={f.seats} onChange={(e) => setF({ ...f, seats: e.target.value })} /></Field>
        <button className="btn primary self-end" disabled={!f.name.trim()} onClick={add}>Add table</button>
      </div>
      <div className="panel">
        <table className="grid">
          <thead><tr><th>Table</th><th>Area</th><th>Seats</th><th>Status</th><th /></tr></thead>
          <tbody>
            {tables?.map((t: any) => (
              <tr key={t.id} className={t.active ? '' : 'muted-row'}>
                <td>{t.name}</td><td>{t.area}</td><td>{t.seats}</td><td>{t.openOrderId ? 'occupied' : 'free'}</td>
                <td><button className="btn sm" onClick={() => toggle(t)}>{t.active ? 'Hide' : 'Show'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- stock & purchases

function Stock() {
  const [stock, reload] = useLoad(() => get('/admin/stock'), []);
  const [suppliers, reloadSup] = useLoad(() => get('/admin/suppliers'), []);
  const [purchases, reloadPur] = useLoad(() => get(`/admin/purchases?from=${today().slice(0, 8)}01&to=${today()}`), []);
  const [adj, setAdj] = useState<any | null>(null);
  const [buying, setBuying] = useState(false);
  return (
    <div>
      <div className="page-head">
        <h2>Stock & purchases</h2>
        <button className="btn primary" onClick={() => setBuying(true)}>+ Enter purchase</button>
      </div>
      <div className="two-col">
        <div className="panel">
          <h3>Stock levels</h3>
          <table className="grid compact">
            <thead><tr><th>Item</th><th className="num">In stock</th><th /></tr></thead>
            <tbody>
              {stock?.map((s: any) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td className={`num ${s.stock <= s.lowStockLevel ? 'danger-text' : ''}`}>{s.stock} {s.unit}</td>
                  <td><button className="btn sm" onClick={() => setAdj({ product: s, type: 'wastage', qty: '', note: '' })}>Adjust</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {stock && !stock.length && <Empty>Turn on “Track stock” for items in Menu.</Empty>}
        </div>
        <div className="panel">
          <h3>Purchases this month</h3>
          <table className="grid compact">
            <tbody>
              {purchases?.map((p: any) => (
                <tr key={p.id}><td>{p.purchaseDate}</td><td>{p.supplierName ?? '—'}</td><td>{p.supplierInvoiceNumber}</td><td className="num">{inr(p.total)}</td></tr>
              ))}
            </tbody>
          </table>
          {purchases && !purchases.length && <Empty>No purchases entered.</Empty>}
        </div>
      </div>
      {adj && (
        <Modal title={`Adjust ${adj.product.name}`} onClose={() => setAdj(null)} width={420}>
          <div className="seg">
            {[['wastage', 'Wastage'], ['adjustment', 'Correction'], ['opening', 'Opening stock']].map(([k, l]) => (
              <button key={k} className={adj.type === k ? 'active' : ''} onClick={() => setAdj({ ...adj, type: k })}>{l}</button>
            ))}
          </div>
          <Field label={adj.type === 'adjustment' ? 'Change (+ or −)' : 'Quantity'}><input value={adj.qty} onChange={(e) => setAdj({ ...adj, qty: e.target.value })} /></Field>
          <Field label="Note"><input value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} /></Field>
          <div className="modal-actions">
            <button
              className="btn primary"
              disabled={!Number(adj.qty) || !adj.note.trim()}
              onClick={async () => {
                if (await attempt(() => post('/admin/stock/adjust', { productId: adj.product.id, qtyDelta: Number(adj.qty), type: adj.type, note: adj.note }), 'Stock updated')) {
                  setAdj(null);
                  reload();
                }
              }}
            >Save</button>
          </div>
        </Modal>
      )}
      {buying && (
        <PurchaseModal
          stock={stock ?? []}
          suppliers={suppliers ?? []}
          onSupplierAdded={reloadSup}
          onClose={() => setBuying(false)}
          onSaved={() => { setBuying(false); reload(); reloadPur(); }}
        />
      )}
    </div>
  );
}

function PurchaseModal({ stock, suppliers, onSupplierAdded, onClose, onSaved }: any) {
  const [products] = useLoad(() => get('/admin/products'), []);
  const [supplierId, setSupplierId] = useState('');
  const [newSup, setNewSup] = useState('');
  const [inv, setInv] = useState('');
  const [lines, setLines] = useState([{ productId: '', qty: '', cost: '', tax: '0' }]);
  const set = (i: number, k: string, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const valid = lines.filter((l) => l.productId && Number(l.qty) > 0);
  const save = async () => {
    const ok = await attempt(
      () => post('/admin/purchases', {
        supplierId: supplierId ? Number(supplierId) : null,
        supplierInvoiceNumber: inv || undefined,
        items: valid.map((l) => ({ productId: Number(l.productId), qty: Number(l.qty), unitCost: toPaise(l.cost), taxRate: Number(l.tax) })),
      }),
      'Purchase saved',
    );
    if (ok) onSaved();
  };
  return (
    <Modal title="Enter purchase" onClose={onClose} width={720}>
      <div className="row gap">
        <Field label="Supplier">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">—</option>
            {suppliers.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Or add supplier">
          <div className="row gap">
            <input value={newSup} onChange={(e) => setNewSup(e.target.value)} />
            <button className="btn sm" disabled={!newSup.trim()} onClick={async () => {
              const r = await attempt(() => post('/admin/suppliers', { name: newSup }));
              if (r) { setNewSup(''); onSupplierAdded(); setSupplierId(String(r.id)); }
            }}>Add</button>
          </div>
        </Field>
        <Field label="Supplier bill no."><input value={inv} onChange={(e) => setInv(e.target.value)} /></Field>
      </div>
      <table className="grid compact">
        <thead><tr><th>Item</th><th>Qty</th><th>Cost/unit ₹</th><th>GST</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td>
                <select value={l.productId} onChange={(e) => set(i, 'productId', e.target.value)}>
                  <option value="">Choose item</option>
                  {(products ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}{stock.some((s: any) => s.id === p.id) ? '' : ' (stock not tracked)'}</option>)}
                </select>
              </td>
              <td><input inputMode="numeric" value={l.qty} onChange={(e) => set(i, 'qty', e.target.value)} /></td>
              <td><input inputMode="decimal" value={l.cost} onChange={(e) => set(i, 'cost', e.target.value)} /></td>
              <td>
                <select value={l.tax} onChange={(e) => set(i, 'tax', e.target.value)}>
                  {GST_RATES.map((r) => <option key={r} value={r}>{r / 100}%</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn sm" onClick={() => setLines([...lines, { productId: '', qty: '', cost: '', tax: '0' }])}>+ Line</button>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!valid.length} onClick={save}>Save purchase</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- users

function Users({ me }: { me: SessionUser }) {
  const [users, reload] = useLoad(() => get('/admin/users'), []);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ username: '', displayName: '', password: '', pin: '', role: 'cashier' });
  const add = async () => {
    if (await attempt(() => post('/admin/users', { ...f, pin: f.pin || undefined }), 'Staff added')) {
      setAdding(false);
      setF({ username: '', displayName: '', password: '', pin: '', role: 'cashier' });
      reload();
    }
  };
  const toggle = (u: any) => attempt(() => patch(`/admin/users/${u.id}`, { active: !u.active })).then(reload);
  const resetPin = async (u: any) => {
    const pin = window.prompt(`New 4–6 digit PIN for ${u.displayName}`);
    if (pin) await attempt(() => patch(`/admin/users/${u.id}`, { pin }), 'PIN changed');
  };
  return (
    <div>
      <div className="page-head">
        <h2>Staff</h2>
        <button className="btn primary" onClick={() => setAdding(true)}>+ Add staff</button>
      </div>
      <div className="panel">
        <table className="grid">
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>PIN</th><th>Status</th><th /></tr></thead>
          <tbody>
            {users?.map((u: any) => (
              <tr key={u.id} className={u.active ? '' : 'muted-row'}>
                <td>{u.displayName}</td><td>{u.username}</td><td>{u.role}</td><td>{u.hasPin ? 'set' : '—'}</td>
                <td>{u.active ? 'active' : 'disabled'}</td>
                <td className="row gap">
                  <button className="btn sm" onClick={() => resetPin(u)}>Set PIN</button>
                  {u.id !== me.id && <button className="btn sm" onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adding && (
        <Modal title="Add staff" onClose={() => setAdding(false)}>
          <div className="row gap">
            <Field label="Name"><input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
            <Field label="Username"><input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
          </div>
          <div className="row gap">
            <Field label="Password (min 8)"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
            <Field label="PIN (4–6 digits)"><input inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} /></Field>
          </div>
          <Field label="Role">
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              <option value="cashier">Cashier — billing only</option>
              <option value="admin">Manager — billing + admin</option>
              <option value="owner">Owner — phone app + reports</option>
            </select>
          </Field>
          <div className="modal-actions">
            <button className="btn" onClick={() => setAdding(false)}>Cancel</button>
            <button className="btn primary" onClick={add}>Add</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- phones

function Phones() {
  const [devices, reload] = useLoad(() => get('/admin/devices'), []);
  const [code, setCode] = useState<any | null>(null);
  const [qr, setQr] = useState('');
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!code) return;
    const tick = () => setLeft(Math.max(0, Math.round((Date.parse(code.expiresAt) - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [code]);

  const generate = async () => {
    const r = await attempt(() => post('/admin/devices/pairing-code'));
    if (!r) return;
    setCode(r);
    setQr(await QRCode.toDataURL(JSON.stringify({ v: 1, host: r.host, port: r.port, code: r.code }), { margin: 1, width: 220 }));
  };
  const revoke = async (d: any) => {
    if (!window.confirm(`Remove access for "${d.name}"? It stops working immediately.`)) return;
    await attempt(() => post(`/admin/devices/${d.id}/revoke`), 'Phone access removed');
    reload();
  };

  return (
    <div>
      <h2>Owner phones</h2>
      <div className="panel">
        <h3>Connect a new phone</h3>
        <ol className="steps">
          <li>On the owner's phone, install the VPN app (Tailscale or WireGuard) and connect it to this outlet.</li>
          <li>Install the Offline POS Owner app and choose “Pair with outlet”.</li>
          <li>Scan this QR code, then sign in with the owner username and password.</li>
        </ol>
        {code && left > 0 ? (
          <div className="pair">
            <img src={qr} alt="Pairing QR" />
            <div>
              <div className="big-code">{code.code}</div>
              <p>Outlet address: <b>{code.host ? `${code.host}:${code.port}` : 'VPN address not set — see deployment guide'}</b></p>
              <p className="muted">Valid for {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} · works once</p>
            </div>
          </div>
        ) : (
          <button className="btn primary" onClick={generate}>Show pairing code</button>
        )}
      </div>
      <div className="panel">
        <h3>Paired phones</h3>
        <table className="grid">
          <thead><tr><th>Phone</th><th>Account</th><th>Paired</th><th>Last seen</th><th>Status</th><th /></tr></thead>
          <tbody>
            {devices?.map((d: any) => (
              <tr key={d.id} className={d.revokedAt ? 'muted-row' : ''}>
                <td>{d.name}</td><td>{d.username}</td>
                <td>{new Date(d.pairedAt).toLocaleDateString('en-IN')}</td>
                <td>{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString('en-IN') : '—'}</td>
                <td>{d.revokedAt ? 'removed' : 'active'}</td>
                <td>{!d.revokedAt && <button className="btn sm danger" onClick={() => revoke(d)}>Remove</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {devices && !devices.length && <Empty>No phones paired yet.</Empty>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- backups

function Backups() {
  const [st, reload] = useLoad(() => get('/admin/backups'), []);
  const [key, setKey] = useState<string | null>(null);
  const [askPw, setAskPw] = useState(false);
  const [pw, setPw] = useState('');
  const [restore, setRestore] = useState<string | null>(null);
  const [rk, setRk] = useState('');

  const run = async () => {
    if (await attempt(() => post('/admin/backups/run'), 'Backup saved')) reload();
  };
  const showKey = async () => {
    const r = await attempt(() => post('/admin/backups/recovery-key', { password: pw }));
    setPw('');
    if (r) {
      setKey(r.recoveryKey);
      setAskPw(false);
    }
  };
  const doRestore = async () => {
    if (!restore) return;
    if (await attempt(() => post('/admin/backups/restore', { fileName: restore, recoveryKey: rk }), 'Database restored')) {
      setRestore(null);
      setRk('');
      reload();
    }
  };
  const lastOkAge = st?.lastSuccessAt ? (Date.now() - Date.parse(st.lastSuccessAt)) / 3600e3 : null;

  return (
    <div>
      <div className="page-head">
        <h2>Backups</h2>
        <button className="btn primary" onClick={run}>Back up now</button>
      </div>
      {st && (
        <div className={`banner ${lastOkAge !== null && lastOkAge < 30 ? 'ok' : 'warn'}`}>
          {st.lastSuccessAt ? `Last good backup: ${new Date(st.lastSuccessAt).toLocaleString('en-IN')}` : 'No backup has been taken yet.'}
          {' '}· Daily at {st.scheduleTime} · Folder: {st.directory}
        </div>
      )}
      <div className="panel">
        <p>Backups are encrypted and stay on this computer or the backup drive you choose in Settings. <b>Use an external drive</b> — a backup on the same disk does not help if the disk fails.</p>
        {key ? <pre className="key">{key}</pre> : askPw ? (
          <div className="row gap">
            <input type="password" placeholder="Your admin password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className="btn" onClick={showKey}>Show key</button>
          </div>
        ) : (
          <button className="btn" onClick={() => setAskPw(true)}>Show recovery key</button>
        )}
      </div>
      <div className="panel">
        <h3>Backup files</h3>
        <table className="grid compact">
          <tbody>
            {st?.files.map((f: string) => (
              <tr key={f}><td>{f}</td><td><button className="btn sm" onClick={() => setRestore(f)}>Restore…</button></td></tr>
            ))}
          </tbody>
        </table>
        <h3>History</h3>
        <table className="grid compact">
          <tbody>
            {st?.history.map((h: any, i: number) => (
              <tr key={i}><td>{new Date(h.createdAt).toLocaleString('en-IN')}</td><td>{h.trigger}</td><td className={h.status === 'ok' ? '' : 'danger-text'}>{h.status}{h.error ? ` — ${h.error}` : ''}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {restore && (
        <Modal title="Restore backup" onClose={() => setRestore(null)} width={460}>
          <p>This replaces the current data with <b>{restore}</b>. A safety backup of the current data is taken first.</p>
          <Field label="Recovery key"><input value={rk} onChange={(e) => setRk(e.target.value)} /></Field>
          <div className="modal-actions">
            <button className="btn" onClick={() => setRestore(null)}>Cancel</button>
            <button className="btn danger" disabled={rk.length < 40} onClick={doRestore}>Restore</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- settings

const SETTING_FIELDS: [string, string, string?][] = [
  ['business_name', 'Outlet name'],
  ['business_address', 'Address'],
  ['business_phone', 'Phone'],
  ['gstin', 'GSTIN'],
  ['fssai', 'FSSAI licence no.'],
  ['invoice_prefix', 'Bill number prefix', 'e.g. DS- gives DS-2627/000001'],
  ['receipt_footer', 'Receipt footer'],
];

function Settings() {
  const [s, setS] = useState<Record<string, string> | null>(null);
  const [printers, setPrinters] = useState<string[]>([]);
  useEffect(() => {
    get('/admin/settings').then(setS);
    window.pos?.listPrinters().then(setPrinters);
  }, []);
  if (!s) return <p>Loading…</p>;
  const set = (k: string, v: string) => setS({ ...s, [k]: v });
  const bool = (k: string) => s[k] === '1';
  const save = () => attempt(() => put('/admin/settings', s), 'Settings saved');
  const test = () => attempt(() => post('/admin/printer/test'), 'Test sent');

  return (
    <div className="narrow-page">
      <div className="page-head">
        <h2>Settings</h2>
        <button className="btn primary" onClick={save}>Save</button>
      </div>
      <div className="panel">
        <h3>Outlet & bill</h3>
        {SETTING_FIELDS.map(([k, l, hint]) => (
          <Field key={k} label={l} hint={hint}><input value={s[k]} onChange={(e) => set(k, e.target.value)} /></Field>
        ))}
      </div>
      <div className="panel">
        <h3>Tax & billing</h3>
        <label className="check"><input type="checkbox" checked={bool('prices_include_tax')} onChange={(e) => set('prices_include_tax', e.target.checked ? '1' : '0')} /> Menu prices already include GST</label>
        <label className="check"><input type="checkbox" checked={bool('round_off')} onChange={(e) => set('round_off', e.target.checked ? '1' : '0')} /> Round bill total to nearest rupee</label>
        <label className="check"><input type="checkbox" checked={bool('kot_enabled')} onChange={(e) => set('kot_enabled', e.target.checked ? '1' : '0')} /> Use KOT (kitchen order tickets) for dine-in</label>
        <label className="check"><input type="checkbox" checked={bool('cashier_can_cancel')} onChange={(e) => set('cashier_can_cancel', e.target.checked ? '1' : '0')} /> Cashiers may cancel bills (owner is always alerted)</label>
      </div>
      <div className="panel">
        <h3>Owner alerts</h3>
        <div className="row gap">
          <Field label="Alert when discount is at least (%)"><input inputMode="numeric" value={s.discount_alert_percent} onChange={(e) => set('discount_alert_percent', e.target.value)} /></Field>
          <Field label="Alert when cash is off by more than (₹)"><input inputMode="decimal" value={String(Number(s.cash_variance_alert) / 100)} onChange={(e) => set('cash_variance_alert', String(toPaise(e.target.value)))} /></Field>
        </div>
      </div>
      <div className="panel">
        <h3>Printer</h3>
        <div className="seg">
          <button className={s.printer_mode === 'html' ? 'active' : ''} onClick={() => set('printer_mode', 'html')}>USB / Windows printer</button>
          <button className={s.printer_mode === 'network' ? 'active' : ''} onClick={() => set('printer_mode', 'network')}>Network (LAN) thermal printer</button>
        </div>
        {s.printer_mode === 'html' ? (
          <Field label="Printer" hint="Leave empty to choose each time">
            <select value={s.html_printer_name} onChange={(e) => set('html_printer_name', e.target.value)}>
              <option value="">Ask every time</option>
              {printers.map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
        ) : (
          <div className="row gap">
            <Field label="Printer IP"><input value={s.printer_host} onChange={(e) => set('printer_host', e.target.value)} placeholder="192.168.1.50" /></Field>
            <Field label="Port"><input value={s.printer_port} onChange={(e) => set('printer_port', e.target.value)} /></Field>
            <Field label="Characters per line" hint="48 for 80 mm, 32 for 58 mm"><input value={s.printer_width} onChange={(e) => set('printer_width', e.target.value)} /></Field>
          </div>
        )}
        <button className="btn sm" onClick={test}>Print test page</button>
      </div>
      <div className="panel">
        <h3>Backups</h3>
        <div className="row gap">
          <Field label="Backup folder (external drive)" hint="Empty = data folder on this PC"><input value={s.backup_dir} onChange={(e) => set('backup_dir', e.target.value)} placeholder="E:\\POS-Backups" /></Field>
          <Field label="Daily backup time"><input type="time" value={s.backup_time} onChange={(e) => set('backup_time', e.target.value)} /></Field>
          <Field label="Keep last"><input inputMode="numeric" value={s.backup_keep} onChange={(e) => set('backup_keep', e.target.value)} /></Field>
        </div>
        {window.pos && <button className="btn sm" onClick={() => window.pos!.openDataFolder()}>Open data folder</button>}
      </div>
    </div>
  );
}
