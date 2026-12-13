import { after } from 'next/server';
import { equalSecret, verifyHmac } from '@/lib/security.mjs';
import { receiveDecision, receiveDelivery } from '@/lib/orders';
import { runJobs } from '@/lib/worker';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (!process.env.WHATSAPP_VERIFY_TOKEN || params.get('hub.mode') !== 'subscribe' || !equalSecret(params.get('hub.verify_token') || '', process.env.WHATSAPP_VERIFY_TOKEN)) {
    return new Response('Forbidden', { status: 403 });
  }
  return new Response(params.get('hub.challenge') || '', { headers: { 'Content-Type': 'text/plain' } });
}

export async function POST(request: Request) {
  if (!process.env.DATABASE_URL || !process.env.WHATSAPP_APP_SECRET || !process.env.WHATSAPP_PHONE_NUMBER_ID) return new Response('Not configured', { status: 503 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 1024 * 1024) return new Response('Payload too large', { status: 413 });
  const signature = request.headers.get('x-hub-signature-256') || '';
  if (!signature.startsWith('sha256=') || !verifyHmac(raw, signature.slice(7), process.env.WHATSAPP_APP_SECRET, 'hex')) return new Response('Unauthorized', { status: 401 });
  let body;
  try { body = JSON.parse(raw); } catch { return new Response('Invalid JSON', { status: 400 }); }
  if (body.object !== 'whatsapp_business_account') return new Response('Ignored');
  try {
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        if (value?.metadata?.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID) continue;
        for (const message of value.messages || []) if (message.id && message.from) await receiveDecision(message);
        for (const status of value.statuses || []) if (status.id) await receiveDelivery(status);
      }
    }
    after(async () => { try { await runJobs(2); } catch { console.error('Background processing failed; durable jobs remain available'); } });
    return new Response('OK');
  } catch {
    return new Response('Could not persist event; retry required', { status: 503 });
  }
}
