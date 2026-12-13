import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyHmac(raw, signature, secret, encoding = 'base64') {
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', secret).update(raw).digest(encoding);
  return equalSecret(expected, signature);
}

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const digest = scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${salt}$${digest.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [algorithm, salt, digest] = (stored || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !digest) return false;
  return equalSecret(hashPassword(password, salt), stored);
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes) {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g).map(chunk => alphabet[parseInt(chunk.padEnd(5, '0'), 2)]).join('');
}
function decodeBase32(secret) {
  let bits = '';
  for (const char of secret.toUpperCase().replace(/=+$/, '')) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error('Invalid MFA secret');
    bits += value.toString(2).padStart(5, '0');
  }
  return Buffer.from((bits.match(/.{8}/g) || []).map(chunk => parseInt(chunk, 2)));
}
export function totp(secret, counter, digits = 6) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', decodeBase32(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 15;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return number.toString().padStart(digits, '0');
}
export function matchingTotpCounter(secret, code, now = Date.now()) {
  if (!secret || !/^\d{6}$/.test(code)) return null;
  const counter = Math.floor(now / 30000);
  for (const delta of [-1, 0, 1]) {
    if (counter + delta < 0) continue;
    if (equalSecret(totp(secret, counter + delta), code)) return counter + delta;
  }
  return null;
}
