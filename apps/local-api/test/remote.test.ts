import { describe, expect, it } from 'vitest';
import { OWNER, asNetwork, makeCtx, setupOutlet } from './helpers';

async function pairPhone(ctx: any, A: any, local: any) {
  const code = (await local.post('/api/v1/admin/devices/pairing-code').set(A).send({})).body.code;
  const vpn = asNetwork(ctx, 'vpn');
  const pair = await vpn.post('/api/v1/auth/pair').send({ code, deviceName: 'Owner iPhone', username: OWNER.username, password: OWNER.password });
  return { vpn, pair };
}

describe('remote owner access', () => {
  it('pairs a phone, logs in over VPN, reads the dashboard', async () => {
    const ctx = makeCtx();
    const { local, A, C, ids } = await setupOutlet(ctx);
    await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], payments: [{ method: 'upi', amount: 21000 }] });
    const { vpn, pair } = await pairPhone(ctx, A, local);
    expect(pair.status).toBe(200);
    const dt = pair.body.deviceToken;
    expect((await vpn.get('/api/v1/health')).status).toBe(401);
    expect((await vpn.get('/api/v1/health').set('x-device-token', dt)).status).toBe(200);
    const login = await vpn.post('/api/v1/auth/device-login').set('x-device-token', dt).send({ password: OWNER.password });
    expect(login.status).toBe(200);
    const O = { Authorization: `Bearer ${login.body.accessToken}` };
    const dash = await vpn.get('/api/v1/dashboard/summary').set(O);
    expect(dash.body.netSales).toBe(21000);
    expect(dash.body.payments.upi).toBe(21000);
    expect((await vpn.get('/api/v1/staff/sales').set(O)).body[0].name).toBe('Ravi');
    expect((await vpn.get('/api/v1/alerts').set(O)).status).toBe(200);
  });

  it('pairing code is single-use', async () => {
    const ctx = makeCtx();
    const { local, A } = await setupOutlet(ctx);
    const code = (await local.post('/api/v1/admin/devices/pairing-code').set(A).send({})).body.code;
    const vpn = asNetwork(ctx, 'vpn');
    const body = { code, deviceName: 'P1', username: OWNER.username, password: OWNER.password };
    expect((await vpn.post('/api/v1/auth/pair').send(body)).status).toBe(200);
    expect((await vpn.post('/api/v1/auth/pair').send(body)).status).toBe(401);
  });

  it('phone is read-only and cannot reach counter/admin endpoints', async () => {
    const ctx = makeCtx();
    const { local, A } = await setupOutlet(ctx);
    const { vpn, pair } = await pairPhone(ctx, A, local);
    const tok = (await vpn.post('/api/v1/auth/device-login').set('x-device-token', pair.body.deviceToken).send({ password: OWNER.password })).body.accessToken;
    const O = { Authorization: `Bearer ${tok}` };
    expect((await vpn.get('/api/v1/pos/catalog').set(O)).status).toBe(403);
    expect((await vpn.post('/api/v1/pos/quick-bill').set(O).send({})).status).toBe(403);
    expect((await vpn.get('/api/v1/admin/settings').set(O)).status).toBe(403);
    expect((await vpn.post('/api/v1/auth/login').send({ username: 'admin', password: 'x' })).status).toBe(403);
    expect((await vpn.post('/api/v1/setup').send({})).status).toBe(403);
  });

  it('revoking a phone cuts access immediately, including live sessions and refresh', async () => {
    const ctx = makeCtx();
    const { local, A } = await setupOutlet(ctx);
    const { vpn, pair } = await pairPhone(ctx, A, local);
    const login = (await vpn.post('/api/v1/auth/device-login').set('x-device-token', pair.body.deviceToken).send({ password: OWNER.password })).body;
    const O = { Authorization: `Bearer ${login.accessToken}` };
    expect((await vpn.get('/api/v1/dashboard/summary').set(O)).status).toBe(200);
    await local.post(`/api/v1/admin/devices/${pair.body.deviceId}/revoke`).set(A).send({});
    expect((await vpn.get('/api/v1/dashboard/summary').set(O)).status).toBe(401);
    expect((await vpn.post('/api/v1/auth/refresh').send({ refreshToken: login.refreshToken })).status).toBe(401);
    expect((await vpn.post('/api/v1/auth/device-login').set('x-device-token', pair.body.deviceToken).send({ password: OWNER.password })).status).toBe(401);
  });

  it('refresh tokens rotate', async () => {
    const ctx = makeCtx();
    const { local, A } = await setupOutlet(ctx);
    const { vpn, pair } = await pairPhone(ctx, A, local);
    const l = (await vpn.post('/api/v1/auth/device-login').set('x-device-token', pair.body.deviceToken).send({ password: OWNER.password })).body;
    const r1 = await vpn.post('/api/v1/auth/refresh').send({ refreshToken: l.refreshToken });
    expect(r1.status).toBe(200);
    expect((await vpn.post('/api/v1/auth/refresh').send({ refreshToken: l.refreshToken })).status).toBe(401);
  });

  it('requests from outside the VPN subnet are refused', async () => {
    const ctx = makeCtx();
    await setupOutlet(ctx);
    const outside = asNetwork(ctx, 'blocked');
    expect((await outside.get('/api/v1/health')).status).toBe(403);
  });

  it('repeated wrong passwords lock the account and alert the owner', async () => {
    const ctx = makeCtx();
    const { local } = await setupOutlet(ctx);
    for (let i = 0; i < 5; i++) await local.post('/api/v1/auth/login').send({ username: 'ravi', password: 'wrong-pass' });
    const locked = await local.post('/api/v1/auth/login').send({ username: 'ravi', password: 'cashier-pass-1' });
    expect(locked.status).toBe(401);
    expect(ctx.db.prepare(`SELECT COUNT(*) c FROM audit_events WHERE action='login.failed_repeated'`).get()).toEqual({ c: 1 });
  });
});
