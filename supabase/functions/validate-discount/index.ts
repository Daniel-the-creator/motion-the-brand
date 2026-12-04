import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json();
    const code = String(body?.code || '').trim().toUpperCase();
    const subtotal = Number(body?.subtotal || 0);

    if (!code) {
      return jsonResponse({ error: 'Please enter a promo code.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data: promo } = await supabase
      .from('discount_codes')
      .select('code, description, discount_type, discount_value, min_subtotal, active, expires_at')
      .eq('code', code)
      .eq('active', true)
      .maybeSingle();

    if (!promo) {
      return jsonResponse({ error: 'Promo code is invalid or inactive.' }, 404);
    }
    if (promo.expires_at && Date.now() > new Date(promo.expires_at).getTime()) {
      return jsonResponse({ error: 'This promo code has expired.' }, 400);
    }
    if (subtotal < Number(promo.min_subtotal || 0)) {
      return jsonResponse({
        error: `Minimum subtotal of ₦${Number(promo.min_subtotal).toLocaleString('en-NG')} required.`,
      }, 400);
    }

    const discountAmount = Math.min(
      subtotal,
      promo.discount_type === 'percentage'
        ? Math.round((subtotal * Number(promo.discount_value)) / 100)
        : Math.round(Number(promo.discount_value)),
    );

    return jsonResponse({
      valid: true,
      code: promo.code,
      description: promo.description || `${promo.discount_value}${promo.discount_type === 'percentage' ? '% off' : ' NGN off'}`,
      discount_amount: discountAmount,
    });
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Could not validate promo code.' }, 400);
  }
});
