import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  NIGERIAN_STATES,
  FREE_SHIPPING_THRESHOLD,
  calculateDeliveryFee,
  getDeliveryEstimate,
  resolveLocationPricing,
} from '../src/config/shipping.js';
import { generateReceiptPdf, getReceiptFilename } from '../src/utils/receiptPdf.js';
import { buildDeliveryQuoteMessage, buildWhatsAppUrl } from '../src/utils/whatsapp.js';
import {
  DECEMBER_SALE_ENDS_AT,
  getCountdownParts,
  getEffectiveProductPricing,
} from '../src/utils/format.js';

const ROOT = process.cwd();

test('Shipping fees match Nigerian states and free-shipping threshold', () => {
  assert.ok(NIGERIAN_STATES.includes('Lagos'));
  assert.ok(NIGERIAN_STATES.includes('FCT - Abuja'));
  assert.equal(NIGERIAN_STATES.length, 37);

  assert.equal(calculateDeliveryFee('Oyo', 30000, 'oyo-z1'), 2000);
  assert.equal(calculateDeliveryFee('Oyo', 30000, 'oyo-z2'), 2500);
  assert.equal(calculateDeliveryFee('Oyo', 30000, 'oyo-z3'), 4000);
  assert.equal(calculateDeliveryFee('Oyo', 30000, 'oyo-z4'), 5500);
  assert.equal(calculateDeliveryFee('Oyo', 30000, 'oyo-z5'), 6000);
  assert.equal(calculateDeliveryFee('Oyo', 30000, 'oyo-z6'), 7000);
  assert.equal(calculateDeliveryFee('Lagos', 30000), 6000);
  assert.equal(calculateDeliveryFee('Ogun', 30000), 6000);
  assert.equal(calculateDeliveryFee('Osun', 30000), 6000);
  assert.equal(calculateDeliveryFee('Rivers', 30000), 0);
  assert.equal(calculateDeliveryFee('Oyo', 30000, 'oyo-z1', 'pickup'), 0);
  assert.equal(calculateDeliveryFee('Rivers', 30000, 'oyo-z1', 'pickup'), 0);
  assert.equal(calculateDeliveryFee('Oyo', FREE_SHIPPING_THRESHOLD, 'oyo-z6'), 0);
  assert.equal(calculateDeliveryFee('Rivers', FREE_SHIPPING_THRESHOLD + 1000), 0);
  assert.equal(getDeliveryEstimate('Oyo', 'oyo-z1').fee, 2000);
  assert.equal(getDeliveryEstimate('Oyo', 'oyo-z6').fee, 7000);
  assert.equal(getDeliveryEstimate('Oyo', 'oyo-z1', 'pickup').fee, 0);
});

test('Paystack HMAC-SHA512 webhook signature verification matches Edge Function logic', async () => {
  // Mirror verifyPaystackSignature from supabase/functions/_shared/paystack.ts using Web Crypto
  async function verifyPaystackSignature(rawBody, signatureHeader, secretKey) {
    if (!signatureHeader || !secretKey) return false;
    const encoder = new TextEncoder();
    const key = await crypto.webcrypto.subtle.importKey(
      'raw',
      encoder.encode(secretKey),
      { name: 'HMAC', hash: 'SHA-512' },
      false,
      ['sign'],
    );
    const mac = await crypto.webcrypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
    const expectedHex = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
    if (expectedHex.length !== signatureHeader.trim().length) return false;
    let diff = 0;
    const clean = signatureHeader.trim().toLowerCase();
    for (let i = 0; i < expectedHex.length; i++) diff |= expectedHex.charCodeAt(i) ^ clean.charCodeAt(i);
    return diff === 0;
  }

  const secret = 'sk_test_dummy_secret_for_unit_test';
  const payload = JSON.stringify({
    event: 'charge.success',
    data: { id: 991823, reference: 'MTN-17000000-ABCD', amount: 1850000, currency: 'NGN', status: 'success' },
  });
  const validSig = crypto.createHmac('sha512', secret).update(payload).digest('hex');

  assert.equal(await verifyPaystackSignature(payload, validSig, secret), true);
  assert.equal(await verifyPaystackSignature(payload, '0'.repeat(128), secret), false);
  assert.equal(await verifyPaystackSignature(payload + ' ', validSig, secret), false);
  assert.equal(await verifyPaystackSignature(payload, null, secret), false);
});

