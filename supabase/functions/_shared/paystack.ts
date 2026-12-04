const PAYSTACK_API_BASE = 'https://api.paystack.co';

export function getPaystackSecretKey(): string {
  const key = Deno.env.get('PAYSTACK_SECRET_KEY') || '';
  if (!key) {
    throw new Error('Paystack secret key is not configured on the server.');
  }
  return key.trim();
}

export function generatePaymentReference(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `MTN-${Date.now()}-${hex}`;
}

export function generateReceiptToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function toKobo(nairaAmount: number): number {
  return Math.round(Number(nairaAmount) * 100);
}

/**
 * Validates Paystack verified amount while safely supporting both:
 * - Standard mode (merchant pays fee): tx.amount === expectedKobo
 * - Pass-fees-to-customer mode: tx.requested_amount === expectedKobo && tx.amount >= expectedKobo
 * Rejects any underpayment / partial debit (< expectedKobo).
 */
export function doesPaystackAmountMatch(
  tx: { amount?: unknown; requested_amount?: unknown },
  expectedKobo: number,
): boolean {
  const paidKobo = Number(tx?.amount);
  if (!Number.isFinite(paidKobo) || paidKobo < expectedKobo) return false;
  if (tx?.requested_amount !== undefined && tx?.requested_amount !== null) {
    return Number(tx.requested_amount) === expectedKobo;
  }
  return paidKobo === expectedKobo;
}

/**
 * Resolves a safe callback origin so both local dev (`http://localhost:*` / `127.0.0.1:*`)
 * and production (`SITE_URL` / `https://*.vercel.app`) return to the browser that started checkout.
 */
export function resolveCallbackOrigin(req: Request, requestedOrigin?: string): string {
  const configured = (Deno.env.get('SITE_URL') || '').trim().replace(/\/+$/, '');
  const candidate = String(requestedOrigin || req.headers.get('origin') || '').trim().replace(/\/+$/, '');

  const isLocalOrigin = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(candidate);
  const isVercelOrigin = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(candidate);
  const matchesConfigured = Boolean(configured) && candidate.toLowerCase() === configured.toLowerCase();

  if (candidate && (isLocalOrigin || isVercelOrigin || matchesConfigured)) {
    return candidate;
  }
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  throw new Error('Could not determine callback origin URL.');
}

/**
 * Constant-time string comparison to avoid timing attacks on signature/token checks.
 */
export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Official Paystack HMAC-SHA512 webhook signature verification.
 */
export async function verifyPaystackSignature(
  rawBody: string,
  signatureHeader: string | null,
  secretKey: string,
): Promise<boolean> {
  if (!signatureHeader || !secretKey) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
  const expectedHex = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  return safeEqual(expectedHex.toLowerCase(), signatureHeader.trim().toLowerCase());
}

