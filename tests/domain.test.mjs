import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDeliveryStatus, normalizeOrder, normalizePhone, orderDetailsChanged, parseDecision, replyMatchesOrder, statusAfterOrderUpdate, STATUS_TAGS, templateComponents } from '../src/lib/domain.mjs';

const order = {
  admin_graphql_api_id: 'gid://shopify/Order/123', name: '#123', currency: 'EGP', current_total_price: '950.00',
  payment_gateway_names: ['Cash on Delivery (COD)'],
  shipping_address: { first_name: 'Example', last_name: 'Customer', phone: '+20 100 000 0000', address1: 'Example street', city: 'Cairo', country: 'Egypt' },
  line_items: [{ title: 'Bag', variant_title: 'Sand', quantity: 2 }],
};
const cod = 'Cash on Delivery (COD)';

test('only the configured COD payment method enters confirmation', () => {
  assert.equal(normalizeOrder({ ...order, payment_gateway_names: ['visa'] }, cod), null);
  assert.equal(normalizeOrder({ ...order, payment_gateway_names: ['manual'] }, cod), null);
  assert.equal(normalizeOrder(order, cod).status, 'pending');
});
test('uses the Shopify current total, complete address, and variants', () => {
  const result = normalizeOrder(order, cod);
  assert.equal(result.total, '950.00');
  assert.equal(result.address, 'Example street, Cairo, Egypt');
  assert.equal(result.phone, '201000000000');
  assert.deepEqual(result.items, [{ title: 'Bag', variant: 'Sand', quantity: 2 }]);
});
test('missing details, fulfilled and cancelled orders cannot send automatically', () => {
  assert.equal(normalizeOrder({ ...order, shipping_address: {} }, cod).eligible, false);
  assert.equal(normalizeOrder({ ...order, fulfillment_status: 'fulfilled' }, cod).eligible, false);
  assert.equal(normalizeOrder({ ...order, cancelled_at: '2026-12-01' }, cod).status, 'cancelled');
  assert.equal(normalizeOrder({ ...order, line_items: [] }, cod).status, 'needs_review');
});
test('normalizes international numbers without guessing a country for local numbers', () => {
  assert.equal(normalizePhone('0020 (100) 000-0000'), '201000000000');
  assert.equal(normalizePhone('01000000000'), null);
  assert.equal(normalizePhone('+1 415 555 0123'), '14155550123');
  assert.equal(normalizePhone('bad phone'), null);
});
test('malformed order IDs are rejected', () => {
  assert.throws(() => normalizeOrder({ ...order, admin_graphql_api_id: '123' }, cod));
});
test('template contains full summary and unambiguous per-order button payloads', () => {
  const normalized = normalizeOrder(order, cod);
  normalized.id = 'e0441f0b-5666-44de-8d37-193f6f310837';
  const parts = templateComponents(normalized);
  assert.equal(parts[0].parameters.length, 5);
  assert.equal(parts[0].parameters[1].text, '2 × Bag (Sand)');
  assert.equal(parts[0].parameters[2].text, '950.00 EGP');
  assert.deepEqual(parseDecision(parts[1].parameters[0].payload), { id: normalized.id, status: 'confirmed' });
  assert.deepEqual(parseDecision(parts[2].parameters[0].payload), { id: normalized.id, status: 'declined' });
});
test('oversized order details require review rather than silently truncating', () => {
  const normalized = normalizeOrder(order, cod);
  normalized.items[0].title = 'x'.repeat(1000);
  assert.throws(() => templateComponents(normalized), /manual review/);
});
test('free text, other-order payloads, and invalid decisions are not interpreted as confirmation', () => {
  assert.equal(parseDecision('yes'), null);
  assert.equal(parseDecision('confirm:123'), null);
  assert.equal(parseDecision('delete:e0441f0b-5666-44de-8d37-193f6f310837'), null);
  assert.equal(STATUS_TAGS.includes('confirmation_confirmed'), true);
});

test('order edits before sending update the pending snapshot; edits after sending require review', () => {
  const incoming = normalizeOrder(order, cod);
  const existing = { ...incoming, address: 'Old address', status: 'pending', message_status: 'queued' };
  assert.equal(orderDetailsChanged(existing, incoming), true);
  assert.equal(statusAfterOrderUpdate(existing, incoming), 'pending');
  assert.equal(statusAfterOrderUpdate({ ...existing, message_status: 'sent' }, incoming), 'needs_review');
  assert.equal(statusAfterOrderUpdate({ ...existing, status: 'confirmed' }, incoming), 'needs_review');
});
test('tag-only updates preserve confirmation and cancellation remains terminal', () => {
  const incoming = normalizeOrder(order, cod);
  const existing = { ...incoming, status: 'confirmed', message_status: 'read' };
  assert.equal(orderDetailsChanged(existing, incoming), false);
  assert.equal(statusAfterOrderUpdate(existing, incoming), 'confirmed');
  assert.equal(statusAfterOrderUpdate({ ...existing, status: 'cancelled' }, incoming), 'cancelled');
  assert.equal(statusAfterOrderUpdate(existing, { ...incoming, status: 'cancelled' }), 'cancelled');
});

test('JSONB key order and decimal formatting do not invalidate a confirmation', () => {
  const incoming = normalizeOrder(order, cod);
  const stored = { ...incoming, total: '950.0', items: [{ quantity: 2, variant: 'Sand', title: 'Bag' }] };
  assert.equal(orderDetailsChanged(stored, incoming), false);
});

test('customer replies must match the sender, outbound message and live order', () => {
  const stored = { mode: 'live', phone: '201000000000', message_id: 'wamid.original' };
  const message = { from: '201000000000', context: { id: 'wamid.original' } };
  assert.equal(replyMatchesOrder(stored, message), true);
  assert.equal(replyMatchesOrder(stored, { ...message, from: '201111111111' }), false);
  assert.equal(replyMatchesOrder(stored, { ...message, context: { id: 'wamid.other' } }), false);
  assert.equal(replyMatchesOrder(stored, { from: message.from }), false);
  assert.equal(replyMatchesOrder({ ...stored, mode: 'test' }, message), false);
});

test('late delivery events cannot downgrade read/delivered messages', () => {
  assert.equal(nextDeliveryStatus('sent', 'delivered'), 'delivered');
  assert.equal(nextDeliveryStatus('delivered', 'read'), 'read');
  assert.equal(nextDeliveryStatus('read', 'sent'), 'read');
  assert.equal(nextDeliveryStatus('read', 'failed'), 'read');
  assert.equal(nextDeliveryStatus('sent', 'failed'), 'failed');
});

test('partially fulfilled and zero-quantity orders do not send automatically', () => {
  assert.equal(normalizeOrder({ ...order, fulfillment_status: 'partial' }, cod).eligible, false);
  assert.equal(normalizeOrder({ ...order, line_items: [{ title: 'Bag', quantity: 1, current_quantity: 0 }] }, cod).eligible, false);
});
