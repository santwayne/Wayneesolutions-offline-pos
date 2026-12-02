import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import type { Role } from '@pos/shared';
import type { AppContext } from '../context';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../lib/errors';
import { randomDigits, randomToken, sha256 } from '../lib/crypto';
import { audit } from './audit';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: Role;
  deviceId: number | null;
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  pin_hash: string | null;
  role: Role;
  active: number;
}

const ACCESS_TTL_SECONDS = 15 * 60;
const DESKTOP_REFRESH_HOURS = 14;
const DEVICE_REFRESH_DAYS = 7;
const PAIRING_CODE_MINUTES = 10;

export function loadOrCreateJwtSecret(file: string): string {
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const secret = randomToken(48);
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

// ---------------------------------------------------------------- users

export function hasAnyAdmin(ctx: AppContext): boolean {
  return !!ctx.db.prepare(`SELECT 1 FROM users WHERE role = 'admin' AND active = 1 LIMIT 1`).get();
}

export function validatePassword(pw: string) {
  if (pw.length < 8) throw badRequest('Password must be at least 8 characters');
}
export function validatePin(pin: string) {
  if (!/^\d{4,6}$/.test(pin)) throw badRequest('PIN must be 4–6 digits');
}

export function createUser(
  ctx: AppContext,
  input: { username: string; displayName: string; password: string; pin?: string; role: Role },
  actorId: number | null,
): number {
  validatePassword(input.password);
  if (input.pin) validatePin(input.pin);
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(input.username)) throw badRequest('Username: 3–32 letters, digits, . _ -');
  const exists = ctx.db.prepare('SELECT 1 FROM users WHERE username = ?').get(input.username);
  if (exists) throw conflict('Username already exists');
  const info = ctx.db
    .prepare('INSERT INTO users (username, display_name, password_hash, pin_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(
      input.username,
      input.displayName,
      bcrypt.hashSync(input.password, 10),
      input.pin ? bcrypt.hashSync(input.pin, 10) : null,
      input.role,
    );
  const id = Number(info.lastInsertRowid);
  audit(ctx, { userId: actorId, action: 'user.created', entityType: 'user', entityId: id, message: `User ${input.username} (${input.role}) created` });
  return id;
}

export function updateUser(
  ctx: AppContext,
  id: number,
  input: { displayName?: string; password?: string; pin?: string | null; role?: Role; active?: boolean },
  actorId: number,
) {
  const u = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  if (!u) throw notFound('User not found');
  if (input.password) validatePassword(input.password);
  if (input.pin) validatePin(input.pin);
  const lastAdmin =
    u.role === 'admin' &&
    (input.role && input.role !== 'admin' || input.active === false) &&
    (ctx.db.prepare(`SELECT COUNT(*) c FROM users WHERE role='admin' AND active=1`).get() as { c: number }).c <= 1;
  if (lastAdmin) throw badRequest('Cannot remove the last active admin');
  ctx.db
    .prepare(
      `UPDATE users SET display_name = COALESCE(?, display_name), password_hash = COALESCE(?, password_hash),
       pin_hash = CASE WHEN ? THEN ? ELSE pin_hash END, role = COALESCE(?, role), active = COALESCE(?, active) WHERE id = ?`,
    )
    .run(
      input.displayName ?? null,
      input.password ? bcrypt.hashSync(input.password, 10) : null,
      input.pin !== undefined ? 1 : 0,
      input.pin ? bcrypt.hashSync(input.pin, 10) : null,
      input.role ?? null,
      input.active === undefined ? null : input.active ? 1 : 0,
      id,
    );
  if (input.active === false || input.password) {
    ctx.db.prepare(`UPDATE refresh_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND revoked_at IS NULL`).run(id);
  }
  audit(ctx, { userId: actorId, action: 'user.updated', entityType: 'user', entityId: id, message: `User ${u.username} updated` });
}

export function listUsers(ctx: AppContext) {
  return ctx.db.prepare('SELECT id, username, display_name AS displayName, role, active, created_at AS createdAt, pin_hash IS NOT NULL AS hasPin FROM users ORDER BY id').all();
}

// ---------------------------------------------------------------- failed-login throttling

