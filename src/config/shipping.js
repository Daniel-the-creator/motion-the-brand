/**
 * Shared Nigerian shipping states & authoritative delivery fee schedule.
 * Mirrors supabase/functions/_shared/shipping.ts 1:1.
 */
export const NIGERIAN_STATES = [
  'Oyo',
  'Lagos',
  'FCT - Abuja',
  'Abia',
  'Adamawa',
  'Akwa Ibom',
  'Anambra',
  'Bauchi',
  'Bayelsa',
  'Benue',
  'Borno',
  'Cross River',
  'Delta',
  'Ebonyi',
  'Edo',
  'Ekiti',
  'Enugu',
  'Gombe',
  'Imo',
  'Jigawa',
  'Kaduna',
  'Kano',
  'Katsina',
  'Kebbi',
  'Kogi',
  'Kwara',
  'Nasarawa',
  'Niger',
  'Ogun',
  'Ondo',
  'Osun',
  'Plateau',
  'Rivers',
  'Sokoto',
  'Taraba',
  'Yobe',
  'Zamfara',
];

export const OYO_LANDMARK_ZONES = [
  {
    id: 'oyo-z1',
    shortLabel: 'Zone 1 – Very close',
    examples: 'Apata, Odo Ona',
    fee: 2000,
    eta: '1–2 working days',
  },
  {
    id: 'oyo-z2',
    shortLabel: 'Zone 2 – Nearby',
    examples: 'Challenge, New Garage, Ring Road, Oluyole Estate, Elebu',
    fee: 2500,
    eta: '1–2 working days',
  },
  {
    id: 'oyo-z3',
    shortLabel: 'Zone 3 – Moderate',
    examples: 'Dugbe, Molete, Oke Ado, Mokola, Oja Oba',
    fee: 4000,
    eta: '2–3 working days',
  },
  {
    id: 'oyo-z4',
    shortLabel: 'Zone 4 – Far',
    examples: 'Bodija, UI, Agbowo, Sango, Eleyele, Ologuneru',
    fee: 5500,
    eta: '2–3 working days',
  },
  {
    id: 'oyo-z5',
    shortLabel: 'Zone 5 – Very far',
    examples: 'Akobo, General Gas, Bashorun, Olodo, Iwo Road',
    fee: 6000,
    eta: '2–3 working days',
  },
  {
    id: 'oyo-z6',
    shortLabel: 'Zone 6 – Extreme',
    examples: 'Ojoo, Moniya, Akinyele, Apete, Ajibode, Egbeda',
    fee: 7000,
    eta: '2–3 working days',
  },
];

export const FREE_SHIPPING_THRESHOLD = 150000;

export const STUDIO_PICKUP = {
  location: 'Kuola, Ibadan, Oyo State',
  eta: 'Ready within 2 days',
};

export function getOyoZone(zoneId) {
  return OYO_LANDMARK_ZONES.find((z) => z.id === zoneId) || OYO_LANDMARK_ZONES[0];
}

export function getDeliveryEstimate(state, landmarkZone = 'oyo-core', fulfillmentMethod = 'delivery') {
  if (fulfillmentMethod === 'pickup') {
    return {
      fee: 0,
      eta: STUDIO_PICKUP.eta,
      zone: `Studio Pickup — ${STUDIO_PICKUP.location}`,
    };
  }
  const normalized = String(state || '').trim().toLowerCase();
  if (!normalized) return { fee: 0, eta: 'Select a state to calculate', zone: '' };
  if (normalized === 'oyo') {
    const z = getOyoZone(landmarkZone);
    return { fee: z.fee, eta: z.eta, zone: z.shortLabel };
  }
  if (normalized === 'lagos' || normalized === 'ogun' || normalized === 'osun') {
    return { fee: 6000, eta: '2–4 working days', zone: 'Inter-State Driver Hub' };
  }
  return { fee: 0, eta: 'Quote via WhatsApp / Snapchat', zone: 'Delivery on Quote' };
}

export function calculateDeliveryFee(
  state,
  subtotal = 0,
  landmarkZone = 'oyo-core',
  fulfillmentMethod = 'delivery',
) {
  if (fulfillmentMethod === 'pickup') return 0;
  if (!state) return 0;
  if (Number(subtotal) >= FREE_SHIPPING_THRESHOLD) return 0;
  return getDeliveryEstimate(state, landmarkZone, fulfillmentMethod).fee;
}

