export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'cashier' | 'owner';
}
interface Bridge {
  isElectron: true;
  request(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; data: any }>;
  print(lines: ReceiptLine[], printerName?: string): Promise<{ ok: boolean; error: string | null }>;
  listPrinters(): Promise<string[]>;
  openDataFolder(): Promise<void>;
}
declare global {
  interface Window {
    pos?: Bridge;
  }
}
export interface ReceiptLine {
  text: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  big?: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let onLogout: () => void = () => {};
export function setSession(a: string | null, r: string | null) {
  accessToken = a;
  refreshToken = r;
}
export function onSessionExpired(fn: () => void) {
  onLogout = fn;
}

async function raw(method: string, path: string, body?: unknown, token?: string | null) {
  if (window.pos) return window.pos.request(method, path, body, token ?? undefined);
  // Browser development mode (Vite proxy).
  const r = await fetch('/api/v1' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, data: text ? JSON.parse(text) : null };
}

export async function api<T = any>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown): Promise<T> {
  let res = await raw(method, path, body, accessToken);
  if (res.status === 401 && refreshToken) {
    const rr = await raw('POST', '/auth/refresh', { refreshToken });
    if (rr.status === 200) {
      setSession(rr.data.accessToken, rr.data.refreshToken);
      res = await raw(method, path, body, accessToken);
    } else {
      setSession(null, null);
      onLogout();
    }
  }
  if (res.status >= 400) throw new ApiError(res.status, res.data?.message || `Error ${res.status}`);
  return res.data as T;
}

export const get = <T = any>(p: string) => api<T>('GET', p);
export const post = <T = any>(p: string, b: unknown = {}) => api<T>('POST', p, b);
export const put = <T = any>(p: string, b: unknown) => api<T>('PUT', p, b);
export const patch = <T = any>(p: string, b: unknown) => api<T>('PATCH', p, b);

export async function printLines(lines: ReceiptLine[], printerName?: string) {
  if (window.pos) return window.pos.print(lines, printerName || undefined);
  const w = window.open('', '_blank', 'width=380,height=600');
  if (w) {
    w.document.write(`<pre style="font:12px monospace">${lines.map((l) => l.text).join('\n')}</pre>`);
    w.print();
  }
  return { ok: true, error: null };
}

/** ₹ display for integer paise. */
export function inr(paise: number | null | undefined): string {
  const v = Math.abs(paise ?? 0) / 100;
  return ((paise ?? 0) < 0 ? '−₹' : '₹') + v.toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
}
/** Parse a rupee string ("120", "99.50") into paise. */
export function toPaise(s: string): number {
  const n = Number(String(s).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
export const today = () => new Date().toLocaleDateString('en-CA');
export const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
