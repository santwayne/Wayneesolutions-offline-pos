import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { makeCtx, setupOutlet, ADMIN } from './helpers';

describe('backups', () => {
  it('creates an encrypted backup and restores it with the recovery key', async () => {
    const ctx = makeCtx();
    const { local, A, C, ids, recoveryKey } = await setupOutlet(ctx);
    await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], payments: [{ method: 'cash', amount: 21000 }] });
    const b = await local.post('/api/v1/admin/backups/run').set(A).send({});
    expect(b.status).toBe(200);
    const file = path.join(ctx.config.dataDir, 'backups', b.body.fileName);
    const raw = fs.readFileSync(file);
    expect(raw.subarray(0, 7).toString()).toBe('POSBAK1');
    expect(raw.includes(Buffer.from('Veg Thali'))).toBe(false); // encrypted, not readable

    await local.post('/api/v1/pos/quick-bill').set(C).send({ items: [{ productId: ids.thali, qty: 1 }], payments: [{ method: 'cash', amount: 21000 }] });
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM invoices').get()).toEqual({ c: 2 });

    const wrong = await local.post('/api/v1/admin/backups/restore').set(A).send({ fileName: b.body.fileName, recoveryKey: 'A'.repeat(44) });
    expect(wrong.status).toBe(400);
    const ok = await local.post('/api/v1/admin/backups/restore').set(A).send({ fileName: b.body.fileName, recoveryKey });
    expect(ok.status).toBe(200);
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM invoices').get()).toEqual({ c: 1 });
    // A safety backup of the pre-restore state was kept.
    expect(fs.readdirSync(path.join(ctx.config.dataDir, 'backups')).some((f) => f.includes('prerestore'))).toBe(true);
  });

  it('viewing the recovery key needs the admin password again', async () => {
    const ctx = makeCtx();
    const { local, A, recoveryKey } = await setupOutlet(ctx);
    expect((await local.post('/api/v1/admin/backups/recovery-key').set(A).send({ password: 'nope' })).status).toBe(401);
    const ok = await local.post('/api/v1/admin/backups/recovery-key').set(A).send({ password: ADMIN.password });
    expect(ok.body.recoveryKey).toBe(recoveryKey);
  });

  it('there is no endpoint that deletes or purges sales records', async () => {
    const ctx = makeCtx();
    const { local, A } = await setupOutlet(ctx);
    for (const p of ['/api/v1/admin/invoices/purge', '/api/v1/invoices/1', '/api/v1/admin/database']) {
      expect([403, 404]).toContain((await local.delete(p).set(A)).status);
    }
  });
});
