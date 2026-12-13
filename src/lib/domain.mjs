export const STATUSES = ['pending', 'confirmed', 'declined', 'needs_review', 'no_response', 'cancelled'];
export const STATUS_TAGS = STATUSES.map(status => `confirmation_${status}`);

export function normalizePhone(phone) {
  const value = String(phone || '').trim().replace(/[\s().-]/g, '').replace(/^00/, '+');
  // Never guess a country from a local number.
  if (!/^\+?[1-9]\d{7,14}$/.test(value)) return null;
  return value.replace(/^\+/, '');
}

export function normalizeOrder(input, codMethod) {
  if (!input || !Array.isArray(input.payment_gateway_names)) return null;
  if (!input.payment_gateway_names.some(name => name.toLowerCase() === codMethod.toLowerCase())) return null;
  const shopifyId = input.admin_graphql_api_id;
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(shopifyId || '')) throw new Error('Missing order identifier');
  const address = input.shipping_address || {};
  const phone = normalizePhone(address.phone || input.phone || input.customer?.phone);
  const addressText = [address.address1, address.address2, address.city, address.province, address.zip, address.country].filter(Boolean).join(', ');
  const items = (input.line_items || []).map(item => ({
    title: String(item.title || 'Product'), variant: String(item.variant_title || ''), quantity: Number(item.current_quantity ?? item.quantity ?? 1),
  })).filter(item => Number.isInteger(item.quantity) && item.quantity > 0);
  const total = String(input.current_total_price ?? input.total_price ?? '');
  const currency = String(input.currency || '');
  const eligible = Boolean(phone && address.address1 && address.city && items.length && /^\d+(\.\d+)?$/.test(total) &&
    /^[A-Z]{3}$/.test(currency) && !input.cancelled_at && !input.fulfillment_status);
  return {
    shopifyId, name: String(input.name || input.order_number || 'Order'),
    customer: [address.first_name, address.last_name].filter(Boolean).join(' ') || 'Customer',
    phone, address: addressText, items,
    total, currency,
    status: input.cancelled_at ? 'cancelled' : eligible ? 'pending' : 'needs_review',
    eligible,
  };
}

export function templateComponents(order) {
  const text = value => ({ type: 'text', text: String(value).replace(/\s+/g, ' ').trim() });
  const items = order.items.map(item => `${item.quantity} × ${item.title}${item.variant ? ` (${item.variant})` : ''}`).join('; ');
  // Meta limits template parameter length; never silently truncate an order.
  const values = [order.name, items, `${order.total} ${order.currency}`, order.address, `+${order.phone}`];
  if (values.some(value => !value || value.length > 900)) throw new Error('Order details require manual review');
  return [
    { type: 'body', parameters: values.map(text) },
    { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: `confirm:${order.id}` }] },
    { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: `decline:${order.id}` }] },
  ];
}

export function parseDecision(payload) {
  const match = /^(confirm|decline):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(payload || '');
  return match ? { id: match[2].toLowerCase(), status: match[1] === 'confirm' ? 'confirmed' : 'declined' } : null;
}

export function orderDetailsChanged(existing, incoming) {
  // JSONB reorders object keys; compare a canonical projection, not raw JSON text.
  const items = values => values.map(item => [item.title, item.variant, item.quantity]);
  return existing.phone !== incoming.phone || existing.address !== incoming.address ||
    Number(existing.total) !== Number(incoming.total) || existing.currency !== incoming.currency ||
    JSON.stringify(items(existing.items)) !== JSON.stringify(items(incoming.items));
}

export function replyMatchesOrder(order, message) {
  return order.mode === 'live' && order.phone === message.from && Boolean(message.context?.id) &&
    Boolean(order.message_id) && order.message_id === message.context.id;
}

export function nextDeliveryStatus(current, incoming) {
  const ranks = { sending: 0, uncertain: 0, failed: 0, sent: 1, delivered: 2, read: 3 };
  if (!(incoming in ranks)) return current;
  if (incoming === 'failed') return (ranks[current] ?? 0) < 2 ? 'failed' : current;
  return ranks[incoming] > (ranks[current] ?? 0) ? incoming : current;
}

export function statusAfterOrderUpdate(existing, incoming) {
  if (existing.status === 'cancelled' || incoming.status === 'cancelled') return 'cancelled';
  if (!incoming.eligible) return 'needs_review';
  if (!orderDetailsChanged(existing, incoming)) return existing.status;
  return existing.status === 'pending' && existing.message_status === 'queued' ? 'pending' : 'needs_review';
}
