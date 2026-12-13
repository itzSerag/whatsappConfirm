import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { readiness, liveMode } from '@/lib/config';
import { Dashboard } from '@/components/dashboard';
import { demoOrders } from '@/lib/demo';
import type { Order } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const ready = readiness();
  if (!ready.database || !ready.login) return <Dashboard orders={demoOrders} events={[]} demo ready={ready} live={false} />;
  await requireAdmin();
  const sql = db();
  const orders = await sql<Order[]>`select * from confirm_app.orders order by created_at desc limit 200`;
  const events = await sql<{ id: number; order_id: string; kind: string; detail: string; created_at: Date }[]>`
    select id, order_id, kind, detail, created_at from confirm_app.events
    where order_id in (select id from confirm_app.orders order by created_at desc limit 200)
    order by created_at desc limit 600`;
  return <Dashboard orders={orders} events={events} demo={false} ready={ready} live={liveMode()} />;
}
