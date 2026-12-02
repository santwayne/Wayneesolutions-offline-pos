import type { AppContext } from '../context';
import type { AuthUser } from './auth';
import { badRequest, conflict, notFound } from '../lib/errors';
import { localDate } from '../lib/time';
import { audit } from './audit';

const r = (p: number) => `₹${(p / 100).toFixed(2)}`;

// ---------------------------------------------------------------- categories

export function listCategories(ctx: AppContext, includeInactive = false) {
  return ctx.db
    .prepare(`SELECT id, name, sort, active FROM categories ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort, name`)
    .all();
}
export function upsertCategory(ctx: AppContext, user: AuthUser, input: { id?: number; name: string; sort?: number; active?: boolean }) {
  if (!input.name.trim()) throw badRequest('Name is required');
  if (input.id) {
    const info = ctx.db
      .prepare('UPDATE categories SET name = ?, sort = COALESCE(?, sort), active = COALESCE(?, active) WHERE id = ?')
      .run(input.name.trim(), input.sort ?? null, input.active === undefined ? null : input.active ? 1 : 0, input.id);
    if (!info.changes) throw notFound('Category not found');
    return input.id;
  }
  const info = ctx.db.prepare('INSERT INTO categories (name, sort) VALUES (?, ?)').run(input.name.trim(), input.sort ?? 0);
  audit(ctx, { userId: user.id, action: 'category.created', message: `Category ${input.name} created` });
  return Number(info.lastInsertRowid);
}

// ---------------------------------------------------------------- products

export interface ProductInput {
  name: string;
  categoryId?: number | null;
  sku?: string | null;
  barcode?: string | null;
  unit?: string;
  hsn?: string | null;
  purchasePrice?: number;
  sellingPrice: number;
  taxRate: number;
  trackStock?: boolean;
  lowStockLevel?: number;
  active?: boolean;
}

const PRODUCT_COLS = `p.id, p.name, p.category_id AS categoryId, c.name AS categoryName, p.sku, p.barcode, p.unit, p.hsn,
  p.purchase_price AS purchasePrice, p.selling_price AS sellingPrice, p.tax_rate AS taxRate, p.track_stock AS trackStock,
  p.low_stock_level AS lowStockLevel, p.active`;

export function listProducts(ctx: AppContext, includeInactive = false) {
  return ctx.db
    .prepare(`SELECT ${PRODUCT_COLS} FROM products p LEFT JOIN categories c ON c.id = p.category_id ${includeInactive ? '' : 'WHERE p.active = 1'} ORDER BY c.sort, c.name, p.name`)
    .all();
}

