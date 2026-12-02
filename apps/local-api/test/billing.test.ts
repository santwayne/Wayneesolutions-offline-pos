import { describe, expect, it } from 'vitest';
import { makeCtx, setupOutlet } from './helpers';

describe('billing', () => {
  it('quick bill: sequential numbers, totals, stock, works with no internet dependency', async () => {
    const ctx = makeCtx();
    const { local, C, ids } = await setupOutlet(ctx);
    const b1 = await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }, { productId: ids.lassi, qty: 2 }], payments: [{ method: 'cash', amount: 29400 }] });
    expect(b1.status).toBe(200);
    expect(b1.body.totals.grandTotal).toBe(29400);
    expect(b1.body.invoiceNumber).toMatch(/\/000001$/);
    expect(b1.body.print.printedBy).toBe('html');
    const b2 = await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.lassi, qty: 1 }], payments: [{ method: 'upi', amount: 4200 }] });
    expect(b2.body.invoiceNumber).toMatch(/\/000002$/);
    const stock = ctx.db.prepare('SELECT SUM(qty_delta) s FROM stock_movements WHERE product_id = ?').get(ids.lassi) as { s: number };
    expect(stock.s).toBe(47);
  });

  it('payments must equal the total; discounts need a reason and alert when high', async () => {
    const ctx = makeCtx();
    const { local, C, ids } = await setupOutlet(ctx);
    const bad = await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], payments: [{ method: 'cash', amount: 100 }] });
    expect(bad.status).toBe(400);
    const noReason = await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], discount: 5000, payments: [{ method: 'cash', amount: 15800 }] });
    expect(noReason.status).toBe(400);
    const ok = await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], discount: 5000, discountReason: 'regular customer', payments: [{ method: 'cash', amount: 15800 }] });
    expect(ok.status).toBe(200);
    const alert = ctx.db.prepare(`SELECT message FROM audit_events WHERE action='discount.high'`).get() as { message: string };
    expect(alert.message).toContain('25%');
  });

  it('dine-in: KOT before bill, void after KOT raises an alert', async () => {
    const ctx = makeCtx();
    const { local, C, ids } = await setupOutlet(ctx);
    const o = (await local.post('/api/v1/pos/orders').set(C).send({ orderType: 'dine_in', tableId: ids.table })).body.id;
    const items = await local.post(`/api/v1/pos/orders/${o}/items`).set(C).send({ items: [{ productId: ids.thali, qty: 2 }, { productId: ids.lassi, qty: 1 }] });
    const early = await local.post(`/api/v1/pos/orders/${o}/bill`).set(C).send({ payments: [{ method: 'cash', amount: 46200 }] });
    expect(early.status).toBe(400);
    const kot = await local.post(`/api/v1/pos/orders/${o}/kot`).set(C).send({});
    expect(kot.body.kotNumber).toBe(1);
    const lassiLine = items.body.items.find((i: any) => i.productId === ids.lassi);
    const noReason = await local.post(`/api/v1/pos/orders/${o}/items/${lassiLine.id}/void`).set(C).send({ reason: '' });
    expect(noReason.status).toBe(400);
    await local.post(`/api/v1/pos/orders/${o}/items/${lassiLine.id}/void`).set(C).send({ reason: 'customer changed mind' });
    expect(ctx.db.prepare(`SELECT COUNT(*) c FROM audit_events WHERE action='kot.item_voided' AND is_alert=1`).get()).toEqual({ c: 1 });
    const bill = await local.post(`/api/v1/pos/orders/${o}/bill`).set(C).send({ payments: [{ method: 'card', amount: 42000 }] });
    expect(bill.status).toBe(200);
    expect(bill.body.totals.grandTotal).toBe(42000);
    const tables = (await local.get('/api/v1/pos/tables').set(C)).body;
    expect(tables[0].openOrderId).toBeNull();
  });

  it('completed invoices are immutable; cancellation = credit note + stock back + alert', async () => {
    const ctx = makeCtx();
    const { local, C, ids } = await setupOutlet(ctx);
    const b = (await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.lassi, qty: 3 }], payments: [{ method: 'cash', amount: 12600 }] })).body;
    expect(() => ctx.db.prepare('DELETE FROM invoices WHERE id = ?').run(b.invoiceId)).toThrow(/cannot be deleted/);
    expect(() => ctx.db.prepare('UPDATE invoices SET grand_total = 1 WHERE id = ?').run(b.invoiceId)).toThrow(/cannot be edited/);
    expect(() => ctx.db.prepare('DELETE FROM invoice_items').run()).toThrow();
    expect(() => ctx.db.prepare('DELETE FROM audit_events').run()).toThrow();
    const c = await local.post(`/api/v1/pos/invoices/${b.invoiceId}/cancel`).set(C).send({ reason: 'wrong item billed' });
    expect(c.status).toBe(200);
    expect(c.body.creditNoteNumber).toMatch(/^CN/);
    const again = await local.post(`/api/v1/pos/invoices/${b.invoiceId}/cancel`).set(C).send({ reason: 'again' });
    expect(again.status).toBe(409);
    const stock = ctx.db.prepare('SELECT SUM(qty_delta) s FROM stock_movements WHERE product_id = ?').get(ids.lassi) as { s: number };
    expect(stock.s).toBe(50);
    expect(ctx.db.prepare(`SELECT COUNT(*) c FROM invoices`).get()).toEqual({ c: 1 });
    expect(ctx.db.prepare(`SELECT severity FROM audit_events WHERE action='invoice.cancelled'`).get()).toEqual({ severity: 'critical' });
  });

  it('shift close flags a cash shortage', async () => {
    const ctx = makeCtx();
    const { local, C, ids } = await setupOutlet(ctx);
    await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], payments: [{ method: 'cash', amount: 21000 }] });
    await local.post('/api/v1/pos/cash').set(C).send({ type: 'drawer_open_no_sale', reason: 'change for customer' });
    const shift = (await local.get('/api/v1/pos/shift').set(C)).body;
    expect(shift.expectedCash).toBe(121000);
    const close = await local.post('/api/v1/pos/shift/close').set(C).send({ countedCash: 111000 });
    expect(close.body.variance).toBe(-10000);
    const a = ctx.db.prepare(`SELECT severity, message FROM audit_events WHERE action='shift.cash_variance'`).get() as any;
    expect(a.severity).toBe('critical');
    expect(a.message).toContain('SHORT');
    expect(ctx.db.prepare(`SELECT COUNT(*) c FROM audit_events WHERE action='drawer.opened_no_sale' AND is_alert=1`).get()).toEqual({ c: 1 });
  });

  it('billing requires an open shift', async () => {
    const ctx = makeCtx();
    const { local, A, ids } = await setupOutlet(ctx);
    const r = await local.post('/api/v1/pos/quick-bill').set(A).send({ items: [{ productId: ids.thali, qty: 1 }], payments: [{ method: 'cash', amount: 21000 }] });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/shift/);
  });
});
