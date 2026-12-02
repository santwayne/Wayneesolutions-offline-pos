import type { OrderType, PaymentMethod } from '@pos/shared';
import type { AppContext } from '../context';
import type { AuthUser } from './auth';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { fyOf, localDate } from '../lib/time';
import { audit } from './audit';
import { getBoolSetting, getNumberSetting, getSetting } from './settings';
import { computeInvoice } from './tax';

interface ProductRow {
  id: number;
  name: string;
  hsn: string | null;
  selling_price: number;
  tax_rate: number;
  track_stock: number;
  active: number;
}

const r = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

// ---------------------------------------------------------------- shifts

export function currentShift(ctx: AppContext, userId: number) {
  return ctx.db.prepare('SELECT * FROM shifts WHERE user_id = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1').get(userId) as
    | { id: number; opened_at: string; opening_cash: number }
    | undefined;
}

export function openShift(ctx: AppContext, user: AuthUser, openingCash: number) {
  if (currentShift(ctx, user.id)) throw conflict('You already have an open shift');
  const info = ctx.db.prepare('INSERT INTO shifts (user_id, opening_cash) VALUES (?, ?)').run(user.id, openingCash);
  audit(ctx, { userId: user.id, action: 'shift.opened', entityType: 'shift', entityId: Number(info.lastInsertRowid), message: `${user.displayName} opened a shift with ${r(openingCash)} cash` });
  return { id: Number(info.lastInsertRowid) };
}

export function expectedCash(ctx: AppContext, shiftId: number): number {
  const s = ctx.db.prepare('SELECT opening_cash FROM shifts WHERE id = ?').get(shiftId) as { opening_cash: number };
  const cashSales = (ctx.db
    .prepare(`SELECT COALESCE(SUM(p.amount),0) v FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.shift_id = ? AND p.method = 'cash'`)
    .get(shiftId) as { v: number }).v;
  // Cash handed back for bills cancelled during this shift.
  const cashRefunds = (ctx.db
    .prepare(
      `SELECT COALESCE(SUM(p.amount),0) v FROM payments p JOIN invoices i ON i.id = p.invoice_id
       JOIN credit_notes c ON c.invoice_id = i.id
       WHERE i.shift_id = ? AND p.method = 'cash'`,
    )
    .get(shiftId) as { v: number }).v;
  const moves = ctx.db
    .prepare(`SELECT type, COALESCE(SUM(amount),0) v FROM cash_events WHERE shift_id = ? GROUP BY type`)
    .all(shiftId) as { type: string; v: number }[];
  const cashIn = moves.find((m) => m.type === 'cash_in')?.v ?? 0;
  const cashOut = moves.find((m) => m.type === 'cash_out')?.v ?? 0;
  return s.opening_cash + cashSales - cashRefunds + cashIn - cashOut;
}

export function closeShift(ctx: AppContext, user: AuthUser, countedCash: number, notes?: string) {
  const shift = currentShift(ctx, user.id);
  if (!shift) throw badRequest('No open shift');
  const expected = expectedCash(ctx, shift.id);
  const variance = countedCash - expected;
  ctx.db
    .prepare(`UPDATE shifts SET closed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), expected_cash = ?, counted_cash = ?, variance = ?, notes = ? WHERE id = ?`)
    .run(expected, countedCash, variance, notes ?? null, shift.id);
  const threshold = getNumberSetting(ctx, 'cash_variance_alert');
  const big = Math.abs(variance) > threshold;
  audit(ctx, {
    userId: user.id,
    action: big ? 'shift.cash_variance' : 'shift.closed',
    entityType: 'shift',
    entityId: shift.id,
    severity: big ? (variance < 0 ? 'critical' : 'warning') : 'info',
    alert: big,
    message: big
      ? `Cash ${variance < 0 ? 'SHORT' : 'excess'} by ${r(Math.abs(variance))} at ${user.displayName}'s shift close (expected ${r(expected)}, counted ${r(countedCash)})`
      : `${user.displayName} closed shift: expected ${r(expected)}, counted ${r(countedCash)}`,
    details: { expected, countedCash, variance },
  });
  return { shiftId: shift.id, expected, counted: countedCash, variance };
}

