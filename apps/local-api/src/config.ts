import os from 'os';
import path from 'path';

function defaultDataDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.ProgramData || 'C:\\ProgramData', 'OfflinePOS');
  }
  return path.join(os.homedir(), '.offline-pos');
}

export interface Config {
  dataDir: string;
  dbFile: string;
  port: number;
  /** Extra bind address for the VPN interface (e.g. Tailscale 100.x or WireGuard 10.70.0.1). Empty = localhost only. */
  vpnBind: string;
  /** Remote client networks allowed to reach owner endpoints. */
  allowedRemoteCidrs: string[];
  jwtSecretFile: string;
  timezone: string;
  version: string;
  /** Test-only: pretend every request arrives from this network. Never read from env. */
  networkOverride?: 'local' | 'vpn' | 'blocked';
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const dataDir = overrides.dataDir ?? process.env.POS_DATA_DIR ?? defaultDataDir();
  return {
    dataDir,
    dbFile: overrides.dbFile ?? path.join(dataDir, 'pos.db'),
    port: overrides.port ?? Number(process.env.POS_PORT || 4310),
    vpnBind: overrides.vpnBind ?? process.env.POS_VPN_BIND ?? '',
    allowedRemoteCidrs:
      overrides.allowedRemoteCidrs ??
      (process.env.POS_ALLOWED_REMOTE_CIDRS || '100.64.0.0/10,10.70.0.0/24')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    jwtSecretFile: overrides.jwtSecretFile ?? path.join(dataDir, 'secrets', 'jwt.key'),
    timezone: overrides.timezone ?? process.env.POS_TIMEZONE ?? 'Asia/Kolkata',
    version: '1.0.0',
    networkOverride: overrides.networkOverride,
  };
}
