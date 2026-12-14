import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import {
  getWhatsAppConfigSummary,
  notifyOwnerForPaidOrder,
  sendAdminWhatsAppMessage,
} from '../_shared/notifications.ts';

const ALLOWED_ADMIN_EMAILS = new Set([
  'danielilesanmi@gmail.com',
  'danieililesanmi@gmail.com',
  'danielilesanmi04@gmail.com',
  'danieililesanmi04@gmail.com',
  'admin@motion.com',
]);

const VALID_ORDER_STATUSES = new Set([
  'pending_payment',
  'processing',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
]);

async function requireVerifiedAdmin(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) {
    throw new Error('Missing admin authentication token. Please sign out and sign in with your Supabase Admin password.');
  }

  const supabase = getSupabaseAdmin();
  const { data: userData, error: authErr } = await supabase.auth.getUser(jwt);
  const user = userData?.user;

  if (authErr || !user) {
    throw new Error('Invalid or expired admin session. Please sign out and sign in again.');
  }

  const email = String(user.email || '').trim().toLowerCase();
  const { data: adminRow } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!adminRow && !ALLOWED_ADMIN_EMAILS.has(email)) {
    throw new Error(`${user.email || 'Account'} is not authorized as an administrator.`);
  }

  return { supabase, user };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const { supabase } = await requireVerifiedAdmin(req);
    const body = await req.json();
    const action = String(body?.action || 'list');

    if (action === 'list') {
      const paymentStatus = String(body?.paymentStatus || 'all');
      const orderStatus = String(body?.orderStatus || 'all');
      const search = String(body?.search || '').trim().toLowerCase();

      let query = supabase
        .from('orders')
        .select('*, order_items(*)')
        .order('created_at', { ascending: false });

      if (paymentStatus && paymentStatus !== 'all') {
        query = query.eq('payment_status', paymentStatus);
      }
      if (orderStatus && orderStatus !== 'all') {
        query = query.eq('order_status', orderStatus);
      }

      const { data, error } = await query;
      if (error) {
        return jsonResponse({ error: error.message }, 500);
      }

      const filtered = !search
        ? (data || [])
        : (data || []).filter((o) =>
            String(o.order_number || '').toLowerCase().includes(search) ||
            String(o.customer_name || '').toLowerCase().includes(search) ||
            String(o.customer_email || '').toLowerCase().includes(search) ||
            String(o.payment_reference || '').toLowerCase().includes(search),
          );

      return jsonResponse({
        orders: filtered,
        whatsappAlertStatus: getWhatsAppConfigSummary(),
      });
    }

    if (action === 'update_status') {
      const orderId = String(body?.orderId || '').trim();
      const nextStatus = String(body?.orderStatus || '').trim();
      if (!orderId || !VALID_ORDER_STATUSES.has(nextStatus)) {
        return jsonResponse({ error: 'Invalid order ID or status.' }, 400);
      }

      const { data, error } = await supabase
        .from('orders')
        .update({ order_status: nextStatus })
        .eq('id', orderId)
        .select('*, order_items(*)')
        .single();

      if (error || !data) {
        return jsonResponse({ error: error?.message || 'Could not update order.' }, 400);
      }
      return jsonResponse({ order: data });
    }

    if (action === 'test_whatsapp') {
      const cfg = getWhatsAppConfigSummary();
      const testText = [
        '✅ *MOTION Store — WhatsApp Alerts Connected*',
        'You will automatically receive full order, customer, and delivery details here whenever a customer completes Paystack checkout.',
      ].join('\n');
      const res = await sendAdminWhatsAppMessage(testText);
      return jsonResponse({
        ok: res.sent,
        channel: res.channel,
        error: res.reason || null,
        whatsappAlertStatus: cfg,
      });
    }

    if (action === 'resend_whatsapp') {
      const orderId = String(body?.orderId || '').trim();
      if (!orderId) {
        return jsonResponse({ error: 'Order ID is required.' }, 400);
      }
      const { data: order, error: fetchErr } = await supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('id', orderId)
        .single();
      if (fetchErr || !order) {
        return jsonResponse({ error: fetchErr?.message || 'Order not found.' }, 404);
      }
      const res = await notifyOwnerForPaidOrder(supabase, order, order.order_items || [], { force: true });
      const { data: updatedOrder } = await supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('id', orderId)
        .single();
      return jsonResponse({
        ok: res.sent,
        channel: res.channel,
        error: res.reason || null,
        order: updatedOrder || order,
      });
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    const msg = (err as Error).message || 'Unauthorized';
    const status = msg.includes('not authorized') || msg.includes('session') || msg.includes('token') ? 401 : 400;
    return jsonResponse({ error: msg }, status);
  }
});
