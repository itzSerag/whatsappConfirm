import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from './db';
import { hashToken, newToken } from './security.mjs';

export const SESSION_COOKIE = 'dalal_session';
export const credentialVersion = () => hashToken(`${process.env.ADMIN_PASSWORD_HASH}:${process.env.ADMIN_TOTP_SECRET}`);

export async function requireAdmin() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) redirect('/login');
  const [session] = await db()`select token_hash from confirm_app.sessions
    where token_hash = ${hashToken(token)} and expires_at > now()
    and credential_version = ${credentialVersion()}`;
  if (!session) redirect('/login');
}

export async function createSession() {
  const token = newToken();
  await db()`insert into confirm_app.sessions (token_hash, expires_at, credential_version)
    values (${hashToken(token)}, now() + interval '8 hours', ${credentialVersion()})`;
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict', path: '/', maxAge: 8 * 60 * 60,
  });
}
