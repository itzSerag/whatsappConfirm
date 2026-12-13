'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { runJobs } from '@/lib/worker';
import type { Order } from '@/lib/types';
import { randomUUID } from 'node:crypto';

export async function updateStatus(form: FormData) {
  await requireAdmin();
  const id = String(form.get('id') || '');
  const status = String(form.get('status') || '');
  const note = String(form.get('note') || '').trim().slice(0, 500);
  if (!['confirmed', 'declined', 'needs_review', 'no_response'].includes(status) || !note) throw new Error('A valid status and reason are required');
  await db().begin(async tx => {
    const [order] = await tx<Order[]>`select * from confirm_app.orders where id = ${id} for update`;
    if (!order || order.status === 'cancelled') throw new Error('Order is unavailable or cancelled');
    if (order.status === status) return;
    const [updated] = await tx`update confirm_app.orders set status = ${status}, version = version + 1,
      sync_status = 'queued', responded_at = now(), updated_at = now() where id = ${id} returning version`;
    await tx`insert into confirm_app.events (order_id, kind, detail) values (${id}, 'admin_decision', ${`Admin changed ${order.status} to ${status}: ${note}`})`;
    await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key)
      values (${id}, 'sync', ${`sync:${id}:${updated.version}`}) on conflict do nothing`;
  });
  revalidatePath('/');
}

export async function retryMessage(form: FormData) {
  await requireAdmin();
  const id = String(form.get('id') || '');
  if (form.get('checked') !== 'on') throw new Error('Check provider history before resending');
  await db().begin(async tx => {
    const [order] = await tx<Order[]>`select * from confirm_app.orders where id = ${id} for update`;
    if (!order || order.status !== 'pending' || !['failed', 'uncertain'].includes(order.message_status)) throw new Error('This message cannot be retried');
    await tx`update confirm_app.orders set message_status = 'queued', message_id = null, updated_at = now() where id = ${id}`;
    await tx`insert into confirm_app.events (order_id, kind, detail) values (${id}, 'admin_retry', 'Admin checked provider history and explicitly requested another message')`;
    await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key) values (${id}, 'send', ${`send:${id}:${randomUUID()}`})`;
  });
  revalidatePath('/');
}

export async function processQueue() {
  await requireAdmin();
  await runJobs();
  revalidatePath('/');
}

export async function retrySync(form: FormData) {
  await requireAdmin();
  const id = String(form.get('id') || '');
  await db().begin(async tx => {
    const [order] = await tx`select id from confirm_app.orders where id = ${id} and sync_status = 'failed' for update`;
    if (!order) return;
    await tx`update confirm_app.orders set sync_status = 'queued' where id = ${id}`;
    await tx`insert into confirm_app.jobs (order_id, kind, dedupe_key) values (${id}, 'sync', ${`sync:${id}:retry:${randomUUID()}`})`;
  });
  revalidatePath('/');
}
