import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { emitKeypressEvents } from 'node:readline';
import { hashPassword, base32, newToken } from '../src/lib/security.mjs';

if (!process.stdin.isTTY) throw new Error('Run this command in your own interactive terminal.');
async function readPassword() {
  process.stdout.write('Choose an admin password (at least 16 characters; input hidden): ');
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let password = '';
    function onKey(text, key) {
      if (key?.ctrl && key?.name === 'c') { cleanup(); reject(new Error('Cancelled')); }
      else if (key?.name === 'return') { cleanup(); resolve(password); }
      else if (key?.name === 'backspace') password = password.slice(0, -1);
      else if (text && !key?.ctrl) password += text;
    }
    function cleanup() {
      process.stdin.removeListener('keypress', onKey);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    }
    process.stdin.on('keypress', onKey);
  });
}
const password = await readPassword();
if (password.length < 16 || password.length > 1024) throw new Error('Use a password of 16–1024 characters');
const path = new URL('../.env.local', import.meta.url);
let env;
try { env = await readFile(path, 'utf8'); }
catch { env = await readFile(new URL('../.env.example', import.meta.url), 'utf8'); }
if (/^ADMIN_PASSWORD_HASH=.+/m.test(env)) throw new Error('Admin credentials already exist. Remove the old ADMIN_PASSWORD_HASH line deliberately before rotating credentials.');
const secret = base32(randomBytes(20));
const updates = { ADMIN_PASSWORD_HASH: hashPassword(password), ADMIN_TOTP_SECRET: secret, CRON_SECRET: newToken(), WHATSAPP_VERIFY_TOKEN: newToken() };
for (const [key, value] of Object.entries(updates)) {
  const line = `${key}='${value}'`;
  env = new RegExp(`^${key}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${key}=.*$`, 'm'), () => line) : `${env}\n${line}\n`;
}
await writeFile(path, env, { mode: 0o600 });
console.log('\nAdmin credentials saved to .env.local. Add this secret to your authenticator app:');
console.log(secret);
console.log('\nAccount: DALAL Confirm / admin. Type: time based (TOTP), SHA-1, 6 digits, 30 seconds.');
console.log('Keep this secret in your password manager. Never commit .env.local or share it in chat.');
console.log('To deploy, copy the environment variables into Vercel project settings.');
