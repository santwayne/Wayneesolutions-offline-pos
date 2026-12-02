import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { loadConfig, type Config } from '../src/config';
import { openDatabase } from '../src/db/database';
import { createLogger } from '../src/lib/logger';
import { createApp } from '../src/app';
import type { AppContext } from '../src/context';
import { resetLoginThrottle } from '../src/services/auth';

export function makeCtx(overrides: Partial<Config> = {}): AppContext {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-test-'));
  const config = loadConfig({ dataDir, ...overrides });
  resetLoginThrottle();
  return { config, db: openDatabase(config.dbFile), logger: createLogger(null), jwtSecret: 'test-secret-'.padEnd(40, 'x') };
}

/** Same database, different network origin (simulates a phone over the VPN). */
export function asNetwork(ctx: AppContext, network: 'local' | 'vpn' | 'blocked') {
  const view: AppContext = Object.create(ctx);
  view.config = { ...ctx.config, networkOverride: network };
  Object.defineProperty(view, 'db', { get: () => ctx.db, set: (v) => (ctx.db = v) });
  return request(createApp(view));
}

export const ADMIN = { username: 'admin', displayName: 'Admin', password: 'admin-pass-123', pin: '1234' };
export const OWNER = { username: 'owner', displayName: 'Gurpreet', password: 'owner-pass-123' };
export const CASHIER = { username: 'ravi', displayName: 'Ravi', password: 'cashier-pass-1', pin: '4321', role: 'cashier' };

export async function setupOutlet(ctx: AppContext) {
  const local = asNetwork(ctx, 'local');
  const s = await local.post('/api/v1/setup').send({ businessName: 'Test Cafe', admin: ADMIN, owner: OWNER });
  if (s.status !== 200) throw new Error('setup failed ' + JSON.stringify(s.body));
  const adminTok = (await local.post('/api/v1/auth/login').send({ username: 'admin', password: ADMIN.password })).body.accessToken as string;
  const A = { Authorization: `Bearer ${adminTok}` };
  await local.post('/api/v1/admin/users').set(A).send(CASHIER);
  const cat = (await local.post('/api/v1/admin/categories').set(A).send({ name: 'Mains' })).body.id;
  const thali = (await local.post('/api/v1/admin/products').set(A).send({ name: 'Veg Thali', categoryId: cat, sellingPrice: 20000, taxRate: 500 })).body.id;
  const lassi = (await local.post('/api/v1/admin/products').set(A).send({ name: 'Sweet Lassi', categoryId: cat, sellingPrice: 4000, taxRate: 500, trackStock: true })).body.id;
  await local.post('/api/v1/admin/stock/adjust').set(A).send({ productId: lassi, qtyDelta: 50, type: 'opening', note: 'opening stock' });
  const table = (await local.post('/api/v1/admin/tables').set(A).send({ name: 'T1' })).body.id;
  const cashTok = (await local.post('/api/v1/auth/pin-login').send({ username: 'ravi', pin: '4321' })).body.accessToken as string;
  const C = { Authorization: `Bearer ${cashTok}` };
  await local.post('/api/v1/pos/shift/open').set(C).send({ openingCash: 100000 });
  return { local, A, C, ids: { thali, lassi, table, cat }, recoveryKey: s.body.recoveryKey as string };
}
