import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import {
  doesPaystackAmountMatch,
  safeEqual,
  sanitizeAuthorization,
  sanitizeOrderForReceipt,
  sendOrderConfirmationEmail,
  toKobo,
  verifyPaystackTransaction,
} from '../_shared/paystack.ts';
import { notifyOwnerForPaidOrder } from '../_shared/notifications.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST' && req.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    let reference = '';
    let token = '';

    if (req.method === 'GET') {
      const url = new URL(req.url);
      reference = String(url.searchParams.get('reference') || url.searchParams.get('trxref') || '').trim();
      token = String(url.searchParams.get('token') || '').trim();
    } else {
      const body = await req.json();
      reference = String(body?.reference || body?.trxref || '').trim();
      token = String(body?.token || '').trim();
    }

    if (!reference) {
      return jsonResponse({ error: 'Payment reference is required.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .select('*')
      .eq('payment_reference', reference)
      .maybeSingle();

    if (orderErr || !order) {
      return jsonResponse({ error: 'Order matching this payment reference was not found.' }, 404);
    }

    const hasValidToken = Boolean(token) && safeEqual(token, String(order.receipt_token || ''));

    // Verify directly with Paystack API — never trust client-supplied status
    const tx = await verifyPaystackTransaction(reference);
    const txStatus = String(tx.status || '').toLowerCase();
    const txCurrency = String(tx.currency || '').toUpperCase();
    const expectedKobo = toKobo(Number(order.total_amount));
    const metaOrderId = tx.metadata?.order_id ? String(tx.metadata.order_id) : null;

    const amountMatches = doesPaystackAmountMatch(tx, expectedKobo);
    const currencyMatches = txCurrency === String(order.currency || 'NGN').toUpperCase();
    const referenceMatches = String(tx.reference || '') === String(order.payment_reference);
    const orderMatches = !metaOrderId || metaOrderId === String(order.id);

    if (txStatus === 'success' && amountMatches && currencyMatches && referenceMatches && orderMatches) {
      const wasStockDeducted = Boolean(order.stock_deducted);
      const { data: confirmedOrder, error: rpcErr } = await supabase.rpc('confirm_order_payment', {
        p_order_id: order.id,
        p_paystack_tx_id: String(tx.id || ''),
        p_payment_channel: String(tx.channel || ''),
        p_payment_authorization: sanitizeAuthorization(tx.authorization),
        p_paid_at: tx.paid_at || new Date().toISOString(),
        p_verified_payload: {
          gateway_response: tx.gateway_response || null,
          channel: tx.channel || null,
          fees: tx.fees ?? null,
          verified_at: new Date().toISOString(),
        },
      });

      if (rpcErr || !confirmedOrder) {
        return jsonResponse({ error: rpcErr?.message || 'Failed to confirm order payment.' }, 500);
      }

      const { data: items } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', order.id)
        .order('created_at', { ascending: true });

      let emailStatus = { sent: false };
      if (!wasStockDeducted) {
        const origin = Deno.env.get('SITE_URL') || req.headers.get('origin') || '';
        const receiptUrl = origin
          ? `${origin.replace(/\/+$/, '')}/receipt/${encodeURIComponent(confirmedOrder.order_number)}?token=${encodeURIComponent(confirmedOrder.receipt_token)}`
          : '';
        emailStatus = await sendOrderConfirmationEmail(confirmedOrder, items || [], receiptUrl);
      }

      let whatsappStatus = { sent: false };
      try {
        whatsappStatus = await notifyOwnerForPaidOrder(supabase, confirmedOrder, items || []);
      } catch {
        // Never fail customer payment verification if WhatsApp gateway is unreachable
      }

      return jsonResponse({
        verified: true,
        payment_status: confirmedOrder.payment_status,
        order_status: confirmedOrder.order_status,
        order_number: confirmedOrder.order_number,
        email_sent: emailStatus.sent,
        owner_whatsapp_notified: whatsappStatus.sent,
        requires_token: !hasValidToken,
        receipt: hasValidToken ? sanitizeOrderForReceipt(confirmedOrder, items || []) : null,
      });
    }

    // Handle unsuccessful, failed, abandoned, or tampered mismatch
    let mappedStatus: 'pending' | 'failed' | 'abandoned' | 'refunded' = 'pending';
    let failureReason = tx.gateway_response || 'Payment has not been completed.';

    if (txStatus === 'abandoned') {
      mappedStatus = 'abandoned';
      failureReason = 'Payment checkout was closed or abandoned before completion.';
    } else if (txStatus === 'failed') {
      mappedStatus = 'failed';
      failureReason = tx.gateway_response || 'Transaction was declined or failed.';
    } else if (txStatus === 'reversed') {
      mappedStatus = 'refunded';
      failureReason = 'Transaction was reversed or refunded.';
    } else if (txStatus === 'success' && (!amountMatches || !currencyMatches || !referenceMatches || !orderMatches)) {
      mappedStatus = 'failed';
      failureReason = 'Payment amount or order validation mismatch detected.';
    }

    if (order.payment_status === 'pending' && mappedStatus !== 'pending') {
      await supabase
        .from('orders')
        .update({ payment_status: mappedStatus })
        .eq('id', order.id);
    }

    return jsonResponse({
      verified: false,
      payment_status: order.payment_status === 'paid' ? 'paid' : mappedStatus,
      order_status: order.order_status,
      order_number: order.order_number,
      message: failureReason,
      can_retry: order.payment_status !== 'paid' && order.payment_status !== 'refunded',
    });
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Verification failed.' }, 400);
  }
});
