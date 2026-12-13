import 'server-only';
import { db } from './db';
import { sendConfirmation, syncTags, UncertainSendError } from './providers';
import type { Order } from './types';
import { nextDeliveryStatus } from './domain.mjs';
import { liveMode } from './config';
import { receiveDelivery } from './orders';

export async function runJobs(limit = 4) {
  const sql = db();
  // A crashed send cannot safely be retried. Sync is idempotent and can be retried.
  await sql.begin(async tx => {
    const abandoned = await tx`update confirm_app.jobs set state = 'failed', last_error = 'Worker interrupted; delivery requires review'
      where kind = 'send' and state = 'running' and locked_at < now() - interval '10 minutes' returning order_id`;
    for (const job of abandoned) {
      await tx`update confirm_app.orders set message_status = 'uncertain' where id = ${job.order_id} and message_status in ('queued', 'sending')`;
      await tx`insert into confirm_app.events (order_id, kind, detail) values (${job.order_id}, 'send_uncertain', 'Worker interrupted; check WhatsApp history before retrying')`;
    }
    await tx`update confirm_app.jobs set state = 'queued', locked_at = null where kind = 'sync' and state = 'running' and locked_at < now() - interval '10 minutes'`;
    await tx`delete from confirm_app.sessions where expires_at < now()`;
    await tx`delete from confirm_app.used_totp where created_at < now() - interval '1 day'`;
    await tx`delete from confirm_app.login_limits where window_start < now() - interval '1 day'`;
    await tx`delete from confirm_app.delivery_receipts where created_at < now() - interval '7 days'`;
  });
  // Reconcile callbacks that raced the send-response commit.
  const receipts = await sql`select r.message_id, r.status from confirm_app.delivery_receipts r
    join confirm_app.orders o on o.message_id = r.message_id
    where not exists (select 1 from confirm_app.events e where e.dedupe_key = 'delivery:' || r.message_id || ':' || r.status)
    order by r.created_at limit 100`;
  for (const receipt of receipts) await receiveDelivery({ id: receipt.message_id, status: receipt.status, timestamp: '' });
  let processed = 0;
  const started = Date.now();
  while (processed < limit && Date.now() - started < 20000) {
    const [job] = await sql`update confirm_app.jobs set state = 'running', locked_at = now(), attempts = attempts + 1
      where id = (select j.id from confirm_app.jobs j join confirm_app.orders o on o.id = j.order_id
        where j.state = 'queued' and j.available_at <= now() and (o.mode = 'test' or ${liveMode()})
        order by j.available_at, j.id for update of j skip locked limit 1) returning *`;
    if (!job) break;
    try {
      if (job.kind === 'sync') {
        // Serialize tag updates and decisions for this order, including overlapping workers.
        await sql.begin(async tx => {
          const [order] = await tx<Order[]>`select * from confirm_app.orders where id = ${job.order_id} for update`;
          if (!order) return;
          const result = await syncTags(order);
          await tx`update confirm_app.orders set sync_status = ${result} where id = ${order.id}`;
          await tx`insert into confirm_app.events (order_id, kind, detail) values (${order.id}, 'tag_sync', ${result === 'simulated' ? 'Test mode: Shopify tag change simulated' : `Shopify tagged confirmation_${order.status}`})`;
        });
      } else {
        const order = await sql.begin(async tx => {
          const [row] = await tx<Order[]>`select * from confirm_app.orders where id = ${job.order_id} for update`;
          if (!row || row.status !== 'pending' || row.message_id || row.message_status !== 'queued') return null;
          await tx`update confirm_app.orders set message_status = 'sending', updated_at = now() where id = ${row.id}`;
          return row;
        });
        if (order) {
          const result = await sendConfirmation(order);
          // If this commit fails, recovery marks the send uncertain rather than sending again.
          await sql.begin(async tx => {
            // Lock the order before merging early delivery callbacks.
            await tx`select id from confirm_app.orders where id = ${order.id} for update`;
            const receipts = await tx`select status from confirm_app.delivery_receipts where message_id = ${result.id} order by created_at`;
            let delivery = result.simulated ? 'simulated' : 'sent';
            for (const receipt of receipts) delivery = nextDeliveryStatus(delivery, receipt.status);
            await tx`update confirm_app.orders set message_id = ${result.id}, message_status = ${delivery},
              sent_at = now(), updated_at = now() where id = ${order.id}`;
            await tx`insert into confirm_app.events (order_id, kind, detail) values (${order.id}, 'message_sent', ${result.simulated ? 'Test mode: confirmation simulated, no customer contacted' : 'WhatsApp confirmation accepted by provider'})`;
          });
        }
      }
      await sql`update confirm_app.jobs set state = 'done', locked_at = null, last_error = null where id = ${job.id}`;
    } catch (error) {
      const uncertain = error instanceof UncertainSendError;
      const message = error instanceof Error ? error.message : 'Job failed';
      // Database errors can include SQL values. Persist only known provider messages.
      const safeMessage = /^(WhatsApp|Shopify|Order details|WHATSAPP_)/.test(message) ? message.slice(0, 250) : 'Processing failed; inspect server configuration and connectivity';
      await sql.begin(async tx => {
        const retry = job.kind === 'sync' && job.attempts < 6;
        await tx`update confirm_app.jobs set state = ${retry ? 'queued' : 'failed'}, locked_at = null,
          available_at = now() + ${Math.min(3600, 30 * 2 ** job.attempts)}::integer * interval '1 second',
          last_error = ${safeMessage} where id = ${job.id}`;
        if (job.kind === 'send') {
          // A generic DB failure after provider acceptance is ambiguous as well.
          const ambiguous = uncertain || !/^(WhatsApp rejected|WhatsApp consent|WHATSAPP_|Order details|Invalid WhatsApp)/.test(message);
          await tx`update confirm_app.orders set message_status = ${ambiguous ? 'uncertain' : 'failed'}
            where id = ${job.order_id} and message_status = 'sending'`;
        } else await tx`update confirm_app.orders set sync_status = ${retry ? 'retrying' : 'failed'} where id = ${job.order_id}`;
        await tx`insert into confirm_app.events (order_id, kind, detail) values (${job.order_id}, 'processing_error', ${safeMessage})`;
      });
    }
    processed++;
  }
  return { processed };
}
