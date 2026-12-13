import 'server-only';
import { db } from './db';
import { liveMode } from './config';
import { nextDeliveryStatus, normalizeOrder, orderDetailsChanged, parseDecision, replyMatchesOrder, statusAfterOrderUpdate } from './domain.mjs';
import type { Order } from './types';

export async function receiveOrder(payload: unknown, webhookId: string) {
  const normalized = normalizeOrder(payload, process.env.COD_PAYMENT_METHOD || 'Cash on Delivery (COD)');
  if (!normalized) return { ignored: true };
  const source = payload as { updated_at?: string; created_at?: string };
  const sourceDate = new Date(source.updated_at || source.created_at || '');
  if (Number.isNaN(sourceDate.getTime())) throw new Error('Missing Shopify update timestamp');
  const sql = db();
  return sql.begin(async tx => {
    const event = await tx`insert into confirm_app.events (dedupe_key, kind, detail)
      values (${`shopify:${webhookId}`}, 'order_received', 'Shopify COD order received')
      on conflict do nothing returning id`;
    if (!event.length) return { duplicate: true };
    // A transaction-scoped per-order lock also serializes events before the row exists.
    await tx`select pg_advisory_xact_lock(hashtextextended(${normalized.shopifyId}, 0))`;
    const [cancelled] = await tx`select shopify_id from confirm_app.cancellations where shopify_id = ${normalized.shopifyId}`;
    if (cancelled) { normalized.status = 'cancelled'; normalized.eligible = false; }
    const [existing] = await tx<Order[]>`select * from confirm_app.orders where shopify_id = ${normalized.shopifyId} for update`;
    if (existing) {
      await tx`update confirm_app.events set order_id = ${existing.id} where id = ${event[0].id}`;
      if (existing.shopify_updated_at && new Date(existing.shopify_updated_at) > sourceDate) return { stale: true };
      const status = statusAfterOrderUpdate(existing, normalized);
      const changed = orderDetailsChanged(existing, normalized) || status !== existing.status;
      await tx`update confirm_app.orders set shopify_updated_at = ${sourceDate} where id = ${existing.id}`;
      if (!changed) return { unchanged: true };
      const [updated] = await tx`update confirm_app.orders set customer = ${normalized.customer}, phone = ${normalized.phone},
        address = ${normalized.address}, items = ${tx.json(normalized.items)}, total = ${normalized.total}, currency = ${normalized.currency},
        status = ${status}, version = version + 1, sync_status = 'queued', updated_at = now() where id = ${existing.id} returning version`;
      await tx`insert into confirm_app.events (order_id, kind, detail) values (${existing.id}, 'order_updated',
        ${status === 'needs_review' ? 'Order changed or became ineligible; manual review required' : 'Latest Shopify order details saved'})`;
      await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key)
        values (${existing.id}, 'sync', ${`sync:${existing.id}:${updated.version}`}) on conflict do nothing`;
      return { updated: true };
    }
    const [order] = await tx<Order[]>`insert into confirm_app.orders
      (shopify_id, name, customer, phone, address, items, total, currency, status, mode, message_status, shopify_updated_at)
      values (${normalized.shopifyId}, ${normalized.name}, ${normalized.customer}, ${normalized.phone},
        ${normalized.address}, ${tx.json(normalized.items)}, ${normalized.total}, ${normalized.currency},
        ${normalized.status}, ${liveMode() ? 'live' : 'test'}, ${normalized.eligible ? 'queued' : 'not_sent'}, ${sourceDate})
      on conflict (shopify_id) do nothing returning *`;
    if (!order) return { duplicate: true };
    await tx`update confirm_app.events set order_id = ${order.id} where id = ${event[0].id}`;
    if (normalized.eligible) await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key)
      values (${order.id}, 'send', ${`send:${order.id}:initial`}) on conflict do nothing`;
    await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key)
      values (${order.id}, 'sync', ${`sync:${order.id}:1`}) on conflict do nothing`;
    return { received: true };
  });
}

export async function cancelOrder(shopifyId: string, webhookId: string) {
  await db().begin(async tx => {
    const event = await tx`insert into confirm_app.events (dedupe_key, kind, detail)
      values (${`shopify:${webhookId}`}, 'shopify_cancelled', 'Order cancelled in Shopify') on conflict do nothing returning id`;
    if (!event.length) return;
    await tx`select pg_advisory_xact_lock(hashtextextended(${shopifyId}, 0))`;
    await tx`insert into confirm_app.cancellations (shopify_id) values (${shopifyId}) on conflict do nothing`;
    const [order] = await tx`update confirm_app.orders set status = 'cancelled', version = version + 1,
      sync_status = 'queued', updated_at = now() where shopify_id = ${shopifyId} returning id, version`;
    if (!order) return;
    await tx`update confirm_app.events set order_id = ${order.id} where id = ${event[0].id}`;
    await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key)
      values (${order.id}, 'sync', ${`sync:${order.id}:${order.version}`}) on conflict do nothing`;
  });
}

// Each WhatsApp reply is bound to the order's customer AND our outbound message.
export async function receiveDecision(message: { id: string; from: string; context?: { id?: string }; button?: { payload?: string }; interactive?: { button_reply?: { id?: string } } }) {
  const decision = parseDecision(message.button?.payload || message.interactive?.button_reply?.id);
  if (!decision) return;
  await db().begin(async tx => {
    const [order] = await tx<Order[]>`select * from confirm_app.orders where id = ${decision.id} for update`;
    if (!order || order.mode !== 'live' || order.phone !== message.from || !message.context?.id) return;
    if (!order.message_id) throw new Error('Outbound message correlation is not ready; retry delivery');
    if (!replyMatchesOrder(order, message)) return;
    const event = await tx`insert into confirm_app.events (dedupe_key, order_id, kind, detail)
      values (${`whatsapp:${message.id}`}, ${order.id}, 'customer_reply', ${`Customer selected ${decision.status}`})
      on conflict do nothing returning id`;
    if (!event.length || order.status !== 'pending') return;
    const [updated] = await tx`update confirm_app.orders set status = ${decision.status}, responded_at = now(),
      updated_at = now(), version = version + 1, sync_status = 'queued' where id = ${order.id} returning version`;
    await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key)
      values (${order.id}, 'sync', ${`sync:${order.id}:${updated.version}`}) on conflict do nothing`;
  });
}

export async function receiveDelivery(status: { id: string; status: string; timestamp: string; recipient_id?: string }) {
  if (!['sent', 'delivered', 'read', 'failed'].includes(status.status)) return;
  await db().begin(async tx => {
    await tx`insert into confirm_app.delivery_receipts (message_id, status) values (${status.id}, ${status.status}) on conflict do nothing`;
    const [order] = await tx<Order[]>`select * from confirm_app.orders where message_id = ${status.id} for update`;
    // Coexistence also produces callbacks for messages sent from the phone app.
    // Keep a short-lived receipt; only our own outbound IDs affect orders.
    if (!order) return;
    const event = await tx`insert into confirm_app.events (dedupe_key, order_id, kind, detail)
      values (${`delivery:${status.id}:${status.status}`}, ${order.id}, 'delivery', ${`WhatsApp ${status.status}`})
      on conflict do nothing returning id`;
    if (!event.length) return;
    const next = nextDeliveryStatus(order.message_status, status.status);
    if (next !== order.message_status) {
      await tx`update confirm_app.orders set message_status = ${next}, updated_at = now() where id = ${order.id}`;
    }
  });
}
