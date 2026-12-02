import fs from 'fs';
import path from 'path';
import pino from 'pino';

/**
 * Operational log. Never log request bodies, tokens, passwords, invoice contents
 * or customer details — only method, path, status, timing and error class.
 */
export function createLogger(dataDir: string | null) {
  const redact = { paths: ['req.headers.authorization', 'req.headers["x-device-token"]', '*.password', '*.pin', '*.token'], remove: true };
  if (!dataDir) return pino({ level: process.env.POS_LOG_LEVEL || 'silent', redact });
  const dir = path.join(dataDir, 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return pino({ level: process.env.POS_LOG_LEVEL || 'info', redact }, pino.destination({ dest: path.join(dir, 'api.log'), sync: false, mkdir: true }));
}
export type Logger = ReturnType<typeof createLogger>;
