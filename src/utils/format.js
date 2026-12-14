import { SITE } from '../config/site.js';

/** 25000 -> "₦25,000" */
export function formatPrice(amount) {
  const n = Number(amount) || 0;
  return `${SITE.currency.symbol}${n.toLocaleString('en-NG')}`;
}

export function slugify(str = '') {
  return String(str)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function uid() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Resolves the image URL for a given color on a product.
 * - Uses `colorObj.image` when distinct images are assigned to colors.
 * - If all colors were saved pointing to the same first image (or have no image)
 *   and the product has multiple gallery images, maps colorIndex -> product.images[colorIndex].
 */
export function resolveColorImage(product, colorObj, colorIndex = 0) {
  const images = product?.images || [];
  const colors = product?.colors || [];
  if (!colorObj) return images[0] || '';

  const allSameImage =
    colors.length > 1 &&
    colors.every((c) => !c.image || c.image === images[0]);

  if (!allSameImage && colorObj.image) {
    return colorObj.image;
  }

  return images[colorIndex] || colorObj.image || images[0] || '';
}

/**
 * Computes booking / pre-order status & countdown for limited slot drops.
 */
export function getBookingState(product, nowMs = Date.now()) {
  if (!product?.isBooking) return null;
  const endsAtStr = product.bookingEndsAt || '2026-12-15T23:59:59';
  const endsAtMs = new Date(endsAtStr).getTime();
  const diff = Math.max(0, endsAtMs - nowMs);
  const expired = nowMs > endsAtMs;
  const daysLeft = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hoursLeft = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minsLeft = Math.floor((diff / (1000 * 60)) % 60);
  const totalSlots = product.bookingSlots || 15;
  const remainingSlots = Math.max(0, product.stock ?? totalSlots);

  return {
    isBooking: true,
    expired,
    deadlineLabel: product.bookingDeadline || 'December 15',
    endsAtStr,
    daysLeft,
    hoursLeft,
    minsLeft,
    totalSlots,
    remainingSlots,
  };
}

export const DECEMBER_SALE_PRICE = 12000;
export const DECEMBER_SALE_ENDS_AT = '2026-12-31T23:59:59+01:00';

/**
 * Splits remaining time until targetIso into days, hours, minutes, seconds.
 * Returns null if targetIso is invalid or already expired.
 */
export function getCountdownParts(targetIso, nowMs = Date.now()) {
  if (!targetIso) return null;
  const endsAtMs = new Date(targetIso).getTime();
  if (Number.isNaN(endsAtMs) || nowMs > endsAtMs) {
    return null;
  }
  const diff = Math.max(0, endsAtMs - nowMs);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return {
    expired: false,
    endsAtMs,
    days,
    hours,
    minutes,
    seconds,
  };
}

/**
 * Resolves the active price for a product taking time-boxed sale windows into account.
 * Once `saleEndsAt` passes, prices automatically revert to the original `product.price`.
 */
export function getEffectiveProductPricing(product, nowMs = Date.now()) {
  const originalPrice = Number(product?.originalPrice ?? product?.price) || 0;
  const rawSalePrice = product?.salePrice ?? product?.sale_price;
  const parsedSale =
    rawSalePrice !== null && rawSalePrice !== undefined && rawSalePrice !== ''
      ? Number(rawSalePrice)
      : null;
  const saleEndsAt = product?.saleEndsAt || product?.sale_ends_at || '';
  const endsAtMs = saleEndsAt ? new Date(saleEndsAt).getTime() : null;
  const withinWindow = !endsAtMs || (!Number.isNaN(endsAtMs) && nowMs <= endsAtMs);
  const onSale = Boolean(
    parsedSale !== null &&
      !Number.isNaN(parsedSale) &&
      parsedSale > 0 &&
      parsedSale < originalPrice &&
      withinWindow,
  );

  return {
    onSale,
    effectivePrice: onSale ? parsedSale : originalPrice,
    originalPrice,
    salePrice: onSale ? parsedSale : null,
    saleEndsAt,
    saleLabel: product?.saleLabel || product?.sale_label || 'December Sale',
    discountPercent:
      onSale && originalPrice > 0
        ? Math.round(((originalPrice - parsedSale) / originalPrice) * 100)
        : 0,
  };
}

