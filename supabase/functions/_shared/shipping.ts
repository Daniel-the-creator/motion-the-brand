export const NIGERIAN_STATES = [
  'Oyo', 'Lagos', 'FCT - Abuja', 'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi',
  'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti',
  'Enugu', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi',
  'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun',
  'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
];

export const OYO_LANDMARK_ZONES = [
  { id: 'oyo-z1', shortLabel: 'Zone 1 – Very close', fee: 2000 },
  { id: 'oyo-z2', shortLabel: 'Zone 2 – Nearby', fee: 2500 },
  { id: 'oyo-z3', shortLabel: 'Zone 3 – Moderate', fee: 4000 },
  { id: 'oyo-z4', shortLabel: 'Zone 4 – Far', fee: 5500 },
  { id: 'oyo-z5', shortLabel: 'Zone 5 – Very far', fee: 6000 },
  { id: 'oyo-z6', shortLabel: 'Zone 6 – Extreme', fee: 7000 },
];

export const FREE_SHIPPING_THRESHOLD = 150000;

export function getOyoZone(zoneId?: string) {
  return OYO_LANDMARK_ZONES.find((z) => z.id === zoneId) || OYO_LANDMARK_ZONES[0];
}

export function calculateDeliveryFee(
  state: string,
  subtotal: number,
  landmarkZone?: string,
  fulfillmentMethod: string = 'delivery',
): number {
  if (fulfillmentMethod === 'pickup') {
    return 0;
  }
  const clean = String(state || '').trim().toLowerCase();
  if (!clean) {
    throw new Error('Delivery state is required.');
  }
  if (Number(subtotal) >= FREE_SHIPPING_THRESHOLD) {
    return 0;
  }
  if (clean === 'oyo') return getOyoZone(landmarkZone).fee;
  if (clean === 'lagos' || clean === 'ogun' || clean === 'osun') return 6000;
  return 0;
}
