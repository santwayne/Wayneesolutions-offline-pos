import http from 'http';
import { loadConfig } from './config';
import { openDatabase } from './db/database';
import { createLogger } from './lib/logger';
import { setTimezone } from './lib/time';
import type { AppContext } from './context';
import { createApp } from './app';
import { loadOrCreateJwtSecret } from './services/auth';
import { startBackupScheduler } from './services/backup';
import { startLoopdeskSync } from './services/loopdesk';

/**
 * Local POS API. Binds to 127.0.0.1 and, optionally, the VPN interface address (POS_VPN_BIND).
 * It never binds 0.0.0.0, so it is not reachable from the outlet LAN or the internet.
 */
export function start() {
  const config = loadConfig();
  setTimezone(config.timezone);
  const logger = createLogger(config.dataDir);
  const ctx: AppContext = { config, logger, db: openDatabase(config.dbFile), jwtSecret: loadOrCreateJwtSecret(config.jwtSecretFile) };
  const app = createApp(ctx);
  const binds = ['127.0.0.1', ...(config.vpnBind ? [config.vpnBind] : [])];
  const servers = binds.map((host) =>
    http.createServer(app).listen(config.port, host, () => logger.info({ host, port: config.port }, 'listening')).on('error', (e) => {
      logger.error({ host, err: String(e) }, 'listen failed');
      if (host === '127.0.0.1') process.exit(1); // VPN interface may not be up yet; localhost must work.
    }),
  );
  startBackupScheduler(ctx);
  // Loopdesk table QR orders: outbound polling only; does nothing until linked in Admin.
  startLoopdeskSync(ctx);
  const shutdown = () => {
    logger.info('shutting down');
    servers.forEach((s) => s.close());
    try {
      ctx.db.pragma('wal_checkpoint(TRUNCATE)');
      ctx.db.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('message', (m) => m === 'shutdown' && shutdown());
  if (process.send) process.send({ type: 'ready', port: config.port });
  return ctx;
}

if (require.main === module) start();