/**
 * Hierarchical database location pricing & coverage evaluator used across Checkout & Admin.
 */
export function resolveLocationPricing({
  fulfillmentMethod = 'delivery',
  country = 'Nigeria',
  state = null,
  city = null,
  lga = null,
  neighbourhood = null,
  isUnlistedNeighbourhood = false,
  subtotal = 0,
}) {
  if (fulfillmentMethod === 'pickup') {
    return {
      isCovered: true,
      fee: 0,
      baseFee: 0,
      eta: STUDIO_PICKUP.eta,
      zoneName: `Studio Pickup — ${STUDIO_PICKUP.location}`,
      coverageReason: '',
    };
  }

  if (String(country || '').trim().toLowerCase() !== 'nigeria') {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Quote via WhatsApp / Snapchat',
      zoneName: 'International Dispatch (On Quote)',
      coverageReason:
        'Delivery outside Nigeria is handled on quote. Text us on WhatsApp or Snapchat for your courier quote, or choose Free Studio Pickup in Ibadan.',
    };
  }

  if (!state) {
    return {
      isCovered: true,
      fee: 0,
      baseFee: 0,
      eta: 'Select State, City, LGA and Neighbourhood',
      zoneName: '',
      coverageReason: '',
    };
  }

  if (state.is_active === false) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Quote via WhatsApp / Snapchat',
      zoneName: 'Delivery on Quote',
      coverageReason: `Deliveries to ${state.name} are arranged on quote (automated online dispatch currently covers Oyo and single ₦6,000 driver pickup hubs in Lagos, Ogun & Osun). Text us on WhatsApp or Snapchat for your delivery quote, or choose Studio Pickup (FREE — ${STUDIO_PICKUP.location}).`,
    };
  }

  if (city && city.is_active === false) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Quote via WhatsApp / Snapchat',
      zoneName: 'Delivery on Quote',
      coverageReason: `${city.name} (${state.name}) is delivered on quote. Text us on WhatsApp or Snapchat for your courier rate, choose the active Driver Pickup Hub, or pick up at studio for FREE.`,
    };
  }

  if (lga && lga.is_active === false) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Quote via WhatsApp / Snapchat',
      zoneName: 'Delivery on Quote',
      coverageReason: `${lga.name} LGA (${state.name}) is delivered on quote. Text us on WhatsApp or Snapchat for a courier quote, or select an active hub / Studio Pickup.`,
    };
  }

  if (isUnlistedNeighbourhood) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Quote via WhatsApp / Snapchat',
      zoneName: 'Unlisted Area (On Quote)',
      coverageReason:
        'Unlisted neighbourhoods are priced on quote until our team confirms your zone. Text us on WhatsApp or Snapchat for an immediate delivery quote, or submit the area below.',
    };
  }

  if (!neighbourhood) {
    return {
      isCovered: true,
      fee: 0,
      baseFee: 0,
      eta: 'Select your area / driver pickup hub to calculate fee',
      zoneName: '',
      coverageReason: '',
    };
  }

  const zone = neighbourhood.zone || lga?.default_zone || city?.default_zone || state?.default_zone || null;
  if (neighbourhood.is_active === false || (zone && zone.is_active === false && neighbourhood.delivery_fee === null)) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Quote via WhatsApp / Snapchat',
      zoneName: 'Delivery on Quote',
      coverageReason: `${neighbourhood.name} (${city?.name || state.name}) is delivered on quote. Text us on WhatsApp or Snapchat for your courier rate, choose Studio Pickup (FREE), or pick an active location.`,
    };
  }

  const rawFee =
    neighbourhood.delivery_fee !== null && neighbourhood.delivery_fee !== undefined
      ? Number(neighbourhood.delivery_fee)
      : Number(zone?.delivery_fee || 0);
  const fee = Number(subtotal) >= FREE_SHIPPING_THRESHOLD ? 0 : Math.max(0, rawFee);
  const eta = neighbourhood.eta_text || zone?.eta_text || '2–5 working days';
  const zoneName = zone?.name || `${city?.name || ''} — ${neighbourhood.name}`.trim();

  return {
    isCovered: true,
    fee,
    baseFee: rawFee,
    eta,
    zoneName,
    coverageReason: '',
  };
}
