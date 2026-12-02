import crypto from 'crypto';
export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export function randomDigits(n: number): string {
  let s = '';
  while (s.length < n) s += crypto.randomInt(0, 10).toString();
  return s;
}
