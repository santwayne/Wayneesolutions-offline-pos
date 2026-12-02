import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import type { AppContext } from '../context';
import { integrityCheck, openDatabase } from '../db/database';
import { badRequest, notFound } from '../lib/errors';
import { localDate, localTime } from '../lib/time';
import { audit } from './audit';
import { getNumberSetting, getSetting } from './settings';

/**
 * Encrypted local backups. Format: "POSBAK1" | iv(12) | tag(16) | AES-256-GCM(ciphertext of SQLite file).
 * The key is generated on first use, kept in the outlet's data folder, and shown to the owner once as a
 * recovery key so a backup can be restored on a replacement PC. Nothing is ever uploaded anywhere.
 * Backups never delete or shrink the live database; rotation only removes the oldest backup *copies*.
 */
const MAGIC = Buffer.from('POSBAK1');

function keyFile(ctx: AppContext) {
  return path.join(ctx.config.dataDir, 'secrets', 'backup.key');
}

export function getOrCreateBackupKey(ctx: AppContext): Buffer {
  const f = keyFile(ctx);
  if (fs.existsSync(f)) return Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'base64');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const key = crypto.randomBytes(32);
  fs.writeFileSync(f, key.toString('base64'), { mode: 0o600 });
  return key;
}

/** Human-friendly recovery key: base32-ish groups of the base64 key. */
export function recoveryKey(ctx: AppContext): string {
  return getOrCreateBackupKey(ctx).toString('base64').match(/.{1,4}/g)!.join('-');
}
function parseRecoveryKey(s: string): Buffer {
  const k = Buffer.from(s.replace(/[-\s]/g, ''), 'base64');
  if (k.length !== 32) throw badRequest('Recovery key is not valid');
  return k;
}

export function backupDir(ctx: AppContext): string {
  const d = getSetting(ctx, 'backup_dir') || path.join(ctx.config.dataDir, 'backups');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function encrypt(plain: Buffer, key: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}
function decrypt(blob: Buffer, key: Buffer): Buffer {
  if (!blob.subarray(0, MAGIC.length).equals(MAGIC)) throw badRequest('Not an Offline POS backup file');
  const iv = blob.subarray(7, 19);
  const tag = blob.subarray(19, 35);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(blob.subarray(35)), d.final()]);
  } catch {
    throw badRequest('Wrong recovery key or damaged backup file');
  }
}

export async function runBackup(ctx: AppContext, trigger: 'scheduled' | 'manual' | 'pre-restore', userId: number | null = null) {
  const dir = backupDir(ctx);
  const stamp = `${localDate().replace(/-/g, '')}-${localTime().replace(':', '')}${String(new Date().getSeconds()).padStart(2, '0')}`;
  const fileName = `pos-backup-${stamp}${trigger === 'pre-restore' ? '-prerestore' : ''}.posbak`;
  const tmp = path.join(ctx.config.dataDir, `backup-${process.pid}-${Date.now()}.tmp`);
  try {
    const check = integrityCheck(ctx.db);
    if (check !== 'ok') throw new Error(`Database integrity check failed: ${check}`);
    await ctx.db.backup(tmp); // SQLite online backup API — safe with WAL.
    const out = encrypt(fs.readFileSync(tmp), getOrCreateBackupKey(ctx));
    const dest = path.join(dir, fileName);
    fs.writeFileSync(dest + '.part', out);
    fs.renameSync(dest + '.part', dest);
    ctx.db.prepare(`INSERT INTO backups (file_name, size_bytes, status, trigger) VALUES (?, ?, 'ok', ?)`).run(fileName, out.length, trigger);
    audit(ctx, { userId, action: 'backup.ok', message: `Backup saved: ${fileName}` });
    rotate(ctx, dir);
    return { fileName, sizeBytes: out.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    ctx.db.prepare(`INSERT INTO backups (file_name, status, error, trigger) VALUES (?, 'failed', ?, ?)`).run(fileName, msg.slice(0, 300), trigger);
    audit(ctx, { userId, action: 'backup.failed', severity: 'critical', alert: true, message: `Backup FAILED: ${msg.slice(0, 120)}` });
    throw e;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function rotate(ctx: AppContext, dir: string) {
  const keep = Math.max(7, getNumberSetting(ctx, 'backup_keep'));
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^pos-backup-\d{8}-\d{6}\.posbak$/.test(f))
    .sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(dir, f), { force: true });
}

export function backupStatus(ctx: AppContext) {
  const last = ctx.db.prepare(`SELECT file_name AS fileName, size_bytes AS sizeBytes, status, error, trigger, created_at AS createdAt FROM backups ORDER BY id DESC LIMIT 20`).all();
  const lastOk = ctx.db.prepare(`SELECT created_at AS createdAt FROM backups WHERE status='ok' ORDER BY id DESC LIMIT 1`).get() as { createdAt: string } | undefined;
  const dir = backupDir(ctx);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.posbak')).sort().reverse();
  return { directory: dir, scheduleTime: getSetting(ctx, 'backup_time'), lastSuccessAt: lastOk?.createdAt ?? null, history: last, files };
}

/** Restore a backup file (from the backup folder) using the recovery key. Takes a safety backup first. */
export async function restoreBackup(ctx: AppContext, fileName: string, key: string, userId: number) {
  if (!/^[\w.-]+\.posbak$/.test(fileName)) throw badRequest('Invalid file name');
  const src = path.join(backupDir(ctx), fileName);
  if (!fs.existsSync(src)) throw notFound('Backup file not found');
  const plain = decrypt(fs.readFileSync(src), parseRecoveryKey(key));
  const tmp = path.join(ctx.config.dataDir, `restore-${Date.now()}.db`);
  fs.writeFileSync(tmp, plain);
  try {
    const probe = new Database(tmp, { readonly: true });
    const ok = (probe.pragma('integrity_check') as { integrity_check: string }[])[0]?.integrity_check;
    const hasSchema = probe.prepare(`SELECT 1 FROM sqlite_master WHERE name='invoices'`).get();
    probe.close();
    if (ok !== 'ok' || !hasSchema) throw badRequest('Backup file failed the integrity check');

    await runBackup(ctx, 'pre-restore', userId);
    const file = ctx.config.dbFile;
    ctx.db.close();
    for (const ext of ['-wal', '-shm']) fs.rmSync(file + ext, { force: true });
    fs.copyFileSync(tmp, file);
    ctx.db = openDatabase(file);
    audit(ctx, { userId, action: 'backup.restored', severity: 'critical', alert: true, message: `Database restored from ${fileName}` });
    return { restored: fileName };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** Test helper / CLI: decrypt a backup to a plain SQLite file. */
export function decryptBackupFile(src: string, key: string, dest: string) {
  fs.writeFileSync(dest, decrypt(fs.readFileSync(src), parseRecoveryKey(key)));
}

let timer: NodeJS.Timeout | null = null;
let lastRunDate = '';
export function startBackupScheduler(ctx: AppContext) {
  stopBackupScheduler();
  timer = setInterval(() => {
    const today = localDate();
    if (localTime() === getSetting(ctx, 'backup_time') && lastRunDate !== today) {
      lastRunDate = today;
      runBackup(ctx, 'scheduled').catch((e) => ctx.logger.error({ err: String(e) }, 'scheduled backup failed'));
    }
  }, 30_000);
  timer.unref();
}
export function stopBackupScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
