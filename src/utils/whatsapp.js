import { SITE } from '../config/site.js';
import { formatPrice } from './format.js';

function formatOrderItemLines(items = []) {
  return items.map((item, idx) => {
    const unitPrice = Number(item.livePrice ?? item.price ?? 0);
    const parts = [`${idx + 1}. ${item.name}`];
    if (item.isBooking) {
      parts.push(`   Type: LIMITED PRE-ORDER BOOKING (Closes ${item.bookingDeadline || 'Dec 15'})`);
    }
    if (item.size) parts.push(`   Size: ${item.size}`);
    if (item.color) parts.push(`   Colour: ${item.color}`);
    parts.push(`   Quantity: ${item.quantity}`);
    parts.push(`   Price: ${formatPrice(unitPrice)} each (Subtotal: ${formatPrice(unitPrice * item.quantity)})`);
    return parts.join('\n');
  });
}

/** Builds the plain-text order message from cart items. */
export function buildOrderMessage(items = []) {
  const total = items.reduce((s, i) => s + Number(i.livePrice ?? i.price ?? 0) * i.quantity, 0);
  const lines = formatOrderItemLines(items);

  return [
    'Hello MOTION,',
    '',
    'I would like to place an order.',
    '',
    'ORDER DETAILS:',
    '',
    lines.join('\n\n'),
    '',
    `TOTAL: ${formatPrice(total)}`,
    '',
    'Please confirm availability and provide payment details.',
    '',
    'Thank you.',
  ].join('\n');
}

/**
 * Builds a complete delivery-quote message containing cart items, destination hierarchy,
 * nearest bus stop, full house address, and customer contact details.
 */
export function buildDeliveryQuoteMessage({
  items = [],
  subtotal = null,
  discountAmount = 0,
  discountCode = '',
  customer = {},
  location = {},
  customDoorstep = false,
} = {}) {
  const computedSubtotal =
    subtotal !== null && subtotal !== undefined
      ? Number(subtotal)
      : items.reduce((s, i) => s + Number(i.livePrice ?? i.price ?? 0) * i.quantity, 0);
  const totalQty = items.reduce((s, i) => s + Number(i.quantity || 0), 0);

  const locationLines = [
    location.country ? `Country: ${location.country}` : null,
    location.state ? `State: ${location.state}` : null,
    location.city ? `City / Town: ${location.city}` : null,
    location.lga ? `LGA: ${location.lga}` : null,
    location.neighbourhood ? `Area / Neighbourhood: ${location.neighbourhood}` : null,
    location.nearestBusStop ? `Nearest Bus Stop: ${location.nearestBusStop}` : null,
    location.address ? `Full Address: ${location.address}` : null,
    location.instructions ? `Delivery Note: ${location.instructions}` : null,
  ].filter(Boolean);

  const customerLines = [
    customer.fullName ? `Name: ${customer.fullName}` : null,
    customer.phone ? `Phone: ${customer.phone}` : null,
    customer.email ? `Email: ${customer.email}` : null,
  ].filter(Boolean);

  const sections = [
    'Hello MOTION,',
    '',
    customDoorstep
      ? 'I would like a custom doorstep delivery quote for the order below:'
      : 'I would like a delivery quote for the order below:',
    '',
    `ORDER ITEMS (${totalQty} ${totalQty === 1 ? 'piece' : 'pieces'}):`,
    ...(items.length > 0 ? [formatOrderItemLines(items).join('\n\n')] : ['(No items added yet)']),
    '',
    `ITEMS SUBTOTAL: ${formatPrice(computedSubtotal)}`,
  ];

  if (Number(discountAmount) > 0) {
    sections.push(`DISCOUNT${discountCode ? ` (${discountCode})` : ''}: -${formatPrice(discountAmount)}`);
  }

  if (locationLines.length > 0) {
    sections.push('', 'DELIVERY DESTINATION:', ...locationLines);
  }

  if (customerLines.length > 0) {
    sections.push('', 'CUSTOMER DETAILS:', ...customerLines);
  }

  sections.push('', 'Please share the delivery fee quote and payment details. Thank you.');
  return sections.join('\n');
}

export function buildWhatsAppUrl(message, number = SITE.whatsappNumber) {
  let digits = String(number).replace(/\D/g, '');
  // Convert local Nigerian 11-digit number (e.g. 07045678882) to international 234 format
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = `234${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function whatsappLink(text = 'Hello MOTION,') {
  return buildWhatsAppUrl(text);
}

/** Builds the pre-filled WhatsApp message when a client joins the newsletter. */
export function buildNewsletterMessage(email) {
  return [
    'Hello MOTION,',
    '',
    'I would like to join the MOTION newsletter for upcoming drops and updates.',
    '',
    `Email: ${email}`,
    '',
    'Thank you.',
  ].join('\n');
}

/** Opens WhatsApp with the order. Returns false if the cart is empty. */
export function checkoutViaWhatsApp(items) {
  if (!items.length) return false;
  const url = buildWhatsAppUrl(buildOrderMessage(items));
  // location.href is more reliable than window.open on mobile (popup blockers)
  window.location.href = url;
  return true;
}

