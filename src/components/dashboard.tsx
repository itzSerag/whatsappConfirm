'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { logout } from '@/app/login/actions';
import { processQueue, retryMessage, retrySync, updateStatus } from '@/app/actions';
import type { Order } from '@/lib/types';

type Event = { id: number; order_id: string; kind: string; detail: string; created_at: Date };
type Props = { orders: Order[]; events: Event[]; demo: boolean; live: boolean; ready: Record<string, boolean> };
const labels: Record<string, string> = { pending: 'Awaiting reply', confirmed: 'Confirmed', declined: 'Declined', needs_review: 'Needs review', no_response: 'No response', cancelled: 'Cancelled' };
const money = (order: Order) => {
  try { return new Intl.NumberFormat('en-EG', { style: 'currency', currency: order.currency, maximumFractionDigits: 2 }).format(Number(order.total)); }
  catch { return `${order.total} ${order.currency}`; }
};
const time = (date: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(date));

function Icon({ name, size = 20 }: { name: 'grid' | 'orders' | 'check' | 'clock' | 'arrow' | 'search' | 'refresh' | 'settings' | 'shield'; size?: number }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    orders: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h3" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></>,
    refresh: <><path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5" /></>,
    settings: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="9" cy="6" r="2" /><circle cx="15" cy="12" r="2" /><circle cx="9" cy="18" r="2" /></>,
    shield: <><path d="M12 2 4 5v6c0 5 8 10 8 10s8-5 8-10V5z" /><path d="m8 11 3 3 5-6" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{paths[name]}</svg>;
}