export async function initializePaystackTransaction(payload: {
  email: string;
  amount: number; // in kobo
  currency?: string;
  reference: string;
  callback_url: string;
  metadata?: Record<string, unknown>;
}) {
  const secretKey = getPaystackSecretKey();
  const response = await fetch(`${PAYSTACK_API_BASE}/transaction/initialize`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      currency: 'NGN',
      ...payload,
    }),
  });

  const json = await response.json();
  if (!response.ok || !json?.status || !json?.data?.authorization_url) {
    throw new Error(json?.message || 'Unable to initialize payment with Paystack.');
  }
  return json.data as {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

export async function verifyPaystackTransaction(reference: string) {
  const secretKey = getPaystackSecretKey();
  const response = await fetch(
    `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
    },
  );
  const json = await response.json();
  if (!response.ok || !json?.status || !json?.data) {
    throw new Error(json?.message || 'Unable to verify transaction with Paystack.');
  }
  return json.data;
}

export function sanitizeAuthorization(auth: Record<string, unknown> | null | undefined) {
  if (!auth || typeof auth !== 'object') return {};
  return {
    brand: auth.brand || null,
    last4: auth.last4 || null,
    bank: auth.bank || null,
    channel: auth.channel || null,
    card_type: auth.card_type || null,
  };
}

export function sanitizeOrderForReceipt(order: Record<string, unknown>, items: Record<string, unknown>[]) {
  return {
    id: order.id,
    order_number: order.order_number,
    customer_name: order.customer_name,
    customer_email: order.customer_email,
    customer_phone: order.customer_phone,
    delivery_address: order.delivery_address,
    delivery_city: order.delivery_city,
    delivery_state: order.delivery_state,
    delivery_country: order.delivery_country || 'Nigeria',
    delivery_lga: order.delivery_lga || '',
    delivery_neighbourhood: order.delivery_neighbourhood || '',
    nearest_bus_stop: order.nearest_bus_stop || '',
    delivery_zone_name: order.delivery_zone_name || '',
    delivery_instructions: order.delivery_instructions,
    subtotal: Number(order.subtotal),
    delivery_fee: Number(order.delivery_fee),
    discount: Number(order.discount),
    discount_code: order.discount_code,
    total_amount: Number(order.total_amount),
    currency: order.currency,
    payment_reference: order.payment_reference,
    paystack_transaction_id: order.paystack_transaction_id,
    payment_channel: order.payment_channel,
    payment_authorization: order.payment_authorization || {},
    payment_status: order.payment_status,
    order_status: order.order_status,
    paid_at: order.paid_at,
    created_at: order.created_at,
    items: (items || []).map((it) => ({
      id: it.id,
      product_id: it.product_id,
      product_name: it.product_name,
      product_slug: it.product_slug,
      product_image: it.product_image,
      selected_size: it.selected_size,
      selected_colour: it.selected_colour,
      quantity: Number(it.quantity),
      unit_price: Number(it.unit_price),
      total_price: Number(it.total_price),
    })),
  };
}

/**
 * Sends an order confirmation email via Resend ONLY if RESEND_API_KEY and ORDER_FROM_EMAIL
 * are explicitly configured. Returns true only when provider confirms delivery acceptance.
 */
export async function sendOrderConfirmationEmail(
  order: Record<string, unknown>,
  items: Record<string, unknown>[],
  receiptUrl: string,
): Promise<{ sent: boolean; reason?: string }> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('ORDER_FROM_EMAIL');
  if (!apiKey || !fromEmail) {
    return { sent: false, reason: 'Email provider not configured' };
  }

  try {
    const itemLines = items
      .map(
        (it) =>
          `<li><strong>${String(it.product_name)}</strong>${
            it.selected_size ? ` · Size ${String(it.selected_size)}` : ''
          }${it.selected_colour ? ` · ${String(it.selected_colour)}` : ''} × ${Number(it.quantity)} — ₦${Number(
            it.total_price,
          ).toLocaleString('en-NG')}</li>`,
      )
      .join('');

    const html = `
      <div style="font-family:Inter,Arial,sans-serif;background:#080808;color:#ffffff;padding:32px;">
        <h1 style="letter-spacing:0.12em;text-transform:uppercase;">MOTION — ORDER CONFIRMED</h1>
        <p>Thank you, ${String(order.customer_name)}. Your payment has been verified.</p>
        <p><strong>Order Number:</strong> ${String(order.order_number)}<br/>
        <strong>Payment Reference:</strong> ${String(order.payment_reference)}<br/>
        <strong>Total Paid:</strong> ₦${Number(order.total_amount).toLocaleString('en-NG')}</p>
        <ul>${itemLines}</ul>
        <p><a href="${receiptUrl}" style="display:inline-block;background:#ffffff;color:#080808;padding:12px 20px;text-decoration:none;text-transform:uppercase;letter-spacing:0.15em;font-weight:700;">View Digital Receipt</a></p>
      </div>
    `;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [order.customer_email],
        subject: `MOTION Order Confirmed — ${String(order.order_number)}`,
        html,
      }),
    });
    if (!res.ok) {
      return { sent: false, reason: `Provider HTTP ${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: (err as Error).message };
  }
}
