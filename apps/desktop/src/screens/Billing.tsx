import { useCallback, useEffect, useMemo, useState } from 'react';
import { get, inr, post, printLines, time, type SessionUser } from '../api';
import { Empty, Modal, attempt, toast } from '../components/ui';
import BillModal from '../components/BillModal';

interface Product { id: number; name: string; categoryId: number | null; sellingPrice: number; taxRate: number }
interface Category { id: number; name: string }
interface Table { id: number; name: string; area: string; openOrderId: number | null; runningTotal: number }
interface OpenOrder { id: number; orderType: string; tableName: string | null; createdAt: string; runningTotal: number }
interface OrderItem { id: number; productId: number; name: string; qty: number; unitPrice: number; note: string | null; sentToKitchen: number; status: string }
interface Order { id: number; orderType: 'dine_in' | 'takeaway' | 'delivery'; tableName: string | null; items: OrderItem[] }

export default function Billing({ user }: { user: SessionUser }) {
  const [cats, setCats] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [orders, setOrders] = useState<OpenOrder[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [cat, setCat] = useState<number | 'all'>('all');
  const [q, setQ] = useState('');
  const [billing, setBilling] = useState(false);
  const [voiding, setVoiding] = useState<OrderItem | null>(null);
  const [printer, setPrinter] = useState('');
  const [kotEnabled, setKotEnabled] = useState(true);

  const refreshFloor = useCallback(async () => {
    const [t, o] = await Promise.all([get<Table[]>('/pos/tables'), get<OpenOrder[]>('/pos/orders')]);
    setTables(t);
    setOrders(o);
  }, []);

  useEffect(() => {
    get('/pos/catalog').then((c) => {
      setCats(c.categories);
      setProducts(c.products);
    });
    get('/auth/me').then((m) => {
      setPrinter(m.printerName || '');
      setKotEnabled(m.kotEnabled);
    });
    refreshFloor();
  }, [refreshFloor]);

  const loadOrder = async (id: number) => setOrder(await get<Order>(`/pos/orders/${id}`));

  const openTable = async (t: Table) => {
    const r = await attempt(() => post<{ id: number }>('/pos/orders', { orderType: 'dine_in', tableId: t.id }));
    if (r) {
      await loadOrder(r.id);
      refreshFloor();
    }
  };
  const newOrder = async (orderType: 'takeaway' | 'delivery') => {
    const r = await attempt(() => post<{ id: number }>('/pos/orders', { orderType }));
    if (r) {
      await loadOrder(r.id);
      refreshFloor();
    }
  };

  const addProduct = async (p: Product) => {
    if (!order) return toast('Select a table or start a takeaway first', 'err');
    const o = await attempt(() => post<Order>(`/pos/orders/${order.id}/items`, { items: [{ productId: p.id, qty: 1 }] }));
    if (o) setOrder(o);
  };

  const sendKot = async () => {
    if (!order) return;
    const r = await attempt(() => post(`/pos/orders/${order.id}/kot`), 'KOT sent to kitchen');
    if (r) {
      if (r.print?.printedBy === 'html') await printLines(r.print.lines, printer);
      if (r.print?.printedBy === 'error') toast(`KOT saved, but printing failed: ${r.print.error}`, 'err');
      loadOrder(order.id);
    }
  };

  const voidItem = async (it: OrderItem, reason: string) => {
    if (!order) return;
    const o = await attempt(() => post<Order>(`/pos/orders/${order.id}/items/${it.id}/void`, { reason }));
    if (o) setOrder(o);
    setVoiding(null);
  };

  const closeEmpty = async () => {
    if (!order) return;
    if (await attempt(() => post(`/pos/orders/${order.id}/void`))) {
      setOrder(null);
      refreshFloor();
    }
  };

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return products.filter((p) => (cat === 'all' || p.categoryId === cat) && (!s || p.name.toLowerCase().includes(s)));
  }, [products, cat, q]);

  const active = order?.items.filter((i) => i.status === 'active') ?? [];
  const unsent = active.filter((i) => !i.sentToKitchen).length;
  const running = active.reduce((a, i) => a + i.qty * i.unitPrice, 0);
  const areas = [...new Set(tables.map((t) => t.area))];
  const others = orders.filter((o) => o.orderType !== 'dine_in');

  return (
    <div className="billing">
      <section className="floor panel">
        <div className="panel-head">
          <h3>Tables</h3>
          <button className="btn sm" onClick={refreshFloor}>↻</button>
        </div>
        {areas.map((a) => (
          <div key={a}>
            <div className="area">{a}</div>
            <div className="tables">
              {tables.filter((t) => t.area === a).map((t) => (
                <button key={t.id} className={`table ${t.openOrderId ? 'busy' : ''} ${order && t.openOrderId === order.id ? 'sel' : ''}`} onClick={() => openTable(t)}>
                  <b>{t.name}</b>
                  {t.openOrderId ? <span>{inr(t.runningTotal)}</span> : <span className="free">free</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="row gap">
          <button className="btn block" onClick={() => newOrder('takeaway')}>+ Takeaway</button>
          <button className="btn block" onClick={() => newOrder('delivery')}>+ Delivery</button>
        </div>
        {others.length > 0 && <div className="area">Running takeaway / delivery</div>}
        {others.map((o) => (
          <button key={o.id} className={`order-chip ${order?.id === o.id ? 'sel' : ''}`} onClick={() => loadOrder(o.id)}>
            <span>{o.orderType === 'takeaway' ? 'Takeaway' : 'Delivery'} #{o.id}</span>
            <span>{time(o.createdAt)} · {inr(o.runningTotal)}</span>
          </button>
        ))}
      </section>

      <section className="menu panel">
        <div className="menu-top">
          <input className="search" placeholder="Search item…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="cats">
          <button className={cat === 'all' ? 'active' : ''} onClick={() => setCat('all')}>All</button>
          {cats.map((c) => (
            <button key={c.id} className={cat === c.id ? 'active' : ''} onClick={() => setCat(c.id)}>{c.name}</button>
          ))}
        </div>
        <div className="items">
          {visible.map((p) => (
            <button key={p.id} className="item" onClick={() => addProduct(p)} disabled={!order}>
              <span className="name">{p.name}</span>
              <span className="price">{inr(p.sellingPrice)}</span>
            </button>
          ))}
          {!visible.length && <Empty>No items</Empty>}
        </div>
      </section>

      <section className="ticket panel">
        {!order ? (
          <Empty>Select a table, or start a takeaway / delivery order.</Empty>
        ) : (
          <>
            <div className="panel-head">
              <h3>{order.orderType === 'dine_in' ? `Table ${order.tableName}` : order.orderType === 'takeaway' ? 'Takeaway' : 'Delivery'} <small>#{order.id}</small></h3>
              <button className="icon" onClick={() => setOrder(null)}>×</button>
            </div>
            <div className="lines">
              {active.map((it) => (
                <div key={it.id} className="line">
                  <div>
                    <div className="lname">{it.qty} × {it.name}</div>
                    <div className="lmeta">{inr(it.unitPrice)} {it.sentToKitchen ? <span className="tag">KOT</span> : <span className="tag new">new</span>}</div>
                  </div>
                  <div className="lright">
                    <b>{inr(it.qty * it.unitPrice)}</b>
                    <button className="icon danger" title="Remove" onClick={() => (it.sentToKitchen ? setVoiding(it) : voidItem(it, ''))}>−</button>
                  </div>
                </div>
              ))}
              {!active.length && <Empty>Tap items on the menu to add them.</Empty>}
            </div>
            <div className="ticket-foot">
              <div className="total"><span>Running total</span><b>{inr(running)}</b></div>
              <div className="row gap">
                {kotEnabled && <button className="btn block" disabled={!unsent} onClick={sendKot}>Send KOT {unsent ? `(${unsent})` : ''}</button>}
                <button className="btn primary block" disabled={!active.length} onClick={() => setBilling(true)}>Bill</button>
              </div>
              {!active.length && <button className="btn ghost block sm" onClick={closeEmpty}>Close empty order</button>}
            </div>
          </>
        )}
      </section>

      {billing && order && (
        <BillModal
          orderId={order.id}
          printerName={printer}
          onClose={() => setBilling(false)}
          onDone={() => {
            setBilling(false);
            setOrder(null);
            refreshFloor();
          }}
        />
      )}
      {voiding && <VoidModal item={voiding} onClose={() => setVoiding(null)} onConfirm={(r) => voidItem(voiding, r)} />}
      <span hidden>{user.id}</span>
    </div>
  );
}

function VoidModal({ item, onClose, onConfirm }: { item: OrderItem; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={`Remove ${item.name}?`} onClose={onClose} width={420}>
      <p className="muted">This item was already sent to the kitchen. The owner will be notified.</p>
      <div className="chips">
        {['Customer changed mind', 'Wrong item entered', 'Item not available', 'Quality complaint'].map((r) => (
          <button key={r} className={`chip ${reason === r ? 'active' : ''}`} onClick={() => setReason(r)}>{r}</button>
        ))}
      </div>
      <input placeholder="Or type a reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Keep item</button>
        <button className="btn danger" disabled={reason.trim().length < 3} onClick={() => onConfirm(reason)}>Remove</button>
      </div>
    </Modal>
  );
}
