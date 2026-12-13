import { after, NextResponse } from 'next/server';
import { verifyHmac, equalSecret } from '@/lib/security.mjs';
import { cancelOrder, receiveOrder } from '@/lib/orders';
import { storeDomain } from '@/lib/config';
import { runJobs } from '@/lib/worker';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!process.env.SHOPIFY_CLIENT_SECRET || !process.env.DATABASE_URL) return new Response('Not configured', { status: 503 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 1024 * 1024) return new Response('Payload too large', { status: 413 });
  if (!verifyHmac(raw, request.headers.get('x-shopify-hmac-sha256'), process.env.SHOPIFY_CLIENT_SECRET)) return new Response('Unauthorized', { status: 401 });
  if (!equalSecret(request.headers.get('x-shopify-shop-domain') || '', storeDomain())) return new Response('Wrong store', { status: 403 });
  const id = request.headers.get('x-shopify-webhook-id');
  const topic = request.headers.get('x-shopify-topic');
  if (!id || id.length > 200) return new Response('Missing delivery ID', { status: 400 });
  let payload;
  try { payload = JSON.parse(raw); } catch { return new Response('Invalid JSON', { status: 400 }); }
  try {
    let result = { ignored: true } as object;
    if (topic === 'orders/create' || topic === 'orders/updated') result = await receiveOrder(payload, id);
    if (topic === 'orders/cancelled') {
      if (!/^gid:\/\/shopify\/Order\/\d+$/.test(payload.admin_graphql_api_id || '')) return new Response('Invalid order', { status: 400 });
      await cancelOrder(payload.admin_graphql_api_id, id);
      result = { received: true };
    }
    after(async () => { try { await runJobs(2); } catch { console.error('Background processing failed; durable jobs remain available'); } });
    return NextResponse.json(result);
  } catch {
    // Shopify retries; the receipt and jobs are committed together or not at all.
    return new Response('Could not persist webhook; retry required', { status: 503 });
  }
}
