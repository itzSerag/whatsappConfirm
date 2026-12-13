'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { createSession, SESSION_COOKIE } from '@/lib/auth';
import { equalSecret, hashToken, matchingTotpCounter, verifyPassword } from '@/lib/security.mjs';
import { readiness } from '@/lib/config';

export async function login(form: FormData) {
  if (!readiness().database || !readiness().login) redirect('/login?error=setup');
  const username = String(form.get('username') || '').slice(0, 100);
  const password = String(form.get('password') || '').slice(0, 1024);
  const code = String(form.get('code') || '');
  // Trust Vercel's normalized client header only on Vercel. Else use a shared bucket.
  const ip = process.env.VERCEL ? (await headers()).get('x-vercel-forwarded-for') || 'unknown' : 'local';
  const sql = db();
  let allowed = true;
  for (const [bucket, limit] of [[`ip:${hashToken(ip)}`, 8], ['account', 30]] as const) {
    const [row] = await sql`insert into confirm_app.login_limits (bucket) values (${bucket})
      on conflict (bucket) do update set
        attempts = case when confirm_app.login_limits.window_start < now() - interval '15 minutes' then 1 else confirm_app.login_limits.attempts + 1 end,
        window_start = case when confirm_app.login_limits.window_start < now() - interval '15 minutes' then now() else confirm_app.login_limits.window_start end
      returning attempts`;
    if (row.attempts > limit) allowed = false;
  }
  if (!allowed) redirect('/login?error=limited');
  const validPassword = verifyPassword(password, process.env.ADMIN_PASSWORD_HASH || '');
  const counter = matchingTotpCounter(process.env.ADMIN_TOTP_SECRET || '', code);
  if (!equalSecret(username, process.env.ADMIN_USERNAME || '') || !validPassword || counter === null) redirect('/login?error=invalid');
  // Reject replay of an authenticator code, including concurrent logins.
  const consumed = await sql`insert into confirm_app.used_totp (counter) values (${counter}) on conflict do nothing returning counter`;
  if (!consumed.length) redirect('/login?error=invalid');
  await createSession();
  redirect('/');
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && process.env.DATABASE_URL) await db()`delete from confirm_app.sessions where token_hash = ${hashToken(token)}`;
  jar.delete(SESSION_COOKIE);
  redirect('/login');
}