export function cashEvent(ctx: AppContext, user: AuthUser, type: 'drawer_open_no_sale' | 'cash_in' | 'cash_out', amount: number, reason: string) {
  if (!reason.trim()) throw badRequest('A reason is required');
  const shift = currentShift(ctx, user.id);
  if (!shift) throw badRequest('Open a shift first');
  const info = ctx.db.prepare('INSERT INTO cash_events (shift_id, type, amount, reason, user_id) VALUES (?, ?, ?, ?, ?)').run(shift.id, type, amount, reason, user.id);
  const isNoSale = type === 'drawer_open_no_sale';
  audit(ctx, {
    userId: user.id,
    action: isNoSale ? 'drawer.opened_no_sale' : `cash.${type}`,
    entityType: 'cash_event',
    entityId: Number(info.lastInsertRowid),
    severity: 'warning',
    alert: true,
    message: isNoSale
      ? `${user.displayName} opened the cash drawer without a sale — "${reason}"`
      : `${user.displayName}: ${type === 'cash_in' ? 'cash added' : 'cash taken out'} ${r(amount)} — "${reason}"`,
  });
}

// ---------------------------------------------------------------- orders / KOT

function product(ctx: AppContext, id: number): ProductRow {
  const p = ctx.db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
  if (!p || !p.active) throw badRequest(`Item ${id} is not available`);
  return p;
}

export function createOrder(ctx: AppContext, user: AuthUser, input: { orderType: OrderType; tableId?: number | null; notes?: string }) {
  if (input.orderType === 'dine_in') {
    if (!input.tableId) throw badRequest('Choose a table');
    const t = ctx.db.prepare('SELECT id FROM dining_tables WHERE id = ? AND active = 1').get(input.tableId);
    if (!t) throw badRequest('Table not found');
    const busy = ctx.db.prepare(`SELECT id FROM orders WHERE table_id = ? AND status = 'open'`).get(input.tableId) as { id: number } | undefined;
    if (busy) return { id: busy.id, existing: true };
  }
  const info = ctx.db
    .prepare('INSERT INTO orders (order_type, table_id, notes, created_by) VALUES (?, ?, ?, ?)')
    .run(input.orderType, input.orderType === 'dine_in' ? input.tableId : null, input.notes ?? null, user.id);
  return { id: Number(info.lastInsertRowid), existing: false };
}

function openOrder(ctx: AppContext, orderId: number) {
  const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
    | { id: number; status: string; order_type: OrderType; table_id: number | null; customer_id: number | null }
    | undefined;
  if (!o) throw notFound('Order not found');
  if (o.status !== 'open') throw conflict('This order is already closed');
  return o;
}

export function addOrderItems(ctx: AppContext, user: AuthUser, orderId: number, items: { productId: number; qty: number; note?: string }[]) {
  openOrder(ctx, orderId);
  const ins = ctx.db.prepare(
    'INSERT INTO order_items (order_id, product_id, name_snapshot, qty, unit_price, tax_rate, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  ctx.db.transaction(() => {
    for (const it of items) {
      const p = product(ctx, it.productId);
      ins.run(orderId, p.id, p.name, it.qty, p.selling_price, p.tax_rate, it.note ?? null, user.id);
    }
  })();
  return getOrder(ctx, orderId);
}

