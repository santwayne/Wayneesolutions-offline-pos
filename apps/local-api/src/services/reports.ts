import type { DashboardSummary, OrderType, PaymentMethod } from '@pos/shared';
import type { AppContext } from '../context';
import { localHour, nowIso, sqlTzModifier } from '../lib/time';
import { stockLevels } from './catalog';

/** Owner dashboard for one outlet-local date. Cancelled bills are excluded from sales and shown separately. */
export function dashboardSummary(ctx: AppContext, date: string): DashboardSummary {
  const db = ctx.db;
  const paid = db
    .prepare(
      `SELECT COUNT(*) n, COALESCE(SUM(subtotal),0) gross, COALESCE(SUM(discount),0) disc, COALESCE(SUM(tax_total),0) tax, COALESCE(SUM(grand_total),0) net
       FROM invoices WHERE invoice_date = ? AND status = 'paid'`,
    )
    .get(date) as { n: number; gross: number; disc: number; tax: number; net: number };
  const cancelled = db
    .prepare(`SELECT COUNT(*) n, COALESCE(SUM(grand_total),0) v FROM invoices WHERE invoice_date = ? AND status = 'cancelled'`)
    .get(date) as { n: number; v: number };
  const payments: Record<PaymentMethod, number> = { cash: 0, upi: 0, card: 0, other: 0 };
  for (const p of db
    .prepare(
      `SELECT p.method, SUM(p.amount) v FROM payments p JOIN invoices i ON i.id = p.invoice_id
       WHERE i.invoice_date = ? AND i.status = 'paid' GROUP BY p.method`,
    )
    .all(date) as { method: PaymentMethod; v: number }[])
    payments[p.method] = p.v;
  const byOrderType: Record<OrderType, { count: number; total: number }> = {
    dine_in: { count: 0, total: 0 },
    takeaway: { count: 0, total: 0 },
    delivery: { count: 0, total: 0 },
  };
  for (const o of db
    .prepare(`SELECT order_type t, COUNT(*) n, SUM(grand_total) v FROM invoices WHERE invoice_date = ? AND status='paid' GROUP BY order_type`)
    .all(date) as { t: OrderType; n: number; v: number }[])
    byOrderType[o.t] = { count: o.n, total: o.v };
  const openOrders = (db.prepare(`SELECT COUNT(*) n FROM orders WHERE status = 'open'`).get() as { n: number }).n;
  const alertsToday = (db
    .prepare(`SELECT COUNT(*) n FROM audit_events WHERE is_alert = 1 AND date(occurred_at, '${sqlTzModifier()}') = ?`)
    .get(date) as { n: number }).n;
  return {
    date,
    generatedAt: nowIso(),
    invoiceCount: paid.n,
    grossSales: paid.gross,
    discounts: paid.disc,
    taxTotal: paid.tax,
    netSales: paid.net,
    cancelledCount: cancelled.n,
    cancelledValue: cancelled.v,
    averageBill: paid.n ? Math.round(paid.net / paid.n) : 0,
    payments,
    byOrderType,
    openOrders,
    alertsToday,
  };
}

export function salesReport(ctx: AppContext, from: string, to: string) {
  const days = ctx.db
    .prepare(
      `SELECT invoice_date AS date,
        SUM(CASE WHEN status='paid' THEN 1 ELSE 0 END) AS invoiceCount,
        SUM(CASE WHEN status='paid' THEN grand_total ELSE 0 END) AS netSales,
        SUM(CASE WHEN status='paid' THEN tax_total ELSE 0 END) AS taxTotal,
        SUM(CASE WHEN status='paid' THEN discount ELSE 0 END) AS discounts,
        SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelledCount,
        SUM(CASE WHEN status='cancelled' THEN grand_total ELSE 0 END) AS cancelledValue
       FROM invoices WHERE invoice_date BETWEEN ? AND ? GROUP BY invoice_date ORDER BY invoice_date`,
    )
    .all(from, to) as { date: string; invoiceCount: number; netSales: number; taxTotal: number; discounts: number; cancelledCount: number; cancelledValue: number }[];
  const totals = days.reduce(
    (a, d) => ({
      invoiceCount: a.invoiceCount + d.invoiceCount,
      netSales: a.netSales + d.netSales,
      taxTotal: a.taxTotal + d.taxTotal,
      discounts: a.discounts + d.discounts,
      cancelledCount: a.cancelledCount + d.cancelledCount,
      cancelledValue: a.cancelledValue + d.cancelledValue,
    }),
    { invoiceCount: 0, netSales: 0, taxTotal: 0, discounts: 0, cancelledCount: 0, cancelledValue: 0 },
  );
  return { from, to, days, totals };
}