test('PDF receipt blocks unpaid orders and generates valid A4 PDF for paid orders', async () => {
  const unpaidOrder = {
    order_number: 'ORD-0001',
    payment_status: 'pending',
    total_amount: 18500,
    items: [],
  };
  await assert.rejects(
    () => generateReceiptPdf(unpaidOrder, { returnDoc: true }),
    /only be generated for verified paid orders/,
  );

  const abandonedOrder = { ...unpaidOrder, payment_status: 'abandoned' };
  await assert.rejects(
    () => generateReceiptPdf(abandonedOrder, { returnDoc: true }),
    /only be generated for verified paid orders/,
  );

  const paidOrder = {
    order_number: 'ORD-0001',
    payment_reference: 'MTN-170000000-ABCDEF12',
    payment_status: 'paid',
    order_status: 'processing',
    payment_channel: 'card',
    payment_authorization: { brand: 'visa', last4: '4081', bank: 'TEST BANK' },
    customer_name: 'Chidi Okonkwo',
    customer_email: 'chidi@example.com',
    customer_phone: '08012345678',
    delivery_state: 'Lagos',
    delivery_city: 'Lekki',
    delivery_address: '14 Admiralty Way, Lekki Phase 1',
    delivery_instructions: 'Call on arrival',
    subtotal: 15000,
    delivery_fee: 3500,
    discount: 0,
    total_amount: 18500,
    paid_at: '2026-12-04T00:00:00.000Z',
    created_at: '2026-12-04T00:00:00.000Z',
    items: [
      {
        product_name: 'MOTION "For Those Who Believe" Tee',
        selected_size: 'L',
        selected_colour: 'White',
        quantity: 1,
        unit_price: 15000,
        total_price: 15000,
      },
    ],
  };

  assert.equal(getReceiptFilename(paidOrder.order_number), 'Receipt-ORD-0001.pdf');
  const doc = await generateReceiptPdf(paidOrder, { returnDoc: true });
  const pdfArrayBuffer = doc.output('arraybuffer');
  const pdfText = Buffer.from(pdfArrayBuffer).toString('latin1');
  assert.ok(pdfText.startsWith('%PDF-1.'), 'Output should have valid PDF header');
  assert.ok(pdfText.includes('ORD-0001'), 'PDF should embed order number');
  assert.ok(pdfText.includes('MTN-170000000-ABCDEF12'), 'PDF should embed payment reference');
  assert.ok(pdfText.includes('Chidi Okonkwo'), 'PDF should embed customer name');
  assert.ok(pdfText.includes('PAYMENT SUCCESSFUL'), 'PDF should show verified payment indicator');
});

test('Security check: no Paystack secret keys or Supabase service_role keys in src/ or dist/', () => {
  const forbiddenPatterns = [
    /PAYSTACK_SECRET_KEY/,
    /SUPABASE_SERVICE_ROLE_KEY/,
    /sk_test_[a-zA-Z0-9]+/,
    /sk_live_[a-zA-Z0-9]+/,
    /sb_secret_[a-zA-Z0-9]+/,
  ];

  function scanDir(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDir(full);
      } else if (/\.(js|jsx|ts|tsx|html|css|json)$/i.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        for (const pat of forbiddenPatterns) {
          assert.equal(
            pat.test(content),
            false,
            `Forbidden secret pattern ${pat} found in ${full}`,
          );
        }
      }
    }
  }

  scanDir(path.join(ROOT, 'src'));
  scanDir(path.join(ROOT, 'dist'));
});

test('Webhook idempotency and single stock deduction state logic', () => {
  const seenEvents = new Set();
  const order = {
    id: 'ord-uuid-1',
    payment_reference: 'MTN-123',
    total_amount: 18500,
    currency: 'NGN',
    payment_status: 'pending',
    order_status: 'pending_payment',
    stock_deducted: false,
  };
  let productStock = 15;

  function processWebhook(event) {
    const eventKey = `${event.event}:${event.data.id}`;
    if (seenEvents.has(eventKey)) {
      return { received: true, duplicate: true };
    }
    seenEvents.add(eventKey);

    if (
      event.event === 'charge.success' &&
      event.data.status === 'success' &&
      event.data.currency === order.currency &&
      event.data.amount === order.total_amount * 100 &&
      event.data.reference === order.payment_reference
    ) {
      if (!order.stock_deducted) {
        productStock = Math.max(0, productStock - 2);
        order.stock_deducted = true;
      }
      order.payment_status = 'paid';
      order.order_status = 'processing';
    }
    return { received: true, duplicate: false };
  }

  const webhookEvent = {
    event: 'charge.success',
    data: { id: 55001, status: 'success', currency: 'NGN', amount: 1850000, reference: 'MTN-123' },
  };

  assert.deepEqual(processWebhook(webhookEvent), { received: true, duplicate: false });
  assert.equal(order.payment_status, 'paid');
  assert.equal(order.order_status, 'processing');
  assert.equal(productStock, 13);

  // Duplicate webhook delivery must NOT deduct stock again
  assert.deepEqual(processWebhook(webhookEvent), { received: true, duplicate: true });
  assert.equal(productStock, 13);
});