export function voidOrderItem(ctx: AppContext, user: AuthUser, orderId: number, itemId: number, reason: string) {
  openOrder(ctx, orderId);
  const it = ctx.db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(itemId, orderId) as
    | { id: number; status: string; kot_id: number | null; name_snapshot: string; qty: number; unit_price: number }
    | undefined;
  if (!it || it.status !== 'active') throw notFound('Item not found');
  const afterKot = it.kot_id !== null;
  if (afterKot && !reason.trim()) throw badRequest('A reason is required to remove an item already sent to the kitchen');
  ctx.db.prepare(`UPDATE order_items SET status = 'voided', void_reason = ?, voided_by = ? WHERE id = ?`).run(reason || null, user.id, itemId);
  audit(ctx, {
    userId: user.id,
    action: afterKot ? 'kot.item_voided' : 'order.item_removed',
    entityType: 'order',
    entityId: orderId,
    severity: afterKot ? 'warning' : 'info',
    alert: afterKot,
    message: afterKot
      ? `${user.displayName} removed ${it.qty} × ${it.name_snapshot} (${r(it.qty * it.unit_price)}) after KOT — "${reason}"`
      : `${user.displayName} removed ${it.qty} × ${it.name_snapshot} before KOT`,
  });
  return getOrder(ctx, orderId);
}

export function sendKot(ctx: AppContext, user: AuthUser, orderId: number) {
  openOrder(ctx, orderId);
  const pending = ctx.db.prepare(`SELECT id FROM order_items WHERE order_id = ? AND status = 'active' AND kot_id IS NULL`).all(orderId);
  if (!pending.length) throw badRequest('No new items to send to the kitchen');
  const date = localDate();
  return ctx.db.transaction(() => {
    const next = (ctx.db.prepare('SELECT COALESCE(MAX(kot_number),0)+1 n FROM kots WHERE kot_date = ?').get(date) as { n: number }).n;
    const info = ctx.db.prepare('INSERT INTO kots (order_id, kot_number, kot_date, created_by) VALUES (?, ?, ?, ?)').run(orderId, next, date, user.id);
    const kotId = Number(info.lastInsertRowid);
    ctx.db.prepare(`UPDATE order_items SET kot_id = ? WHERE order_id = ? AND status = 'active' AND kot_id IS NULL`).run(kotId, orderId);
    return { kotId, kotNumber: next };
  })();
}

export function getKot(ctx: AppContext, kotId: number) {
  const k = ctx.db
    .prepare(
      `SELECT k.id, k.kot_number AS kotNumber, k.created_at AS createdAt, o.order_type AS orderType, t.name AS tableName, u.display_name AS createdBy
       FROM kots k JOIN orders o ON o.id = k.order_id LEFT JOIN dining_tables t ON t.id = o.table_id JOIN users u ON u.id = k.created_by WHERE k.id = ?`,
    )
    .get(kotId);
  if (!k) throw notFound('KOT not found');
  const items = ctx.db.prepare(`SELECT name_snapshot AS name, qty, note FROM order_items WHERE kot_id = ? AND status = 'active'`).all(kotId);
  return { ...(k as object), items };
}

export function getOrder(ctx: AppContext, orderId: number) {
  const o = ctx.db
    .prepare(
      `SELECT o.id, o.order_type AS orderType, o.table_id AS tableId, t.name AS tableName, o.status, o.notes, o.created_at AS createdAt
       FROM orders o LEFT JOIN dining_tables t ON t.id = o.table_id WHERE o.id = ?`,
    )
    .get(orderId);
  if (!o) throw notFound('Order not found');
  const items = ctx.db
    .prepare(
      `SELECT id, product_id AS productId, name_snapshot AS name, qty, unit_price AS unitPrice, tax_rate AS taxRate, note,
       kot_id IS NOT NULL AS sentToKitchen, status FROM order_items WHERE order_id = ? ORDER BY id`,
    )
    .all(orderId);
  return { ...(o as object), items };
}

