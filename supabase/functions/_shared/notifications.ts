// deno-lint-ignore-file no-explicit-any
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const DEFAULT_OWNER_WHATSAPP = '2347045678882';

export function normalizeWhatsAppNumber(raw?: string): string {
  const digits = String(raw || DEFAULT_OWNER_WHATSAPP).replace(/\D/g, '');
  if (!digits) return DEFAULT_OWNER_WHATSAPP;
  if (digits.startsWith('0') && digits.length === 11) {
    return `234${digits.slice(1)}`;
  }
  return digits;
}

export function getWhatsAppConfigSummary(): {
  configured: boolean;
  provider: string;
  targetNumber: string;
} {
  const targetNumber = normalizeWhatsAppNumber(Deno.env.get('ADMIN_WHATSAPP_NUMBER'));
  if (Deno.env.get('GREEN_API_INSTANCE_ID')?.trim() && Deno.env.get('GREEN_API_TOKEN')?.trim()) {
    return { configured: true, provider: 'GREEN-API', targetNumber };
  }
  if (Deno.env.get('TEXTMEBOT_API_KEY')?.trim()) {
    return { configured: true, provider: 'TextMeBot', targetNumber };
  }
  if (Deno.env.get('CALLMEBOT_API_KEY')?.trim()) {
    return { configured: true, provider: 'CallMeBot', targetNumber };
  }
  if (Deno.env.get('TERMII_API_KEY')?.trim()) {
    return { configured: true, provider: 'Termii', targetNumber };
  }
  if (Deno.env.get('META_WA_ACCESS_TOKEN')?.trim() && Deno.env.get('META_WA_PHONE_NUMBER_ID')?.trim()) {
    return { configured: true, provider: 'Meta WhatsApp Cloud API', targetNumber };
  }
  if (
    Deno.env.get('TWILIO_ACCOUNT_SID')?.trim() &&
    Deno.env.get('TWILIO_AUTH_TOKEN')?.trim() &&
    Deno.env.get('TWILIO_WHATSAPP_FROM')?.trim()
  ) {
    return { configured: true, provider: 'Twilio', targetNumber };
  }
  if (Deno.env.get('WHATSAPP_WEBHOOK_URL')?.trim()) {
    return { configured: true, provider: 'Custom Webhook', targetNumber };
  }
  return { configured: false, provider: 'none', targetNumber };
}

export function formatOwnerOrderWhatsAppText(
  order: Record<string, any>,
  items: Record<string, any>[] = [],
): string {
  const formatNaira = (v: unknown) => `₦${(Number(v) || 0).toLocaleString('en-NG')}`;
  const isPickup =
    String(order.delivery_city || '').toLowerCase().includes('studio pickup') ||
    String(order.delivery_address || '').toLowerCase().includes('studio pickup');

  const itemLines = (items || []).map((it) => {
    const opts = [it.selected_size, it.selected_colour].filter(Boolean).join(' · ');
    const suffix = opts ? ` (${opts})` : '';
    return `• ${String(it.product_name || 'Item')}${suffix} × ${Number(it.quantity || 1)} — ${formatNaira(it.total_price)}`;
  });

  const deliveryLines = isPickup
    ? ['Pick Up at MOTION Studio (Kuola, Ibadan, Oyo State) — FREE']
    : [
        [order.delivery_country || 'Nigeria', order.delivery_state, order.delivery_city, order.delivery_lga, order.delivery_neighbourhood]
          .filter(Boolean)
          .join(' · '),
        order.nearest_bus_stop ? `Nearest Bus Stop: ${String(order.nearest_bus_stop)}` : '',
        order.delivery_address ? `Address: ${String(order.delivery_address)}` : '',
        order.delivery_instructions ? `Note: ${String(order.delivery_instructions)}` : '',
      ].filter(Boolean);

  return [
    `🔔 *NEW MOTION ORDER PAID!*`,
    `Order: *${String(order.order_number || '')}*`,
    `Total Paid: *${formatNaira(order.total_amount)}* (${String(order.payment_channel || 'Paystack')})`,
    `Ref: ${String(order.payment_reference || '')}`,
    '',
    `👤 *Customer*`,
    `${String(order.customer_name || '')} · ${String(order.customer_phone || '')}`,
    `${String(order.customer_email || '')}`,
    '',
    `📦 *Items (${items.reduce((s, it) => s + Number(it.quantity || 1), 0)})*`,
    ...(itemLines.length > 0 ? itemLines : ['• See admin portal for items']),
    '',
    `🚚 *Delivery (${formatNaira(order.delivery_fee)})*`,
    ...deliveryLines,
  ].join('\n');
}

