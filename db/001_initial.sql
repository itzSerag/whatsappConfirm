-- Run with the server-side connection, never with an anonymous browser key.
create schema if not exists confirm_app;

create table if not exists confirm_app.orders (
  id uuid primary key default gen_random_uuid(),
  shopify_id text not null unique,
  name text not null,
  customer text not null,
  phone text,
  address text not null,
  items jsonb not null,
  total text not null,
  currency text not null,
  status text not null default 'pending' check (status in ('pending','confirmed','declined','needs_review','no_response','cancelled')),
  mode text not null check (mode in ('test','live')),
  message_status text not null default 'queued' check (message_status in ('queued','sending','sent','delivered','read','failed','uncertain','simulated','not_sent')),
  message_id text unique,
  sync_status text not null default 'queued',
  version integer not null default 1,
  shopify_updated_at timestamptz,
  sent_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_created on confirm_app.orders(created_at desc);

-- A cancellation can arrive before its order-creation delivery.
create table if not exists confirm_app.cancellations (
  shopify_id text primary key,
  created_at timestamptz not null default now()
);

create table if not exists confirm_app.events (
  id bigint generated always as identity primary key,
  dedupe_key text unique,
  order_id uuid references confirm_app.orders(id) on delete cascade,
  kind text not null,
  detail text not null,
  created_at timestamptz not null default now()
);
create index if not exists events_order on confirm_app.events(order_id, created_at desc);

-- Status callbacks can arrive before the send response is committed.
create table if not exists confirm_app.delivery_receipts (
  message_id text not null,
  status text not null check (status in ('sent','delivered','read','failed')),
  created_at timestamptz not null default now(),
  primary key (message_id, status)
);

create table if not exists confirm_app.jobs (
  id bigint generated always as identity primary key,
  order_id uuid not null references confirm_app.orders(id) on delete cascade,
  kind text not null check (kind in ('send','sync')),
  dedupe_key text not null unique,
  state text not null default 'queued' check (state in ('queued','running','done','failed')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists jobs_ready on confirm_app.jobs(available_at) where state = 'queued';

create table if not exists confirm_app.sessions (
  token_hash text primary key,
  expires_at timestamptz not null,
  credential_version text not null,
  created_at timestamptz not null default now()
);
create table if not exists confirm_app.login_limits (
  bucket text primary key,
  attempts integer not null default 1,
  window_start timestamptz not null default now()
);
create table if not exists confirm_app.used_totp (
  counter bigint primary key,
  created_at timestamptz not null default now()
);

-- The app uses a private schema through its server connection. No Data API access.
revoke all on schema confirm_app from public;
alter table confirm_app.orders enable row level security;
alter table confirm_app.events enable row level security;
alter table confirm_app.jobs enable row level security;
alter table confirm_app.sessions enable row level security;
alter table confirm_app.login_limits enable row level security;
alter table confirm_app.used_totp enable row level security;
alter table confirm_app.cancellations enable row level security;
alter table confirm_app.delivery_receipts enable row level security;
-- No public policies: use the migration owner or a narrowly scoped server role.