export function listOpenOrders(ctx: AppContext) {
  return ctx.db
    .prepare(
      `SELECT o.id, o.order_type AS orderType, o.table_id AS tableId, t.name AS tableName, o.created_at AS createdAt,
        COALESCE((SELECT SUM(qty*unit_price) FROM order_items WHERE order_id = o.id AND status='active'),0) AS runningTotal
       FROM orders o LEFT JOIN dining_tables t ON t.id = o.table_id WHERE o.status = 'open' ORDER BY o.id`,
    )
    .all();
}

export function voidEmptyOrder(ctx: AppContext, user: AuthUser, orderId: number) {
  openOrder(ctx, orderId);
  const active = ctx.db.prepare(`SELECT COUNT(*) c FROM order_items WHERE order_id = ? AND status='active'`).get(orderId) as { c: number };
  if (active.c > 0) throw badRequest('Remove all items before closing the order');
  ctx.db.prepare(`UPDATE orders SET status='voided', closed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(orderId);
  audit(ctx, { userId: user.id, action: 'order.voided', entityType: 'order', entityId: orderId, message: `${user.displayName} closed an empty order` });
}

// ---------------------------------------------------------------- invoices

export interface BillInput {
  discount?: number;
  discountReason?: string;
  payments: { method: PaymentMethod; amount: number; reference?: string }[];
  customer?: { name?: string; phone?: string; gstin?: string };
}

interface BillLine {
  productId: number;
  description: string;
  hsn: string | null;
  qty: number;
  unitPrice: number;
  taxRate: number;
  trackStock: boolean;
}

function nextNumber(ctx: AppContext, table: 'invoices' | 'credit_notes', fy: string): number {
  return (ctx.db.prepare(`SELECT COALESCE(MAX(seq),0)+1 n FROM ${table} WHERE fy = ?`).get(fy) as { n: number }).n;
}

function createInvoice(
  ctx: AppContext,
  user: AuthUser,
  lines: BillLine[],
  meta: { orderId: number | null; orderType: OrderType; tableName: string | null },
  input: BillInput,
) {
  const shift = currentShift(ctx, user.id);
  if (!shift) throw badRequest('Open a shift before billing');
  const pricesIncludeTax = getBoolSetting(ctx, 'prices_include_tax');
  const totals = computeInvoice(lines, input.discount ?? 0, pricesIncludeTax, getBoolSetting(ctx, 'round_off'));
  const paid = input.payments.reduce((a, p) => a + p.amount, 0);
  if (paid !== totals.grandTotal) throw badRequest(`Payments (${r(paid)}) must equal the bill total (${r(totals.grandTotal)})`);
  if (totals.discount > 0 && !input.discountReason?.trim()) throw badRequest('A reason is required for a discount');

  const date = localDate();
  const fy = fyOf(date);
  const prefix = getSetting(ctx, 'invoice_prefix');

  const result = ctx.db.transaction(() => {
    const seq = nextNumber(ctx, 'invoices', fy);
    const invoiceNumber = `${prefix}${fy}/${String(seq).padStart(6, '0')}`;
    const info = ctx.db
      .prepare(
        `INSERT INTO invoices (invoice_number, fy, seq, invoice_date, order_id, order_type, table_name_snapshot,
          customer_name_snapshot, customer_phone_snapshot, customer_gstin_snapshot, prices_include_tax,
          subtotal, discount, discount_reason, taxable, cgst, sgst, tax_total, round_off, grand_total, created_by, shift_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        invoiceNumber, fy, seq, date, meta.orderId, meta.orderType, meta.tableName,
        input.customer?.name || null, input.customer?.phone || null, input.customer?.gstin || null, pricesIncludeTax ? 1 : 0,
        totals.subtotal, totals.discount, input.discountReason || null, totals.taxable, totals.cgst, totals.sgst,
        totals.taxTotal, totals.roundOff, totals.grandTotal, user.id, shift.id,
      );
    const invoiceId = Number(info.lastInsertRowid);
    const insLine = ctx.db.prepare(
      `INSERT INTO invoice_items (invoice_id, product_id, description_snapshot, hsn_snapshot, qty, unit_price, discount, tax_rate, taxable, tax_amount, line_total)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const insStock = ctx.db.prepare(
      `INSERT INTO stock_movements (product_id, movement_type, qty_delta, source_type, source_id, created_by) VALUES (?, 'sale', ?, 'invoice', ?, ?)`,
    );
    totals.lines.forEach((t, i) => {
      const l = lines[i];
      insLine.run(invoiceId, l.productId, l.description, l.hsn, l.qty, l.unitPrice, t.discount, l.taxRate, t.taxable, t.taxAmount, t.lineTotal);
      if (l.trackStock) insStock.run(l.productId, -l.qty, invoiceId, user.id);
    });
    const insPay = ctx.db.prepare('INSERT INTO payments (invoice_id, method, amount, reference) VALUES (?, ?, ?, ?)');
    for (const p of input.payments) insPay.run(invoiceId, p.method, p.amount, p.reference || null);
    if (meta.orderId) {
      ctx.db.prepare(`UPDATE orders SET status='billed', closed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(meta.orderId);
    }
    audit(ctx, { userId: user.id, action: 'invoice.created', entityType: 'invoice', entityId: invoiceId, message: `Bill ${invoiceNumber} for ${r(totals.grandTotal)}` });
    const pct = totals.subtotal ? (totals.discount * 100) / totals.subtotal : 0;
    if (totals.discount > 0 && pct >= getNumberSetting(ctx, 'discount_alert_percent')) {
      audit(ctx, {
        userId: user.id,
        action: 'discount.high',
        entityType: 'invoice',
        entityId: invoiceId,
        severity: 'warning',
        alert: true,
        message: `${user.displayName} gave ${pct.toFixed(0)}% discount (${r(totals.discount)}) on bill ${invoiceNumber} — "${input.discountReason}"`,
      });
    }
    return { invoiceId, invoiceNumber };
  })();
  return { ...result, totals };
}