export async function sendAdminWhatsAppMessage(
  text: string,
  meta: { order?: Record<string, any>; items?: Record<string, any>[] } = {},
): Promise<{ sent: boolean; channel: string; reason?: string }> {
  const to = normalizeWhatsAppNumber(Deno.env.get('ADMIN_WHATSAPP_NUMBER'));

  // 1. GREEN-API (Free Developer Plan — scan QR code once at green-api.com)
  const greenId = Deno.env.get('GREEN_API_INSTANCE_ID')?.trim();
  const greenToken = Deno.env.get('GREEN_API_TOKEN')?.trim();
  if (greenId && greenToken) {
    try {
      const greenBase = (Deno.env.get('GREEN_API_URL') || 'https://api.green-api.com').replace(/\/+$/, '');
      const url = `${greenBase}/waInstance${encodeURIComponent(greenId)}/sendMessage/${encodeURIComponent(greenToken)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: `${to}@c.us`,
          message: text,
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { sent: false, channel: 'green_api', reason: errBody.slice(0, 180) || `HTTP ${res.status}` };
      }
      return { sent: true, channel: 'green_api' };
    } catch (err) {
      return { sent: false, channel: 'green_api', reason: (err as Error).message };
    }
  }

  // 2. TextMeBot
  const textmebotKey = Deno.env.get('TEXTMEBOT_API_KEY')?.trim();
  if (textmebotKey) {
    try {
      const url = `https://api.textmebot.com/send.php?recipient=${encodeURIComponent(`+${to}`)}&apikey=${encodeURIComponent(textmebotKey)}&text=${encodeURIComponent(text)}`;
      const res = await fetch(url, { method: 'GET' });
      const bodyText = await res.text().catch(() => '');
      if (!res.ok || (/error/i.test(bodyText) && !/success/i.test(bodyText))) {
        return { sent: false, channel: 'textmebot', reason: bodyText.slice(0, 180) || `HTTP ${res.status}` };
      }
      return { sent: true, channel: 'textmebot' };
    } catch (err) {
      return { sent: false, channel: 'textmebot', reason: (err as Error).message };
    }
  }

  // 3. CallMeBot (Free personal alerts)
  const callmebotKey = Deno.env.get('CALLMEBOT_API_KEY')?.trim();
  if (callmebotKey) {
    try {
      const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(to)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(callmebotKey)}`;
      const res = await fetch(url, { method: 'GET' });
      const bodyText = await res.text().catch(() => '');
      if (!res.ok || /error/i.test(bodyText) && !/message queued/i.test(bodyText)) {
        return { sent: false, channel: 'callmebot', reason: bodyText.slice(0, 180) || `HTTP ${res.status}` };
      }
      return { sent: true, channel: 'callmebot' };
    } catch (err) {
      return { sent: false, channel: 'callmebot', reason: (err as Error).message };
    }
  }

  // 2. Termii WhatsApp API
  const termiiKey = Deno.env.get('TERMII_API_KEY')?.trim();
  if (termiiKey) {
    try {
      const from = (Deno.env.get('TERMII_SENDER_ID') || 'MOTION').trim();
      const baseUrl = (Deno.env.get('TERMII_BASE_URL') || 'https://api.ng.termii.com').replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/api/sms/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to,
          from,
          sms: text,
          type: 'plain',
          channel: 'whatsapp',
          api_key: termiiKey,
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { sent: false, channel: 'termii', reason: errBody.slice(0, 180) || `HTTP ${res.status}` };
      }
      return { sent: true, channel: 'termii' };
    } catch (err) {
      return { sent: false, channel: 'termii', reason: (err as Error).message };
    }
  }

  // 3. Meta WhatsApp Cloud API
  const metaToken = Deno.env.get('META_WA_ACCESS_TOKEN')?.trim();
  const metaPhoneId = Deno.env.get('META_WA_PHONE_NUMBER_ID')?.trim();
  if (metaToken && metaPhoneId) {
    try {
      const templateName = Deno.env.get('META_WA_TEMPLATE_NAME')?.trim();
      const bodyPayload = templateName
        ? {
            messaging_product: 'whatsapp',
            to,
            type: 'template',
            template: {
              name: templateName,
              language: { code: (Deno.env.get('META_WA_TEMPLATE_LANG') || 'en_US').trim() },
            },
          }
        : {
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { preview_url: false, body: text },
          };
      const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(metaPhoneId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${metaToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { sent: false, channel: 'meta_cloud', reason: errBody.slice(0, 180) || `HTTP ${res.status}` };
      }
      return { sent: true, channel: 'meta_cloud' };
    } catch (err) {
      return { sent: false, channel: 'meta_cloud', reason: (err as Error).message };
    }
  }

  // 4. Twilio WhatsApp API
  const twilioSid = Deno.env.get('TWILIO_ACCOUNT_SID')?.trim();
  const twilioToken = Deno.env.get('TWILIO_AUTH_TOKEN')?.trim();
  const twilioFrom = Deno.env.get('TWILIO_WHATSAPP_FROM')?.trim();
  if (twilioSid && twilioToken && twilioFrom) {
    try {
      const form = new URLSearchParams({
        From: twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:${twilioFrom}`,
        To: `whatsapp:+${to}`,
        Body: text,
      });
      const auth = btoa(`${twilioSid}:${twilioToken}`);
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { sent: false, channel: 'twilio', reason: errBody.slice(0, 180) || `HTTP ${res.status}` };
      }
      return { sent: true, channel: 'twilio' };
    } catch (err) {
      return { sent: false, channel: 'twilio', reason: (err as Error).message };
    }
  }

  // 5. Custom Webhook (n8n, Make, WAHA, Evolution API, etc.)
  const webhookUrl = Deno.env.get('WHATSAPP_WEBHOOK_URL')?.trim();
  if (webhookUrl) {
    try {
      const secret = Deno.env.get('WHATSAPP_WEBHOOK_SECRET')?.trim();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (secret) headers['x-webhook-secret'] = secret;
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to,
          text,
          order: meta.order || null,
          items: meta.items || [],
        }),
      });
      if (!res.ok) {
        return { sent: false, channel: 'webhook', reason: `HTTP ${res.status}` };
      }
      return { sent: true, channel: 'webhook' };
    } catch (err) {
      return { sent: false, channel: 'webhook', reason: (err as Error).message };
    }
  }

  return { sent: false, channel: 'none', reason: 'WhatsApp notification provider secret is not configured.' };
}