export function Dashboard({ orders, events, demo, live, ready }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(orders[0]?.id || null);
  const [view, setView] = useState<'orders' | 'connections'>('orders');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const active = orders.find(order => order.id === selected);
  const filtered = useMemo(() => orders.filter(order => (tab === 'all' || order.status === tab) &&
    `${order.name} ${order.customer} ${order.phone || ''}`.toLowerCase().includes(search.toLowerCase())), [orders, tab, search]);
  const count = (status: string) => orders.filter(order => order.status === status).length;
  const answered = count('confirmed') + count('declined');
  const rate = answered ? Math.round(count('confirmed') / answered * 100) : 0;
  async function perform(action: () => Promise<void>) {
    setBusy(true); setFeedback('');
    try { await action(); setFeedback('Saved. Refreshing your workspace…'); router.refresh(); }
    catch { setFeedback('Could not complete this action. Refresh and check the order history before trying again.'); }
    finally { setBusy(false); }
  }
  return <div className="app-shell">
    <aside className="sidebar">
      <Link href={demo ? '/demo' : '/'} className="wordmark">DALAL<span>CONFIRM</span></Link>
      <div className="workspace-label">WORKSPACE <span>01</span></div>
      <nav aria-label="Main navigation">
        <button className={view === 'orders' ? 'nav-item active' : 'nav-item'} onClick={() => setView('orders')}><Icon name="grid" />Overview <span className="nav-count">{orders.length}</span></button>
        <button className="nav-item" onClick={() => { setView('orders'); setTab('pending'); }}><Icon name="clock" />Awaiting reply <span>{count('pending')}</span></button>
        <button className="nav-item" onClick={() => { setView('orders'); setTab('needs_review'); }}><Icon name="orders" />Needs review <span>{count('needs_review')}</span></button>
        <div className="nav-divider" />
        <button className={view === 'connections' ? 'nav-item active' : 'nav-item'} onClick={() => setView('connections')}><Icon name="settings" />Connections</button>
      </nav>
      <div className="sidebar-note"><span className="small-spark">✳</span><strong>One reply.<br />A smoother delivery.</strong><p>Your orders, a little more certain.</p></div>
      <div className="sidebar-bottom"><div className="avatar">D</div><div><strong>DALAL operations</strong><small>{demo ? 'Sample workspace' : 'Administrator'}</small></div>{demo ? <Link href="/login" aria-label="Sign in">↗</Link> : <form action={logout}><button title="Sign out">↗</button></form>}</div>
    </aside>
    <main className="workspace">
      <header className="topbar"><div className="breadcrumbs">Workspace <span>/</span> <strong>{view === 'orders' ? 'Overview' : 'Connections'}</strong></div><div className="topbar-right"><span className={`mode-pill ${live ? 'is-live' : ''}`}><i />{demo ? 'PREVIEW' : live ? 'LIVE' : 'TEST MODE'}</span><div className="avatar small">D</div></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">A CLEARER PICTURE</div><h1>{view === 'orders' ? 'Order confirmations' : 'Your connections'}</h1><p className="muted">{view === 'orders' ? 'A simple yes. A confident next step.' : 'Everything your confirmation workspace needs to run.'}</p></div><div className="heading-actions"><button className="button" onClick={() => { router.refresh(); setFeedback(demo ? 'Preview refreshed. These are fictional sample orders.' : 'Workspace refreshed.'); }}><Icon name="refresh" size={16} />Refresh</button>{!demo && <button className="button primary" disabled={busy} onClick={() => perform(async () => { await processQueue(); })}>{busy ? 'Processing…' : 'Process queue'}<Icon name="arrow" size={16} /></button>}</div></div>
        {(demo || !live) && <div className="preview-banner"><Icon name="shield" size={18} /><span><strong>{demo ? 'You’re exploring a sample workspace.' : 'Test mode is active.'}</strong> {demo ? 'All customers and orders shown here are fictional.' : 'Messages and Shopify tag changes are simulated. Customers will not be contacted.'}</span>{demo && <Link href="/login">Admin login ↗</Link>}</div>}
        {feedback && <div className="notice" role="status">{feedback}</div>}
        {view === 'connections' ? <section className="connection-grid">{Object.entries({ database: ['Postgres', 'Supabase or Neon connection'], login: ['Admin security', 'Password and authenticator code'], shopify: ['Shopify', 'DALAL · Cash on Delivery (COD)'], whatsapp: ['WhatsApp', 'Existing Business number via Coexistence'], consent: ['Customer consent', 'WhatsApp order-notification opt-in'], scheduler: ['Background processing', 'Authenticated scheduled queue runner'] }).map(([key, [title, description]]) => <article className="connection-card" key={key}><div className="connection-top"><Icon name={key === 'login' ? 'shield' : 'settings'} /><span className={ready[key] ? 'badge confirmed' : 'badge pending'}>{ready[key] ? 'Configured' : 'Setup needed'}</span></div><h2>{title}</h2><p>{description}</p><small>Configuration presence only; verify the connection before launch.</small></article>)}<p className="connection-help">Credentials stay on the server. Follow README.md to finish setup and test the full flow before enabling live mode.</p></section> : <>
          <section className="stats" aria-label="Confirmation statistics">
            <article className="stat-card"><div className="stat-label">Orders in view <Icon name="orders" size={18} /></div><div className="stat-value">{orders.length}<span>COD</span></div><p>Latest {orders.length} orders · up to 200</p></article>
            <article className="stat-card"><div className="stat-label">Awaiting reply <span className="stat-dot amber" /></div><div className="stat-value">{count('pending')}<span className="muted">orders</span></div><p>A little follow-up goes a long way</p></article>
            <article className="stat-card"><div className="stat-label">Confirmed <span className="stat-dot green" /></div><div className="stat-value">{count('confirmed')}<span className="positive"><Icon name="check" size={15} />Ready for review</span></div><p>Customer confirmed their details</p></article>
            <article className="stat-card accent"><div className="stat-label">Confirmation rate <Icon name="arrow" size={18} /></div><div className="stat-value">{rate}<span>%</span></div><div className="progress"><span style={{ width: `${rate}%` }} /></div><p>Of confirmed + declined orders in view</p></article>
          </section>
          <div className="order-layout">
            <section className="orders-panel"><div className="panel-title"><h2>Your orders <span>{orders.length}</span></h2><span className="panel-caption">CASH ON DELIVERY</span></div><div className="order-toolbar"><div className="tabs" role="tablist" aria-label="Order status">{[['all', 'All orders'], ['pending', 'Awaiting'], ['confirmed', 'Confirmed'], ['declined', 'Declined'], ['needs_review', 'Review'], ['no_response', 'No reply'], ['cancelled', 'Cancelled']].map(([value, label]) => <button role="tab" aria-selected={tab === value} className={tab === value ? 'tab active' : 'tab'} key={value} onClick={() => setTab(value)}>{label}{value === 'all' && <span>{orders.length}</span>}</button>)}</div><label className="search"><Icon name="search" size={16} /><input aria-label="Search orders" placeholder="Search orders, names, phones…" value={search} onChange={event => setSearch(event.target.value)} /></label></div>
              <div className="table-scroll"><table><thead><tr><th>ORDER / CUSTOMER</th><th>STATUS</th><th>WHATSAPP</th><th className="align-right">TOTAL</th><th aria-label="View order" /></tr></thead><tbody>{filtered.map(order => <tr key={order.id} className={selected === order.id ? 'selected' : ''}><td><button className="order-select" onClick={() => setSelected(order.id)}><strong>{order.name}</strong><span>{order.customer}</span><small>{time(order.created_at)} · {order.mode === 'test' ? 'Test order' : 'Shopify'}</small></button></td><td><span className={`badge ${order.status}`}><i />{labels[order.status]}</span></td><td><span className={`delivery ${['failed', 'uncertain'].includes(order.message_status) ? 'error-text' : ''}`}>{order.message_status === 'read' ? '✓✓ ' : ''}{order.message_status.replace('_', ' ')}</span><small className="sync-label">Tag: {order.sync_status}</small></td><td className="align-right order-total">{money(order)}</td><td><button className="arrow-button" aria-label={`View ${order.name}`} onClick={() => setSelected(order.id)}><Icon name="arrow" size={17} /></button></td></tr>)}</tbody></table>{!filtered.length && <div className="empty-state"><Icon name="orders" size={28} /><h3>No orders here yet</h3><p>{orders.length ? 'Try another filter or search.' : 'New COD orders will appear after Shopify is connected.'}</p></div>}</div><div className="table-footer">Showing {filtered.length} of {orders.length} orders in view<span><i className="dot" />{demo ? 'Fictional sample data' : 'Refresh for latest updates'}</span></div>
            </section>
            <aside className="detail-panel" aria-label="Selected order details">{active ? <><div className="detail-heading"><span className="eyebrow">ORDER DETAILS</span><span className="detail-number">{active.name}</span></div><div className="detail-customer"><div className="customer-avatar">{active.customer.split(' ').map(part => part[0]).slice(0, 2).join('')}</div><h2>{active.customer}</h2><span className={`badge ${active.status}`}><i />{labels[active.status]}</span></div><div className="detail-section"><h3>DELIVERY DETAILS</h3><div className="detail-field"><span>Phone number</span><strong>{active.phone ? `+${active.phone}` : 'Missing / needs review'}</strong></div><div className="detail-field"><span>Shipping address</span><p>{active.address || 'Missing address'}</p></div></div><div className="detail-section"><h3>IN THE ORDER</h3>{active.items.map((item, i) => <div className="product-row" key={i}><div className="product-placeholder"><Icon name="orders" size={22} /></div><div><strong>{item.title}</strong><span>{item.variant || 'Standard'} · Qty {item.quantity}</span></div></div>)}<div className="detail-total"><span>Total incl. delivery</span><strong>{money(active)}</strong></div></div><div className="message-preview"><div><span className="stat-dot green" /><strong>Confirmation message</strong><span>WHATSAPP</span></div><p>Hi! Please confirm your DALAL order {active.name}.</p><p>{active.items.map(item => `${item.quantity} × ${item.title}${item.variant ? ` (${item.variant})` : ''}`).join('; ')}<br />Total: {money(active)}<br />Address: {active.address}<br />Phone: +{active.phone || 'missing'}</p><p>Are these details correct?</p><div className="message-buttons"><span>✓ Confirm</span><span>Decline</span></div><small>Message preview · {active.message_status}</small></div>
              {!demo && <div className="detail-section admin-controls"><h3>MANUAL REVIEW</h3><form action={form => perform(() => updateStatus(form))}><input type="hidden" name="id" value={active.id} /><label>Decision<select name="status" defaultValue="needs_review"><option value="needs_review">Needs review</option><option value="confirmed">Confirmed</option><option value="declined">Declined</option><option value="no_response">No response</option></select></label><label>Reason<textarea name="note" placeholder="Add a short reason for the audit log" required maxLength={500} /></label><button className="button full" disabled={busy || active.status === 'cancelled'}>Save decision</button></form>{active.status === 'pending' && ['failed', 'uncertain'].includes(active.message_status) && <form action={form => perform(() => retryMessage(form))}><input type="hidden" name="id" value={active.id} /><label className="check-label"><input type="checkbox" name="checked" required />I checked WhatsApp history and want another message sent.</label><button className="button full" disabled={busy}>Retry confirmation</button></form>}{active.sync_status === 'failed' && <form action={form => perform(() => retrySync(form))}><input type="hidden" name="id" value={active.id} /><button className="button full" disabled={busy}>Retry Shopify sync</button></form>}</div>}
              <div className="detail-section"><h3>ACTIVITY</h3>{events.filter(event => event.order_id === active.id).slice(0, 12).map(event => <div className="activity" key={event.id}><i /><div><p>{event.detail}</p><small>{time(event.created_at)}</small></div></div>)}{!events.some(event => event.order_id === active.id) && <p className="muted small-text">{demo ? 'Real activity will appear after setup.' : 'No activity recorded yet.'}</p>}</div>
            </> : <div className="empty-state"><Icon name="orders" size={28} /><p>Select an order to see its details.</p></div>}</aside>
          </div>
        </>}
        <footer className="workspace-footer"><span>DALAL CONFIRM <span className="footer-separator">/</span> A little certainty, every order.</span><span><Icon name="shield" size={13} />{demo ? 'Preview · no live actions' : 'Private workspace · MFA protected'}</span></footer>
      </div>
    </main>
  </div>;
}