const failures = new Map<string, { count: number; first: number; lockedUntil: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

function assertNotLocked(username: string) {
  const f = failures.get(username.toLowerCase());
  if (f && f.lockedUntil > Date.now()) throw unauthorized('Too many attempts. Try again in 5 minutes.');
}
function recordFailure(ctx: AppContext, username: string) {
  const key = username.toLowerCase();
  const now = Date.now();
  let f = failures.get(key);
  if (!f || now - f.first > WINDOW_MS) f = { count: 0, first: now, lockedUntil: 0 };
  f.count++;
  if (f.count >= MAX_FAILS) {
    f.lockedUntil = now + LOCK_MS;
    audit(ctx, {
      userId: null,
      action: 'login.failed_repeated',
      severity: 'warning',
      alert: true,
      message: `${f.count} failed login attempts for "${username}" — locked for 5 minutes`,
    });
    f.count = 0;
    f.first = now;
  }
  failures.set(key, f);
}
export function resetLoginThrottle() {
  failures.clear();
}

// ---------------------------------------------------------------- tokens

function issueTokens(ctx: AppContext, user: UserRow, deviceId: number | null) {
  const accessToken = jwt.sign({ sub: user.id, role: user.role, dev: deviceId }, ctx.jwtSecret, {
    expiresIn: ACCESS_TTL_SECONDS,
    issuer: 'offline-pos',
  });
  const refreshToken = randomToken(32);
  const expires = new Date(Date.now() + (deviceId ? DEVICE_REFRESH_DAYS * 86400e3 : DESKTOP_REFRESH_HOURS * 3600e3));
  ctx.db
    .prepare('INSERT INTO refresh_tokens (user_id, device_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
    .run(user.id, deviceId, sha256(refreshToken), expires.toISOString());
  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TTL_SECONDS,
    user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role },
  };
}

export function verifyAccessToken(ctx: AppContext, token: string): AuthUser {
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, ctx.jwtSecret, { issuer: 'offline-pos' }) as jwt.JwtPayload;
  } catch {
    throw unauthorized('Session expired');
  }
  const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(payload.sub)) as UserRow | undefined;
  if (!user || !user.active) throw unauthorized('Account disabled');
  const deviceId = (payload.dev as number | null) ?? null;
  if (deviceId) {
    const d = ctx.db.prepare('SELECT revoked_at FROM devices WHERE id = ?').get(deviceId) as { revoked_at: string | null } | undefined;
    if (!d || d.revoked_at) throw unauthorized('This device has been revoked');
  }
  return { id: user.id, username: user.username, displayName: user.display_name, role: user.role, deviceId };
}

/** Desktop login (localhost only — enforced by the route). Owners may also log in at the counter. */
export function loginLocal(ctx: AppContext, username: string, secret: string, kind: 'password' | 'pin') {
  assertNotLocked(username);
  const user = ctx.db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
  const hash = kind === 'pin' ? user?.pin_hash : user?.password_hash;
  if (!user || !user.active || !hash || !bcrypt.compareSync(secret, hash)) {
    recordFailure(ctx, username);
    throw unauthorized('Wrong username or ' + (kind === 'pin' ? 'PIN' : 'password'));
  }
  audit(ctx, { userId: user.id, action: 'login', message: `${user.username} signed in at the counter` });
  return issueTokens(ctx, user, null);
}

