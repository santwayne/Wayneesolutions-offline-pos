import type { AppContext } from '../context';

export const SETTING_DEFAULTS: Record<string, string> = {
  business_name: 'My Restaurant',
  business_address: '',
  business_phone: '',
  gstin: '',
  fssai: '',
  invoice_prefix: '',
  prices_include_tax: '0',
  round_off: '1',
  discount_alert_percent: '10',
  cash_variance_alert: '5000',
  cashier_can_cancel: '1',
  kot_enabled: '1',
  printer_mode: 'html',
  printer_host: '',
  printer_port: '9100',
  printer_width: '48',
  html_printer_name: '',
  receipt_footer: 'Thank you! Visit again.',
  backup_dir: '',
  backup_time: '23:30',
  backup_keep: '60',
  setup_complete: '0',
};

/** Keys an admin may change through the API (secrets and internal flags excluded). */
export const EDITABLE_SETTINGS = Object.keys(SETTING_DEFAULTS).filter((k) => k !== 'setup_complete');

export function getSetting(ctx: AppContext, key: string): string {
  const row = ctx.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? SETTING_DEFAULTS[key] ?? '';
}
export function getNumberSetting(ctx: AppContext, key: string): number {
  const n = Number(getSetting(ctx, key));
  return Number.isFinite(n) ? n : Number(SETTING_DEFAULTS[key] || 0);
}
export function getBoolSetting(ctx: AppContext, key: string): boolean {
  return getSetting(ctx, key) === '1';
}
export function setSetting(ctx: AppContext, key: string, value: string): void {
  ctx.db
    .prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, value);
}
export function allSettings(ctx: AppContext): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of EDITABLE_SETTINGS) out[k] = getSetting(ctx, k);
  return out;
}
