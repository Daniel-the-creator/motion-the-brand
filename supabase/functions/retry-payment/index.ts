import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import {
  generatePaymentReference,
  initializePaystackTransaction,
  resolveCallbackOrigin,
  safeEqual,
  toKobo,
} from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json();
    const orderNumber = String(body?.orderNumber || '').trim().toUpperCase();
    const token = String(body?.token || '').trim();
    const email = String(body?.email || '').trim().toLowerCase();

    if (!orderNumber || (!token && !email)) {
      return jsonResponse({ error: 'Order number and verification token or email are required.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data: order } = await supabase
      .from('orders')
      .select('*')
      .eq('order_number', orderNumber)
      .maybeSingle();

    if (!order) {
      return jsonResponse({ error: 'Order not found.' }, 404);
    }

    const tokenMatches = Boolean(token) && safeEqual(token, String(order.receipt_token || ''));
    const emailMatches = Boolean(email) && safeEqual(email, String(order.customer_email || '').trim().toLowerCase());
    if (!tokenMatches && !emailMatches) {
      return jsonResponse({ error: 'Unauthorized order access.' }, 403);
    }

    if (order.payment_status === 'paid') {
      return jsonResponse({ error: 'This order has already been paid.' }, 400);
    }
    if (order.payment_status === 'refunded') {
      return jsonResponse({ error: 'Refunded orders cannot be retried.' }, 400);
    }

    // Re-check stock before allowing payment retry
    const { data: items } = await supabase
      .from('order_items')
      .select('product_id, product_name, quantity')
      .eq('order_id', order.id);

    const pids = [...new Set((items || []).map((i) => i.product_id).filter(Boolean))];
    if (pids.length > 0) {
      const { data: products } = await supabase.from('products').select('id, name, stock').in('id', pids);
      const stockMap = new Map((products || []).map((p) => [p.id, p]));
      for (const item of items || []) {
        if (!item.product_id) continue;
        const p = stockMap.get(item.product_id);
        if (!p || Number(p.stock) < Number(item.quantity)) {
          return jsonResponse({
            error: `Insufficient stock for "${item.product_name}". Please start a new bag.`,
          }, 400);
        }
      }
    }

    const newReference = generatePaymentReference();
    const { error: updErr } = await supabase
      .from('orders')
      .update({
        payment_reference: newReference,
        payment_status: 'pending',
        order_status: 'pending_payment',
      })
      .eq('id', order.id);

    if (updErr) {
      return jsonResponse({ error: 'Could not prepare retry reference.' }, 500);
    }

    const origin = resolveCallbackOrigin(req, body?.redirectOrigin);
    const callbackUrl = `${origin}/payment/callback?order=${encodeURIComponent(order.order_number)}&token=${encodeURIComponent(order.receipt_token)}`;

    const paystack = await initializePaystackTransaction({
      email: order.customer_email,
      amount: toKobo(Number(order.total_amount)),
      currency: order.currency || 'NGN',
      reference: newReference,
      callback_url: callbackUrl,
      metadata: {
        order_id: order.id,
        order_number: order.order_number,
        retry: true,
      },
    });

    return jsonResponse({
      authorization_url: paystack.authorization_url,
      reference: paystack.reference,
      order_number: order.order_number,
      receipt_token: order.receipt_token,
    });
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Retry payment failed.' }, 400);
  }
});
