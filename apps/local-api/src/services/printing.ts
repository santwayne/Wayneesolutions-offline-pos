import net from 'net';
import type { AppContext } from '../context';
import { badRequest } from '../lib/errors';
import { getInvoice, getKot } from './billing';
import { getNumberSetting, getSetting } from './settings';

/**
 * Receipt layout shared by both print paths:
 *  - "network": ESC/POS bytes sent straight to an IP thermal printer on port 9100 (LAN only).
 *  - "html": the desktop app renders the same lines and prints through the Windows driver (USB printers).
 */
export interface ReceiptLine {
  text: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  big?: boolean;
}

const money = (p: number) => (p / 100).toFixed(2);

function cols(left: string, right: string, width: number) {
  const space = Math.max(1, width - left.length - right.length);
  if (left.length + right.length + 1 > width) return [left.slice(0, width), ' '.repeat(Math.max(0, width - right.length)) + right];
  return [left + ' '.repeat(space) + right];
}

export function invoiceReceipt(ctx: AppContext, invoiceId: number, copyLabel?: string): ReceiptLine[] {
  const w = getNumberSetting(ctx, 'printer_width') || 48;
  const inv = getInvoice(ctx, invoiceId) as any;
  const L: ReceiptLine[] = [];
  const hr = { text: '-'.repeat(w) };
  L.push({ text: getSetting(ctx, 'business_name'), align: 'center', bold: true, big: true });
  for (const t of [getSetting(ctx, 'business_address'), getSetting(ctx, 'business_phone') && `Ph: ${getSetting(ctx, 'business_phone')}`]) if (t) L.push({ text: t, align: 'center' });
  if (getSetting(ctx, 'gstin')) L.push({ text: `GSTIN: ${getSetting(ctx, 'gstin')}`, align: 'center' });
  if (getSetting(ctx, 'fssai')) L.push({ text: `FSSAI: ${getSetting(ctx, 'fssai')}`, align: 'center' });
  L.push({ text: inv.status === 'cancelled' ? '*** CANCELLED ***' : 'TAX INVOICE', align: 'center', bold: true });
  if (copyLabel) L.push({ text: copyLabel, align: 'center' });
  L.push(hr);
  const when = new Date(inv.createdAt).toLocaleString('en-IN', { timeZone: ctx.config.timezone, hour12: true });
  for (const s of cols(`Bill: ${inv.invoiceNumber}`, when, w)) L.push({ text: s });
  const type = inv.orderType === 'dine_in' ? `Table ${inv.tableName ?? ''}` : inv.orderType === 'takeaway' ? 'Takeaway' : 'Delivery';
  for (const s of cols(type, `By: ${inv.createdBy}`, w)) L.push({ text: s });
  if (inv.customerName) L.push({ text: `Customer: ${inv.customerName}${inv.customerPhone ? ' ' + inv.customerPhone : ''}` });
  if (inv.customerGstin) L.push({ text: `Cust. GSTIN: ${inv.customerGstin}` });
  L.push(hr);
  for (const s of cols('Item', 'Qty    Rate    Amount', w)) L.push({ text: s, bold: true });
  for (const it of inv.items) {
    L.push({ text: it.description.slice(0, w) });
    const right = `${String(it.qty).padStart(3)} ${money(it.unitPrice).padStart(8)} ${money(it.qty * it.unitPrice).padStart(9)}`;
    for (const s of cols('', right, w)) L.push({ text: s });
  }
  L.push(hr);
  const row = (k: string, v: number, bold = false) => cols(k, money(v), w).forEach((s) => L.push({ text: s, bold }));
  row('Subtotal', inv.subtotal);
  if (inv.discount) row('Discount', -inv.discount);
  if (inv.pricesIncludeTax) row('Taxable value', inv.taxable);
  const rates = [...new Set(inv.items.map((i: any) => i.taxRate))] as number[];
  const rateLabel = rates.length === 1 ? ` @${rates[0] / 200}%` : '';
  row(`CGST${rateLabel}`, inv.cgst);
  row(`SGST${rateLabel}`, inv.sgst);
  if (inv.roundOff) row('Round off', inv.roundOff);
  L.push(hr);
  cols('TOTAL', `Rs ${money(inv.grandTotal)}`, w).forEach((s) => L.push({ text: s, bold: true, big: true }));
  L.push({ text: 'Paid: ' + inv.payments.map((p: any) => `${p.method.toUpperCase()} ${money(p.amount)}`).join(', ') });
  if (inv.creditNote) L.push({ text: `Credit note ${inv.creditNote.number}: ${inv.creditNote.reason}` });
  L.push(hr);
  L.push({ text: getSetting(ctx, 'receipt_footer'), align: 'center' });
  return L;
}

