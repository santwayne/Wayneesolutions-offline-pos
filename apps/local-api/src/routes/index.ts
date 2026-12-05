import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { AppContext } from '../context';
import { asyncH, localOnly, readOnlyForDevices, requireAuth, requireRole } from '../middleware';
import { badRequest, forbidden, unauthorized } from '../lib/errors';
import { isDateStr, localDate } from '../lib/time';
import * as auth from '../services/auth';
import * as billing from '../services/billing';
import * as catalog from '../services/catalog';
import * as reports from '../services/reports';
import * as backup from '../services/backup';
import * as printing from '../services/printing';
import * as loopdesk from '../services/loopdesk';
import { audit } from '../services/audit';
import { EDITABLE_SETTINGS, allSettings, getSetting, setSetting } from '../services/settings';

const paise = z.number().int().min(0).max(1_000_000_000);
const id = z.coerce.number().int().positive();
const role = z.enum(['admin', 'cashier', 'owner']);
const orderType = z.enum(['dine_in', 'takeaway', 'delivery']);
const payment = z.object({ method: z.enum(['cash', 'upi', 'card', 'other']), amount: paise.min(1), reference: z.string().max(60).optional() });
const billInput = z.object({
  discount: paise.optional(),
  discountReason: z.string().max(120).optional(),
  payments: z.array(payment).min(1).max(5),
  customer: z.object({ name: z.string().max(80).optional(), phone: z.string().max(20).optional(), gstin: z.string().max(15).optional() }).optional(),
});

function dateRange(q: Record<string, unknown>) {
  const today = localDate();
  const from = typeof q.from === 'string' && q.from ? q.from : today;
  const to = typeof q.to === 'string' && q.to ? q.to : from;
  if (!isDateStr(from) || !isDateStr(to)) throw badRequest('Dates must be YYYY-MM-DD');
  if (from > to) throw badRequest('"from" must be before "to"');
  if ((Date.parse(to) - Date.parse(from)) / 86400e3 > 366) throw badRequest('Range can be at most one year');
  return { from, to };
}

