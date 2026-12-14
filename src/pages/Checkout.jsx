import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePageReturn } from '../utils/usePageReturn';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Tag,
  Truck,
} from 'lucide-react';
import { SITE } from '../config/site';
import { useCart } from '../context/CartContext';
import { useCatalog } from '../context/CatalogContext';
import { useUI } from '../context/UIContext';
import { formatPrice, getBookingState, getEffectiveProductPricing, resolveColorImage } from '../utils/format';
import {
  FREE_SHIPPING_THRESHOLD,
  STUDIO_PICKUP,
} from '../config/shipping';
import {
  fetchDeliveryStates,
  fetchStateLocationHierarchy,
  reportUnlistedNeighbourhood,
  resolveLocationPricing,
} from '../services/locations';
import SearchableSelect from '../components/ui/SearchableSelect';
import PriceDisplay from '../components/ui/PriceDisplay';
import {
  initializeOrderPayment,
  saveRecentReceiptRef,
  validateDiscountCode,
} from '../services/api';
import { buildDeliveryQuoteMessage, buildWhatsAppUrl, checkoutViaWhatsApp } from '../utils/whatsapp';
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
    country: 'Nigeria',
    stateId: '',
    cityId: '',
    lgaId: '',
    neighbourhoodId: '',
    isUnlistedNeighbourhood: false,
    unlistedNeighbourhood: '',
    nearestBusStop: '',
    address: '',
    instructions: '',
  });

  // Dynamic hierarchical location state loaded from PostgreSQL
  const [statesList, setStatesList] = useState([]);
  const [statesLoading, setStatesLoading] = useState(true);
  const [locationsError, setLocationsError] = useState('');
  const [stateHierarchy, setStateHierarchy] = useState({
    cities: [],
    lgas: [],
    cityLgas: [],
    neighbourhoods: [],
  });
  const [hierarchyLoading, setHierarchyLoading] = useState(false);

  // Unlisted neighbourhood reporting state
  const [reportBusy, setReportBusy] = useState(false);
  const [reportMessage, setReportMessage] = useState('');
  const [reportError, setReportError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (delivery.country !== 'Nigeria') {
      setStatesList([]);
      setStatesLoading(false);
      return undefined;
    }
    setStatesLoading(true);
    setLocationsError('');
    fetchDeliveryStates('Nigeria')
      .then((rows) => {
        if (cancelled) return;
        setStatesList(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        setLocationsError(err.message || 'Unable to load delivery states.');
      })
      .finally(() => {
        if (!cancelled) setStatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [delivery.country]);

  useEffect(() => {
    let cancelled = false;
    if (!delivery.stateId || delivery.country !== 'Nigeria') {
      setStateHierarchy({ cities: [], lgas: [], cityLgas: [], neighbourhoods: [] });
      setHierarchyLoading(false);
      return undefined;
    }
    setHierarchyLoading(true);
    setLocationsError('');
    fetchStateLocationHierarchy(delivery.stateId)
      .then((res) => {
        if (cancelled) return;
        setStateHierarchy(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setLocationsError(err.message || 'Unable to load state cities and LGAs.');
      })
      .finally(() => {
        if (!cancelled) setHierarchyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [delivery.stateId, delivery.country]);

  const selectedState = useMemo(
    () => statesList.find((s) => s.id === delivery.stateId) || null,
    [statesList, delivery.stateId],
  );
  // Show ALL cities in the selected state (active options listed first; inactive locations remain selectable as "On Quote")
  const visibleCities = useMemo(
    () =>
      [...stateHierarchy.cities].sort(
        (a, b) => Number(b.is_active !== false) - Number(a.is_active !== false),
      ),
    [stateHierarchy.cities],
  );

  const selectedCity = useMemo(
    () => stateHierarchy.cities.find((c) => c.id === delivery.cityId) || null,
    [stateHierarchy.cities, delivery.cityId],
  );

  // Show ALL LGAs belonging to the selected City (active first; inactive LGAs remain selectable as "On Quote")
  const filteredLgas = useMemo(() => {
    if (!delivery.cityId) return [];
    const linkedIds = new Set(
      stateHierarchy.cityLgas
        .filter((cl) => cl.city_id === delivery.cityId)
        .map((cl) => cl.lga_id),
    );
    const matching = linkedIds.size === 0
      ? stateHierarchy.lgas
      : stateHierarchy.lgas.filter((l) => linkedIds.has(l.id));
    return [...matching].sort(
      (a, b) => Number(b.is_active !== false) - Number(a.is_active !== false),
    );
  }, [delivery.cityId, stateHierarchy.cityLgas, stateHierarchy.lgas]);

  const selectedLga = useMemo(
    () => filteredLgas.find((l) => l.id === delivery.lgaId) || null,
    [filteredLgas, delivery.lgaId],
  );

  // Show ALL neighbourhoods belonging to the selected City & LGA (active with price first; inactive as "On Quote")
  const filteredNeighbourhoods = useMemo(() => {
    if (!delivery.cityId || !delivery.lgaId) return [];
    const matching = stateHierarchy.neighbourhoods.filter(
      (n) => n.city_id === delivery.cityId && n.lga_id === delivery.lgaId,
    );
    return [...matching].sort(
      (a, b) => Number(b.is_active !== false) - Number(a.is_active !== false),
    );
  }, [delivery.cityId, delivery.lgaId, stateHierarchy.neighbourhoods]);

  const selectedNeighbourhood = useMemo(
    () => filteredNeighbourhoods.find((n) => n.id === delivery.neighbourhoodId) || null,
    [filteredNeighbourhoods, delivery.neighbourhoodId],
  );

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
      const pricing = getEffectiveProductPricing(live || item);
      const colorIdx = live?.colors?.findIndex((c) => c.name === item.color) ?? -1;
      const colorObj = colorIdx >= 0 ? live.colors[colorIdx] : null;
      const image = (live && colorObj ? resolveColorImage(live, colorObj, colorIdx) : null) || item.image;
      return {
        ...item,
        image,
        liveProduct: live || item,
        livePrice: pricing.effectivePrice,
        liveStock: live ? live.stock : item.maxStock,
        booking: live ? getBookingState(live) : null,
      };
    });
  }, [items, products]);

  const effectiveSubtotal = useMemo(
    () => enrichedItems.reduce((sum, i) => sum + Number(i.livePrice) * i.quantity, 0),
    [enrichedItems],
  );

  const pricing = useMemo(
    () =>
      resolveLocationPricing({
        fulfillmentMethod: delivery.fulfillmentMethod,
        country: delivery.country,
        state: selectedState,
        city: selectedCity,
        lga: selectedLga,
        neighbourhood: selectedNeighbourhood,
        isUnlistedNeighbourhood: delivery.isUnlistedNeighbourhood,
        subtotal: effectiveSubtotal,
      }),
    [
      delivery.fulfillmentMethod,
      delivery.country,
      selectedState,
      selectedCity,
      selectedLga,
      selectedNeighbourhood,
      delivery.isUnlistedNeighbourhood,
      effectiveSubtotal,
    ],
  );
  const deliveryFee = pricing.fee;
  const discountAmount = appliedPromo ? Number(appliedPromo.discount_amount || 0) : 0;
  const finalTotal = Math.max(0, effectiveSubtotal + deliveryFee - discountAmount);

  const quoteLocation = useMemo(
    () => ({
      country: delivery.country,
      state: selectedState?.name || '',
      city: selectedCity?.name || '',
      lga: selectedLga?.name || '',
      neighbourhood: delivery.isUnlistedNeighbourhood
        ? delivery.unlistedNeighbourhood.trim()
        : selectedNeighbourhood?.name || '',
      nearestBusStop: delivery.nearestBusStop.trim(),
      address: delivery.address.trim(),
      instructions: delivery.instructions.trim(),
    }),
    [
      delivery.country,
      delivery.isUnlistedNeighbourhood,
      delivery.unlistedNeighbourhood,
      delivery.nearestBusStop,
      delivery.address,
      delivery.instructions,
      selectedState,
      selectedCity,
      selectedLga,
      selectedNeighbourhood,
    ],
  );

  const quoteMessage = useMemo(
    () =>
      buildDeliveryQuoteMessage({
        items: enrichedItems,
        subtotal: effectiveSubtotal,
        discountAmount,
        discountCode: appliedPromo?.code || '',
        customer: {
          fullName: customer.fullName.trim(),
          phone: customer.phone.trim(),
          email: customer.email.trim(),
        },
        location: quoteLocation,
      }),
    [enrichedItems, effectiveSubtotal, discountAmount, appliedPromo, customer, quoteLocation],
  );

  const customDoorstepQuoteMessage = useMemo(
    () =>
      buildDeliveryQuoteMessage({
        items: enrichedItems,
        subtotal: effectiveSubtotal,
        discountAmount,
        discountCode: appliedPromo?.code || '',
        customer: {
          fullName: customer.fullName.trim(),
          phone: customer.phone.trim(),
          email: customer.email.trim(),
        },
        location: quoteLocation,
        customDoorstep: true,
      }),
    [enrichedItems, effectiveSubtotal, discountAmount, appliedPromo, customer, quoteLocation],
  );

  const copyQuoteToClipboard = (msg, sourceLabel = 'Snapchat') => {
    try {
      navigator.clipboard?.writeText(msg);
      toast(`Order & delivery details copied for ${sourceLabel}`);
    } catch {
      toast('Select and copy your order details from the summary if clipboard is blocked', 'info');
    }
  };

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
      if (delivery.country !== 'Nigeria') {
        errs.country = 'Automated checkout currently supports Nigeria only.';
      }
      if (!selectedState) errs.state = 'Select your delivery state.';
      if (selectedState && !selectedCity) errs.city = 'Select your city or town.';
      if (selectedCity && !selectedLga) errs.lga = 'Select your Local Government Area (LGA).';
      if (delivery.isUnlistedNeighbourhood) {
        if (delivery.unlistedNeighbourhood.trim().length < 2) {
          errs.neighbourhood = 'Enter the name of your unlisted neighbourhood.';
        }
      } else if (selectedLga && !selectedNeighbourhood) {
        errs.neighbourhood = 'Select your area / neighbourhood (or report an unlisted area).';
      }
      if (!pricing.isCovered) {
        errs.coverage = pricing.coverageReason || 'Selected location is outside current delivery coverage.';
      }
      if (delivery.nearestBusStop.trim().length < 2) {
        errs.nearestBusStop = 'Enter your nearest bus stop, junction or popular landmark.';
      }
      if (delivery.address.trim().length < 5) {
        errs.address = 'Enter your full house delivery address.';
      }
    }

    const incomplete = items.find((i) => (i.sizes?.length && !i.size) || (i.colors?.length && !i.color));
    if (incomplete) {
      errs.cart = `Select a size and colour for "${incomplete.name}" in your bag before checking out.`;
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleReportUnlisted = async () => {
    setReportError('');
    setReportMessage('');
    if (!selectedState || !selectedCity || !selectedLga) {
      setReportError('Please select your State, City, and LGA before reporting an unlisted neighbourhood.');
      return;
    }
    if (delivery.unlistedNeighbourhood.trim().length < 2) {
      setReportError('Enter your neighbourhood name first (at least 2 characters).');
      return;
    }
    setReportBusy(true);
    try {
      await reportUnlistedNeighbourhood({
        country: delivery.country,
        stateId: selectedState.id,
        cityId: selectedCity.id,
        lgaId: selectedLga.id,
        stateName: selectedState.name,
        cityName: selectedCity.name,
        lgaName: selectedLga.name,
        neighbourhoodName: delivery.unlistedNeighbourhood.trim(),
        nearestBusStop: delivery.nearestBusStop.trim(),
        customerEmail: customer.email.trim(),
        notes: delivery.instructions.trim(),
      });
      setReportMessage(
        `Thanks! "${delivery.unlistedNeighbourhood.trim()}" (${selectedLga.name}, ${selectedCity.name}) has been logged for our logistics team to price and activate.`,
      );
      toast('Unlisted neighbourhood reported');
    } catch (err) {
      setReportError(err.message || 'Could not submit unlisted neighbourhood right now.');
    } finally {
      setReportBusy(false);
    }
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
        delivery:
          delivery.fulfillmentMethod === 'pickup'
            ? {
                fulfillmentMethod: 'pickup',
                country: 'Nigeria',
                state: 'Oyo',
                city: 'Studio Pickup (Ibadan)',
                lga: 'Ido',
                neighbourhood: 'Kuola',
                nearestBusStop: '',
                address: `MOTION Studio Pickup — ${STUDIO_PICKUP.location}`,
                instructions: delivery.instructions.trim(),
              }
            : {
                fulfillmentMethod: 'delivery',
                country: delivery.country,
                stateId: selectedState?.id,
                cityId: selectedCity?.id,
                lgaId: selectedLga?.id,
                neighbourhoodId: selectedNeighbourhood?.id,
                state: selectedState?.name || '',
                city: selectedCity?.name || '',
                lga: selectedLga?.name || '',
                neighbourhood: selectedNeighbourhood?.name || '',
                nearestBusStop: delivery.nearestBusStop.trim(),
                address: delivery.address.trim(),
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
                  <p className="text-xs font-semibold uppercase tracking-wider text-white">Delivery / Driver Hub</p>
                  <p className="mt-1 text-[0.7rem] text-muted">Oyo from ₦2,000 · Lagos, Ogun &amp; Osun ₦6,000</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDelivery((d) => ({ ...d, fulfillmentMethod: 'pickup' }));
                  setFieldErrors((fe) => ({
                    ...fe,
                    country: '',
                    state: '',
                    city: '',
                    lga: '',
                    neighbourhood: '',
                    coverage: '',
                    nearestBusStop: '',
                    address: '',
                  }));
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
              <div className="space-y-5">
                {locationsError && (
                  <div className="flex items-start gap-2.5 border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{locationsError}</span>
                  </div>
                )}

                <div className="grid gap-5 sm:grid-cols-2">
                  {/* 1. Country */}
                  <div>
                    <SearchableSelect
                      id="checkout-country"
                      label="1. Country"
                      required
                      value={delivery.country}
                      placeholder="Select country"
                      searchPlaceholder="Search country…"
                      options={[
                        { value: 'Nigeria', label: 'Nigeria', badge: 'NGN Delivery' },
                        { value: 'International', label: 'Outside Nigeria (International)', badge: 'Quote Only', muted: true },
                      ]}
                      onChange={(nextCountry) => {
                        setDelivery((d) => ({
                          ...d,
                          country: nextCountry,
                          stateId: '',
                          cityId: '',
                          lgaId: '',
                          neighbourhoodId: '',
                          isUnlistedNeighbourhood: false,
                          unlistedNeighbourhood: '',
                        }));
                        setReportMessage('');
                        setReportError('');
                        setFieldErrors((fe) => ({ ...fe, country: '', state: '', city: '', lga: '', neighbourhood: '', coverage: '' }));
                      }}
                      error={fieldErrors.country}
                    />
                  </div>

                  {/* 2. State */}
                  <div>
                    <SearchableSelect
                      id="checkout-state"
                      label="2. State"
                      required
                      disabled={delivery.country !== 'Nigeria'}
                      loading={statesLoading}
                      value={delivery.stateId}
                      placeholder={delivery.country === 'Nigeria' ? 'Search all 36 states + FCT…' : 'Nigeria only'}
                      searchPlaceholder="Search state or FCT…"
                      emptyText="No matching state found."
                      options={statesList.map((st) => ({
                        value: st.id,
                        label: st.name,
                        badge: st.is_active
                          ? st.name !== 'Oyo' && st.default_zone?.delivery_fee
                            ? `Hub · ${formatPrice(st.default_zone.delivery_fee)}`
                            : 'Active'
                          : 'On Quote',
                        muted: !st.is_active,
                      }))}
                      onChange={(nextStateId) => {
                        setDelivery((d) => ({
                          ...d,
                          stateId: nextStateId,
                          cityId: '',
                          lgaId: '',
                          neighbourhoodId: '',
                          isUnlistedNeighbourhood: false,
                          unlistedNeighbourhood: '',
                        }));
                        setReportMessage('');
                        setReportError('');
                        setFieldErrors((fe) => ({ ...fe, state: '', city: '', lga: '', neighbourhood: '', coverage: '' }));
                      }}
                      error={fieldErrors.state}
                    />
                  </div>

                  {/* 3. City / Town */}
                  <div>
                    <SearchableSelect
                      id="checkout-city"
                      label="3. City / Town"
                      required
                      disabled={!delivery.stateId || hierarchyLoading || delivery.country !== 'Nigeria'}
                      loading={hierarchyLoading}
                      value={delivery.cityId}
                      placeholder={
                        !delivery.stateId
                          ? 'Select a State first…'
                          : visibleCities.length === 0
                            ? 'No cities configured yet'
                            : 'Search city or town…'
                      }
                      searchPlaceholder="Search city or town…"
                      emptyText="No matching city in this state."
                      options={visibleCities.map((c) => ({
                        value: c.id,
                        label: c.name,
                        badge: c.is_active
                          ? selectedState?.name !== 'Oyo' && c.default_zone?.delivery_fee
                            ? `Hub · ${formatPrice(c.default_zone.delivery_fee)}`
                            : 'Active'
                          : 'On Quote',
                        muted: !c.is_active,
                      }))}
                      onChange={(nextCityId) => {
                        setDelivery((d) => ({
                          ...d,
                          cityId: nextCityId,
                          lgaId: '',
                          neighbourhoodId: '',
                          isUnlistedNeighbourhood: false,
                          unlistedNeighbourhood: '',
                        }));
                        setReportMessage('');
                        setReportError('');
                        setFieldErrors((fe) => ({ ...fe, city: '', lga: '', neighbourhood: '', coverage: '' }));
                      }}
                      error={fieldErrors.city}
                    />
                  </div>

                  {/* 4. Local Government Area (LGA) */}
                  <div>
                    <SearchableSelect
                      id="checkout-lga"
                      label="4. Local Government Area (LGA)"
                      required
                      disabled={!delivery.cityId || hierarchyLoading}
                      loading={hierarchyLoading}
                      value={delivery.lgaId}
                      placeholder={
                        !delivery.cityId
                          ? 'Select a City / Town first…'
                          : filteredLgas.length === 0
                            ? 'No LGAs linked'
                            : 'Search LGA…'
                      }
                      searchPlaceholder="Search LGA…"
                      emptyText="No matching LGA for this city."
                      options={filteredLgas.map((l) => ({
                        value: l.id,
                        label: l.name,
                        badge: l.is_active ? undefined : 'On Quote',
                        muted: !l.is_active,
                      }))}
                      onChange={(nextLgaId) => {
                        setDelivery((d) => ({
                          ...d,
                          lgaId: nextLgaId,
                          neighbourhoodId: '',
                          isUnlistedNeighbourhood: false,
                          unlistedNeighbourhood: '',
                        }));
                        setReportMessage('');
                        setReportError('');
                        setFieldErrors((fe) => ({ ...fe, lga: '', neighbourhood: '', coverage: '' }));
                      }}
                      error={fieldErrors.lga}
                    />
                  </div>

                  {/* 5. Area / Neighbourhood */}
                  <div className="sm:col-span-2">
                    <SearchableSelect
                      id="checkout-neighbourhood"
                      label="5. Area / Neighbourhood"
                      required
                      disabled={!delivery.lgaId || hierarchyLoading}
                      value={delivery.isUnlistedNeighbourhood ? '' : delivery.neighbourhoodId}
                      placeholder={
                        !delivery.lgaId
                          ? 'Select an LGA first…'
                          : delivery.isUnlistedNeighbourhood
                            ? `Unlisted: ${delivery.unlistedNeighbourhood || 'Enter below'}`
                            : filteredNeighbourhoods.length === 0
                              ? 'No areas listed yet — click to report/enter area'
                              : 'Search neighbourhood or area…'
                      }
                      searchPlaceholder="Search area / neighbourhood…"
                      emptyText="Area not found below? Report an unlisted neighbourhood."
                      options={filteredNeighbourhoods.map((n) => {
                        const areaFee =
                          n.delivery_fee !== null && n.delivery_fee !== undefined
                            ? Number(n.delivery_fee)
                            : Number(n.zone?.delivery_fee || 0);
                        const effectiveAreaFee = effectiveSubtotal >= FREE_SHIPPING_THRESHOLD ? 0 : areaFee;
                        const active = n.is_active !== false && (!n.zone || n.zone.is_active !== false || n.delivery_fee !== null);
                        return {
                          value: n.id,
                          label: n.name,
                          sublabel: n.zone?.name ? `${n.zone.name}${n.eta_text || n.zone.eta_text ? ` · ${n.eta_text || n.zone.eta_text}` : ''}` : undefined,
                          badge: active ? (effectiveAreaFee === 0 ? 'FREE' : formatPrice(effectiveAreaFee)) : 'On Quote',
                          muted: !active,
                        };
                      })}
                      onChange={(nextAreaId) => {
                        setDelivery((d) => ({
                          ...d,
                          neighbourhoodId: nextAreaId,
                          isUnlistedNeighbourhood: false,
                          unlistedNeighbourhood: '',
                        }));
                        setReportMessage('');
                        setReportError('');
                        setFieldErrors((fe) => ({ ...fe, neighbourhood: '', coverage: '' }));
                      }}
                      actionLabel="+ My neighbourhood isn't listed — Enter / Report unlisted area"
                      onAction={(typedQuery) => {
                        setDelivery((d) => ({
                          ...d,
                          neighbourhoodId: '',
                          isUnlistedNeighbourhood: true,
                          unlistedNeighbourhood: typedQuery || d.unlistedNeighbourhood,
                        }));
                        setReportMessage('');
                        setReportError('');
                        setFieldErrors((fe) => ({ ...fe, neighbourhood: '', coverage: '' }));
                      }}
                      error={fieldErrors.neighbourhood}
                    />

                    {delivery.lgaId && !delivery.isUnlistedNeighbourhood && (
                      <button
                        type="button"
                        onClick={() => {
                          setDelivery((d) => ({
                            ...d,
                            neighbourhoodId: '',
                            isUnlistedNeighbourhood: true,
                          }));
                          setFieldErrors((fe) => ({ ...fe, neighbourhood: '', coverage: '' }));
                        }}
                        className="mt-2 text-[0.68rem] uppercase tracking-[0.16em] text-muted underline transition hover:text-white"
                      >
                        Can&apos;t find your area? Enter &amp; report an unlisted neighbourhood
                      </button>
                    )}
                  </div>

                  {/* Unlisted Neighbourhood Input & Report Action */}
                  {delivery.isUnlistedNeighbourhood && (
                    <div className="sm:col-span-2 border border-amber-500/35 bg-amber-500/10 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-amber-200">
                          Report Unlisted Neighbourhood
                        </p>
                        {filteredNeighbourhoods.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDelivery((d) => ({
                                ...d,
                                isUnlistedNeighbourhood: false,
                                unlistedNeighbourhood: '',
                              }))
                            }
                            className="text-[0.65rem] uppercase tracking-wider text-muted underline hover:text-white"
                          >
                            Back to listed areas
                          </button>
                        )}
                      </div>

                      <div className="flex flex-col gap-2.5 sm:flex-row">
                        <input
                          id="checkout-unlisted-neighbourhood"
                          type="text"
                          placeholder="Enter your neighbourhood / estate name"
                          value={delivery.unlistedNeighbourhood}
                          onChange={(e) => {
                            setDelivery((d) => ({ ...d, unlistedNeighbourhood: e.target.value }));
                            if (fieldErrors.neighbourhood) setFieldErrors((fe) => ({ ...fe, neighbourhood: '' }));
                          }}
                          className="field flex-1"
                        />
                        <button
                          type="button"
                          onClick={handleReportUnlisted}
                          disabled={reportBusy}
                          className="shrink-0 border border-white bg-white px-4 py-2.5 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-ink transition hover:bg-accent disabled:opacity-50"
                        >
                          {reportBusy ? 'Reporting…' : 'Report Neighbourhood'}
                        </button>
                      </div>

                      {reportError && <p className="text-xs text-red-400">{reportError}</p>}
                      {reportMessage && (
                        <p className="flex items-start gap-1.5 text-xs text-emerald-300">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{reportMessage}</span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Driver Pickup Hub Callout (for Lagos, Ogun, Osun single driver hub states) */}
                  {pricing.isCovered && selectedState && selectedState.name !== 'Oyo' && selectedNeighbourhood && (
                    <div className="sm:col-span-2 border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs space-y-2">
                      <p className="font-semibold uppercase tracking-wider text-emerald-300">
                        Inter-State Driver Pickup Hub ({formatPrice(deliveryFee)})
                      </p>
                      <p className="leading-relaxed text-white">
                        Drivers from Oyo State drop orders for <strong>{selectedState.name}</strong> at{' '}
                        <strong>{selectedNeighbourhood.name}</strong> ({selectedCity?.name}). Need doorstep delivery or a custom drop-off instead? Text us for a quote:
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={buildWhatsAppUrl(customDoorstepQuoteMessage)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 border border-line bg-ink px-3 py-1.5 text-[0.65rem] uppercase tracking-wider text-white hover:border-white"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp Quote
                        </a>
                        <a
                          href={SITE.social.snapchat}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => copyQuoteToClipboard(customDoorstepQuoteMessage, 'Snapchat')}
                          className="inline-flex items-center gap-1.5 border border-line bg-ink px-3 py-1.5 text-[0.65rem] uppercase tracking-wider text-white hover:border-white"
                        >
                          Snapchat (@diles_22)
                        </a>
                        <button
                          type="button"
                          onClick={() => copyQuoteToClipboard(customDoorstepQuoteMessage, 'paste')}
                          className="inline-flex items-center gap-1.5 border border-line bg-ink px-3 py-1.5 text-[0.65rem] uppercase tracking-wider text-muted hover:border-white hover:text-white"
                        >
                          <Copy className="h-3.5 w-3.5" /> Copy Details
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Delivery on Quote Warning (Other States / Unlisted / International) */}
                  {!pricing.isCovered && (
                    <div className="sm:col-span-2 border border-amber-500/45 bg-amber-500/10 p-4 text-xs space-y-3" role="status">
                      <div className="flex items-start gap-2.5 text-amber-200">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <div className="space-y-1">
                          <p className="font-semibold uppercase tracking-wider text-white">Delivery on Quote — Text Us on WhatsApp or Snapchat</p>
                          <p className="leading-relaxed text-amber-100/90">{pricing.coverageReason}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2.5">
                        <a
                          href={buildWhatsAppUrl(quoteMessage)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 border border-white bg-white px-3.5 py-2 text-[0.65rem] font-semibold uppercase tracking-wider text-ink hover:bg-accent"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> Text on WhatsApp
                        </a>
                        <a
                          href={SITE.social.snapchat}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => copyQuoteToClipboard(quoteMessage, 'Snapchat')}
                          className="inline-flex items-center gap-1.5 border border-white bg-ink px-3.5 py-2 text-[0.65rem] font-semibold uppercase tracking-wider text-white hover:bg-surface"
                        >
                          Text on Snapchat (@diles_22)
                        </a>
                        <button
                          type="button"
                          onClick={() => copyQuoteToClipboard(quoteMessage, 'Snapchat / chat')}
                          className="inline-flex items-center gap-1.5 border border-line bg-ink px-3.5 py-2 text-[0.65rem] uppercase tracking-wider text-white hover:border-white"
                        >
                          <Copy className="h-3.5 w-3.5" /> Copy Order Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDelivery((d) => ({ ...d, fulfillmentMethod: 'pickup' }));
                            setFieldErrors({});
                          }}
                          className="border border-line bg-ink px-3.5 py-2 text-[0.65rem] uppercase tracking-wider text-muted hover:border-white hover:text-white"
                        >
                          Switch to Studio Pickup (FREE)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 6. Nearest Bus Stop (Free-Text Input Only — NO Dropdown) */}
                  <div className="sm:col-span-2">
                    <label htmlFor="checkout-bus-stop" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                      6. Nearest Bus Stop / Landmark *
                    </label>
                    <input
                      id="checkout-bus-stop"
                      type="text"
                      required
                      placeholder="e.g. Ring Road Total Filling Station, Admiralty Junction, Berger Bus Stop"
                      value={delivery.nearestBusStop}
                      onChange={(e) => {
                        setDelivery((d) => ({ ...d, nearestBusStop: e.target.value }));
                        if (fieldErrors.nearestBusStop) setFieldErrors((fe) => ({ ...fe, nearestBusStop: '' }));
                      }}
                      className={`field ${fieldErrors.nearestBusStop ? '!border-red-500' : ''}`}
                    />
                    {fieldErrors.nearestBusStop && <p className="mt-1 text-xs text-red-400">{fieldErrors.nearestBusStop}</p>}
                  </div>

                  {/* 7. Full House Address */}
                  <div className="sm:col-span-2">
                    <label htmlFor="checkout-address" className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                      7. Full House Address *
                    </label>
                    <input
                      id="checkout-address"
                      type="text"
                      autoComplete="street-address"
                      required
                      placeholder="House / plot number, street name, apartment or estate"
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
              </div>
            )}

            {(delivery.fulfillmentMethod === 'pickup' || (selectedState && selectedNeighbourhood && pricing.isCovered)) && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border border-line bg-ink/70 px-4 py-3 text-xs">
                <span className="text-muted">
                  Fulfilment: <strong className="text-white">{pricing.zoneName}</strong> ({pricing.eta})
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
                      <span className="text-muted">
                        <PriceDisplay product={item.liveProduct} priceClassName="text-muted" /> each
                      </span>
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
                  {delivery.fulfillmentMethod === 'pickup'
                    ? 'Studio Pickup (Ibadan)'
                    : selectedNeighbourhood && selectedState
                      ? `Delivery (${selectedNeighbourhood.name}, ${selectedState.name})`
                      : selectedState
                        ? `Delivery (${selectedState.name})`
                        : 'Delivery Fee'}
                </span>
                <span className="text-white">
                  {delivery.fulfillmentMethod === 'pickup'
                    ? 'FREE'
                    : !pricing.isCovered
                      ? 'On Quote'
                      : !selectedNeighbourhood
                        ? 'Select area'
                        : deliveryFee === 0
                          ? 'FREE'
                          : formatPrice(deliveryFee)}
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
                onClick={() => {
                  const hasLocation = quoteLocation.state || quoteLocation.address;
                  if (hasLocation) {
                    window.location.href = buildWhatsAppUrl(quoteMessage);
                  } else {
                    checkoutViaWhatsApp(enrichedItems);
                  }
                }}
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
