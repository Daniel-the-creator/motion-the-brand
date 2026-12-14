import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { FREE_SHIPPING_THRESHOLD } from '../_shared/shipping.ts';
import {
  generatePaymentReference,
  generateReceiptToken,
  initializePaystackTransaction,
  resolveCallbackOrigin,
  toKobo,
} from '../_shared/paystack.ts';

interface CartItemInput {
  productId: string;
  size?: string | null;
  color?: string | null;
  quantity: number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json();
    const customer = body?.customer || {};
    const delivery = body?.delivery || {};
    const items = (Array.isArray(body?.items) ? body.items : []) as CartItemInput[];
    const discountCode = String(body?.discountCode || '').trim().toUpperCase();

    // 1. Validate customer & delivery info
    const fullName = String(customer.fullName || '').trim();
    const email = String(customer.email || '').trim().toLowerCase();
    const phone = String(customer.phone || '').trim();
    const fulfillmentMethod = String(delivery.fulfillmentMethod || 'delivery').trim().toLowerCase() === 'pickup'
      ? 'pickup'
      : 'delivery';

    const country = String(delivery.country || 'Nigeria').trim();
    const stateId = String(delivery.stateId || '').trim();
    const cityId = String(delivery.cityId || '').trim();
    const lgaId = String(delivery.lgaId || '').trim();
    const neighbourhoodId = String(delivery.neighbourhoodId || '').trim();
    const nearestBusStop = String(delivery.nearestBusStop || '').trim();
    const addressInput = String(delivery.address || '').trim();
    const rawInstructions = String(delivery.instructions || '').trim();

    if (fullName.length < 2) return jsonResponse({ error: 'Please enter your full name.' }, 400);
    if (!EMAIL_RE.test(email)) return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    if (phone.replace(/\D/g, '').length < 7) return jsonResponse({ error: 'Please enter a valid phone number.' }, 400);

    if (fulfillmentMethod === 'delivery') {
      if (country.toLowerCase() !== 'nigeria') {
        return jsonResponse({ error: 'Automated checkout currently supports Nigeria only.' }, 400);
      }
      if (!stateId || !cityId || !lgaId || !neighbourhoodId) {
        return jsonResponse({
          error: 'Please select your State, City, LGA, and covered Neighbourhood before checking out.',
        }, 400);
      }
      if (nearestBusStop.length < 2) {
        return jsonResponse({ error: 'Please enter your nearest bus stop or landmark.' }, 400);
      }
      if (addressInput.length < 5) {
        return jsonResponse({ error: 'Please enter your full house delivery address.' }, 400);
      }
    }
    if (items.length === 0) return jsonResponse({ error: 'Your shopping bag is empty.' }, 400);

    for (const item of items) {
      if (!item?.productId || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1 || Number(item.quantity) > 50) {
        return jsonResponse({ error: 'Invalid item quantity in bag.' }, 400);
      }
    }

    const supabase = getSupabaseAdmin();

    // Authoritative location & fee resolution from database
    let deliveryCountry = 'Nigeria';
    let deliveryState = 'Oyo';
    let deliveryCity = 'Studio Pickup (Ibadan)';
    let deliveryLga = 'Ido';
    let deliveryNeighbourhood = 'Kuola';
    let deliveryZoneName = 'Studio Pickup';
    let resolvedAddress = 'MOTION Studio Pickup — Kuola, Ibadan, Oyo State';
    let instructions = `[Studio Pickup]${rawInstructions ? ` ${rawInstructions}` : ''}`;
    let resolvedStateId: string | null = null;
    let resolvedCityId: string | null = null;
    let resolvedLgaId: string | null = null;
    let resolvedNeighbourhoodId: string | null = null;
    let rawAreaFee = 0;