/**
 * Idempotently notifies the store owner on WhatsApp once an order payment is confirmed.
 * Uses an atomic claim on orders.owner_notified_at so webhook + verification never duplicate.
 */
export async function notifyOwnerForPaidOrder(
  supabase: SupabaseClient,
  order: Record<string, any>,
  items: Record<string, any>[] = [],
  { force = false }: { force?: boolean } = {},
): Promise<{ sent: boolean; channel: string; reason?: string; skipped?: boolean }> {
  if (!order?.id) {
    return { sent: false, channel: 'none', reason: 'Missing order ID.' };
  }

  if (!force) {
    if (order.owner_notified_at) {
      return { sent: false, channel: String(order.owner_notification_channel || 'none'), skipped: true };
    }
    const nowIso = new Date().toISOString();
    const { data: claimed, error: claimErr } = await supabase
      .from('orders')
      .update({ owner_notified_at: nowIso })
      .eq('id', order.id)
      .is('owner_notified_at', null)
      .select('id')
      .maybeSingle();

    if (claimErr || !claimed) {
      return { sent: false, channel: 'none', skipped: true };
    }
  }

  const text = formatOwnerOrderWhatsAppText(order, items);
  const result = await sendAdminWhatsAppMessage(text, { order, items });

  if (result.sent) {
    await supabase
      .from('orders')
      .update({
        owner_notified_at: new Date().toISOString(),
        owner_notification_channel: result.channel,
        owner_notification_error: null,
      })
      .eq('id', order.id);
    return result;
  }

  // Release claim on failure so webhook / retry / manual resend can try again
  if (!force) {
    await supabase
      .from('orders')
      .update({
        owner_notified_at: null,
        owner_notification_channel: result.channel,
        owner_notification_error: result.reason || 'Delivery failed',
      })
      .eq('id', order.id);
  } else {
    await supabase
      .from('orders')
      .update({
        owner_notification_channel: result.channel,
        owner_notification_error: result.reason || 'Delivery failed',
      })
      .eq('id', order.id);
  }

  return result;
}
