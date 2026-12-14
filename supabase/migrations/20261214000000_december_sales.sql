-- ============================================================
-- MOTION Store — December Sales (Time-Boxed Auto-Reverting Sale Pricing)
-- Discounts most branded T-shirts to ₦12,000 until 2026-12-31 23:59:59+01:00.
-- Once sale_ends_at passes, storefront and Paystack checkout automatically
-- revert to each product's original `price` without modifying the database.
-- ============================================================

alter table if exists products
  add column if not exists sale_price numeric check (sale_price is null or sale_price >= 0),
  add column if not exists sale_ends_at timestamptz,
  add column if not exists sale_label text;

-- Discount most branded Tees above ₦12,000 down to ₦12,000 for December.
-- Excludes Plain Tshirts, limited pre-order booking edition (p-decembizzy),
-- and collector archive piece (p-12).
update products
set
  sale_price = 12000,
  sale_ends_at = '2026-12-31T23:59:59+01:00',
  sale_label = 'December Sale'
where category_id = 'cat-tshirts'
  and price > 12000
  and id not in ('p-decembizzy', 'p-12')
  and name not ilike '%plain%';
