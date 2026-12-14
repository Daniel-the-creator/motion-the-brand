-- ============================================================
-- MOTION Store — Automated Owner WhatsApp Order Notifications
-- Tracks idempotent notification delivery per paid order so neither
-- Paystack webhook nor customer callback triggers duplicate alerts.
-- ============================================================

alter table if exists orders
  add column if not exists owner_notified_at timestamptz,
  add column if not exists owner_notification_channel text,
  add column if not exists owner_notification_error text;