export function createProduct(ctx: AppContext, user: AuthUser, i: ProductInput) {
  if (!i.name.trim()) throw badRequest('Name is required');
  try {
    const info = ctx.db
      .prepare(
        `INSERT INTO products (name, category_id, sku, barcode, unit, hsn, purchase_price, selling_price, tax_rate, track_stock, low_stock_level)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(i.name.trim(), i.categoryId ?? null, i.sku || null, i.barcode || null, i.unit || 'pc', i.hsn || null, i.purchasePrice ?? 0, i.sellingPrice, i.taxRate, i.trackStock ? 1 : 0, i.lowStockLevel ?? 0);
    const id = Number(info.lastInsertRowid);
    audit(ctx, { userId: user.id, action: 'product.created', entityType: 'product', entityId: id, message: `Item ${i.name} added at ${r(i.sellingPrice)}` });
    return id;
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('SKU or barcode already used');
    throw e;
  }
}

export function updateProduct(ctx: AppContext, user: AuthUser, id: number, i: Partial<ProductInput>) {
  const old = ctx.db.prepare('SELECT name, selling_price FROM products WHERE id = ?').get(id) as { name: string; selling_price: number } | undefined;
  if (!old) throw notFound('Item not found');
  ctx.db
    .prepare(
      `UPDATE products SET name = COALESCE(?, name), category_id = COALESCE(?, category_id), sku = COALESCE(?, sku), barcode = COALESCE(?, barcode),
        unit = COALESCE(?, unit), hsn = COALESCE(?, hsn), purchase_price = COALESCE(?, purchase_price), selling_price = COALESCE(?, selling_price),
        tax_rate = COALESCE(?, tax_rate), track_stock = COALESCE(?, track_stock), low_stock_level = COALESCE(?, low_stock_level),
        active = COALESCE(?, active), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    )
    .run(
      i.name?.trim() || null, i.categoryId ?? null, i.sku ?? null, i.barcode ?? null, i.unit ?? null, i.hsn ?? null,
      i.purchasePrice ?? null, i.sellingPrice ?? null, i.taxRate ?? null,
      i.trackStock === undefined ? null : i.trackStock ? 1 : 0, i.lowStockLevel ?? null,
      i.active === undefined ? null : i.active ? 1 : 0, id,
    );
  if (i.sellingPrice !== undefined && i.sellingPrice !== old.selling_price) {
    audit(ctx, {
      userId: user.id,
      action: 'price.changed',
      entityType: 'product',
      entityId: id,
      severity: 'warning',
      alert: true,
      message: `${user.displayName} changed price of ${old.name}: ${r(old.selling_price)} → ${r(i.sellingPrice)}`,
    });
  } else {
    audit(ctx, { userId: user.id, action: 'product.updated', entityType: 'product', entityId: id, message: `Item ${old.name} updated` });
  }
}

// ---------------------------------------------------------------- tables

export function listTables(ctx: AppContext, includeInactive = false) {
  return ctx.db
    .prepare(
      `SELECT t.id, t.name, t.area, t.seats, t.active,
        (SELECT o.id FROM orders o WHERE o.table_id = t.id AND o.status = 'open') AS openOrderId,
        (SELECT COALESCE(SUM(oi.qty*oi.unit_price),0) FROM orders o JOIN order_items oi ON oi.order_id = o.id
          WHERE o.table_id = t.id AND o.status='open' AND oi.status='active') AS runningTotal
       FROM dining_tables t ${includeInactive ? '' : 'WHERE t.active = 1'} ORDER BY t.area, t.id`,
    )
    .all();
}
export function upsertTable(ctx: AppContext, input: { id?: number; name: string; area?: string; seats?: number; active?: boolean }) {
  if (!input.name.trim()) throw badRequest('Table name is required');
  try {
    if (input.id) {
      ctx.db
        .prepare('UPDATE dining_tables SET name = ?, area = COALESCE(?, area), seats = COALESCE(?, seats), active = COALESCE(?, active) WHERE id = ?')
        .run(input.name.trim(), input.area ?? null, input.seats ?? null, input.active === undefined ? null : input.active ? 1 : 0, input.id);
      return input.id;
    }
    return Number(ctx.db.prepare('INSERT INTO dining_tables (name, area, seats) VALUES (?, ?, ?)').run(input.name.trim(), input.area || 'Main', input.seats ?? 4).lastInsertRowid);
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('A table with this name already exists');
    throw e;
  }
}

// ---------------------------------------------------------------- suppliers / customers

export function listSuppliers(ctx: AppContext) {
  return ctx.db.prepare('SELECT id, name, phone, address, gstin FROM suppliers ORDER BY name').all();
}
export function upsertSupplier(ctx: AppContext, i: { id?: number; name: string; phone?: string; address?: string; gstin?: string }) {
  if (!i.name.trim()) throw badRequest('Name is required');
  if (i.id) {
    ctx.db.prepare('UPDATE suppliers SET name=?, phone=?, address=?, gstin=? WHERE id=?').run(i.name, i.phone || null, i.address || null, i.gstin || null, i.id);
    return i.id;
  }
  return Number(ctx.db.prepare('INSERT INTO suppliers (name, phone, address, gstin) VALUES (?,?,?,?)').run(i.name, i.phone || null, i.address || null, i.gstin || null).lastInsertRowid);
}

// ---------------------------------------------------------------- stock & purchases

export function stockLevels(ctx: AppContext) {
  return ctx.db
    .prepare(
      `SELECT p.id, p.name, p.unit, p.low_stock_level AS lowStockLevel, c.name AS categoryName,
        COALESCE((SELECT SUM(qty_delta) FROM stock_movements WHERE product_id = p.id),0) AS stock
       FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.track_stock = 1 AND p.active = 1 ORDER BY p.name`,
    )
    .all() as { id: number; name: string; unit: string; lowStockLevel: number; categoryName: string | null; stock: number }[];
}

export function adjustStock(ctx: AppContext, user: AuthUser, input: { productId: number; qtyDelta: number; type: 'adjustment' | 'wastage' | 'opening'; note: string }) {
  if (!input.qtyDelta) throw badRequest('Quantity cannot be zero');
  if (!input.note.trim()) throw badRequest('A note is required for stock adjustments');
  const p = ctx.db.prepare('SELECT name, track_stock FROM products WHERE id = ?').get(input.productId) as { name: string; track_stock: number } | undefined;
  if (!p) throw notFound('Item not found');
  if (!p.track_stock) throw badRequest('Stock tracking is off for this item');
  const qty = input.type === 'wastage' ? -Math.abs(input.qtyDelta) : input.qtyDelta;
  ctx.db
    .prepare(`INSERT INTO stock_movements (product_id, movement_type, qty_delta, source_type, note, created_by) VALUES (?, ?, ?, 'manual', ?, ?)`)
    .run(input.productId, input.type, qty, input.note, user.id);
  audit(ctx, {
    userId: user.id,
    action: `stock.${input.type}`,
    entityType: 'product',
    entityId: input.productId,
    severity: qty < 0 ? 'warning' : 'info',
    alert: qty < 0,
    message: `${user.displayName}: stock ${input.type} ${qty > 0 ? '+' : ''}${qty} ${p.name} — "${input.note}"`,
  });
}

export function createPurchase(
  ctx: AppContext,
  user: AuthUser,
  input: { supplierId?: number | null; supplierInvoiceNumber?: string; purchaseDate?: string; items: { productId: number; qty: number; unitCost: number; taxRate?: number }[] },
) {
  if (!input.items.length) throw badRequest('Add at least one item');
  return ctx.db.transaction(() => {
    let subtotal = 0;
    let taxTotal = 0;
    const lines = input.items.map((it) => {
      const base = it.qty * it.unitCost;
      const tax = Math.round((base * (it.taxRate ?? 0)) / 10000);
      subtotal += base;
      taxTotal += tax;
      return { ...it, lineTotal: base + tax };
    });
    const info = ctx.db
      .prepare('INSERT INTO purchases (supplier_id, supplier_invoice_number, purchase_date, subtotal, tax_total, total, created_by) VALUES (?,?,?,?,?,?,?)')
      .run(input.supplierId ?? null, input.supplierInvoiceNumber || null, input.purchaseDate || localDate(), subtotal, taxTotal, subtotal + taxTotal, user.id);
    const pid = Number(info.lastInsertRowid);
    const insItem = ctx.db.prepare('INSERT INTO purchase_items (purchase_id, product_id, qty, unit_cost, tax_rate, line_total) VALUES (?,?,?,?,?,?)');
    const insStock = ctx.db.prepare(
      `INSERT INTO stock_movements (product_id, movement_type, qty_delta, source_type, source_id, created_by) VALUES (?, 'purchase', ?, 'purchase', ?, ?)`,
    );
    for (const l of lines) {
      const p = ctx.db.prepare('SELECT track_stock FROM products WHERE id = ?').get(l.productId) as { track_stock: number } | undefined;
      if (!p) throw badRequest(`Item ${l.productId} not found`);
      insItem.run(pid, l.productId, l.qty, l.unitCost, l.taxRate ?? 0, l.lineTotal);
      if (p.track_stock) insStock.run(l.productId, l.qty, pid, user.id);
      ctx.db.prepare('UPDATE products SET purchase_price = ? WHERE id = ?').run(l.unitCost, l.productId);
    }
    audit(ctx, { userId: user.id, action: 'purchase.created', entityType: 'purchase', entityId: pid, message: `Purchase entered: ${r(subtotal + taxTotal)}` });
    return { id: pid, total: subtotal + taxTotal };
  })();
}

export function listPurchases(ctx: AppContext, from: string, to: string) {
  return ctx.db
    .prepare(
      `SELECT pu.id, pu.purchase_date AS purchaseDate, pu.supplier_invoice_number AS supplierInvoiceNumber, s.name AS supplierName,
        pu.subtotal, pu.tax_total AS taxTotal, pu.total FROM purchases pu LEFT JOIN suppliers s ON s.id = pu.supplier_id
       WHERE pu.purchase_date BETWEEN ? AND ? ORDER BY pu.id DESC`,
    )
    .all(from, to);
}
