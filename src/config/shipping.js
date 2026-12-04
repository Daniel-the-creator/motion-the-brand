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
