import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePageReturn } from '../utils/usePageReturn';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CreditCard,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
  Tag,
  Truck,
} from 'lucide-react';
import { SITE } from '../config/site';
import { useCart } from '../context/CartContext';
import { useCatalog } from '../context/CatalogContext';
import { useUI } from '../context/UIContext';
import { formatPrice, getBookingState, resolveColorImage } from '../utils/format';
import {
  FREE_SHIPPING_THRESHOLD,
  NIGERIAN_STATES,
  OYO_LANDMARK_ZONES,
  STUDIO_PICKUP,
  calculateDeliveryFee,
  getDeliveryEstimate,
} from '../config/shipping';
import {
  initializeOrderPayment,
  saveRecentReceiptRef,
  validateDiscountCode,
} from '../services/api';
import { checkoutViaWhatsApp } from '../utils/whatsapp';
import SafeImage from '../components/ui/SafeImage';
import Button from '../components/ui/Button';
import { EmptyState } from '../components/ui/States';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

export default function Checkout() {
  const { items, subtotal, totalQuantity } = useCart();
  const { products } = useCatalog();
  const { toast } = useUI();

  const [customer, setCustomer] = useState({
    fullName: '',
    email: '',
    phone: '',
  });
  const [delivery, setDelivery] = useState({
    fulfillmentMethod: 'delivery',
    state: 'Oyo',
    landmarkZone: 'oyo-core',
    city: '',
    address: '',
    instructions: '',
  });

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState('');

  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const lockRef = useRef(false);

  // Enrich cart items with latest catalog info (image/stock/price check)
  const enrichedItems = useMemo(() => {
    const prodMap = new Map(products.map((p) => [p.id, p]));
    return items.map((item) => {
      const live = prodMap.get(item.productId);
      const colorIdx = live?.colors?.findIndex((c) => c.name === item.color) ?? -1;
      const colorObj = colorIdx >= 0 ? live.colors[colorIdx] : null;
      const image = (live && colorObj ? resolveColorImage(live, colorObj, colorIdx) : null) || item.image;
      return {
        ...item,
        image,
        livePrice: live ? live.price : item.price,
        liveStock: live ? live.stock : item.maxStock,
        booking: live ? getBookingState(live) : null,
      };
    });
  }, [items, products]);

  const effectiveSubtotal = useMemo(
    () => enrichedItems.reduce((sum, i) => sum + Number(i.livePrice) * i.quantity, 0),
    [enrichedItems],
  );

  const deliveryEstimate = useMemo(
    () => getDeliveryEstimate(delivery.state, delivery.landmarkZone, delivery.fulfillmentMethod),
    [delivery.state, delivery.landmarkZone, delivery.fulfillmentMethod],
  );
  const deliveryFee = useMemo(
    () => calculateDeliveryFee(delivery.state, effectiveSubtotal, delivery.landmarkZone, delivery.fulfillmentMethod),
    [delivery.state, effectiveSubtotal, delivery.landmarkZone, delivery.fulfillmentMethod],
  );
  const discountAmount = appliedPromo ? Number(appliedPromo.discount_amount || 0) : 0;
  const finalTotal = Math.max(0, effectiveSubtotal + deliveryFee - discountAmount);

  // Re-clear applied discount if cart drops to 0
  useEffect(() => {
    if (items.length === 0 && appliedPromo) {
      setAppliedPromo(null);
    }
  }, [items.length, appliedPromo]);

  const redirectedRef = useRef(false);
  const resetSubmittingState = useCallback(() => {
    if (redirectedRef.current) {
      redirectedRef.current = false;
      lockRef.current = false;
      setSubmitting(false);
    }
  }, []);
  usePageReturn(resetSubmittingState);

  const validateForm = () => {
    const errs = {};
    if (customer.fullName.trim().length < 2) errs.fullName = 'Please enter your full name.';
    if (!EMAIL_RE.test(customer.email.trim())) errs.email = 'Please enter a valid email address.';
    if (customer.phone.replace(/\D/g, '').length < 7) errs.phone = 'Enter a valid phone number (e.g. 08012345678).';
    if (delivery.fulfillmentMethod === 'delivery') {
      if (!delivery.state) errs.state = 'Select your delivery state.';
      if (delivery.city.trim().length < 2) errs.city = 'Enter your city or LGA.';
      if (delivery.address.trim().length < 5) errs.address = 'Enter your full street delivery address.';
    }

    const incomplete = items.find((i) => (i.sizes?.length && !i.size) || (i.colors?.length && !i.color));
    if (incomplete) {
      errs.cart = `Select a size and colour for "${incomplete.name}" in your bag before checking out.`;
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleApplyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    setPromoBusy(true);
    setPromoError('');
    try {
      const res = await validateDiscountCode(code, effectiveSubtotal);
      setAppliedPromo(res);
      toast(`Promo code ${res.code} applied`);
    } catch (err) {
      setAppliedPromo(null);
      setPromoError(err.message || 'Invalid promo code.');
    } finally {
      setPromoBusy(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (lockRef.current || submitting) return;
    setSubmitError('');

    if (!validateForm()) {
      setSubmitError('Please review the highlighted checkout details.');
      return;
    }

    lockRef.current = true;
    setSubmitting(true);

    try {
      const result = await initializeOrderPayment({
        customer: {
          fullName: customer.fullName.trim(),
          email: customer.email.trim(),
          phone: customer.phone.trim(),
        },
        delivery: {
          fulfillmentMethod: delivery.fulfillmentMethod,
          state: delivery.fulfillmentMethod === 'pickup' ? 'Oyo' : delivery.state,
          landmarkZone: delivery.fulfillmentMethod === 'delivery' && delivery.state === 'Oyo' ? delivery.landmarkZone : undefined,
          city: delivery.fulfillmentMethod === 'pickup' ? 'Studio Pickup (Ibadan)' : delivery.city.trim(),
          address: delivery.fulfillmentMethod === 'pickup' ? `MOTION Studio Pickup — ${STUDIO_PICKUP.location}` : delivery.address.trim(),
          instructions: delivery.instructions.trim(),
        },
        items,
        discountCode: appliedPromo?.code || '',
      });

      saveRecentReceiptRef({
        orderNumber: result.order_number,
        token: result.receipt_token,
        reference: result.reference,
      });

      // Redirect customer to Paystack Hosted Checkout
      redirectedRef.current = true;
      window.location.href = result.authorization_url;
    } catch (err) {
      setSubmitError(err.message || 'Unable to initialize payment. Please try again.');
      toast(err.message || 'Payment initialization failed', 'error');
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="container-x pb-16 pt-32 md:pt-40">
        <EmptyState
          title="Your bag is empty"
          message="Add pieces to your bag to proceed to Paystack checkout."
          actionLabel="Explore catalog"
          actionTo="/shop"
        />
      </div>
    );
  }

  return (
    <div className="container-x pb-20 pt-28 md:pt-36">
      {/* Progress Steps */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-line pb-6">
        <div>
          <Link
            to="/shop"
            className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-muted transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Continue shopping
          </Link>
          <h1 className="display mt-3 text-5xl md:text-7xl">Checkout</h1>
        </div>

        <ol className="flex flex-wrap items-center gap-2 text-[0.65rem] uppercase tracking-[0.2em] sm:gap-4" aria-label="Checkout progress">
          <li className="flex items-center gap-1.5 text-emerald-400">
            <span className="flex h-5 w-5 items-center justify-center border border-emerald-500/40 bg-emerald-500/15 text-[0.6rem]">
              <Check className="h-3 w-3" />
            </span>
            Bag
          </li>
          <span className="text-line">/</span>
          <li className="flex items-center gap-1.5 font-semibold text-white">
            <span className="flex h-5 w-5 items-center justify-center bg-white text-[0.6rem] text-ink">2</span>
            Details & Delivery
          </li>
          <span className="text-line">/</span>
          <li className="flex items-center gap-1.5 text-muted">
            <span className="flex h-5 w-5 items-center justify-center border border-line text-[0.6rem]">3</span>
            Paystack Pay
          </li>
          <span className="text-line">/</span>
          <li className="flex items-center gap-1.5 text-muted">
            <span className="flex h-5 w-5 items-center justify-center border border-line text-[0.6rem]">4</span>
            Receipt
          </li>
        </ol>
      </div>

      <form onSubmit={handleSubmit} noValidate className="grid gap-10 lg:grid-cols-12 lg:gap-12">
        {/* Left: Customer & Delivery Form */}
        <div className="space-y-8 lg:col-span-7">
          {fieldErrors.cart && (
            <div className="flex items-start gap-3 border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300" role="alert">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{fieldErrors.cart}</span>
            </div>
          )}

          {/* Customer Details */}
          <section className="border border-line bg-surface p-6 md:p-8">
            <div className="mb-6 flex items-center justify-between border-b border-line pb-4">
              <div>
                <p className="eyebrow">Step 01</p>
                <h2 className="display mt-1 text-2xl md:text-3xl">Customer Information</h2>
              </div>
              <ShieldCheck className="h-5 w-5 text-muted" />
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="checkout-name" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                  Full Name *
                </label>
                <input
                  id="checkout-name"
                  type="text"
                  autoComplete="name"
                  required
                  placeholder="e.g. Chidi Okonkwo"
                  value={customer.fullName}
                  onChange={(e) => {
                    setCustomer((c) => ({ ...c, fullName: e.target.value }));
                    if (fieldErrors.fullName) setFieldErrors((fe) => ({ ...fe, fullName: '' }));
                  }}
                  className={`field ${fieldErrors.fullName ? '!border-red-500' : ''}`}
                />
                {fieldErrors.fullName && <p className="mt-1 text-xs text-red-400">{fieldErrors.fullName}</p>}
              </div>

              <div>
                <label htmlFor="checkout-email" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                  Email Address *
                </label>
                <input
                  id="checkout-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  value={customer.email}
                  onChange={(e) => {
                    setCustomer((c) => ({ ...c, email: e.target.value }));
                    if (fieldErrors.email) setFieldErrors((fe) => ({ ...fe, email: '' }));
                  }}
                  className={`field ${fieldErrors.email ? '!border-red-500' : ''}`}
                />
                {fieldErrors.email && <p className="mt-1 text-xs text-red-400">{fieldErrors.email}</p>}
              </div>

              <div>
                <label htmlFor="checkout-phone" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                  Phone Number *
                </label>
                <input
                  id="checkout-phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  placeholder="0801 234 5678"
                  value={customer.phone}
                  onChange={(e) => {
                    setCustomer((c) => ({ ...c, phone: e.target.value }));
                    if (fieldErrors.phone) setFieldErrors((fe) => ({ ...fe, phone: '' }));
                  }}
                  className={`field ${fieldErrors.phone ? '!border-red-500' : ''}`}
                />
                {fieldErrors.phone && <p className="mt-1 text-xs text-red-400">{fieldErrors.phone}</p>}
              </div>
            </div>
          </section>

          {/* Delivery Details or Studio Pickup */}
          <section className="border border-line bg-surface p-6 md:p-8">
            <div className="mb-6 flex items-center justify-between border-b border-line pb-4">
              <div>
                <p className="eyebrow">Step 02</p>
                <h2 className="display mt-1 text-2xl md:text-3xl">Delivery or Studio Pickup</h2>
              </div>
              {delivery.fulfillmentMethod === 'pickup' ? (
                <MapPin className="h-5 w-5 text-emerald-400" />
              ) : (
                <Truck className="h-5 w-5 text-muted" />
              )}
            </div>

            {/* Fulfillment Mode Toggle */}
            <div className="mb-6 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setDelivery((d) => ({ ...d, fulfillmentMethod: 'delivery' }))}
                aria-pressed={delivery.fulfillmentMethod === 'delivery'}
                className={`flex items-start gap-3 border p-4 text-left transition ${
                  delivery.fulfillmentMethod === 'delivery'
                    ? 'border-white bg-ink text-white ring-1 ring-white'
                    : 'border-line bg-ink/50 text-muted hover:border-accent hover:text-white'
                }`}
              >
                <Truck className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-white">Doorstep Delivery</p>
                  <p className="mt-1 text-[0.7rem] text-muted">Oyo from ₦1,500 · Nationwide dispatch</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDelivery((d) => ({ ...d, fulfillmentMethod: 'pickup' }));
                  setFieldErrors((fe) => ({ ...fe, state: '', city: '', address: '' }));
                }}
                aria-pressed={delivery.fulfillmentMethod === 'pickup'}
                className={`flex items-start gap-3 border p-4 text-left transition ${
                  delivery.fulfillmentMethod === 'pickup'
                    ? 'border-white bg-ink text-white ring-1 ring-white'
                    : 'border-line bg-ink/50 text-muted hover:border-accent hover:text-white'
                }`}
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-white">Pick Up at Studio</p>
                    <span className="bg-emerald-500 px-1.5 py-0.5 text-[0.56rem] font-bold uppercase tracking-wider text-ink">FREE</span>
                  </div>
                  <p className="mt-1 text-[0.7rem] text-muted">Collect in {STUDIO_PICKUP.location} · ₦0</p>
                </div>
              </button>
            </div>

            {delivery.fulfillmentMethod === 'pickup' ? (
              <div className="space-y-5">
                <div className="border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs leading-relaxed">
                  <p className="font-semibold uppercase tracking-wider text-emerald-300">
                    Studio Pickup Selected (₦0 Delivery Fee)
                  </p>
                  <p className="mt-1.5 text-white">
                    <strong>Studio Location:</strong> {STUDIO_PICKUP.location}
                  </p>
                  <p className="mt-1 text-muted">
                    Orders are typically <strong>{STUDIO_PICKUP.eta.toLowerCase()}</strong> of payment confirmation. We will reach out on{' '}
                    <strong className="text-white">{SITE.contact.phone}</strong> / WhatsApp with exact pickup directions once your piece is packed.
                  </p>
                </div>

                <div>
                  <label htmlFor="checkout-notes" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                    Preferred Pickup Day / Note (Optional)
                  </label>
                  <textarea
                    id="checkout-notes"
                    rows={2}
                    placeholder="e.g. Will pick up Friday afternoon or send a dispatch rider"
                    value={delivery.instructions}
                    onChange={(e) => setDelivery((d) => ({ ...d, instructions: e.target.value }))}
                    className="field"
                  />
                </div>
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="checkout-state" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                    State *
                  </label>
                  <select
                    id="checkout-state"
                    required
                    value={delivery.state}
                    onChange={(e) => {
                      setDelivery((d) => ({ ...d, state: e.target.value }));
                      if (fieldErrors.state) setFieldErrors((fe) => ({ ...fe, state: '' }));
                    }}
                    className={`field ${fieldErrors.state ? '!border-red-500' : ''}`}
                  >
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.state && <p className="mt-1 text-xs text-red-400">{fieldErrors.state}</p>}
                </div>

                <div>
                  <label htmlFor="checkout-city" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                    City / Landmark *
                  </label>
                  <input
                    id="checkout-city"
                    type="text"
                    autoComplete="address-level2"
                    required
                    placeholder={delivery.state === 'Oyo' ? 'e.g. Bodija, UI, Ring Road' : 'e.g. Lekki Phase 1'}
                    value={delivery.city}
                    onChange={(e) => {
                      setDelivery((d) => ({ ...d, city: e.target.value }));
                      if (fieldErrors.city) setFieldErrors((fe) => ({ ...fe, city: '' }));
                    }}
                    className={`field ${fieldErrors.city ? '!border-red-500' : ''}`}
                  />
                  {fieldErrors.city && <p className="mt-1 text-xs text-red-400">{fieldErrors.city}</p>}
                </div>

                {delivery.state === 'Oyo' && (
                  <div className="sm:col-span-2">
                    <span className="mb-2 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                      Oyo State Landmark Distance (₦1,500 – ₦4,000) *
                    </span>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {OYO_LANDMARK_ZONES.map((z) => {
                        const active = delivery.landmarkZone === z.id;
                        return (
                          <button
                            key={z.id}
                            type="button"
                            onClick={() => setDelivery((d) => ({ ...d, landmarkZone: z.id }))}
                            aria-pressed={active}
                            className={`flex flex-col justify-between border p-3.5 text-left transition ${
                              active
                                ? 'border-white bg-ink text-white ring-1 ring-white'
                                : 'border-line bg-ink/50 text-muted hover:border-accent hover:text-white'
                            }`}
                          >
                            <div>
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-semibold uppercase tracking-wider text-white">
                                  {formatPrice(z.fee)}
                                </span>
                                <span className="text-[0.6rem] uppercase tracking-wider text-muted">{z.eta}</span>
                              </div>
                              <p className="mt-1.5 text-xs font-medium text-white">{z.shortLabel}</p>
                            </div>
                            <p className="mt-1.5 text-[0.68rem] leading-snug text-muted">{z.examples}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label htmlFor="checkout-address" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                    Full Delivery Address *
                  </label>
                  <input
                    id="checkout-address"
                    type="text"
                    autoComplete="street-address"
                    required
                    placeholder="House number, street name, estate or landmark"
                    value={delivery.address}
                    onChange={(e) => {
                      setDelivery((d) => ({ ...d, address: e.target.value }));
                      if (fieldErrors.address) setFieldErrors((fe) => ({ ...fe, address: '' }));
                    }}
                    className={`field ${fieldErrors.address ? '!border-red-500' : ''}`}
                  />
                  {fieldErrors.address && <p className="mt-1 text-xs text-red-400">{fieldErrors.address}</p>}
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="checkout-notes" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                    Delivery Instructions (Optional)
                  </label>
                  <textarea
                    id="checkout-notes"
                    rows={2}
                    placeholder="Gate code, preferred delivery time, or drop-off note"
                    value={delivery.instructions}
                    onChange={(e) => setDelivery((d) => ({ ...d, instructions: e.target.value }))}
                    className="field"
                  />
                </div>
              </div>
            )}

            {(delivery.fulfillmentMethod === 'pickup' || delivery.state) && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border border-line bg-ink/70 px-4 py-3 text-xs">
                <span className="text-muted">
                  Fulfilment: <strong className="text-white">{deliveryEstimate.zone}</strong> ({deliveryEstimate.eta})
                </span>
                <span className="font-semibold text-white">
                  {deliveryFee === 0 ? 'FREE' : formatPrice(deliveryFee)}
                </span>
              </div>
            )}
          </section>
        </div>

        {/* Right: Order Summary & Pay Now */}
        <aside className="lg:col-span-5">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="border border-line bg-surface p-6 md:p-8 lg:sticky lg:top-28"
          >
            <div className="mb-5 flex items-baseline justify-between border-b border-line pb-4">
              <h2 className="display text-2xl">Order Summary</h2>
              <span className="text-xs uppercase tracking-widest text-muted">
                {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
              </span>
            </div>

            {/* Item list */}
            <ul className="max-h-80 divide-y divide-line overflow-y-auto pr-1">
              {enrichedItems.map((item) => (
                <li key={item.key} className="flex gap-3.5 py-4">
                  <div className="h-20 w-16 shrink-0 overflow-hidden border border-line bg-white">
                    <SafeImage src={item.image} alt={item.name} label={item.name} className="h-full w-full object-contain p-1" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold uppercase tracking-wider text-white">{item.name}</p>
                    <p className="mt-1 text-[0.7rem] text-muted">
                      {[
                        item.size ? `Size: ${item.size}` : null,
                        item.color ? `Colour: ${item.color}` : null,
                        `Qty: ${item.quantity}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="mt-1.5 flex items-baseline justify-between text-xs">
                      <span className="text-muted">{formatPrice(item.livePrice)} each</span>
                      <span className="font-medium text-white">{formatPrice(item.livePrice * item.quantity)}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {/* Promo / Discount Code */}
            <div className="mt-5 border-t border-line pt-5">
              <label htmlFor="promo-code" className="mb-2 flex items-center gap-1.5 text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                <Tag className="h-3 w-3" /> Discount Code
              </label>
              {appliedPromo ? (
                <div className="flex items-center justify-between border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
                  <span className="text-emerald-300">
                    <strong>{appliedPromo.code}</strong> applied (−{formatPrice(appliedPromo.discount_amount)})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedPromo(null);
                      setPromoInput('');
                    }}
                    className="text-[0.65rem] uppercase tracking-wider text-muted underline hover:text-white"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    id="promo-code"
                    type="text"
                    placeholder="Enter code (optional)"
                    value={promoInput}
                    onChange={(e) => {
                      setPromoInput(e.target.value.toUpperCase());
                      if (promoError) setPromoError('');
                    }}
                    className="field !py-2.5 text-xs uppercase"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    disabled={promoBusy || !promoInput.trim()}
                    className="shrink-0 border border-line bg-ink px-4 text-[0.68rem] uppercase tracking-[0.2em] text-white transition hover:border-white disabled:opacity-40"
                  >
                    {promoBusy ? 'Checking…' : 'Apply'}
                  </button>
                </div>
              )}
              {promoError && <p className="mt-1.5 text-xs text-red-400">{promoError}</p>}
            </div>

            {/* Totals Breakdown */}
            <div className="mt-5 space-y-2.5 border-t border-line pt-5 text-sm">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span className="text-white">{formatPrice(effectiveSubtotal)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>
                  {delivery.fulfillmentMethod === 'pickup' ? 'Studio Pickup (Ibadan)' : `Delivery (${delivery.state})`}
                </span>
                <span className="text-white">
                  {deliveryFee === 0 ? 'FREE' : formatPrice(deliveryFee)}
                </span>
              </div>
              {delivery.fulfillmentMethod === 'delivery' && effectiveSubtotal < FREE_SHIPPING_THRESHOLD && (
                <p className="text-[0.68rem] text-muted">
                  Add {formatPrice(FREE_SHIPPING_THRESHOLD - effectiveSubtotal)} more to unlock free nationwide shipping.
                </p>
              )}
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-400">
                  <span>Discount ({appliedPromo?.code})</span>
                  <span>−{formatPrice(discountAmount)}</span>
                </div>
              )}
              <div className="flex items-baseline justify-between border-t border-line pt-4">
                <span className="eyebrow !text-white">Total Amount</span>
                <span className="display text-3xl text-white">{formatPrice(finalTotal)}</span>
              </div>
            </div>

            {submitError && (
              <div className="mt-5 flex items-start gap-2.5 border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300" role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-6 flex min-h-13 w-full items-center justify-center gap-2.5 bg-white px-6 py-4 text-[0.75rem] font-semibold uppercase tracking-[0.22em] text-ink transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Initializing Paystack…
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  Pay Now — {formatPrice(finalTotal)}
                </>
              )}
            </button>

            <div className="mt-4 flex items-center justify-center gap-2 text-[0.68rem] uppercase tracking-[0.18em] text-muted">
              <CreditCard className="h-3.5 w-3.5" />
              <span>Secured by Paystack · NGN Cards, Transfer & USSD</span>
            </div>

            <div className="mt-4 border-t border-line pt-4 text-center">
              <button
                type="button"
                onClick={() => checkoutViaWhatsApp(items)}
                className="text-[0.65rem] uppercase tracking-[0.2em] text-muted underline hover:text-white"
              >
                Need help? Order via WhatsApp Concierge instead
              </button>
            </div>
          </motion.div>
        </aside>
      </form>
    </div>
  );
}
