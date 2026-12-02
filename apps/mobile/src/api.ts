import * as SecureStore from 'expo-secure-store';

/**
 * Talks directly to the outlet PC's local API over the private VPN tunnel (WireGuard/Tailscale encrypts it).
 * Only the outlet address, device token and refresh token are stored — in the OS keychain/keystore.
 * Business data is never written to disk on the phone: it lives in memory and is cleared when the app goes to the background.
 */
const K = { host: 'pos_host', port: 'pos_port', device: 'pos_device_token', refresh: 'pos_refresh_token' };

export interface Outlet { host: string; port: number }
export type ConnState = 'connected' | 'unreachable' | 'auth' | 'revoked';

let outlet: Outlet | null = null;
let deviceToken: string | null = null;
let accessToken: string | null = null;

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function loadSaved() {
  const [host, port, dev] = await Promise.all([SecureStore.getItemAsync(K.host), SecureStore.getItemAsync(K.port), SecureStore.getItemAsync(K.device)]);
  if (host && port) outlet = { host, port: Number(port) };
  deviceToken = dev;
  return { paired: !!(outlet && deviceToken), outlet };
}

export async function forgetOutlet() {
  await Promise.all(Object.values(K).map((k) => SecureStore.deleteItemAsync(k)));
  outlet = null;
  deviceToken = null;
  accessToken = null;
}

export function clearSession() {
  accessToken = null;
}

async function call(path: string, init: RequestInit & { timeoutMs?: number } = {}) {
  if (!outlet) throw new ApiError(0, 'Not paired');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 8000);
  try {
    const r = await fetch(`http://${outlet.host}:${outlet.port}/api/v1${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
    const text = await r.text();
    const data = text ? JSON.parse(text) : null;
    if (!r.ok) throw new ApiError(r.status, data?.message || `Error ${r.status}`);
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'Cannot reach the outlet');
  } finally {
    clearTimeout(t);
  }
}

export async function pair(o: Outlet, code: string, username: string, password: string, deviceName: string) {
  outlet = o;
  const r = await call('/auth/pair', { method: 'POST', body: JSON.stringify({ code, username, password, deviceName }) });
  deviceToken = r.deviceToken;
  await SecureStore.setItemAsync(K.host, o.host);
  await SecureStore.setItemAsync(K.port, String(o.port));
  await SecureStore.setItemAsync(K.device, r.deviceToken);
  await login(password);
}

export async function login(password: string) {
  const r = await call('/auth/device-login', { method: 'POST', headers: { 'x-device-token': deviceToken ?? '' }, body: JSON.stringify({ password }) });
  accessToken = r.accessToken;
  await SecureStore.setItemAsync(K.refresh, r.refreshToken);
  return r.user;
}

/** Re-open a session without the password, using the stored refresh token. */
export async function resume(): Promise<boolean> {
  const rt = await SecureStore.getItemAsync(K.refresh);
  if (!rt) return false;
  try {
    const r = await call('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: rt }) });
    accessToken = r.accessToken;
    await SecureStore.setItemAsync(K.refresh, r.refreshToken);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) await SecureStore.deleteItemAsync(K.refresh);
    throw e;
  }
}

export async function logout() {
  const rt = await SecureStore.getItemAsync(K.refresh);
  if (rt) await call('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken: rt }) }).catch(() => undefined);
  await SecureStore.deleteItemAsync(K.refresh);
  accessToken = null;
}

export async function get<T = any>(path: string): Promise<T> {
  try {
    return await call(path, { headers: { Authorization: `Bearer ${accessToken ?? ''}` } });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && (await resume().catch(() => false))) {
      return call(path, { headers: { Authorization: `Bearer ${accessToken ?? ''}` } });
    }
    throw e;
  }
}

export async function health(): Promise<ConnState> {
  try {
    await call('/health', { headers: { 'x-device-token': deviceToken ?? '' }, timeoutMs: 5000 });
    return 'connected';
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return 'revoked';
    return 'unreachable';
  }
}

export const inr = (p: number | null | undefined) => {
  const v = Math.abs(p ?? 0) / 100;
  return ((p ?? 0) < 0 ? '−₹' : '₹') + v.toLocaleString('en-IN', { maximumFractionDigits: v % 1 ? 2 : 0 });
};
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const shiftDate = (s: string, days: number) => {
  const d = new Date(s + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