/** Merge identical order lines (same product, price, tax) into one invoice line. */
function linesFromOrder(ctx: AppContext, orderId: number): BillLine[] {
  const rows = ctx.db
    .prepare(
      `SELECT oi.product_id, oi.name_snapshot, p.hsn, SUM(oi.qty) qty, oi.unit_price, oi.tax_rate, p.track_stock
       FROM order_items oi JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ? AND oi.status = 'active'
       GROUP BY oi.product_id, oi.unit_price, oi.tax_rate ORDER BY MIN(oi.id)`,
    )
    .all(orderId) as { product_id: number; name_snapshot: string; hsn: string | null; qty: number; unit_price: number; tax_rate: number; track_stock: number }[];
  return rows.map((x) => ({
    productId: x.product_id,
    description: x.name_snapshot,
    hsn: x.hsn,
    qty: x.qty,
    unitPrice: x.unit_price,
    taxRate: x.tax_rate,
    trackStock: !!x.track_stock,
  }));
}

export function billOrder(ctx: AppContext, user: AuthUser, orderId: number, input: BillInput) {
  const o = openOrder(ctx, orderId);
  const lines = linesFromOrder(ctx, orderId);
  if (!lines.length) throw badRequest('The order has no items');
  if (getBoolSetting(ctx, 'kot_enabled')) {
    const unsent = ctx.db.prepare(`SELECT COUNT(*) c FROM order_items WHERE order_id = ? AND status='active' AND kot_id IS NULL`).get(orderId) as { c: number };
    if (unsent.c > 0 && o.order_type === 'dine_in') throw badRequest('Send all items to the kitchen (KOT) before billing');
  }
  const tableName = o.table_id ? ((ctx.db.prepare('SELECT name FROM dining_tables WHERE id = ?').get(o.table_id) as { name: string }).name) : null;
  return createInvoice(ctx, user, lines, { orderId, orderType: o.order_type, tableName }, input);
}