export function kotReceipt(ctx: AppContext, kotId: number): ReceiptLine[] {
  const k = getKot(ctx, kotId) as any;
  const w = getNumberSetting(ctx, 'printer_width') || 48;
  const L: ReceiptLine[] = [
    { text: `KOT #${k.kotNumber}`, align: 'center', bold: true, big: true },
    { text: k.orderType === 'dine_in' ? `TABLE ${k.tableName}` : k.orderType.toUpperCase(), align: 'center', bold: true, big: true },
    { text: new Date(k.createdAt).toLocaleTimeString('en-IN', { timeZone: ctx.config.timezone }) + `  ·  ${k.createdBy}`, align: 'center' },
    { text: '-'.repeat(w) },
  ];
  for (const it of k.items) {
    L.push({ text: `${String(it.qty).padStart(3)} x ${it.name}`, bold: true, big: true });
    if (it.note) L.push({ text: `      > ${it.note}` });
  }
  L.push({ text: '-'.repeat(w) });
  return L;
}

/** Encode lines as ESC/POS. */
export function toEscPos(lines: ReceiptLine[]): Buffer {
  const ESC = 0x1b;
  const GS = 0x1d;
  const parts: Buffer[] = [Buffer.from([ESC, 0x40])];
  for (const l of lines) {
    parts.push(Buffer.from([ESC, 0x61, l.align === 'center' ? 1 : l.align === 'right' ? 2 : 0]));
    parts.push(Buffer.from([ESC, 0x45, l.bold ? 1 : 0]));
    parts.push(Buffer.from([GS, 0x21, l.big ? 0x11 : 0x00]));
    parts.push(Buffer.from(l.text.replace(/₹/g, 'Rs ').replace(/[^\x20-\x7e]/g, '?') + '\n', 'ascii'));
  }
  parts.push(Buffer.from([ESC, 0x64, 4, GS, 0x56, 0x42, 0x00])); // feed + partial cut
  return Buffer.concat(parts);
}

/** Pulse the cash drawer through the printer's RJ11 port. */
export const DRAWER_KICK = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);

export function sendToNetworkPrinter(ctx: AppContext, data: Buffer): Promise<void> {
  const host = getSetting(ctx, 'printer_host');
  const port = Number(getSetting(ctx, 'printer_port') || 9100);
  if (!host) throw badRequest('Printer IP is not set');
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port, timeout: 5000 }, () => sock.end(data));
    sock.on('close', () => resolve());
    sock.on('timeout', () => {
      sock.destroy();
      reject(badRequest('Printer did not respond'));
    });
    sock.on('error', () => reject(badRequest('Could not reach the printer')));
  });
}

export async function print(ctx: AppContext, lines: ReceiptLine[], openDrawer = false) {
  if (getSetting(ctx, 'printer_mode') === 'network') {
    await sendToNetworkPrinter(ctx, openDrawer ? Buffer.concat([toEscPos(lines), DRAWER_KICK]) : toEscPos(lines));
    return { printedBy: 'network' as const, lines };
  }
  return { printedBy: 'html' as const, lines };
}