export function itemReport(ctx: AppContext, from: string, to: string) {
  return ctx.db
    .prepare(
      `SELECT ii.description_snapshot AS name, SUM(ii.qty) AS qty, SUM(ii.line_total) AS amount
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.invoice_date BETWEEN ? AND ? AND i.status = 'paid'
       GROUP BY ii.product_id, ii.description_snapshot ORDER BY amount DESC`,
    )
    .all(from, to);
}

export function hourlyReport(ctx: AppContext, date: string) {
  const rows = ctx.db.prepare(`SELECT created_at, grand_total FROM invoices WHERE invoice_date = ? AND status='paid'`).all(date) as { created_at: string; grand_total: number }[];
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, invoiceCount: 0, netSales: 0 }));
  for (const r of rows) {
    const h = localHour(r.created_at);
    hours[h].invoiceCount++;
    hours[h].netSales += r.grand_total;
  }
  return hours;
}

/** Staff activity — the owner's main view for spotting misuse. */
export function staffReport(ctx: AppContext, from: string, to: string) {
  return ctx.db
    .prepare(
      `SELECT u.id, u.display_name AS name, u.role,
        (SELECT COUNT(*) FROM invoices i WHERE i.created_by = u.id AND i.invoice_date BETWEEN @from AND @to AND i.status='paid') AS invoiceCount,
        (SELECT COALESCE(SUM(grand_total),0) FROM invoices i WHERE i.created_by = u.id AND i.invoice_date BETWEEN @from AND @to AND i.status='paid') AS netSales,
        (SELECT COALESCE(SUM(discount),0) FROM invoices i WHERE i.created_by = u.id AND i.invoice_date BETWEEN @from AND @to AND i.status='paid') AS discounts,
        (SELECT COUNT(*) FROM invoices i WHERE i.cancelled_by = u.id AND date(i.cancelled_at, '${sqlTzModifier()}') BETWEEN @from AND @to) AS cancellations,
        (SELECT COUNT(*) FROM audit_events a WHERE a.user_id = u.id AND a.action = 'kot.item_voided' AND date(a.occurred_at, '${sqlTzModifier()}') BETWEEN @from AND @to) AS voidsAfterKot,
        (SELECT COUNT(*) FROM audit_events a WHERE a.user_id = u.id AND a.action = 'invoice.reprinted' AND date(a.occurred_at, '${sqlTzModifier()}') BETWEEN @from AND @to) AS reprints,
        (SELECT COUNT(*) FROM cash_events c WHERE c.user_id = u.id AND c.type = 'drawer_open_no_sale' AND date(c.created_at, '${sqlTzModifier()}') BETWEEN @from AND @to) AS drawerNoSale,
        (SELECT COALESCE(SUM(variance),0) FROM shifts s WHERE s.user_id = u.id AND s.closed_at IS NOT NULL AND date(s.closed_at, '${sqlTzModifier()}') BETWEEN @from AND @to) AS cashVariance
       FROM users u WHERE u.role IN ('cashier','admin') ORDER BY netSales DESC`,
    )
    .all({ from, to });
}

export function listAlerts(ctx: AppContext, from: string, to: string, limit: number) {
  return ctx.db
    .prepare(
      `SELECT a.id, a.action, a.severity, a.message, u.display_name AS userName, a.occurred_at AS occurredAt
       FROM audit_events a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.is_alert = 1 AND date(a.occurred_at, '${sqlTzModifier()}') BETWEEN ? AND ? ORDER BY a.id DESC LIMIT ?`,
    )
    .all(from, to, limit);
}

export function listShifts(ctx: AppContext, from: string, to: string) {
  return ctx.db
    .prepare(
      `SELECT s.id, u.display_name AS userName, s.opened_at AS openedAt, s.closed_at AS closedAt, s.opening_cash AS openingCash,
        s.expected_cash AS expectedCash, s.counted_cash AS countedCash, s.variance
       FROM shifts s JOIN users u ON u.id = s.user_id WHERE date(s.opened_at, '${sqlTzModifier()}') BETWEEN ? AND ? ORDER BY s.id DESC`,
    )
    .all(from, to);
}

export function inventorySummary(ctx: AppContext) {
  const items = stockLevels(ctx);
  return { items, lowStock: items.filter((i) => i.stock <= i.lowStockLevel) };
}