export function previewOrder(ctx: AppContext, orderId: number, discount: number) {
  openOrder(ctx, orderId);
  const lines = linesFromOrder(ctx, orderId);
  if (!lines.length) throw badRequest('The order has no items');
  const t = computeInvoice(lines, discount, getBoolSetting(ctx, 'prices_include_tax'), getBoolSetting(ctx, 'round_off'));
  return { subtotal: t.subtotal, discount: t.discount, taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, taxTotal: t.taxTotal, roundOff: t.roundOff, grandTotal: t.grandTotal };
}

/** Counter / takeaway quick bill without a running order. */
export function quickBill(ctx: AppContext, user: AuthUser, items: { productId: number; qty: number }[], orderType: OrderType, input: BillInput) {
  if (!items.length) throw badRequest('Add at least one item');
  const merged = new Map<number, number>();
  for (const it of items) merged.set(it.productId, (merged.get(it.productId) ?? 0) + it.qty);
  const lines: BillLine[] = [...merged].map(([id, qty]) => {
    const p = product(ctx, id);
    return { productId: p.id, description: p.name, hsn: p.hsn, qty, unitPrice: p.selling_price, taxRate: p.tax_rate, trackStock: !!p.track_stock };
  });
  return createInvoice(ctx, user, lines, { orderId: null, orderType, tableName: null }, input);
}

export function getInvoice(ctx: AppContext, id: number) {
  const inv = ctx.db
    .prepare(
      `SELECT i.id, i.invoice_number AS invoiceNumber, i.invoice_date AS invoiceDate, i.created_at AS createdAt, i.order_type AS orderType,
        i.table_name_snapshot AS tableName, i.customer_name_snapshot AS customerName, i.customer_phone_snapshot AS customerPhone,
        i.customer_gstin_snapshot AS customerGstin, i.prices_include_tax AS pricesIncludeTax, i.subtotal, i.discount,
        i.discount_reason AS discountReason, i.taxable, i.cgst, i.sgst, i.igst, i.tax_total AS taxTotal, i.round_off AS roundOff,
        i.grand_total AS grandTotal, i.status, i.reprint_count AS reprintCount, i.cancelled_at AS cancelledAt,
        i.cancel_reason AS cancelReason, u.display_name AS createdBy, cu.display_name AS cancelledBy
       FROM invoices i JOIN users u ON u.id = i.created_by LEFT JOIN users cu ON cu.id = i.cancelled_by WHERE i.id = ?`,
    )
    .get(id);
  if (!inv) throw notFound('Bill not found');
  const items = ctx.db
    .prepare(
      `SELECT description_snapshot AS description, hsn_snapshot AS hsn, qty, unit_price AS unitPrice, discount, tax_rate AS taxRate,
        taxable, tax_amount AS taxAmount, line_total AS lineTotal FROM invoice_items WHERE invoice_id = ? ORDER BY id`,
    )
    .all(id);
  const payments = ctx.db.prepare('SELECT method, amount, reference, paid_at AS paidAt FROM payments WHERE invoice_id = ? ORDER BY id').all(id);
  const creditNote = ctx.db
    .prepare('SELECT credit_note_number AS number, amount, reason, created_at AS createdAt FROM credit_notes WHERE invoice_id = ?')
    .get(id) ?? null;
  return { ...(inv as object), items, payments, creditNote };
}

