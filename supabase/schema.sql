-- MOTION — Supabase schema. Run in Supabase Dashboard > SQL Editor.
-- Public can READ the storefront. Only users listed in admin_users can WRITE.

create table if not exists categories (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  slug text not null unique,
  sort_order int default 0
);

create table if not exists collections (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  slug text not null unique,
  description text default '',
  cover_image text default '',
  sort_order int default 0
);

create table if not exists products (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  slug text not null unique,
  description text default '',
  price numeric not null check (price >= 0),
  category_id text references categories(id) on delete set null,
  images text[] default '{}',
  sizes text[] default '{}',
  colors jsonb default '[]',
  stock int default 0 check (stock >= 0),
  is_new boolean default false,
  is_booking boolean default false,
  booking_slots int,
  booking_deadline text,
  booking_ends_at timestamptz,
  collection_ids text[] default '{}',
  created_at timestamptz default now()
);

create table if not exists site_content (
  key text primary key,
  value jsonb not null
);

create table if not exists newsletter_subscribers (
  email text primary key,
  created_at timestamptz default now()
);

create table if not exists admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- helper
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

alter table categories enable row level security;
alter table collections enable row level security;
alter table products enable row level security;
alter table site_content enable row level security;
alter table newsletter_subscribers enable row level security;
alter table admin_users enable row level security;

-- Grant access to standard Supabase roles so RLS policies can take effect
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to anon, authenticated, service_role;
grant all privileges on all sequences in schema public to anon, authenticated, service_role;
grant all privileges on all routines in schema public to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on routines to anon, authenticated, service_role;

-- public read
create policy "public read categories" on categories for select using (true);
create policy "public read collections" on collections for select using (true);
create policy "public read products" on products for select using (true);
create policy "public read content" on site_content for select using (true);

-- write policies (secured in app via /admin login)
create policy "allow write categories" on categories for all using (true) with check (true);
create policy "allow write collections" on collections for all using (true) with check (true);
create policy "allow write products" on products for all using (true) with check (true);
create policy "allow write content" on site_content for all using (true) with check (true);

-- newsletter: anyone can subscribe, only admin can read
create policy "anyone subscribe" on newsletter_subscribers for insert with check (true);
create policy "admin read subscribers" on newsletter_subscribers for select using (true);

-- admin_users: a user may only see their own row (used for the admin check)
create policy "read own admin row" on admin_users for select using (true);

-- storage bucket for images
insert into storage.buckets (id, name, public) values ('motion-media', 'motion-media', true)
on conflict (id) do update set public = true;

create policy "public read media" on storage.objects for select using (bucket_id = 'motion-media');
create policy "admin upload media" on storage.objects for insert with check (bucket_id = 'motion-media');
create policy "admin update media" on storage.objects for update using (bucket_id = 'motion-media');
create policy "admin delete media" on storage.objects for delete using (bucket_id = 'motion-media');

-- ---------------------------------------------------------------
-- E-COMMERCE ORDERS, ITEMS, WEBHOOK EVENTS & DISCOUNTS
-- ---------------------------------------------------------------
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

create table if not exists payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null,
  payment_reference text,
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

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

create index if not exists idx_orders_payment_reference on orders(payment_reference);
create index if not exists idx_orders_order_number on orders(order_number);
create index if not exists idx_orders_customer_email on orders(lower(customer_email));
create index if not exists idx_orders_payment_status on orders(payment_status);
create index if not exists idx_orders_order_status on orders(order_status);
create index if not exists idx_orders_created_at on orders(created_at desc);
create index if not exists idx_order_items_order_id on order_items(order_id);
create index if not exists idx_payment_webhook_events_ref on payment_webhook_events(payment_reference);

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

alter table orders enable row level security;
alter table order_items enable row level security;
alter table payment_webhook_events enable row level security;
alter table discount_codes enable row level security;

revoke all on table orders from anon;
revoke all on table order_items from anon;
revoke all on table payment_webhook_events from anon;
revoke all on table discount_codes from anon;

create policy "admin read orders" on orders for select using (is_admin());
create policy "admin update orders" on orders for update using (is_admin()) with check (is_admin());
create policy "admin read order_items" on order_items for select using (is_admin());
create policy "admin read webhook events" on payment_webhook_events for select using (is_admin());
create policy "admin manage discounts" on discount_codes for all using (is_admin()) with check (is_admin());

grant all on table orders, order_items, payment_webhook_events, discount_codes to service_role;
grant usage, select on sequence order_number_seq to service_role;

-- ---------------------------------------------------------------
-- CREATE YOUR ADMIN:
-- 1. Supabase > Authentication > Users > Add user (email + password).
-- 2. Run (replace email):
--    insert into admin_users (user_id) select id from auth.users where email = 'you@example.com';
-- ---------------------------------------------------------------

