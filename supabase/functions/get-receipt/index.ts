import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { safeEqual, sanitizeOrderForReceipt } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST' && req.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    let orderNumber = '';
    let token = '';
    let email = '';

    if (req.method === 'GET') {
      const url = new URL(req.url);
      orderNumber = String(url.searchParams.get('orderNumber') || '').trim().toUpperCase();
      token = String(url.searchParams.get('token') || '').trim();
      email = String(url.searchParams.get('email') || '').trim().toLowerCase();
    } else {
      const body = await req.json();
      orderNumber = String(body?.orderNumber || '').trim().toUpperCase();
      token = String(body?.token || '').trim();
      email = String(body?.email || '').trim().toLowerCase();
    }

    if (!orderNumber || (!token && !email)) {
      return jsonResponse({ error: 'Order number and verification email or token are required.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data: order, error } = await supabase
      .from('orders')
      .select('*')
      .eq('order_number', orderNumber)
      .maybeSingle();

    if (error || !order) {
      return jsonResponse({ error: 'Order not found or invalid verification credentials.' }, 404);
    }

    const tokenMatches = Boolean(token) && safeEqual(token, String(order.receipt_token || ''));
    const emailMatches = Boolean(email) && safeEqual(email, String(order.customer_email || '').trim().toLowerCase());

    if (!tokenMatches && !emailMatches) {
      return jsonResponse({ error: 'Order not found or invalid verification credentials.' }, 403);
    }

    const { data: items } = await supabase
      .from('order_items')
      .select('*')
      .eq('order_id', order.id)
      .order('created_at', { ascending: true });

    return jsonResponse({
      receipt: sanitizeOrderForReceipt(order, items || []),
      // Only return receipt_token when authenticated via email or token so customer can bookmark it
      receipt_token: order.receipt_token,
    });
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Could not retrieve receipt.' }, 400);
  }
});
