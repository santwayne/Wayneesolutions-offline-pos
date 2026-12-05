import http from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { asNetwork, makeCtx, setupOutlet } from './helpers';
import { syncOnce, _testing } from '../src/services/loopdesk';

const KEY = 'lpos_' + 'a'.repeat(48);

/** A fake Loopdesk: records what the POS sends, serves the orders we give it. */
async function fakeLoopdesk() {
  const seen: { method: string; path: string; auth: string; body: any }[] = [];
  const state = { orders: [] as any[], closed: [] as any[], rejectKey: false };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      seen.push({ method: req.method!, path: req.url!, auth: String(req.headers.authorization), body });
      res.setHeader('content-type', 'application/json');
      if (state.rejectKey) return res.writeHead(401).end(JSON.stringify({ error: 'POS link key rejected' }));
      if (req.url === '/api/pos-link/menu') return res.end(JSON.stringify({ ok: true }));
      if (req.url === '/api/pos-link/orders') return res.end(JSON.stringify({ orders: state.orders, closed: state.closed, active: true }));
      if (req.url?.startsWith('/api/pos-link/orders/')) return res.end(JSON.stringify({ ok: true }));
      res.writeHead(404).end('{}');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { url, seen, state, close: () => server.close() };
}

const order = (over: Record<string, unknown> = {}) => ({
  id: 'cl_order_1', no: 41, kind: 'ORDER', status: 'NEW',
  table: { posId: null, name: 'T1' },
  items: [], totalPaise: 0, note: 'Less spicy', customerName: 'Simran', customerPhone: null, ...over,
});

const settle = () => new Promise((r) => setTimeout(r, 150));

