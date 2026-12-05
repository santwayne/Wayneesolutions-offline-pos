import { createHash } from 'crypto';
import type { AppContext } from '../context';
import type { AuthUser } from './auth';
import { badRequest, conflict, notFound } from '../lib/errors';
import { audit } from './audit';
import * as billing from './billing';
import { getBoolSetting, getSetting, setSetting } from './settings';

/**
 * Loopdesk table QR ordering link (Dec 2026).
 *
 * Diners order from the QR on their table in Loopdesk (cloud). This outlet's
 * POS calls Loopdesk every few seconds (outbound HTTPS only; nothing is opened
 * to the internet, the VPN-only guard is untouched):
 *   1. sends its menu and tables when they change   POST {url}/api/pos-link/menu
 *   2. takes new orders / requests                   GET  {url}/api/pos-link/orders
 *   3. tells Loopdesk what the counter did          POST {url}/api/pos-link/orders/:id
 * An order waits in qr_inbox until the cashier accepts it: it then becomes a
 * normal dine-in order on its table and the KOT prints, like any other order.
 * No internet = billing goes on as usual; only QR orders wait.
 */

const KEY_RE = /^lpos_[0-9a-f]{48}$/;
const POLL_MS = 5_000;
const MENU_EVERY_MS = 15 * 60_000;
const TIMEOUT_MS = 10_000;

type Fetch = typeof fetch;

export interface LinkConfig {
  url: string;
  key: string;
}

export function linkConfig(ctx: AppContext): LinkConfig | null {
  const url = getSetting(ctx, 'loopdesk_url');
  const key = getSetting(ctx, 'loopdesk_key');
  return url && key ? { url, key } : null;
}

export function cleanUrl(raw: string) {
  const u = raw.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    throw badRequest('Loopdesk address must look like https://app.loopdeskai.wayneesolutions.com');
  }
  const local = /^(localhost|127\.\d+\.\d+\.\d+)$/.test(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) throw badRequest('Loopdesk address must start with https://');
  return `${parsed.protocol}//${parsed.host}`;
}

// ---------------------------------------------------------------- settings (admin)

export function status(ctx: AppContext) {
  const cfg = linkConfig(ctx);
  const pending = (ctx.db.prepare(`SELECT COUNT(*) c FROM qr_inbox WHERE state = 'pending'`).get() as { c: number }).c;
  return {
    linked: !!cfg,
    url: getSetting(ctx, 'loopdesk_url') || null,
    keyPrefix: cfg ? cfg.key.slice(0, 11) : null,
    lastOkAt: getSetting(ctx, 'loopdesk_last_ok') || null,
    lastError: getSetting(ctx, 'loopdesk_last_error') || null,
    menuSentAt: getSetting(ctx, 'loopdesk_menu_sent_at') || null,
    pending,
  };
}

export function saveLink(ctx: AppContext, user: AuthUser, input: { url: string; key?: string | null }) {
  const url = cleanUrl(input.url);
  const key = input.key?.trim() || getSetting(ctx, 'loopdesk_key');
  if (!KEY_RE.test(key)) throw badRequest('Paste the POS key from Loopdesk (it starts with lpos_)');
  setSetting(ctx, 'loopdesk_url', url);
  setSetting(ctx, 'loopdesk_key', key);
  setSetting(ctx, 'loopdesk_menu_hash', ''); // send the menu on the next tick
  setSetting(ctx, 'loopdesk_last_error', '');
  audit(ctx, { userId: user.id, action: 'loopdesk.linked', message: `${user.displayName} linked Loopdesk QR ordering (${url})` });
}

export function unlink(ctx: AppContext, user: AuthUser) {
  for (const k of ['loopdesk_url', 'loopdesk_key', 'loopdesk_menu_hash', 'loopdesk_last_ok', 'loopdesk_last_error', 'loopdesk_menu_sent_at']) setSetting(ctx, k, '');
  audit(ctx, { userId: user.id, action: 'loopdesk.unlinked', message: `${user.displayName} unlinked Loopdesk QR ordering` });
}

// ---------------------------------------------------------------- talking to Loopdesk

