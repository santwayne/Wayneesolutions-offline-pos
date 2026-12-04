import fs from 'fs';
import path from 'path';
import pino from 'pino';

/**
 * Operational log. Never log request bodies, tokens, passwords, invoice contents
 * or customer details — only method, path, status, timing and error class.
 */
export function createLogger(dataDir: string | null) {
  const redact = { paths: ['req.headers.authorization', 'req.headers["x-device-token"]', '*.password', '*.pin', '*.token'], remove: true };
  const level = process.env.POS_LOG_LEVEL || 'info';
  const streams: pino.StreamEntry[] = [];
  if (process.stdout?.writable) streams.push({ stream: process.stdout, level: level as pino.Level });
  if (dataDir) {
    const dir = path.join(dataDir, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    streams.push({ stream: pino.destination({ dest: path.join(dir, 'api.log'), sync: true }), level: level as pino.Level });
  }
  return pino({ level, redact }, pino.multistream(streams));
}
export type Logger = ReturnType<typeof createLogger>;
