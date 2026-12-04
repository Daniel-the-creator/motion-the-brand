export const NIGERIAN_STATES = [
  'Oyo', 'Lagos', 'FCT - Abuja', 'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi',
  'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti',
  'Enugu', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi',
  'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun',
  'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
];

export const OYO_LANDMARK_ZONES = [
  { id: 'oyo-core', shortLabel: 'Central Ibadan (Close Landmarks)', fee: 1500 },
  { id: 'oyo-mid', shortLabel: 'Outer Ibadan (Mid-Distance Landmarks)', fee: 3000 },
  { id: 'oyo-far', shortLabel: 'Far Landmarks & Other Oyo Towns', fee: 4000 },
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
  if (clean === 'lagos' || clean === 'ogun' || clean === 'osun') return 4500;
  return 12000;
}
