'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="login-page"><section className="login-card"><div className="eyebrow">DALAL CONFIRM</div><h1>Something needs<br />a second look.</h1><p className="muted">We couldn’t load this workspace. Check the connection settings and try again. If an order action was interrupted, check its history before repeating it.</p><button className="button primary full" onClick={reset}>Try again</button></section></main>;
}
