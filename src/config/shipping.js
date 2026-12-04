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
    id: 'oyo-core',
    shortLabel: 'Central Ibadan (Close Landmarks)',
    examples: 'Oluyole, Apata, Jericho, Eleyele, Dugbe, Ring Road, Challenge',
    fee: 1500,
    eta: '2–3 working days',
  },
  {
    id: 'oyo-mid',
    shortLabel: 'Outer Ibadan (Mid-Distance Landmarks)',
    examples: 'Moniya, Bodija, Agodi, Samonda, Mokola',
    fee: 3000,
    eta: '2–3 working days',
  },
  {
    id: 'oyo-far',
    shortLabel: 'Far Landmarks & Other Oyo Towns',
    examples: 'Olodo, Akanran, Oyo Town, Ogbomoso, Iseyin, Saki, Iwo Road, UI, Akobo',
    fee: 4000,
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
    return { fee: 4500, eta: '2–4 working days', zone: 'South-West Regional' };
  }
  return { fee: 12000, eta: '3–7 working days', zone: 'Nationwide Dispatch' };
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
      eta: 'Custom quote required',
      zoneName: 'International Dispatch',
      coverageReason:
        'Automated checkout is currently configured for Nigeria only. Contact us on WhatsApp or via email for an international courier quote, or choose Free Studio Pickup in Ibadan.',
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
      eta: 'Outside coverage',
      zoneName: 'Outside Delivery Coverage',
      coverageReason: `${state.name} is currently outside our automated delivery coverage. You can request a courier quote on WhatsApp, report your area, or choose Studio Pickup (FREE — ${STUDIO_PICKUP.location}).`,
    };
  }

  if (city && city.is_active === false) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Outside coverage',
      zoneName: 'Outside Delivery Coverage',
      coverageReason: `${city.name} (${state.name}) is currently outside our active delivery coverage. Please select another covered town, request a WhatsApp quote, or choose Studio Pickup.`,
    };
  }

  if (lga && lga.is_active === false) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Outside coverage',
      zoneName: 'Outside Delivery Coverage',
      coverageReason: `${lga.name} LGA (${state.name}) is currently outside our active delivery coverage. Please select another covered LGA or request a custom courier quote via WhatsApp.`,
    };
  }

  if (isUnlistedNeighbourhood) {
    return {
      isCovered: false,
      fee: 0,
      baseFee: 0,
      eta: 'Pending area verification',
      zoneName: 'Unlisted Area',
      coverageReason:
        'Unlisted neighbourhoods are outside automated pricing until our team verifies your dispatch zone. Submit the unlisted neighbourhood report below so we can add your rate, or request a WhatsApp courier quote.',
    };
  }

  if (!neighbourhood) {
    return {
      isCovered: true,
      fee: 0,
      baseFee: 0,
      eta: 'Select your area / neighbourhood to calculate exact fee',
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
      eta: 'Outside coverage',
      zoneName: 'Outside Delivery Coverage',
      coverageReason: `${neighbourhood.name} (${city?.name || state.name}) is currently marked outside our delivery coverage. Choose another area, pick up at studio for FREE, or contact us on WhatsApp.`,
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