    if (fulfillmentMethod === 'delivery') {
      const [stateRes, cityRes, lgaRes, areaRes] = await Promise.all([
        supabase.from('delivery_states').select('id, country, name, is_active').eq('id', stateId).maybeSingle(),
        supabase.from('delivery_cities').select('id, state_id, name, is_active').eq('id', cityId).maybeSingle(),
        supabase.from('delivery_lgas').select('id, state_id, name, is_active').eq('id', lgaId).maybeSingle(),
        supabase
          .from('delivery_neighbourhoods')
          .select('id, state_id, city_id, lga_id, name, delivery_fee, is_active, zone:delivery_zones(id, name, delivery_fee, is_active)')
          .eq('id', neighbourhoodId)
          .maybeSingle(),
      ]);

      const stateRow = stateRes.data;
      const cityRow = cityRes.data;
      const lgaRow = lgaRes.data;
      const areaRow = areaRes.data as {
        id: string;
        state_id: string;
        city_id: string;
        lga_id: string;
        name: string;
        delivery_fee: number | null;
        is_active: boolean;
        zone: { id: string; name: string; delivery_fee: number; is_active: boolean } | null;
      } | null;

      if (!stateRow || !cityRow || !lgaRow || !areaRow) {
        return jsonResponse({ error: 'Selected delivery location could not be verified.' }, 400);
      }
      if (cityRow.state_id !== stateRow.id || lgaRow.state_id !== stateRow.id) {
        return jsonResponse({ error: 'Selected City/LGA does not belong to the chosen State.' }, 400);
      }
      if (areaRow.state_id !== stateRow.id || areaRow.city_id !== cityRow.id || areaRow.lga_id !== lgaRow.id) {
        return jsonResponse({ error: 'Selected neighbourhood does not belong to the chosen City and LGA.' }, 400);
      }
      if (!stateRow.is_active || !cityRow.is_active || !lgaRow.is_active || !areaRow.is_active) {
        return jsonResponse({
          error: `${areaRow.name} (${cityRow.name}, ${stateRow.name}) is currently outside our delivery coverage.`,
        }, 400);
      }
      if (areaRow.zone && !areaRow.zone.is_active && areaRow.delivery_fee === null) {
        return jsonResponse({
          error: `${areaRow.name} belongs to an inactive delivery zone and is outside coverage.`,
        }, 400);
      }

      rawAreaFee =
        areaRow.delivery_fee !== null && areaRow.delivery_fee !== undefined
          ? Number(areaRow.delivery_fee)
          : Number(areaRow.zone?.delivery_fee || 0);

      deliveryCountry = stateRow.country || 'Nigeria';
      deliveryState = stateRow.name;
      deliveryCity = cityRow.name;
      deliveryLga = lgaRow.name;
      deliveryNeighbourhood = areaRow.name;
      deliveryZoneName = areaRow.zone?.name || `${cityRow.name} — ${areaRow.name}`;
      resolvedAddress = addressInput;
      instructions = rawInstructions;
      resolvedStateId = stateRow.id;
      resolvedCityId = cityRow.id;
      resolvedLgaId = lgaRow.id;
      resolvedNeighbourhoodId = areaRow.id;
    }
    const productIds = [...new Set(items.map((i) => String(i.productId)))];
    const { data: dbProducts, error: prodErr } = await supabase
      .from('products')
      .select('id, name, slug, price, sale_price, sale_ends_at, images, sizes, colors, stock, is_booking, booking_ends_at')
      .in('id', productIds);

    if (prodErr) {
      return jsonResponse({ error: 'Unable to load product inventory.' }, 500);
    }

    const productMap = new Map((dbProducts || []).map((p) => [p.id, p]));

