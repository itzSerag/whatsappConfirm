import 'server-only';
import { liveMode, required, storeDomain } from './config';
import { STATUS_TAGS, templateComponents } from './domain.mjs';
import type { Order } from './types';

export class UncertainSendError extends Error {}

async function shopifyToken() {
  if (process.env.SHOPIFY_ACCESS_TOKEN) return process.env.SHOPIFY_ACCESS_TOKEN;
  const response = await fetch(`https://${storeDomain()}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
    signal: AbortSignal.timeout(15000), body: JSON.stringify({
      grant_type: 'client_credentials', client_id: required('SHOPIFY_CLIENT_ID'), client_secret: required('SHOPIFY_CLIENT_SECRET'),
    }),
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error('Shopify authentication failed; check app installation and organization');
  return data.access_token as string;
}

export async function syncTags(order: Order) {
  if (order.mode !== 'live') return 'simulated';
  if (!liveMode()) throw new Error('Shopify live processing is paused');
  const desired = `confirmation_${order.status}`;
  const query = `mutation ConfirmationTags($id: ID!, $remove: [String!]!, $add: [String!]!) {
    remove: tagsRemove(id: $id, tags: $remove) { node { id } userErrors { field message } }
    add: tagsAdd(id: $id, tags: $add) { node { id } userErrors { field message } }
  }`;
  const response = await fetch(`https://${storeDomain()}/admin/api/${process.env.SHOPIFY_API_VERSION || '2026-10'}/graphql.json`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await shopifyToken() },
    signal: AbortSignal.timeout(15000), cache: 'no-store',
    body: JSON.stringify({ query, variables: { id: order.shopify_id, remove: STATUS_TAGS.filter(tag => tag !== desired), add: [desired] } }),
  });
  const data = await response.json();
  if (!response.ok || data.errors?.length || !data.data?.add?.node || data.data?.remove?.userErrors?.length || data.data?.add?.userErrors?.length) {
    throw new Error('Shopify tag sync failed; check API permissions and order availability');
  }
  return 'synced';
}

export async function sendConfirmation(order: Order) {
  if (order.mode !== 'live') return { id: `test:${order.id}`, simulated: true };
  if (!liveMode()) throw new Error('WhatsApp live processing is paused');
  if (process.env.WHATSAPP_CONSENT_CONFIRMED !== 'true') throw new Error('WhatsApp consent setup is incomplete');
  const body = JSON.stringify({
    messaging_product: 'whatsapp', to: order.phone, type: 'template',
    template: {
      name: required('WHATSAPP_TEMPLATE_NAME'),
      language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en' },
      components: templateComponents(order),
    },
  });
  const token = required('WHATSAPP_ACCESS_TOKEN');
  const number = required('WHATSAPP_PHONE_NUMBER_ID');
  if (!/^\d+$/.test(number)) throw new Error('Invalid WhatsApp phone number ID');
  let response: Response;
  try {
    response = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v24.0'}/${number}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body, signal: AbortSignal.timeout(15000), cache: 'no-store',
    });
  } catch {
    throw new UncertainSendError('WhatsApp response was lost; check provider history before resending');
  }
  if (response.status >= 500) throw new UncertainSendError('WhatsApp server error; check provider history before resending');
  // An explicit rejection is safe to mark failed. Do not leak provider responses or tokens.
  if (!response.ok) throw new Error(`WhatsApp rejected the message (HTTP ${response.status}); check template, recipient, and account`);
  const data = await response.json().catch(() => null);
  if (!data?.messages?.[0]?.id) throw new UncertainSendError('WhatsApp accepted the request without a usable message ID');
  return { id: data.messages[0].id as string, simulated: false };
}