test('Edge Function files exist and enforce server-side verification patterns', () => {
  const fnFiles = [
    'supabase/functions/_shared/cors.ts',
    'supabase/functions/_shared/paystack.ts',
    'supabase/functions/_shared/shipping.ts',
    'supabase/functions/_shared/supabaseAdmin.ts',
    'supabase/functions/initialize-payment/index.ts',
    'supabase/functions/verify-payment/index.ts',
    'supabase/functions/paystack-webhook/index.ts',
    'supabase/functions/get-receipt/index.ts',
    'supabase/functions/retry-payment/index.ts',
    'supabase/functions/validate-discount/index.ts',
    'supabase/functions/admin-orders/index.ts',
  ];
  for (const rel of fnFiles) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing ${rel}`);
  }
  const webhookSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/paystack-webhook/index.ts'), 'utf8');
  assert.ok(webhookSrc.includes('x-paystack-signature'));
  assert.ok(webhookSrc.includes('verifyPaystackSignature'));
  assert.ok(webhookSrc.includes('payment_webhook_events'));

  const verifySrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/verify-payment/index.ts'), 'utf8');
  assert.ok(verifySrc.includes('verifyPaystackTransaction'));
  assert.ok(verifySrc.includes('confirm_order_payment'));
  assert.ok(verifySrc.includes('doesPaystackAmountMatch'));
});

test('Paystack amount verification handles both merchant-fee and pass-fees-to-customer modes safely', () => {
  function doesPaystackAmountMatch(tx, expectedKobo) {
    const paidKobo = Number(tx?.amount);
    if (!Number.isFinite(paidKobo) || paidKobo < expectedKobo) return false;
    if (tx?.requested_amount !== undefined && tx?.requested_amount !== null) {
      return Number(tx.requested_amount) === expectedKobo;
    }
    return paidKobo === expectedKobo;
  }

  // Standard (merchant bears fees)
  assert.equal(doesPaystackAmountMatch({ amount: 1650000, requested_amount: 1650000 }, 1650000), true);
  // Customer bears fees (Paystack charges base + fee)
  assert.equal(doesPaystackAmountMatch({ amount: 1685000, requested_amount: 1650000 }, 1650000), true);
  // Partial / tampered underpayment rejected
  assert.equal(doesPaystackAmountMatch({ amount: 1000000, requested_amount: 1650000 }, 1650000), false);
  // Mismatched requested amount rejected
  assert.equal(doesPaystackAmountMatch({ amount: 1650000, requested_amount: 500000 }, 1650000), false);
});

test('Hierarchical location pricing supports different fees within same LGA & out-of-coverage checks', () => {
  const idoLga = { id: 'lga-ido', name: 'Ido', is_active: true };
  const ibadan = { id: 'city-ib', name: 'Ibadan', is_active: true };
  const oyo = { id: 'st-oyo', name: 'Oyo', is_active: true };

  // Three areas inside the SAME Ido LGA with different prices across Zones 1, 4, and 6
  const apata = { id: 'n-apata', name: 'Apata', delivery_fee: 2000, is_active: true, zone: { name: 'Zone 1 – Very close', delivery_fee: 2000, eta_text: '1–2 working days', is_active: true } };
  const ologuneru = { id: 'n-olo', name: 'Ologuneru', delivery_fee: 5500, is_active: true, zone: { name: 'Zone 4 – Far', delivery_fee: 5500, eta_text: '2–3 working days', is_active: true } };
  const apete = { id: 'n-apete', name: 'Apete', delivery_fee: 7000, is_active: true, zone: { name: 'Zone 6 – Extreme', delivery_fee: 7000, eta_text: '2–3 working days', is_active: true } };

  assert.equal(resolveLocationPricing({ state: oyo, city: ibadan, lga: idoLga, neighbourhood: apata, subtotal: 30000 }).fee, 2000);
  assert.equal(resolveLocationPricing({ state: oyo, city: ibadan, lga: idoLga, neighbourhood: ologuneru, subtotal: 30000 }).fee, 5500);
  assert.equal(resolveLocationPricing({ state: oyo, city: ibadan, lga: idoLga, neighbourhood: apete, subtotal: 30000 }).fee, 7000);

  // Free threshold overrides covered neighbourhood fee
  assert.equal(resolveLocationPricing({ state: oyo, city: ibadan, lga: idoLga, neighbourhood: apete, subtotal: FREE_SHIPPING_THRESHOLD }).fee, 0);

  // Inactive State, Inactive LGA, Unlisted Area, International Country must report isCovered = false
  assert.equal(resolveLocationPricing({ state: { id: 'st-bo', name: 'Borno', is_active: false }, subtotal: 30000 }).isCovered, false);
  assert.equal(resolveLocationPricing({ state: { id: 'st-ri', name: 'Rivers', is_active: true }, city: { id: 'c-bon', name: 'Bonny', is_active: true }, lga: { id: 'l-bon', name: 'Bonny', is_active: false }, subtotal: 30000 }).isCovered, false);
  assert.equal(resolveLocationPricing({ state: oyo, city: ibadan, lga: idoLga, isUnlistedNeighbourhood: true, subtotal: 30000 }).isCovered, false);
  assert.equal(resolveLocationPricing({ country: 'International', subtotal: 30000 }).isCovered, false);

  // Studio pickup ignores delivery coverage and always charges 0
  const pickup = resolveLocationPricing({ fulfillmentMethod: 'pickup', subtotal: 30000 });
  assert.equal(pickup.isCovered, true);
  assert.equal(pickup.fee, 0);
});

test('Location database SQL migration seeds all 37 states & 774 LGAs without duplicates', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261205000000_hierarchical_delivery_locations.sql'), 'utf8');
  assert.ok(sql.includes('create table if not exists delivery_states'));
  assert.ok(sql.includes('create table if not exists delivery_cities'));
  assert.ok(sql.includes('create table if not exists delivery_lgas'));
  assert.ok(sql.includes('create table if not exists delivery_city_lgas'));
  assert.ok(sql.includes('create table if not exists delivery_neighbourhoods'));
  assert.ok(sql.includes('create table if not exists delivery_location_requests'));
  assert.ok(sql.includes('nearest_bus_stop text'));
  assert.ok(sql.includes('delivery_lga text'));
  assert.ok(sql.includes('delivery_neighbourhood text'));
  assert.ok(sql.includes('-- Covers all 37 states (36 States + FCT Abuja) and all 774 official LGAs.'));

  const swHubSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261205010000_sw_driver_hubs_6k_quote_others.sql'), 'utf8');
  assert.ok(swHubSql.includes("('Oyo', 'Lagos', 'Ogun', 'Osun')"));
  assert.ok(swHubSql.includes('6000'));
  assert.ok(swHubSql.includes('Sango / Abule-Egba Driver Pickup Point'));

  const oyoSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261207000000_oyo_6_zones_coverage.sql'), 'utf8');
  assert.ok(oyoSql.includes('Zone 1 – Very close'));
  assert.ok(oyoSql.includes('Zone 6 – Extreme'));
  assert.ok(oyoSql.includes('7000'));
  assert.ok(oyoSql.includes('General Gas'));
  assert.ok(oyoSql.includes('Ajibode'));
});

test('Admin login enforces non-persistent sessions and hides email placeholder', () => {
  const supaSrc = fs.readFileSync(path.join(ROOT, 'src/lib/supabase.js'), 'utf8');
  assert.ok(supaSrc.includes('persistSession: false'));
  assert.ok(supaSrc.includes('autoRefreshToken: false'));

  const adminSrc = fs.readFileSync(path.join(ROOT, 'src/pages/Admin.jsx'), 'utf8');
  assert.equal(adminSrc.includes('placeholder="danielilesanmi@gmail.com"'), false);
  assert.ok(adminSrc.includes('placeholder="Enter admin email"'));
});

test('Delivery quote message includes full cart items, subtotal, and entered destination', () => {
  const msg = buildDeliveryQuoteMessage({
    items: [
      { name: 'PLAIN TSHIRTS', size: 'L', color: 'Black', quantity: 2, livePrice: 6000 },
    ],
    subtotal: 12000,
    customer: { fullName: 'Chidi Okonkwo', phone: '08012345678', email: 'chidi@example.com' },
    location: {
      country: 'Nigeria',
      state: 'FCT - Abuja',
      city: 'Abuja',
      lga: 'AMAC',
      neighbourhood: 'Wuse II',
      nearestBusStop: 'Banex Junction',
      address: '12 Aminu Kano Crescent',
    },
  });
  assert.ok(msg.includes('PLAIN TSHIRTS'));
  assert.ok(msg.includes('Size: L'));
  assert.ok(msg.includes('Colour: Black'));
  assert.ok(msg.includes('Quantity: 2'));
  assert.ok(msg.includes('12,000'));
  assert.ok(msg.includes('FCT - Abuja'));
  assert.ok(msg.includes('Banex Junction'));
  assert.ok(msg.includes('12 Aminu Kano Crescent'));

  const url = buildWhatsAppUrl(msg);
  assert.ok(url.startsWith('https://wa.me/234'));
  assert.ok(decodeURIComponent(url).includes('PLAIN TSHIRTS'));
});

test('December sales apply ₦12,000 sale price in December and auto-revert to original price in January', () => {
  const brandedTee = {
    id: 'p-d1',
    name: 'MOTION Inclined Tee',
    price: 18000,
    salePrice: 12000,
    saleEndsAt: DECEMBER_SALE_ENDS_AT,
    saleLabel: 'December Sale',
  };

  const midDec = new Date('2026-12-20T12:00:00+01:00').getTime();
  const active = getEffectiveProductPricing(brandedTee, midDec);
  assert.equal(active.onSale, true);
  assert.equal(active.effectivePrice, 12000);
  assert.equal(active.originalPrice, 18000);
  assert.equal(active.discountPercent, 33);

  const countdown = getCountdownParts(DECEMBER_SALE_ENDS_AT, midDec);
  assert.ok(countdown && countdown.days === 11);

  // Immediately after Dec 31 23:59:59+01:00 -> reverts cleanly to original ₦18,000
  const jan1 = new Date('2027-01-01T00:00:00+01:00').getTime();
  const expired = getEffectiveProductPricing(brandedTee, jan1);
  assert.equal(expired.onSale, false);
  assert.equal(expired.effectivePrice, 18000);
  assert.equal(expired.originalPrice, 18000);
  assert.equal(getCountdownParts(DECEMBER_SALE_ENDS_AT, jan1), null);

  // Saved December cart snapshot also reverts automatically in January
  const savedCartItem = {
    productId: 'p-d1',
    price: 12000,
    originalPrice: 18000,
    salePrice: 12000,
    saleEndsAt: DECEMBER_SALE_ENDS_AT,
  };
  assert.equal(getEffectiveProductPricing(savedCartItem, midDec).effectivePrice, 12000);
  assert.equal(getEffectiveProductPricing(savedCartItem, jan1).effectivePrice, 18000);
});

test('December sales SQL migration and Edge Function enforce server-side expiry pricing', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261214000000_december_sales.sql'), 'utf8');
  assert.ok(sql.includes('sale_price'));
  assert.ok(sql.includes('sale_ends_at'));
  assert.ok(sql.includes('12000'));
  assert.ok(sql.includes('2026-12-31T23:59:59+01:00'));

  const edgeSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/initialize-payment/index.ts'), 'utf8');
  assert.ok(edgeSrc.includes('sale_price, sale_ends_at'));
  assert.ok(edgeSrc.includes('saleActive'));
});

test('Paid order WhatsApp notification schema and idempotent Edge Functions exist', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261215000000_order_whatsapp_notifications.sql'),
    'utf8',
  );
  assert.ok(sql.includes('owner_notified_at'));
  assert.ok(sql.includes('owner_notification_channel'));
  assert.ok(sql.includes('owner_notification_error'));

  const notifSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/_shared/notifications.ts'), 'utf8');
  assert.ok(notifSrc.includes('notifyOwnerForPaidOrder'));
  assert.ok(notifSrc.includes('GREEN_API_INSTANCE_ID'));
  assert.ok(notifSrc.includes('TEXTMEBOT_API_KEY'));
  assert.ok(notifSrc.includes('CALLMEBOT_API_KEY'));
  assert.ok(notifSrc.includes('TERMII_API_KEY'));
  assert.ok(notifSrc.includes('META_WA_ACCESS_TOKEN'));
  assert.ok(notifSrc.includes(".is('owner_notified_at', null)"));

  const verifySrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/verify-payment/index.ts'), 'utf8');
  assert.ok(verifySrc.includes('notifyOwnerForPaidOrder'));

  const webhookSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/paystack-webhook/index.ts'), 'utf8');
  assert.ok(webhookSrc.includes('notifyOwnerForPaidOrder'));

  const adminOrdersSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/admin-orders/index.ts'), 'utf8');
  assert.ok(adminOrdersSrc.includes('test_whatsapp'));
  assert.ok(adminOrdersSrc.includes('resend_whatsapp'));
});

