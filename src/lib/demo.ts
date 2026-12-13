import type { Order } from './types';

// Entirely fictional; never copied from live customer data.
export const demoOrders: Order[] = [
  ['1038', 'Mariam Hassan', 'pending', 'delivered', '1290', 'Everyday Tote', 'Sand', 'Maadi, Cairo'],
  ['1037', 'Omar Khaled', 'confirmed', 'read', '890', 'Signature Wallet', 'Olive', 'New Cairo, Cairo'],
  ['1036', 'Nour Ahmed', 'pending', 'sent', '1740', 'Everyday Tote', 'Black', 'Smouha, Alexandria'],
  ['1035', 'Salma Adel', 'declined', 'read', '890', 'Signature Wallet', 'Sand', 'Dokki, Giza'],
  ['1034', 'Youssef Ali', 'needs_review', 'failed', '1290', 'Everyday Tote', 'Olive', 'Heliopolis, Cairo'],
  ['1033', 'Laila Mostafa', 'confirmed', 'read', '2180', 'Everyday Tote', 'Sand', 'Sheikh Zayed, Giza'],
].map(([number, customer, status, delivery, total, title, variant, address], index) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  shopify_id: `gid://shopify/Order/${number}`, name: `#${number}`, customer,
  phone: '201000000000', address: `Example address, ${address}`, items: [{ title, variant, quantity: 1 }],
  total, currency: 'EGP', status: status as Order['status'], mode: 'test', message_status: delivery,
  message_id: null, sync_status: 'simulated', version: 1,
  created_at: new Date(Date.UTC(2026, 11, 13, 10, 50 - index * 8)),
  updated_at: new Date(Date.UTC(2026, 11, 13, 10, 55 - index * 8)), sent_at: null, responded_at: null,
}));
