import Link from 'next/link';
import { login } from './actions';
import { readiness } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const configured = readiness().login && readiness().database;
  const errors: Record<string, string> = {
    setup: 'Finish the database and admin setup before signing in.',
    invalid: 'The credentials or authenticator code are incorrect or already used.',
    limited: 'Too many attempts. Please try again in 15 minutes.',
  };
  return <main className="login-page">
    <div className="login-brand">DALAL<span>CONFIRM</span></div>
    <section className="login-card">
      <div className="eyebrow">YOUR PRIVATE WORKSPACE</div>
      <h1>A little certainty.<br />A better delivery.</h1>
      <p className="muted">Sign in to manage your cash-on-delivery confirmations.</p>
      {!configured && <div className="notice">Setup is waiting for your database and admin credentials. The preview uses fictional orders.</div>}
      {error && <p className="error" role="alert">{errors[error] || 'Unable to sign in.'}</p>}
      <form action={login}>
        <label>Username<input name="username" autoComplete="username" required maxLength={100} /></label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={1024} /></label>
        <label>Authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" required /></label>
        <button className="button primary full" disabled={!configured}>Sign in securely <span>↗</span></button>
      </form>
      <div className="login-footer">Password + authenticator protection · No public registration</div>
      <Link className="text-link" href="/demo">Explore the sample workspace →</Link>
    </section>
    <p className="login-note">DALAL / Operations, with peace of mind.</p>
  </main>;
}
