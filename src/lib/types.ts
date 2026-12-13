export type Status = 'pending' | 'confirmed' | 'declined' | 'needs_review' | 'no_response' | 'cancelled';
export type Order = {
  id: string; shopify_id: string; name: string; customer: string; phone: string | null;
  address: string; items: { title: string; variant: string; quantity: number }[];
  total: string; currency: string; status: Status; mode: 'test' | 'live';
  message_status: string; message_id: string | null; sync_status: string; version: number;
  created_at: Date; updated_at: Date; responded_at: Date | null; sent_at: Date | null;
  shopify_updated_at?: Date | null;
};