describe('Loopdesk table QR orders', () => {
  let close: (() => void) | null = null;
  afterEach(() => {
    close?.();
    _testing.resetRunning();
  });

  it('links, sends the menu, takes an order, accepts it onto the table with a KOT and tells Loopdesk', async () => {
    const ctx = makeCtx();
    const { local, A, C, ids } = await setupOutlet(ctx);
    const ld = await fakeLoopdesk();
    close = ld.close;

    // Admin links the outlet (key never echoed back)
    expect((await local.put('/api/v1/admin/loopdesk').set(A).send({ url: 'ftp://x', key: KEY })).status).toBe(400);
    expect((await local.put('/api/v1/admin/loopdesk').set(A).send({ url: ld.url, key: 'rk_live_nope' })).status).toBe(400);
    const linked = await local.put('/api/v1/admin/loopdesk').set(A).send({ url: ld.url + '/', key: KEY });
    expect(linked.status).toBe(200);
    expect(linked.body).toMatchObject({ linked: true, url: ld.url, keyPrefix: 'lpos_aaaaaa' });
    expect(JSON.stringify(linked.body)).not.toContain(KEY);
    // Cashiers can't change it; the key is not in the general settings
    expect((await local.put('/api/v1/admin/loopdesk').set(C).send({ url: ld.url, key: KEY })).status).toBe(403);
    expect(JSON.stringify((await local.get('/api/v1/admin/settings').set(A)).body)).not.toContain('lpos_');

    // 1st round: menu + tables go up with the key
    ld.state.orders = [order({ table: { posId: ids.table, name: 'T1' }, items: [
      { posId: ids.thali, name: 'Veg Thali', qty: 2, pricePaise: 1, note: null },
      { posId: ids.lassi, name: 'Sweet Lassi', qty: 1, pricePaise: 4000, note: 'no ice' },
    ], totalPaise: 44000 })];
    let r = await syncOnce(ctx);
    expect(r).toMatchObject({ ok: true, added: 1 });
    const menu = ld.seen.find((s) => s.path === '/api/pos-link/menu')!;
    expect(menu.auth).toBe(`Bearer ${KEY}`);
    expect(menu.body.products.map((p: any) => p.name)).toEqual(['Veg Thali', 'Sweet Lassi']);
    expect(menu.body.products[0]).toMatchObject({ id: ids.thali, pricePaise: 20000, categoryId: ids.cat, active: true });
    expect(menu.body.tables[0]).toMatchObject({ id: ids.table, name: 'T1' });

    // 2nd round: same menu is not sent again; the same order isn't added twice
    const menuCalls = () => ld.seen.filter((s) => s.path === '/api/pos-link/menu').length;
    r = await syncOnce(ctx);
    expect(r.added).toBe(0);
    expect(menuCalls()).toBe(1);

    // The counter sees it
    const inbox = await local.get('/api/v1/pos/qr-inbox').set(C);
    expect(inbox.body.pending).toHaveLength(1);
    const q = inbox.body.pending[0];
    expect(q).toMatchObject({ no: 41, kind: 'ORDER', table: 'T1', state: 'pending', total: 44000 });

    // Accept → dine-in order on T1, priced from the POS menu (not the cloud), KOT made
    const acc = await local.post(`/api/v1/pos/qr-inbox/${q.id}/accept`).set(C).send({});
    expect(acc.status).toBe(200);
    expect(acc.body.kotNumber).toBe(1);
    expect(acc.body.print.printedBy).toBe('html');
    const o = (await local.get(`/api/v1/pos/orders/${acc.body.orderId}`).set(C)).body;
    expect(o).toMatchObject({ orderType: 'dine_in', tableName: 'T1', status: 'open' });
    expect(o.items.map((i: any) => [i.name, i.qty, i.unitPrice, i.note, !!i.sentToKitchen])).toEqual([
      ['Veg Thali', 2, 20000, null, true],
      ['Sweet Lassi', 1, 4000, 'no ice', true],
    ]);
    expect((await local.post(`/api/v1/pos/qr-inbox/${q.id}/accept`).set(C).send({})).status).toBe(409);

    // Loopdesk is told right away: imported, with the POS order id
    await settle();
    const ack = ld.seen.find((s) => s.path === '/api/pos-link/orders/cl_order_1')!;
    expect(ack.body).toEqual({ action: 'imported', posOrderId: acc.body.orderId });
    expect(ctx.db.prepare('SELECT acked FROM qr_inbox WHERE id = ?').get(q.id)).toEqual({ acked: 1 });

    // A second QR order for the same table joins the open order
    ld.state.orders = [order({ id: 'cl_order_2', no: 42, table: { posId: ids.table, name: 'T1' }, items: [{ posId: ids.lassi, name: 'Sweet Lassi', qty: 1, pricePaise: 4000, note: null }] })];
    await syncOnce(ctx);
    const q2 = (await local.get('/api/v1/pos/qr-inbox').set(C)).body.pending[0];
    const acc2 = await local.post(`/api/v1/pos/qr-inbox/${q2.id}/accept`).set(C).send({});
    expect(acc2.body.orderId).toBe(acc.body.orderId);
    expect(acc2.body.kotNumber).toBe(2);

    // Audit trail for the owner
    const actions = (ctx.db.prepare(`SELECT action FROM audit_events WHERE action LIKE 'loopdesk.%'`).all() as { action: string }[]).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['loopdesk.linked', 'loopdesk.received', 'loopdesk.accepted']));
  });

  it('reject, waiter / bill requests, cancelled in Loopdesk, unknown dish or table', async () => {
    const ctx = makeCtx();
    const { local, A, C, ids } = await setupOutlet(ctx);
    const ld = await fakeLoopdesk();
    close = ld.close;
    await local.put('/api/v1/admin/loopdesk').set(A).send({ url: ld.url, key: KEY });
    const item = { posId: ids.thali, name: 'Veg Thali', qty: 1, pricePaise: 20000, note: null };
    ld.state.orders = [
      order({ id: 'o_rej', no: 1, table: { posId: ids.table, name: 'T1' }, items: [item] }),
      order({ id: 'o_wait', no: 2, kind: 'WAITER', table: { posId: ids.table, name: 'T1' } }),
      order({ id: 'o_cancel', no: 3, table: { posId: ids.table, name: 'T1' }, items: [item] }),
      order({ id: 'o_gone', no: 4, table: { posId: ids.table, name: 'T1' }, items: [{ ...item, posId: 999, name: 'Old Dish' }] }),
      order({ id: 'o_table', no: 5, table: { posId: null, name: 'Rooftop 9' }, items: [item] }),
    ];
    await syncOnce(ctx);
    const pending = () => local.get('/api/v1/pos/qr-inbox').set(C).then((r) => r.body.pending as any[]);
    const byNo = async (n: number) => (await pending()).find((p) => p.no === n);
    expect(await pending()).toHaveLength(5);

    const rej = await byNo(1);
    expect((await local.post(`/api/v1/pos/qr-inbox/${rej.id}/seen`).set(C).send({})).status).toBe(400);
    expect((await local.post(`/api/v1/pos/qr-inbox/${rej.id}/reject`).set(C).send({ reason: 'Kitchen closed' })).status).toBe(200);
    const wait = await byNo(2);
    expect((await local.post(`/api/v1/pos/qr-inbox/${wait.id}/accept`).set(C).send({})).status).toBe(400);
    expect((await local.post(`/api/v1/pos/qr-inbox/${wait.id}/seen`).set(C).send({})).status).toBe(200);

    const gone = await byNo(4);
    const g = await local.post(`/api/v1/pos/qr-inbox/${gone.id}/accept`).set(C).send({});
    expect(g.status).toBe(400);
    expect(g.body.message).toMatch(/Old Dish/);
    const tbl = await byNo(5);
    const t = await local.post(`/api/v1/pos/qr-inbox/${tbl.id}/accept`).set(C).send({});
    expect(t.status).toBe(400);
    expect(t.body.message).toMatch(/Rooftop 9/);
    // Nothing half-made: no order on T1 from the failed accepts
    expect((ctx.db.prepare(`SELECT COUNT(*) c FROM orders`).get() as { c: number }).c).toBe(0);

    // Cancelled in Loopdesk before the counter acted
    ld.state.orders = [];
    ld.state.closed = [{ id: 'o_cancel', status: 'CANCELLED' }];
    await syncOnce(ctx);
    expect((await pending()).map((p) => p.no).sort()).toEqual([4, 5]);
    const c = await local.post(`/api/v1/pos/qr-inbox/${(await local.get('/api/v1/pos/qr-inbox').set(C)).body.recent.find((x: any) => x.no === 3).id}/accept`).set(C).send({});
    expect(c.status).toBe(409);

    await settle();
    const answers = Object.fromEntries(ld.seen.filter((s) => s.method === 'POST' && s.path.startsWith('/api/pos-link/orders/')).map((s) => [s.path.split('/').pop(), s.body]));
    expect(answers.o_rej).toEqual({ action: 'rejected', reason: 'Kitchen closed' });
    expect(answers.o_wait).toEqual({ action: 'seen' });
  });

  it('a wrong key or no internet is reported, billing is untouched, answers are retried later', async () => {
    const ctx = makeCtx();
    const { local, A, C, ids } = await setupOutlet(ctx);
    const ld = await fakeLoopdesk();
    close = ld.close;
    await local.put('/api/v1/admin/loopdesk').set(A).send({ url: ld.url, key: KEY });
    ld.state.orders = [order({ table: { posId: ids.table, name: 'T1' }, items: [{ posId: ids.thali, name: 'Veg Thali', qty: 1, pricePaise: 20000, note: null }] })];
    await syncOnce(ctx);

    ld.state.rejectKey = true;
    const bad = await syncOnce(ctx);
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/rejected the POS key/);
    expect((await local.get('/api/v1/admin/loopdesk').set(A)).body.lastError).toMatch(/rejected the POS key/);

    // Loopdesk down: accept still works at the counter; the answer waits
    ld.close();
    close = null;
    const q = (await local.get('/api/v1/pos/qr-inbox').set(C)).body.pending[0];
    expect((await local.post(`/api/v1/pos/qr-inbox/${q.id}/accept`).set(C).send({})).status).toBe(200);
    await settle();
    expect(ctx.db.prepare('SELECT acked FROM qr_inbox WHERE id = ?').get(q.id)).toEqual({ acked: 0 });
    expect((await syncOnce(ctx)).ok).toBe(false);
    // Normal billing never depended on it
    expect((await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], payments: [{ method: 'cash', amount: 21000 }] })).status).toBe(200);

    // Back online with a good key: the pending answer is delivered
    const ld2 = await fakeLoopdesk();
    close = ld2.close;
    await local.put('/api/v1/admin/loopdesk').set(A).send({ url: ld2.url });
    expect((await syncOnce(ctx)).ok).toBe(true);
    expect(ld2.seen.find((s) => s.path === '/api/pos-link/orders/cl_order_1')?.body.action).toBe('imported');
    expect(ctx.db.prepare('SELECT acked FROM qr_inbox WHERE id = ?').get(q.id)).toEqual({ acked: 1 });

    // Unlink
    const u = await local.post('/api/v1/admin/loopdesk/unlink').set(A).send({});
    expect(u.body.linked).toBe(false);
    expect((await syncOnce(ctx)).added).toBe(0);
  });

  it('QR inbox is for the outlet computer only', async () => {
    const ctx = makeCtx();
    const { C } = await setupOutlet(ctx);
    expect((await asNetwork(ctx, 'vpn').get('/api/v1/pos/qr-inbox').set(C)).status).toBe(403);
  });
});
