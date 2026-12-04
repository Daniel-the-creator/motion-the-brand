-- MOTION — E-Commerce, Paystack Orders, Receipts & Webhook Idempotency Migration
-- Run in Supabase Dashboard > SQL Editor (or via `supabase db push`).

-- 1. Extend products table with booking drop fields (used by limited pre-order pieces)
alter table products add column if not exists is_booking boolean default false;
alter table products add column if not exists booking_slots int;
alter table products add column if not exists booking_deadline text;
alter table products add column if not exists booking_ends_at timestamptz;

-- 2. Sequential human-readable order numbers: ORD-0001, ORD-0002, ...
create sequence if not exists order_number_seq start 1;

create or replace function generate_order_number() returns text
language plpgsql as $$
declare
  seq_val bigint;
begin
  seq_val := nextval('order_number_seq');
  return 'ORD-' || lpad(seq_val::text, 4, '0');
end;
$$;

-- 3. Orders table (authoritative totals computed server-side)
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default generate_order_number(),
  receipt_token text not null,
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  delivery_address text not null,
  delivery_city text not null,
  delivery_state text not null,
  delivery_instructions text default '',
  subtotal numeric not null check (subtotal >= 0),
  delivery_fee numeric not null default 0 check (delivery_fee >= 0),
  discount numeric not null default 0 check (discount >= 0),
  discount_code text,
  total_amount numeric not null check (total_amount >= 0),
  currency text not null default 'NGN',
  payment_provider text not null default 'paystack',
  payment_reference text unique,
  paystack_transaction_id text,
  payment_channel text,
  payment_authorization jsonb default '{}'::jsonb,
  payment_status text not null default 'pending'
    check (payment_status in ('pending', 'paid', 'failed', 'abandoned', 'refunded')),
  order_status text not null default 'pending_payment'
    check (order_status in ('pending_payment', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'refunded')),
  stock_deducted boolean not null default false,
  paid_at timestamptz,
  verified_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Order items snapshot (preserves receipt integrity even if product changes/deletes later)
create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id text references products(id) on delete set null,
  product_name text not null,
  product_slug text default '',
  product_image text default '',
  selected_size text default '',
  selected_colour text default '',
  quantity int not null check (quantity > 0),
  unit_price numeric not null check (unit_price >= 0),
  total_price numeric not null check (total_price >= 0),
  created_at timestamptz not null default now()
);

-- 5. Webhook idempotency log
create table if not exists payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null,
  payment_reference text,
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

-- 6. Server-validated discount / promo codes
create table if not exists discount_codes (
  code text primary key,
  description text default '',
  discount_type text not null check (discount_type in ('percentage', 'fixed')),
  discount_value numeric not null check (discount_value > 0),
  min_subtotal numeric not null default 0,
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- Indexes for fast lookup & admin filtering
create index if not exists idx_orders_payment_reference on orders(payment_reference);
create index if not exists idx_orders_order_number on orders(order_number);
create index if not exists idx_orders_customer_email on orders(lower(customer_email));
create index if not exists idx_orders_payment_status on orders(payment_status);
create index if not exists idx_orders_order_status on orders(order_status);
create index if not exists idx_orders_created_at on orders(created_at desc);
create index if not exists idx_order_items_order_id on order_items(order_id);
create index if not exists idx_payment_webhook_events_ref on payment_webhook_events(payment_reference);

-- Auto-update updated_at
create or replace function touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists orders_touch_updated_at on orders;
create trigger orders_touch_updated_at
  before update on orders
  for each row execute function touch_updated_at();

-- 7. Atomic payment confirmation & stock deduction RPC (service_role only)
create or replace function confirm_order_payment(
  p_order_id uuid,
  p_paystack_tx_id text,
  p_payment_channel text,
  p_payment_authorization jsonb,
  p_paid_at timestamptz,
  p_verified_payload jsonb
) returns orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order orders%rowtype;
  v_item record;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  if not v_order.stock_deducted then
    for v_item in
      select product_id, sum(quantity) as total_qty
      from order_items
      where order_id = p_order_id and product_id is not null
      group by product_id
    loop
      update products
      set stock = greatest(0, stock - v_item.total_qty)
      where id = v_item.product_id;
    end loop;
  end if;

  update orders
  set
    payment_status = case when payment_status = 'refunded' then 'refunded' else 'paid' end,
    order_status = case when order_status = 'pending_payment' then 'processing' else order_status end,
    paystack_transaction_id = coalesce(nullif(p_paystack_tx_id, ''), paystack_transaction_id),
    payment_channel = coalesce(nullif(p_payment_channel, ''), payment_channel),
    payment_authorization = coalesce(p_payment_authorization, payment_authorization),
    paid_at = coalesce(paid_at, p_paid_at, now()),
    verified_payload = coalesce(p_verified_payload, verified_payload),
    stock_deducted = true,
    updated_at = now()
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

revoke all on function confirm_order_payment(uuid, text, text, jsonb, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function confirm_order_payment(uuid, text, text, jsonb, timestamptz, jsonb) to service_role;

-- 8. Strict Row Level Security on orders, items, webhooks, discounts
alter table orders enable row level security;
alter table order_items enable row level security;
alter table payment_webhook_events enable row level security;
alter table discount_codes enable row level security;

-- Explicitly revoke direct anonymous writes/reads on sensitive order tables
revoke all on table orders from anon;
revoke all on table order_items from anon;
revoke all on table payment_webhook_events from anon;
revoke all on table discount_codes from anon;

-- Admin-only authenticated RLS policies
drop policy if exists "admin read orders" on orders;
create policy "admin read orders" on orders for select using (is_admin());

drop policy if exists "admin update orders" on orders;
create policy "admin update orders" on orders for update using (is_admin()) with check (is_admin());

drop policy if exists "admin read order_items" on order_items;
create policy "admin read order_items" on order_items for select using (is_admin());

drop policy if exists "admin read webhook events" on payment_webhook_events;
create policy "admin read webhook events" on payment_webhook_events for select using (is_admin());

drop policy if exists "admin manage discounts" on discount_codes;
create policy "admin manage discounts" on discount_codes for all using (is_admin()) with check (is_admin());

-- Ensure service_role always has full privileges for Edge Functions
grant all on table orders, order_items, payment_webhook_events, discount_codes to service_role;
grant usage, select on sequence order_number_seq to service_role;

-- Update is_admin() so verified Supabase Auth admin emails OR admin_users rows satisfy RLS
create or replace function is_admin() returns boolean
language sql security definer set search_path = public stable as $$
  select (
    exists (select 1 from admin_users where user_id = auth.uid())
    or lower(coalesce(auth.jwt() ->> 'email', '')) in (
      'danielilesanmi@gmail.com',
      'danieililesanmi@gmail.com',
      'danielilesanmi04@gmail.com',
      'danieililesanmi04@gmail.com',
      'admin@motion.com'
    )
  );
$$;

-- Also sync existing matching Supabase Auth users into admin_users
insert into admin_users (user_id)
select id from auth.users
where lower(email) in (
  'danielilesanmi@gmail.com',
  'danieililesanmi@gmail.com',
  'danielilesanmi04@gmail.com',
  'danieililesanmi04@gmail.com',
  'admin@motion.com'
)
on conflict do nothing;
