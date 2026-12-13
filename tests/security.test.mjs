import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { base32, equalSecret, hashPassword, hashToken, matchingTotpCounter, newToken, totp, verifyHmac, verifyPassword } from '../src/lib/security.mjs';

test('Shopify HMAC binds the exact raw body and rejects missing/incorrect signatures', () => {
  const body = '{"id":1}';
  const signature = createHmac('sha256', 'test-secret').update(body).digest('base64');
  assert.equal(verifyHmac(body, signature, 'test-secret'), true);
  assert.equal(verifyHmac(body + ' ', signature, 'test-secret'), false);
  assert.equal(verifyHmac(body, '', 'test-secret'), false);
  assert.equal(verifyHmac(body, signature, ''), false);
  assert.equal(verifyHmac(body, signature.slice(1), 'test-secret'), false);
});
test('Meta hex signatures are checked separately from Shopify base64 signatures', () => {
  const signature = createHmac('sha256', 'meta-secret').update('body').digest('hex');
  assert.equal(verifyHmac('body', signature, 'meta-secret', 'hex'), true);
  assert.equal(verifyHmac('body', signature, 'meta-secret'), false);
});
test('password hashes are salted and checked without accepting wrong passwords', () => {
  const a = hashPassword('a-long-unique-password');
  const b = hashPassword('a-long-unique-password');
  assert.notEqual(a, b);
  assert.equal(verifyPassword('a-long-unique-password', a), true);
  assert.equal(verifyPassword('wrong-password', a), false);
  assert.equal(verifyPassword('anything', ''), false);
  assert.equal(equalSecret('123', '12'), false);
});
test('TOTP matches RFC 6238 SHA-1 reference vectors', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  for (const [seconds, expected] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']]) {
    assert.equal(totp(secret, Math.floor(seconds / 30), 8), expected);
  }
});
test('TOTP accepts only a narrow clock window and six digits', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  assert.equal(matchingTotpCounter(secret, '287082', 59000), 1);
  assert.equal(matchingTotpCounter(secret, '287082', 90000), null);
  assert.equal(matchingTotpCounter(secret, '94287082', 59000), null);
  assert.equal(matchingTotpCounter('', '287082', 59000), null);
});
test('session tokens have 256 bits of randomness and are stored by hash', () => {
  const a = newToken(), b = newToken();
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.notEqual(a, b);
  assert.notEqual(hashToken(a), a);
});