async function call(cfg: LinkConfig, f: Fetch, method: 'GET' | 'POST', path: string, body?: unknown) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await f(cfg.url + path, {
      method,
      headers: { authorization: `Bearer ${cfg.key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(t);
  }
}

export function menuSnapshot(ctx: AppContext) {
  const categories = (ctx.db.prepare('SELECT id, name, sort, active FROM categories ORDER BY sort, id').all() as { id: number; name: string; sort: number; active: number }[])
    .map((c) => ({ id: c.id, name: c.name, sort: c.sort, active: !!c.active }));
  const products = (ctx.db.prepare('SELECT id, name, category_id, selling_price, active FROM products ORDER BY id').all() as {
    id: number; name: string; category_id: number | null; selling_price: number; active: number;
  }[]).map((p) => ({ id: p.id, name: p.name, categoryId: p.category_id, pricePaise: p.selling_price, active: !!p.active }));
  const tables = (ctx.db.prepare('SELECT id, name, area, active FROM dining_tables ORDER BY id').all() as { id: number; name: string; area: string | null; active: number }[])
    .map((t) => ({ id: t.id, name: t.name, area: t.area, active: !!t.active }));
  return { categories, products, tables };
}

interface CloudOrder {
  id: string;
  no: number;
  kind: 'ORDER' | 'WAITER' | 'BILL';
  status: string;
  table: { posId: number | null; name: string };
  items: { posId: number | null; name: string; qty: number; pricePaise: number; note: string | null }[];
  totalPaise: number;
  note: string | null;
  customerName: string | null;
  customerPhone: string | null;
}

function tableFor(ctx: AppContext, t: CloudOrder['table']) {
  if (t.posId) {
    const row = ctx.db.prepare('SELECT id, name FROM dining_tables WHERE id = ?').get(t.posId) as { id: number; name: string } | undefined;
    if (row) return row;
  }
  return ctx.db.prepare('SELECT id, name FROM dining_tables WHERE name = ? COLLATE NOCASE').get(t.name) as { id: number; name: string } | undefined;
}

/** Adds new cloud orders / requests to the inbox (each once). Returns how many arrived. */
export function receive(ctx: AppContext, orders: CloudOrder[], closedIds: string[]) {
  let added = 0;
  const exists = ctx.db.prepare('SELECT 1 FROM qr_inbox WHERE cloud_id = ?');
  const ins = ctx.db.prepare(
    `INSERT INTO qr_inbox (cloud_id, cloud_no, kind, table_id, table_name, payload_json, total) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  ctx.db.transaction(() => {
    for (const o of orders) {
      if (exists.get(o.id)) continue;
      const t = tableFor(ctx, o.table);
      const payload = {
        acceptedInLoopdesk: o.status === 'ACCEPTED',
        note: o.note,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        items: o.items.map((i) => ({ productId: i.posId, name: i.name, qty: i.qty, unitPrice: i.pricePaise, note: i.note })),
      };
      ins.run(o.id, o.no, o.kind, t?.id ?? null, t?.name ?? o.table.name, JSON.stringify(payload), o.totalPaise);
      added++;
    }
    // Cancelled / done in Loopdesk before the counter acted: drop from the counter's list.
    if (closedIds.length) {
      const close = ctx.db.prepare(`UPDATE qr_inbox SET state = 'closed', acked = 1, handled_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE cloud_id = ? AND state = 'pending'`);
      for (const id of closedIds) close.run(id);
    }
  })();
  return added;
}

let running = false;

/**
 * One round: menu (when changed, or every 15 min), new orders, unsent answers.
 * Safe to call any time; does nothing when Loopdesk isn't linked.
 */
export async function syncOnce(ctx: AppContext, f: Fetch = fetch): Promise<{ ok: boolean; added: number; error?: string }> {
  const cfg = linkConfig(ctx);
  if (!cfg) return { ok: true, added: 0 };
  if (running) return { ok: true, added: 0 };
  running = true;
  try {
    // 1. Menu and tables
    const snap = menuSnapshot(ctx);
    const hash = createHash('sha256').update(JSON.stringify(snap)).digest('hex');
    const sentAt = Date.parse(getSetting(ctx, 'loopdesk_menu_sent_at') || '') || 0;
    if (hash !== getSetting(ctx, 'loopdesk_menu_hash') || Date.now() - sentAt > MENU_EVERY_MS) {
      const m = await call(cfg, f, 'POST', '/api/pos-link/menu', snap);
      if (!m.ok) throw new Error(m.status === 401 ? 'Loopdesk rejected the POS key. Make a new key in Loopdesk and paste it here.' : `Menu upload failed (${m.status}) ${String(m.data.error ?? '')}`);
      setSetting(ctx, 'loopdesk_menu_hash', hash);
      setSetting(ctx, 'loopdesk_menu_sent_at', new Date().toISOString());
    }

    // 2. New orders and requests
    const r = await call(cfg, f, 'GET', '/api/pos-link/orders');
    if (!r.ok) throw new Error(r.status === 401 ? 'Loopdesk rejected the POS key. Make a new key in Loopdesk and paste it here.' : `Couldn't fetch orders (${r.status})`);
    const orders = Array.isArray(r.data.orders) ? (r.data.orders as CloudOrder[]) : [];
    const closed = Array.isArray(r.data.closed) ? (r.data.closed as { id: string }[]).map((c) => c.id) : [];
    const added = receive(ctx, orders, closed);
    if (added) {
      audit(ctx, { userId: null, action: 'loopdesk.received', message: `${added} new table QR order${added > 1 ? 's' : ''} / request${added > 1 ? 's' : ''} from Loopdesk` });
    }

    // 3. Answers Loopdesk hasn't heard yet (the counter acted while offline)
    const unsent = ctx.db.prepare(`SELECT * FROM qr_inbox WHERE acked = 0 AND state IN ('accepted','rejected','seen') ORDER BY id LIMIT 20`).all() as InboxRow[];
    for (const row of unsent) await sendAnswer(ctx, cfg, f, row);

    setSetting(ctx, 'loopdesk_last_ok', new Date().toISOString());
    setSetting(ctx, 'loopdesk_last_error', '');
    return { ok: true, added };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === 'AbortError' ? 'Loopdesk did not answer (internet slow or down)' : e.message) : String(e);
    setSetting(ctx, 'loopdesk_last_error', msg.slice(0, 300));
    return { ok: false, added: 0, error: msg };
  } finally {
    running = false;
  }
}

async function sendAnswer(ctx: AppContext, cfg: LinkConfig, f: Fetch, row: InboxRow) {
  const body =
    row.state === 'accepted' ? { action: 'imported', posOrderId: row.order_id }
    : row.state === 'rejected' ? { action: 'rejected', reason: row.reason }
    : { action: 'seen' };
  const a = await call(cfg, f, 'POST', `/api/pos-link/orders/${encodeURIComponent(row.cloud_id)}`, body);
  // 404 / 409: Loopdesk no longer needs this answer (order gone or cancelled there) — stop retrying.
  if (a.ok || a.status === 404 || a.status === 409) ctx.db.prepare('UPDATE qr_inbox SET acked = 1 WHERE id = ?').run(row.id);
}

/** Background loop, started with the API. */
export function startLoopdeskSync(ctx: AppContext) {
  const tick = () => {
    syncOnce(ctx).catch((e) => ctx.logger.warn({ err: String(e) }, 'loopdesk sync'));
  };
  const timer = setInterval(tick, POLL_MS);
  timer.unref();
  setTimeout(tick, 2_000).unref();
  return () => clearInterval(timer);
}

// ---------------------------------------------------------------- counter

interface InboxRow {
  id: number;
  cloud_id: string;
  cloud_no: number;
  kind: 'ORDER' | 'WAITER' | 'BILL';
  table_id: number | null;
  table_name: string;
  payload_json: string;
  total: number;
  state: string;
  order_id: number | null;
  kot_id: number | null;
  reason: string | null;
  acked: number;
  received_at: string;
  handled_at: string | null;
}

interface Payload {
  acceptedInLoopdesk: boolean;
  note: string | null;
  customerName: string | null;
  customerPhone: string | null;
  items: { productId: number | null; name: string; qty: number; unitPrice: number; note: string | null }[];
}

function view(r: InboxRow) {
  const p = JSON.parse(r.payload_json) as Payload;
  return {
    id: r.id, no: r.cloud_no, kind: r.kind, table: r.table_name, tableId: r.table_id, state: r.state,
    items: p.items, note: p.note, customerName: p.customerName, total: r.total, acceptedInLoopdesk: p.acceptedInLoopdesk,
    orderId: r.order_id, reason: r.reason, receivedAt: r.received_at, handledAt: r.handled_at,
  };
}

/** Waiting at the counter, plus what was handled in the last 2 hours. */
export function listInbox(ctx: AppContext) {
  const rows = ctx.db.prepare(
    `SELECT * FROM qr_inbox WHERE state = 'pending' OR received_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours') ORDER BY id DESC LIMIT 100`,
  ).all() as InboxRow[];
  return { linked: !!linkConfig(ctx), pending: rows.filter((r) => r.state === 'pending').map(view), recent: rows.filter((r) => r.state !== 'pending').map(view) };
}

function pendingRow(ctx: AppContext, id: number) {
  const row = ctx.db.prepare('SELECT * FROM qr_inbox WHERE id = ?').get(id) as InboxRow | undefined;
  if (!row) throw notFound('QR order not found');
  if (row.state !== 'pending') throw conflict(row.state === 'closed' ? 'This order was cancelled in Loopdesk' : 'Already handled');
  return row;
}

function answerSoon(ctx: AppContext) {
  const cfg = linkConfig(ctx);
  if (!cfg) return;
  // Tell Loopdesk now (the diner sees "Confirmed"); the loop retries if this fails.
  setImmediate(async () => {
    const rows = ctx.db.prepare(`SELECT * FROM qr_inbox WHERE acked = 0 AND state IN ('accepted','rejected','seen') ORDER BY id LIMIT 5`).all() as InboxRow[];
    for (const row of rows) await sendAnswer(ctx, cfg, fetch, row).catch(() => undefined);
  });
}

/**
 * Accept: the order goes on its table (joins the open order if there is one),
 * the dishes are priced from this POS's menu, and a KOT is made.
 */
export function accept(ctx: AppContext, user: AuthUser, id: number) {
  const row = pendingRow(ctx, id);
  if (row.kind !== 'ORDER') throw badRequest('Use "Done" for waiter and bill requests');
  if (!row.table_id) throw badRequest(`Table "${row.table_name}" isn't in this POS. Add it in Admin → Tables, or reject this order.`);
  const p = JSON.parse(row.payload_json) as Payload;
  const items = p.items.map((i) => {
    const prod = i.productId ? (ctx.db.prepare('SELECT id, active FROM products WHERE id = ?').get(i.productId) as { id: number; active: number } | undefined) : undefined;
    if (!prod || !prod.active) throw badRequest(`"${i.name}" is not on this POS menu any more. Reject the order, or add the dish and try again.`);
    return { productId: prod.id, qty: i.qty, note: i.note ?? undefined };
  });

  const result = ctx.db.transaction(() => {
    const order = billing.createOrder(ctx, user, { orderType: 'dine_in', tableId: row.table_id });
    billing.addOrderItems(ctx, user, order.id, items);
    if (!order.existing && (p.note || p.customerName)) {
      ctx.db.prepare('UPDATE orders SET notes = ? WHERE id = ?').run([`QR #${row.cloud_no}`, p.customerName, p.note].filter(Boolean).join(' · ').slice(0, 200), order.id);
    }
    const kot = getBoolSetting(ctx, 'kot_enabled') ? billing.sendKot(ctx, user, order.id) : null;
    ctx.db.prepare(
      `UPDATE qr_inbox SET state = 'accepted', order_id = ?, kot_id = ?, handled_by = ?, acked = 0, handled_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    ).run(order.id, kot?.kotId ?? null, user.id, row.id);
    audit(ctx, {
      userId: user.id, action: 'loopdesk.accepted', entityType: 'order', entityId: order.id,
      message: `${user.displayName} accepted QR order #${row.cloud_no} for table ${row.table_name} (${p.items.map((i) => `${i.qty} × ${i.name}`).join(', ')})`,
    });
    return { orderId: order.id, kotId: kot?.kotId ?? null, kotNumber: kot?.kotNumber ?? null };
  })();
  answerSoon(ctx);
  return result;
}

export function reject(ctx: AppContext, user: AuthUser, id: number, reason: string) {
  const row = pendingRow(ctx, id);
  if (row.kind !== 'ORDER') throw badRequest('Use "Done" for waiter and bill requests');
  const why = reason.trim().slice(0, 120) || 'Not accepted at the counter';
  ctx.db.prepare(
    `UPDATE qr_inbox SET state = 'rejected', reason = ?, handled_by = ?, acked = 0, handled_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
  ).run(why, user.id, row.id);
  audit(ctx, { userId: user.id, action: 'loopdesk.rejected', message: `${user.displayName} rejected QR order #${row.cloud_no} for table ${row.table_name} — "${why}"` });
  answerSoon(ctx);
}

/** Waiter / bill request handled. */
export function seen(ctx: AppContext, user: AuthUser, id: number) {
  const row = pendingRow(ctx, id);
  if (row.kind === 'ORDER') throw badRequest('Accept or reject the order');
  ctx.db.prepare(
    `UPDATE qr_inbox SET state = 'seen', handled_by = ?, acked = 0, handled_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
  ).run(user.id, row.id);
  answerSoon(ctx);
}

export const _testing = { resetRunning: () => (running = false) };