    // Check aggregated quantities per product against DB stock
    const qtyByProduct = new Map<string, number>();
    for (const item of items) {
      const pid = String(item.productId);
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + Number(item.quantity));
    }

    for (const [pid, totalQty] of qtyByProduct.entries()) {
      const product = productMap.get(pid);
      if (!product) {
        return jsonResponse({ error: 'One or more items in your bag are no longer available.' }, 400);
      }
      if (product.is_booking && product.booking_ends_at && Date.now() > new Date(product.booking_ends_at).getTime()) {
        return jsonResponse({ error: `Booking window for "${product.name}" has closed.` }, 400);
      }
      if (Number(product.stock) < totalQty) {
        return jsonResponse({
          error: Number(product.stock) <= 0
            ? `"${product.name}" is currently sold out.`
            : `Only ${product.stock} left in stock for "${product.name}".`,
        }, 400);
      }
    }

    // 2. Build authoritative order items & server-side subtotal
    let subtotal = 0;
    const orderItemsPayload = items.map((item) => {
      const product = productMap.get(String(item.productId))!;
      const qty = Math.floor(Number(item.quantity));
      const sizes = Array.isArray(product.sizes) ? product.sizes : [];
      const colors = Array.isArray(product.colors) ? product.colors : [];

      const selectedSize = item.size ? String(item.size).trim() : '';
      const selectedColour = item.color ? String(item.color).trim() : '';

      if (sizes.length > 0 && !sizes.includes(selectedSize)) {
        throw new Error(`Please select a valid size for "${product.name}".`);
      }
      const colorObj = colors.find(
        (c: { name?: string; image?: string }) =>
          String(c?.name || '').toLowerCase() === selectedColour.toLowerCase(),
      );
      if (colors.length > 0 && !colorObj) {
        throw new Error(`Please select a valid colour for "${product.name}".`);
      }

      const basePrice = Number(product.price);
      const rawSale =
        product.sale_price !== null && product.sale_price !== undefined
          ? Number(product.sale_price)
          : null;
      const saleEndsMs = product.sale_ends_at ? new Date(product.sale_ends_at).getTime() : null;
      const saleActive = Boolean(
        rawSale !== null &&
          !Number.isNaN(rawSale) &&
          rawSale > 0 &&
          rawSale < basePrice &&
          (!saleEndsMs || (!Number.isNaN(saleEndsMs) && Date.now() <= saleEndsMs)),
      );
      const unitPrice = saleActive ? rawSale! : basePrice;
      const totalPrice = unitPrice * qty;
      subtotal += totalPrice;

      const snapshotImage = colorObj?.image || (Array.isArray(product.images) ? product.images[0] : '') || '';

      return {
        product_id: product.id,
        product_name: product.name,
        product_slug: product.slug || '',
        product_image: snapshotImage,
        selected_size: selectedSize,
        selected_colour: colorObj?.name || selectedColour,
        quantity: qty,
        unit_price: unitPrice,
        total_price: totalPrice,
      };
    });

    // 3. Server-side delivery fee & optional discount calculation
    const deliveryFee = fulfillmentMethod === 'pickup'
      ? 0
      : subtotal >= FREE_SHIPPING_THRESHOLD
        ? 0
        : Math.max(0, rawAreaFee);
    let discount = 0;
    let appliedDiscountCode: string | null = null;

    if (discountCode) {
      const { data: promo } = await supabase
        .from('discount_codes')
        .select('*')
        .eq('code', discountCode)
        .eq('active', true)
        .maybeSingle();

      if (!promo) {
        return jsonResponse({ error: `Promo code "${discountCode}" is invalid or inactive.` }, 400);
      }
      if (promo.expires_at && Date.now() > new Date(promo.expires_at).getTime()) {
        return jsonResponse({ error: `Promo code "${discountCode}" has expired.` }, 400);
      }
      if (subtotal < Number(promo.min_subtotal || 0)) {
        return jsonResponse({
          error: `Promo code "${discountCode}" requires a minimum subtotal of ₦${Number(promo.min_subtotal).toLocaleString('en-NG')}.`,
        }, 400);
      }

      discount =
        promo.discount_type === 'percentage'
          ? Math.round((subtotal * Number(promo.discount_value)) / 100)
          : Math.round(Number(promo.discount_value));
      discount = Math.min(discount, subtotal);
      appliedDiscountCode = promo.code;
    }

    const totalAmount = Math.max(0, subtotal + deliveryFee - discount);
    if (totalAmount < 100) {
      return jsonResponse({ error: 'Order total must be at least ₦100 for online payment.' }, 400);
    }

    // 4. Create pending order + items
    const paymentReference = generatePaymentReference();
    const receiptToken = generateReceiptToken();

    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .insert({
        receipt_token: receiptToken,
        customer_name: fullName,
        customer_email: email,
        customer_phone: phone,
        delivery_country: deliveryCountry,
        delivery_address: resolvedAddress,
        delivery_city: deliveryCity,
        delivery_state: deliveryState,
        delivery_lga: deliveryLga,
        delivery_neighbourhood: deliveryNeighbourhood,
        nearest_bus_stop: nearestBusStop,
        delivery_zone_name: deliveryZoneName,
        delivery_state_id: resolvedStateId,
        delivery_city_id: resolvedCityId,
        delivery_lga_id: resolvedLgaId,
        delivery_neighbourhood_id: resolvedNeighbourhoodId,
        delivery_instructions: instructions,
        subtotal,
        delivery_fee: deliveryFee,
        discount,
        discount_code: appliedDiscountCode,
        total_amount: totalAmount,
        currency: 'NGN',
        payment_provider: 'paystack',
        payment_reference: paymentReference,
        payment_status: 'pending',
        order_status: 'pending_payment',
      })
      .select()
      .single();

    if (orderErr || !order) {
      return jsonResponse({ error: orderErr?.message || 'Could not create order record.' }, 500);
    }

    const { error: itemsErr } = await supabase
      .from('order_items')
      .insert(orderItemsPayload.map((it) => ({ ...it, order_id: order.id })));

    if (itemsErr) {
      await supabase.from('orders').delete().eq('id', order.id);
      return jsonResponse({ error: 'Could not save order items.' }, 500);
    }

    // 5. Initialize Paystack Hosted Checkout
    const origin = resolveCallbackOrigin(req, body?.redirectOrigin);
    const callbackUrl = `${origin}/payment/callback?order=${encodeURIComponent(order.order_number)}&token=${encodeURIComponent(receiptToken)}`;

    try {
      const paystack = await initializePaystackTransaction({
        email,
        amount: toKobo(totalAmount),
        currency: 'NGN',
        reference: paymentReference,
        callback_url: callbackUrl,
        metadata: {
          order_id: order.id,
          order_number: order.order_number,
          customer_name: fullName,
          custom_fields: [
            { display_name: 'Order Number', variable_name: 'order_number', value: order.order_number },
            { display_name: 'Customer Name', variable_name: 'customer_name', value: fullName },
          ],
        },
      });

      return jsonResponse({
        authorization_url: paystack.authorization_url,
        access_code: paystack.access_code,
        reference: paystack.reference,
        order_number: order.order_number,
        receipt_token: receiptToken,
        subtotal,
        delivery_fee: deliveryFee,
        discount,
        total_amount: totalAmount,
        currency: 'NGN',
      });
    } catch (paystackErr) {
      await supabase
        .from('orders')
        .update({ payment_status: 'failed', order_status: 'cancelled' })
        .eq('id', order.id);
      return jsonResponse(
        { error: (paystackErr as Error).message || 'Payment gateway initialization failed.' },
        502,
      );
    }
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Invalid checkout request.' }, 400);
  }
});
