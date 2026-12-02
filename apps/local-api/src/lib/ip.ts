/** Normalises IPv4-mapped IPv6 addresses (::ffff:10.0.0.1 -> 10.0.0.1). */
export function normaliseIp(ip: string | undefined): string {
  if (!ip) return '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}
export function isLoopback(ip: string | undefined): boolean {
  const n = normaliseIp(ip);
  return n === '127.0.0.1' || n === '::1' || n.startsWith('127.');
}
function ipv4ToInt(ip: string): number | null {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
export function inCidr(ip: string, cidr: string): boolean {
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const a = ipv4ToInt(normaliseIp(ip));
  const b = ipv4ToInt(base);
  if (a === null || b === null || !(bits >= 0 && bits <= 32)) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}
export function inAnyCidr(ip: string, cidrs: string[]): boolean {
  return cidrs.some((c) => inCidr(ip, c));
}