/** Remote login from a paired phone: requires a valid, unrevoked device token plus the owner's password. */
export function loginDevice(ctx: AppContext, deviceToken: string, password: string) {
  const device = ctx.db.prepare('SELECT * FROM devices WHERE token_hash = ?').get(sha256(deviceToken)) as
    | { id: number; user_id: number; revoked_at: string | null; name: string }
    | undefined;
  if (!device || device.revoked_at) throw unauthorized('This phone is not paired or was revoked');
  const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(device.user_id) as UserRow | undefined;
  if (!user) throw unauthorized();
  assertNotLocked(user.username);
  if (!user.active || !bcrypt.compareSync(password, user.password_hash)) {
    recordFailure(ctx, user.username);
    throw unauthorized('Wrong password');
  }
  if (user.role !== 'owner' && user.role !== 'admin') throw forbidden('Only owner/admin accounts can use the phone app');
  ctx.db.prepare(`UPDATE devices SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(device.id);
  return issueTokens(ctx, user, device.id);
}

export function refresh(ctx: AppContext, refreshToken: string) {
  const row = ctx.db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?').get(sha256(refreshToken)) as
    | { id: number; user_id: number; device_id: number | null; expires_at: string; revoked_at: string | null }
    | undefined;
  if (!row || row.revoked_at || new Date(row.expires_at) < new Date()) throw unauthorized('Please sign in again');
  if (row.device_id) {
    const d = ctx.db.prepare('SELECT revoked_at FROM devices WHERE id = ?').get(row.device_id) as { revoked_at: string | null } | undefined;
    if (!d || d.revoked_at) throw unauthorized('This device has been revoked');
    ctx.db.prepare(`UPDATE devices SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(row.device_id);
  }
  const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) as UserRow | undefined;
  if (!user || !user.active) throw unauthorized('Account disabled');
  // Rotate: the old refresh token can never be used again.
  ctx.db.prepare(`UPDATE refresh_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(row.id);
  return issueTokens(ctx, user, row.device_id);
}

export function logout(ctx: AppContext, refreshToken: string) {
  ctx.db.prepare(`UPDATE refresh_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE token_hash = ? AND revoked_at IS NULL`).run(sha256(refreshToken));
}

// ---------------------------------------------------------------- device pairing

export function createPairingCode(ctx: AppContext, adminId: number) {
  const code = randomDigits(6);
  const expires = new Date(Date.now() + PAIRING_CODE_MINUTES * 60e3).toISOString();
  // Only one live code at a time.
  ctx.db.prepare(`UPDATE pairing_codes SET used_at = 'superseded' WHERE used_at IS NULL`).run();
  ctx.db.prepare('INSERT INTO pairing_codes (code_hash, expires_at, created_by) VALUES (?, ?, ?)').run(sha256(code), expires, adminId);
  audit(ctx, { userId: adminId, action: 'device.pairing_code', message: 'Phone pairing code generated' });
  return { code, expiresAt: expires };
}

/** Called from the phone: pairing code + owner credentials -> long-lived device token (stored in Keychain/Keystore). */
export function pairDevice(ctx: AppContext, input: { code: string; deviceName: string; username: string; password: string }) {
  const row = ctx.db
    .prepare('SELECT * FROM pairing_codes WHERE code_hash = ? AND used_at IS NULL')
    .get(sha256(input.code)) as { id: number; expires_at: string } | undefined;
  if (!row || new Date(row.expires_at) < new Date()) throw unauthorized('Pairing code is wrong or expired');
  assertNotLocked(input.username);
  const user = ctx.db.prepare('SELECT * FROM users WHERE username = ?').get(input.username) as UserRow | undefined;
  if (!user || !user.active || !bcrypt.compareSync(input.password, user.password_hash)) {
    recordFailure(ctx, input.username);
    throw unauthorized('Wrong username or password');
  }
  if (user.role !== 'owner' && user.role !== 'admin') throw forbidden('Only owner/admin accounts can pair a phone');
  const deviceToken = randomToken(32);
  const result = ctx.db.transaction(() => {
    ctx.db.prepare(`UPDATE pairing_codes SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(row.id);
    const info = ctx.db
      .prepare('INSERT INTO devices (name, user_id, token_hash) VALUES (?, ?, ?)')
      .run(input.deviceName.slice(0, 60) || 'Phone', user.id, sha256(deviceToken));
    return Number(info.lastInsertRowid);
  })();
  audit(ctx, {
    userId: user.id,
    action: 'device.paired',
    entityType: 'device',
    entityId: result,
    severity: 'warning',
    alert: true,
    message: `New phone paired: ${input.deviceName}`,
  });
  return { deviceId: result, deviceToken };
}

export function listDevices(ctx: AppContext) {
  return ctx.db
    .prepare(
      `SELECT d.id, d.name, u.username, d.paired_at AS pairedAt, d.last_seen_at AS lastSeenAt, d.revoked_at AS revokedAt
       FROM devices d JOIN users u ON u.id = d.user_id ORDER BY d.id DESC`,
    )
    .all();
}

export function revokeDevice(ctx: AppContext, id: number, adminId: number) {
  const d = ctx.db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as { id: number; name: string; revoked_at: string | null } | undefined;
  if (!d) throw notFound('Device not found');
  if (d.revoked_at) return;
  ctx.db.transaction(() => {
    ctx.db.prepare(`UPDATE devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), revoked_by = ? WHERE id = ?`).run(adminId, id);
    ctx.db.prepare(`UPDATE refresh_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE device_id = ? AND revoked_at IS NULL`).run(id);
  })();
  audit(ctx, { userId: adminId, action: 'device.revoked', entityType: 'device', entityId: id, severity: 'warning', alert: true, message: `Phone access revoked: ${d.name}` });
}

/** Lightweight device check for /health (no business data). */
export function isValidDeviceToken(ctx: AppContext, token: string | undefined): boolean {
  if (!token) return false;
  const d = ctx.db.prepare('SELECT revoked_at FROM devices WHERE token_hash = ?').get(sha256(token)) as { revoked_at: string | null } | undefined;
  return !!d && !d.revoked_at;
}
