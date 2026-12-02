/** Shared types and helpers. All money values are integer paise (₹1 = 100). */

export type Role = 'admin' | 'cashier' | 'owner';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'other';
export type AlertSeverity = 'info' | 'warning' | 'critical';

export const ALERT_ACTIONS = [
  'invoice.cancelled',
  'invoice.reprinted',
  'discount.high',
  'price.override',
  'drawer.opened_no_sale',
  'shift.cash_variance',
  'kot.item_voided',
  'login.failed_repeated',
  'device.revoked',
  'backup.failed',
] as const;
export type AlertAction = (typeof ALERT_ACTIONS)[number];

export interface DashboardSummary {
  date: string;
  generatedAt: string;
  invoiceCount: number;
  grossSales: number;
  discounts: number;
  taxTotal: number;
  netSales: number;
  cancelledCount: number;
  cancelledValue: number;
  averageBill: number;
  payments: Record<PaymentMethod, number>;
  byOrderType: Record<OrderType, { count: number; total: number }>;
  openOrders: number;
  alertsToday: number;
}

export interface InvoiceListItem {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  orderType: OrderType;
  tableName: string | null;
  grandTotal: number;
  status: 'paid' | 'cancelled';
  createdBy: string;
}

export interface AlertItem {
  id: number;
  action: string;
  severity: AlertSeverity;
  message: string;
  userName: string | null;
  occurredAt: string;
}

export function rupees(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const r = Math.floor(abs / 100);
  const p = abs % 100;
  return `${sign}₹${r.toLocaleString('en-IN')}${p ? '.' + String(p).padStart(2, '0') : ''}`;
}

/** Indian financial year label for a date, e.g. 2026-12-02 -> "2627". */
export function financialYear(d: Date): string {
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}${String(start + 1).slice(2)}`;
}