export function buildRoutes(ctx: AppContext): Router {
  const r = Router();
  const authed = requireAuth(ctx);
  const authLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

  // ------------------------------------------------------------ health (no business data)
  r.get('/health', (req, res) => {
    const token = req.header('x-device-token');
    if (req.network !== 'local' && !auth.isValidDeviceToken(ctx, token)) throw unauthorized('Unknown device');
    res.json({ status: 'ok', version: ctx.config.version, time: new Date().toISOString() });
  });

  // ------------------------------------------------------------ first-run setup (outlet PC only)
  r.get('/setup/status', localOnly, (_req, res) => res.json({ needsSetup: !auth.hasAnyAdmin(ctx) }));
  r.post('/setup', localOnly, (req, res) => {
    if (auth.hasAnyAdmin(ctx)) throw forbidden('Setup is already complete');
    const b = z
      .object({
        businessName: z.string().min(1).max(80),
        admin: z.object({ username: z.string(), displayName: z.string().min(1), password: z.string(), pin: z.string().optional() }),
        owner: z.object({ username: z.string(), displayName: z.string().min(1), password: z.string() }).optional(),
      })
      .parse(req.body);
    const adminId = auth.createUser(ctx, { ...b.admin, role: 'admin' }, null);
    if (b.owner) auth.createUser(ctx, { ...b.owner, role: 'owner' }, adminId);
    setSetting(ctx, 'business_name', b.businessName);
    setSetting(ctx, 'setup_complete', '1');
    res.json({ ok: true, recoveryKey: backup.recoveryKey(ctx) });
  });

  // ------------------------------------------------------------ auth
  r.post('/auth/login', authLimiter, localOnly, (req, res) => {
    const b = z.object({ username: z.string().min(1).max(32), password: z.string().min(1).max(200) }).parse(req.body);
    res.json(auth.loginLocal(ctx, b.username, b.password, 'password'));
  });
  r.post('/auth/pin-login', authLimiter, localOnly, (req, res) => {
    const b = z.object({ username: z.string().min(1).max(32), pin: z.string().min(4).max(6) }).parse(req.body);
    res.json(auth.loginLocal(ctx, b.username, b.pin, 'pin'));
  });
  r.post('/auth/device-login', authLimiter, (req, res) => {
    const token = req.header('x-device-token');
    if (!token) throw unauthorized('Device token missing');
    const b = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
    res.json(auth.loginDevice(ctx, token, b.password));
  });
  r.post('/auth/pair', authLimiter, (req, res) => {
    const b = z
      .object({ code: z.string().regex(/^\d{6}$/), deviceName: z.string().min(1).max(60), username: z.string().max(32), password: z.string().max(200) })
      .parse(req.body);
    res.json(auth.pairDevice(ctx, b));
  });
  r.post('/auth/refresh', authLimiter, (req, res) => {
    const b = z.object({ refreshToken: z.string().min(10).max(200) }).parse(req.body);
    res.json(auth.refresh(ctx, b.refreshToken));
  });
  r.post('/auth/logout', (req, res) => {
    const b = z.object({ refreshToken: z.string().max(200) }).parse(req.body);
    auth.logout(ctx, b.refreshToken);
    res.json({ ok: true });
  });
  r.get('/auth/me', authed, (req, res) =>
    res.json({ user: req.user, business: getSetting(ctx, 'business_name'), printerName: getSetting(ctx, 'html_printer_name'), kotEnabled: getSetting(ctx, 'kot_enabled') === '1' }),
  );

  // ------------------------------------------------------------ owner / remote read-only views
  const ownerView = [authed, readOnlyForDevices, requireRole('owner', 'admin')];
  r.get('/dashboard/summary', ...ownerView, (req, res) => {
    const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : localDate();
    if (!isDateStr(date)) throw badRequest('date must be YYYY-MM-DD');
    res.json(reports.dashboardSummary(ctx, date));
  });
  r.get('/reports/sales', ...ownerView, (req, res) => {
    const { from, to } = dateRange(req.query);
    res.json(reports.salesReport(ctx, from, to));
  });
  r.get('/reports/items', ...ownerView, (req, res) => {
    const { from, to } = dateRange(req.query);
    res.json(reports.itemReport(ctx, from, to));
  });
  r.get('/reports/hourly', ...ownerView, (req, res) => {
    const { from } = dateRange(req.query);
    res.json(reports.hourlyReport(ctx, from));
  });
  r.get('/staff/sales', ...ownerView, (req, res) => {
    const q = req.query.date ? { from: req.query.date, to: req.query.date } : req.query;
    const { from, to } = dateRange(q as Record<string, unknown>);
    res.json(reports.staffReport(ctx, from, to));
  });
  r.get('/alerts', ...ownerView, (req, res) => {
    const { from, to } = dateRange(req.query);
    const limit = Math.min(200, Number(req.query.limit) || 100);
    res.json(reports.listAlerts(ctx, from, to, limit));
  });
  r.get('/shifts', ...ownerView, (req, res) => {
    const { from, to } = dateRange(req.query);
    res.json(reports.listShifts(ctx, from, to));
  });
  r.get('/inventory/summary', ...ownerView, (_req, res) => res.json(reports.inventorySummary(ctx)));
  r.get('/open-orders', ...ownerView, (_req, res) => res.json(billing.listOpenOrders(ctx)));
  r.get('/invoices', authed, readOnlyForDevices, (req, res) => {
    const { from, to } = dateRange(req.query);
    if (req.user!.role === 'cashier' && (from !== localDate() || to !== localDate())) throw forbidden('Cashiers can only see today’s bills');
    const status = req.query.status === 'paid' || req.query.status === 'cancelled' ? req.query.status : undefined;
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 50));
    res.json(billing.listInvoices(ctx, { from, to, status, page, pageSize }));
  });
  r.get('/invoices/:id', authed, readOnlyForDevices, (req, res) => {
    const inv = billing.getInvoice(ctx, id.parse(req.params.id)) as unknown as { invoiceDate: string };
    if (req.user!.role === 'cashier' && inv.invoiceDate !== localDate()) throw forbidden('Cashiers can only see today’s bills');
    res.json(inv);
  });

  // ------------------------------------------------------------ counter operations (outlet PC only)
  const pos = [localOnly, authed, requireRole('cashier', 'admin', 'owner')];
  r.get('/pos/catalog', ...pos, (_req, res) => res.json({ categories: catalog.listCategories(ctx), products: catalog.listProducts(ctx) }));
  r.get('/pos/tables', ...pos, (_req, res) => res.json(catalog.listTables(ctx)));
  r.get('/pos/orders', ...pos, (_req, res) => res.json(billing.listOpenOrders(ctx)));
  r.post('/pos/orders', ...pos, (req, res) => {
    const b = z.object({ orderType, tableId: z.number().int().positive().nullable().optional(), notes: z.string().max(200).optional() }).parse(req.body);
    res.json(billing.createOrder(ctx, req.user!, b));
  });
  r.get('/pos/orders/:id', ...pos, (req, res) => res.json(billing.getOrder(ctx, id.parse(req.params.id))));
  r.post('/pos/orders/:id/items', ...pos, (req, res) => {
    const b = z.object({ items: z.array(z.object({ productId: z.number().int().positive(), qty: z.number().int().min(1).max(999), note: z.string().max(100).optional() })).min(1).max(100) }).parse(req.body);
    res.json(billing.addOrderItems(ctx, req.user!, id.parse(req.params.id), b.items));
  });
  r.post('/pos/orders/:id/items/:itemId/void', ...pos, (req, res) => {
    const b = z.object({ reason: z.string().max(120).default('') }).parse(req.body);
    res.json(billing.voidOrderItem(ctx, req.user!, id.parse(req.params.id), id.parse(req.params.itemId), b.reason));
  });
  r.post('/pos/orders/:id/void', ...pos, (req, res) => {
    billing.voidEmptyOrder(ctx, req.user!, id.parse(req.params.id));
    res.json({ ok: true });
  });
  r.post('/pos/orders/:id/kot', ...pos, asyncH(async (req, res) => {
    const k = billing.sendKot(ctx, req.user!, id.parse(req.params.id));
    const printed = await printing.print(ctx, printing.kotReceipt(ctx, k.kotId)).catch((e) => ({ printedBy: 'error', error: e.message, lines: printing.kotReceipt(ctx, k.kotId) }));
    res.json({ ...k, print: printed });
  }));
  r.post('/pos/orders/:id/preview', ...pos, (req, res) => {
    const b = z.object({ discount: paise.optional() }).parse(req.body);
    res.json(billing.previewOrder(ctx, id.parse(req.params.id), b.discount ?? 0));
  });
  r.post('/pos/orders/:id/bill', ...pos, asyncH(async (req, res) => {
    const b = billInput.parse(req.body);
    const inv = billing.billOrder(ctx, req.user!, id.parse(req.params.id), b);
    const hasCash = b.payments.some((p) => p.method === 'cash');
    const printed = await printing.print(ctx, printing.invoiceReceipt(ctx, inv.invoiceId), hasCash).catch((e) => ({ printedBy: 'error', error: e.message, lines: printing.invoiceReceipt(ctx, inv.invoiceId) }));
    res.json({ ...inv, print: printed });
  }));
  r.post('/pos/quick-bill', ...pos, asyncH(async (req, res) => {
    const b = billInput.extend({
      orderType: orderType.default('takeaway'),
      items: z.array(z.object({ productId: z.number().int().positive(), qty: z.number().int().min(1).max(999) })).min(1).max(100),
    }).parse(req.body);
    const inv = billing.quickBill(ctx, req.user!, b.items, b.orderType, b);
    const hasCash = b.payments.some((p) => p.method === 'cash');
    const printed = await printing.print(ctx, printing.invoiceReceipt(ctx, inv.invoiceId), hasCash).catch((e) => ({ printedBy: 'error', error: e.message, lines: printing.invoiceReceipt(ctx, inv.invoiceId) }));
    res.json({ ...inv, print: printed });
  }));
  r.post('/pos/invoices/:id/reprint', ...pos, asyncH(async (req, res) => {
    const invId = id.parse(req.params.id);
    billing.markReprint(ctx, req.user!, invId);
    const lines = printing.invoiceReceipt(ctx, invId, 'DUPLICATE COPY');
    res.json(await printing.print(ctx, lines).catch((e) => ({ printedBy: 'error', error: e.message, lines })));
  }));
  r.post('/pos/invoices/:id/cancel', ...pos, (req, res) => {
    const b = z.object({ reason: z.string().min(3).max(200) }).parse(req.body);
    res.json(billing.cancelInvoice(ctx, req.user!, id.parse(req.params.id), b.reason));
  });
  r.get('/pos/shift', ...pos, (req, res) => {
    const s = billing.currentShift(ctx, req.user!.id);
    res.json(s ? { ...s, expectedCash: billing.expectedCash(ctx, s.id) } : null);
  });
  r.post('/pos/shift/open', ...pos, (req, res) => {
    const b = z.object({ openingCash: paise }).parse(req.body);
    res.json(billing.openShift(ctx, req.user!, b.openingCash));
  });
  r.post('/pos/shift/close', ...pos, (req, res) => {
    const b = z.object({ countedCash: paise, notes: z.string().max(200).optional() }).parse(req.body);
    res.json(billing.closeShift(ctx, req.user!, b.countedCash, b.notes));
  });
  r.post('/pos/cash', ...pos, asyncH(async (req, res) => {
    const b = z.object({ type: z.enum(['drawer_open_no_sale', 'cash_in', 'cash_out']), amount: paise.default(0), reason: z.string().min(1).max(120) }).parse(req.body);
    billing.cashEvent(ctx, req.user!, b.type, b.amount, b.reason);
    if (b.type === 'drawer_open_no_sale' && getSetting(ctx, 'printer_mode') === 'network') {
      await printing.sendToNetworkPrinter(ctx, printing.DRAWER_KICK).catch(() => undefined);
    }
    res.json({ ok: true });
  }));
  r.get('/pos/receipt/invoice/:id', ...pos, (req, res) => res.json(printing.invoiceReceipt(ctx, id.parse(req.params.id))));
  r.get('/pos/receipt/kot/:id', ...pos, (req, res) => res.json(printing.kotReceipt(ctx, id.parse(req.params.id))));

  // ------------------------------------------------------------ Loopdesk table QR orders (counter)
  r.get('/pos/qr-inbox', ...pos, (_req, res) => res.json(loopdesk.listInbox(ctx)));
  r.post('/pos/qr-inbox/:id/accept', ...pos, asyncH(async (req, res) => {
    const a = loopdesk.accept(ctx, req.user!, id.parse(req.params.id));
    const print = a.kotId
      ? await printing.print(ctx, printing.kotReceipt(ctx, a.kotId)).catch((e) => ({ printedBy: 'error', error: e.message, lines: printing.kotReceipt(ctx, a.kotId!) }))
      : null;
    res.json({ ...a, print });
  }));
  r.post('/pos/qr-inbox/:id/reject', ...pos, (req, res) => {
    const b = z.object({ reason: z.string().max(120).default('') }).parse(req.body);
    loopdesk.reject(ctx, req.user!, id.parse(req.params.id), b.reason);
    res.json({ ok: true });
  });
  r.post('/pos/qr-inbox/:id/seen', ...pos, (req, res) => {
    loopdesk.seen(ctx, req.user!, id.parse(req.params.id));
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ admin (outlet PC only)
  const admin = [localOnly, authed, requireRole('admin')];
  r.get('/admin/settings', ...admin, (_req, res) => res.json(allSettings(ctx)));
  // Loopdesk table QR ordering link (the key is never sent back, only its first characters).
  r.get('/admin/loopdesk', ...admin, (_req, res) => res.json(loopdesk.status(ctx)));
  r.put('/admin/loopdesk', ...admin, (req, res) => {
    const b = z.object({ url: z.string().min(8).max(200), key: z.string().max(100).nullish() }).parse(req.body);
    loopdesk.saveLink(ctx, req.user!, b);
    res.json(loopdesk.status(ctx));
  });
  r.post('/admin/loopdesk/sync', ...admin, asyncH(async (_req, res) => {
    const s = await loopdesk.syncOnce(ctx);
    res.json({ ...loopdesk.status(ctx), result: s });
  }));
  r.post('/admin/loopdesk/unlink', ...admin, (req, res) => {
    loopdesk.unlink(ctx, req.user!);
    res.json(loopdesk.status(ctx));
  });
  r.put('/admin/settings', ...admin, (req, res) => {
    const b = z.record(z.string().max(300)).parse(req.body);
    for (const [k, v] of Object.entries(b)) {
      if (!EDITABLE_SETTINGS.includes(k)) throw badRequest(`Unknown setting ${k}`);
      setSetting(ctx, k, v);
    }
    audit(ctx, { userId: req.user!.id, action: 'settings.updated', message: `Settings changed: ${Object.keys(b).join(', ')}` });
    res.json(allSettings(ctx));
  });
  r.get('/admin/users', ...admin, (_req, res) => res.json(auth.listUsers(ctx)));
  r.post('/admin/users', ...admin, (req, res) => {
    const b = z.object({ username: z.string(), displayName: z.string().min(1).max(60), password: z.string(), pin: z.string().optional(), role }).parse(req.body);
    res.json({ id: auth.createUser(ctx, b, req.user!.id) });
  });
  r.patch('/admin/users/:id', ...admin, (req, res) => {
    const b = z.object({ displayName: z.string().min(1).max(60).optional(), password: z.string().optional(), pin: z.string().nullable().optional(), role: role.optional(), active: z.boolean().optional() }).parse(req.body);
    auth.updateUser(ctx, id.parse(req.params.id), b, req.user!.id);
    res.json({ ok: true });
  });
  r.get('/admin/categories', ...admin, (_req, res) => res.json(catalog.listCategories(ctx, true)));
  r.post('/admin/categories', ...admin, (req, res) => {
    const b = z.object({ id: z.number().int().positive().optional(), name: z.string().max(60), sort: z.number().int().optional(), active: z.boolean().optional() }).parse(req.body);
    res.json({ id: catalog.upsertCategory(ctx, req.user!, b) });
  });
  const productInput = z.object({
    name: z.string().max(80),
    categoryId: z.number().int().positive().nullable().optional(),
    sku: z.string().max(40).nullable().optional(),
    barcode: z.string().max(40).nullable().optional(),
    unit: z.string().max(10).optional(),
    hsn: z.string().max(10).nullable().optional(),
    purchasePrice: paise.optional(),
    sellingPrice: paise,
    taxRate: z.number().int().min(0).max(2800),
    trackStock: z.boolean().optional(),
    lowStockLevel: z.number().int().min(0).optional(),
    active: z.boolean().optional(),
  });
  r.get('/admin/products', ...admin, (_req, res) => res.json(catalog.listProducts(ctx, true)));
  r.post('/admin/products', ...admin, (req, res) => res.json({ id: catalog.createProduct(ctx, req.user!, productInput.parse(req.body)) }));
  r.patch('/admin/products/:id', ...admin, (req, res) => {
    catalog.updateProduct(ctx, req.user!, id.parse(req.params.id), productInput.partial().parse(req.body));
    res.json({ ok: true });
  });
  r.get('/admin/tables', ...admin, (_req, res) => res.json(catalog.listTables(ctx, true)));
  r.post('/admin/tables', ...admin, (req, res) => {
    const b = z.object({ id: z.number().int().positive().optional(), name: z.string().max(20), area: z.string().max(30).optional(), seats: z.number().int().min(1).max(50).optional(), active: z.boolean().optional() }).parse(req.body);
    res.json({ id: catalog.upsertTable(ctx, b) });
  });
  r.get('/admin/suppliers', ...admin, (_req, res) => res.json(catalog.listSuppliers(ctx)));
  r.post('/admin/suppliers', ...admin, (req, res) => {
    const b = z.object({ id: z.number().int().positive().optional(), name: z.string().max(80), phone: z.string().max(20).optional(), address: z.string().max(200).optional(), gstin: z.string().max(15).optional() }).parse(req.body);
    res.json({ id: catalog.upsertSupplier(ctx, b) });
  });
  r.get('/admin/stock', ...admin, (_req, res) => res.json(catalog.stockLevels(ctx)));
  r.post('/admin/stock/adjust', ...admin, (req, res) => {
    const b = z.object({ productId: z.number().int().positive(), qtyDelta: z.number().int().min(-100000).max(100000), type: z.enum(['adjustment', 'wastage', 'opening']), note: z.string().max(200) }).parse(req.body);
    catalog.adjustStock(ctx, req.user!, b);
    res.json({ ok: true });
  });
  r.get('/admin/purchases', ...admin, (req, res) => {
    const { from, to } = dateRange(req.query);
    res.json(catalog.listPurchases(ctx, from, to));
  });
  r.post('/admin/purchases', ...admin, (req, res) => {
    const b = z.object({
      supplierId: z.number().int().positive().nullable().optional(),
      supplierInvoiceNumber: z.string().max(40).optional(),
      purchaseDate: z.string().refine(isDateStr).optional(),
      items: z.array(z.object({ productId: z.number().int().positive(), qty: z.number().int().min(1), unitCost: paise, taxRate: z.number().int().min(0).max(2800).optional() })).min(1).max(200),
    }).parse(req.body);
    res.json(catalog.createPurchase(ctx, req.user!, b));
  });
  r.get('/admin/devices', ...admin, (_req, res) => res.json(auth.listDevices(ctx)));
  r.post('/admin/devices/pairing-code', ...admin, (req, res) =>
    res.json({ ...auth.createPairingCode(ctx, req.user!.id), host: ctx.config.vpnBind || null, port: ctx.config.port }),
  );
  r.post('/admin/devices/:id/revoke', ...admin, (req, res) => {
    auth.revokeDevice(ctx, id.parse(req.params.id), req.user!.id);
    res.json({ ok: true });
  });
  r.get('/admin/backups', ...admin, (_req, res) => res.json(backup.backupStatus(ctx)));
  r.post('/admin/backups/run', ...admin, asyncH(async (req, res) => res.json(await backup.runBackup(ctx, 'manual', req.user!.id))));
  r.post('/admin/backups/recovery-key', ...admin, (req, res) => {
    const b = z.object({ password: z.string().max(200) }).parse(req.body);
    auth.loginLocal(ctx, req.user!.username, b.password, 'password'); // re-confirm admin password
    audit(ctx, { userId: req.user!.id, action: 'backup.key_viewed', severity: 'warning', alert: true, message: `${req.user!.displayName} viewed the backup recovery key` });
    res.json({ recoveryKey: backup.recoveryKey(ctx) });
  });
  r.post('/admin/backups/restore', ...admin, asyncH(async (req, res) => {
    const b = z.object({ fileName: z.string().max(120), recoveryKey: z.string().max(200) }).parse(req.body);
    res.json(await backup.restoreBackup(ctx, b.fileName, b.recoveryKey, req.user!.id));
  }));
  r.get('/admin/audit', ...admin, (req, res) => {
    const { from, to } = dateRange(req.query);
    res.json(
      ctx.db
        .prepare(
          `SELECT a.id, a.action, a.severity, a.is_alert AS isAlert, a.message, u.display_name AS userName, a.occurred_at AS occurredAt
           FROM audit_events a LEFT JOIN users u ON u.id = a.user_id WHERE substr(a.occurred_at,1,10) BETWEEN ? AND ? ORDER BY a.id DESC LIMIT 500`,
        )
        .all(from, to),
    );
  });
  r.post('/admin/printer/test', ...admin, asyncH(async (_req, res) => {
    const lines = [{ text: 'Printer test', align: 'center' as const, bold: true, big: true }, { text: new Date().toLocaleString('en-IN') }];
    res.json(await printing.print(ctx, lines));
  }));

  return r;
}