export function cancelInvoice(ctx: AppContext, user: AuthUser, id: number, reason: string) {
  if (reason.trim().length < 3) throw badRequest('A reason is required to cancel a bill');
  if (user.role === 'cashier' && !getBoolSetting(ctx, 'cashier_can_cancel')) throw forbidden('Only an admin can cancel bills');
  const inv = ctx.db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as
    | { id: number; status: string; invoice_number: string; grand_total: number; invoice_date: string }
    | undefined;
  if (!inv) throw notFound('Bill not found');
  if (inv.status === 'cancelled') throw conflict('This bill is already cancelled');
  const date = localDate();
  const fy = fyOf(date);
  const res = ctx.db.transaction(() => {
    ctx.db
      .prepare(`UPDATE invoices SET status='cancelled', cancelled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), cancelled_by=?, cancel_reason=? WHERE id = ?`)
      .run(user.id, reason, id);
    const seq = nextNumber(ctx, 'credit_notes', fy);
    const number = `CN${fy}/${String(seq).padStart(5, '0')}`;
    ctx.db
      .prepare('INSERT INTO credit_notes (credit_note_number, fy, seq, invoice_id, amount, reason, created_by) VALUES (?,?,?,?,?,?,?)')
      .run(number, fy, seq, id, inv.grand_total, reason, user.id);
    const stockLines = ctx.db
      .prepare(`SELECT product_id, qty_delta FROM stock_movements WHERE source_type='invoice' AND source_id = ? AND movement_type='sale'`)
      .all(id) as { product_id: number; qty_delta: number }[];
    const insStock = ctx.db.prepare(
      `INSERT INTO stock_movements (product_id, movement_type, qty_delta, source_type, source_id, created_by) VALUES (?, 'sale_cancel', ?, 'invoice', ?, ?)`,
    );
    for (const s of stockLines) insStock.run(s.product_id, -s.qty_delta, id, user.id);
    return number;
  })();
  audit(ctx, {
    userId: user.id,
    action: 'invoice.cancelled',
    entityType: 'invoice',
    entityId: id,
    severity: 'critical',
    alert: true,
    message: `${user.displayName} cancelled bill ${inv.invoice_number} (${r(inv.grand_total)}) — "${reason}"`,
  });
  return { creditNoteNumber: res };
}

export function markReprint(ctx: AppContext, user: AuthUser, id: number) {
  const inv = ctx.db.prepare('SELECT invoice_number, grand_total, reprint_count FROM invoices WHERE id = ?').get(id) as
    | { invoice_number: string; grand_total: number; reprint_count: number }
    | undefined;
  if (!inv) throw notFound('Bill not found');
  ctx.db.prepare('UPDATE invoices SET reprint_count = reprint_count + 1 WHERE id = ?').run(id);
  audit(ctx, {
    userId: user.id,
    action: 'invoice.reprinted',
    entityType: 'invoice',
    entityId: id,
    severity: 'warning',
    alert: true,
    message: `${user.displayName} reprinted bill ${inv.invoice_number} (${r(inv.grand_total)}) — copy #${inv.reprint_count + 1}`,
  });
}

export function listInvoices(
  ctx: AppContext,
  q: { from: string; to: string; status?: 'paid' | 'cancelled'; page: number; pageSize: number },
) {
  const where = ['i.invoice_date BETWEEN ? AND ?'];
  const args: (string | number)[] = [q.from, q.to];
  if (q.status) {
    where.push('i.status = ?');
    args.push(q.status);
  }
  const total = (ctx.db.prepare(`SELECT COUNT(*) c FROM invoices i WHERE ${where.join(' AND ')}`).get(...args) as { c: number }).c;
  const rows = ctx.db
    .prepare(
      `SELECT i.id, i.invoice_number AS invoiceNumber, i.invoice_date AS invoiceDate, i.created_at AS createdAt, i.order_type AS orderType,
        i.table_name_snapshot AS tableName, i.grand_total AS grandTotal, i.status, u.display_name AS createdBy,
        (SELECT GROUP_CONCAT(DISTINCT method) FROM payments WHERE invoice_id = i.id) AS paymentMethods
       FROM invoices i JOIN users u ON u.id = i.created_by WHERE ${where.join(' AND ')}
       ORDER BY i.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, q.pageSize, (q.page - 1) * q.pageSize);
  return { total, page: q.page, pageSize: q.pageSize, rows };
}
