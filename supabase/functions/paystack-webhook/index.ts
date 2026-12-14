import { jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import {
  doesPaystackAmountMatch,
  getPaystackSecretKey,
  sanitizeAuthorization,
  toKobo,
  verifyPaystackSignature,
  verifyPaystackTransaction,
} from '../_shared/paystack.ts';
import { notifyOwnerForPaidOrder } from '../_shared/notifications.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-paystack-signature');
    const secretKey = getPaystackSecretKey();

    const validSignature = await verifyPaystackSignature(rawBody, signature, secretKey);
    if (!validSignature) {
      return jsonResponse({ error: 'Invalid Paystack webhook signature.' }, 401);
    }

    const payload = JSON.parse(rawBody);
    const eventType = String(payload?.event || '');
    const data = payload?.data || {};
    const reference = String(data?.reference || data?.transaction_reference || '').trim();
    const eventKey = `${eventType}:${data?.id || reference || crypto.randomUUID()}`;

    const supabase = getSupabaseAdmin();

    // Idempotency guard: ignore duplicate webhook deliveries cleanly
    const { error: logErr } = await supabase.from('payment_webhook_events').insert({
      event_key: eventKey,
      event_type: eventType,
      payment_reference: reference || null,
      payload,
    });

    if (logErr) {
      if (logErr.code === '23505') {
        return jsonResponse({ received: true, duplicate: true }, 200);
      }
      return jsonResponse({ error: logErr.message }, 500);
    }

    if (!reference) {
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    const { data: order } = await supabase
      .from('orders')
      .select('*')
      .eq('payment_reference', reference)
      .maybeSingle();

    if (!order) {
      return jsonResponse({ received: true, order_found: false }, 200);
    }

    if (eventType === 'charge.success') {
      // Defense-in-depth: independently confirm via Paystack Verify API
      const tx = await verifyPaystackTransaction(reference);
      const txStatus = String(tx.status || '').toLowerCase();
      const txCurrency = String(tx.currency || '').toUpperCase();
      const expectedKobo = toKobo(Number(order.total_amount));
      const metaOrderId = tx.metadata?.order_id ? String(tx.metadata.order_id) : null;

      if (
        txStatus === 'success' &&
        doesPaystackAmountMatch(tx, expectedKobo) &&
        txCurrency === String(order.currency || 'NGN').toUpperCase() &&
        String(tx.reference || '') === String(order.payment_reference) &&
        (!metaOrderId || metaOrderId === String(order.id))
      ) {
        const { data: confirmedOrder } = await supabase.rpc('confirm_order_payment', {
          p_order_id: order.id,
          p_paystack_tx_id: String(tx.id || ''),
          p_payment_channel: String(tx.channel || ''),
          p_payment_authorization: sanitizeAuthorization(tx.authorization),
          p_paid_at: tx.paid_at || new Date().toISOString(),
          p_verified_payload: {
            gateway_response: tx.gateway_response || null,
            channel: tx.channel || null,
            source: 'webhook',
            verified_at: new Date().toISOString(),
          },
        });

        try {
          const { data: orderItems } = await supabase
            .from('order_items')
            .select('*')
            .eq('order_id', order.id)
            .order('created_at', { ascending: true });
          await notifyOwnerForPaidOrder(supabase, confirmedOrder || order, orderItems || []);
        } catch {
          // Never fail Paystack webhook acknowledgement if notification provider times out
        }
      }
    } else if (eventType === 'charge.failed') {
      if (order.payment_status === 'pending') {
        await supabase
          .from('orders')
          .update({ payment_status: 'failed' })
          .eq('id', order.id);
      }
    } else if (eventType === 'refund.processed') {
      await supabase
        .from('orders')
        .update({ payment_status: 'refunded', order_status: 'refunded' })
        .eq('id', order.id);
    }

    return jsonResponse({ received: true }, 200);
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Webhook processing error.' }, 400);
  }
});
