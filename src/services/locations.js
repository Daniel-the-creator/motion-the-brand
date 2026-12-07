import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { resolveLocationPricing } from '../config/shipping';
import { uid } from '../utils/format';

export { resolveLocationPricing };

const LOCAL_LOCATIONS_KEY = 'motion_delivery_locations_v1';
const stateCache = new Map();

/**
 * Minimal offline-only seed used ONLY when VITE_SUPABASE_* env vars are absent.
 * In production, all 37 states & 774 LGAs live strictly in PostgreSQL.
 */
function buildOfflineFallbackStore() {
  const zones = [
    { id: 'z-oyo-1', code: 'oyo-z1', name: 'Zone 1 – Very close', description: 'Apata, Odo Ona', delivery_fee: 2000, eta_text: '1–2 working days', is_active: true, sort_order: 1 },
    { id: 'z-oyo-2', code: 'oyo-z2', name: 'Zone 2 – Nearby', description: 'Challenge, New Garage, Ring Road, Oluyole Estate, Elebu', delivery_fee: 2500, eta_text: '1–2 working days', is_active: true, sort_order: 2 },
    { id: 'z-oyo-3', code: 'oyo-z3', name: 'Zone 3 – Moderate', description: 'Dugbe, Molete, Oke Ado, Mokola, Oja Oba', delivery_fee: 4000, eta_text: '2–3 working days', is_active: true, sort_order: 3 },
    { id: 'z-oyo-4', code: 'oyo-z4', name: 'Zone 4 – Far', description: 'Bodija, UI, Agbowo, Sango, Eleyele, Ologuneru', delivery_fee: 5500, eta_text: '2–3 working days', is_active: true, sort_order: 4 },
    { id: 'z-oyo-5', code: 'oyo-z5', name: 'Zone 5 – Very far', description: 'Akobo, General Gas, Bashorun, Olodo, Iwo Road', delivery_fee: 6000, eta_text: '2–3 working days', is_active: true, sort_order: 5 },
    { id: 'z-oyo-6', code: 'oyo-z6', name: 'Zone 6 – Extreme', description: 'Ojoo, Moniya, Akinyele, Apete, Ajibode, Egbeda', delivery_fee: 7000, eta_text: '2–3 working days', is_active: true, sort_order: 6 },
    { id: 'z-sw-hub', code: 'sw-regional', name: 'South-West Driver Hub (Lagos, Ogun & Osun)', description: 'Single designated driver park pickup point per state', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true, sort_order: 7 },
    { id: 'z-inactive', code: 'out-of-coverage', name: 'Delivery on Quote (WhatsApp / Snapchat)', description: 'Quote via WhatsApp or Snapchat', delivery_fee: 0, eta_text: 'Quote via WhatsApp or Snapchat', is_active: false, sort_order: 99 },
  ];
  const states = [
    { id: 'st-oyo', country: 'Nigeria', name: 'Oyo', code: 'OY', is_active: true, sort_order: 1, default_zone_id: 'z-oyo-1' },
    { id: 'st-lag', country: 'Nigeria', name: 'Lagos', code: 'LA', is_active: true, sort_order: 2, default_zone_id: 'z-sw-hub' },
    { id: 'st-ogn', country: 'Nigeria', name: 'Ogun', code: 'OG', is_active: true, sort_order: 4, default_zone_id: 'z-sw-hub' },
    { id: 'st-osn', country: 'Nigeria', name: 'Osun', code: 'OS', is_active: true, sort_order: 5, default_zone_id: 'z-sw-hub' },
    { id: 'st-fct', country: 'Nigeria', name: 'FCT - Abuja', code: 'FC', is_active: false, sort_order: 3, default_zone_id: 'z-inactive' },
    { id: 'st-riv', country: 'Nigeria', name: 'Rivers', code: 'RI', is_active: false, sort_order: 9, default_zone_id: 'z-inactive' },
    { id: 'st-bor', country: 'Nigeria', name: 'Borno', code: 'BO', is_active: false, sort_order: 27, default_zone_id: 'z-inactive' },
  ];
  const cities = [
    { id: 'ct-ib', state_id: 'st-oyo', name: 'Ibadan', is_active: true, sort_order: 1, default_zone_id: 'z-oyo-1' },
    { id: 'ct-ogb', state_id: 'st-oyo', name: 'Ogbomoso', is_active: false, sort_order: 2, default_zone_id: 'z-inactive' },
    { id: 'ct-lag-hub', state_id: 'st-lag', name: 'Sango / Abule-Egba (Driver Hub)', is_active: true, sort_order: 0, default_zone_id: 'z-sw-hub' },
    { id: 'ct-lek', state_id: 'st-lag', name: 'Lekki & Ajah', is_active: false, sort_order: 3, default_zone_id: 'z-inactive' },
    { id: 'ct-ogn-hub', state_id: 'st-ogn', name: 'Abeokuta (Kuto Driver Hub)', is_active: true, sort_order: 0, default_zone_id: 'z-sw-hub' },
    { id: 'ct-osn-hub', state_id: 'st-osn', name: 'Osogbo (Olaiya Driver Hub)', is_active: true, sort_order: 0, default_zone_id: 'z-sw-hub' },
    { id: 'ct-abj', state_id: 'st-fct', name: 'Abuja', is_active: false, sort_order: 1, default_zone_id: 'z-inactive' },
    { id: 'ct-ph', state_id: 'st-riv', name: 'Port Harcourt', is_active: false, sort_order: 1, default_zone_id: 'z-inactive' },
    { id: 'ct-mdg', state_id: 'st-bor', name: 'Maiduguri', is_active: false, sort_order: 1, default_zone_id: 'z-inactive' },
  ];
  const lgas = [
    { id: 'lga-ido', state_id: 'st-oyo', name: 'Ido', is_active: true, default_zone_id: 'z-oyo-1' },
    { id: 'lga-ibn', state_id: 'st-oyo', name: 'Ibadan North', is_active: true, default_zone_id: 'z-oyo-4' },
    { id: 'lga-ogbn', state_id: 'st-oyo', name: 'Ogbomoso North', is_active: false, default_zone_id: 'z-inactive' },
    { id: 'lga-ifa', state_id: 'st-lag', name: 'Ifako-Ijaiye', is_active: true, default_zone_id: 'z-sw-hub' },
    { id: 'lga-eti', state_id: 'st-lag', name: 'Eti-Osa', is_active: false, default_zone_id: 'z-inactive' },
    { id: 'lga-abs', state_id: 'st-ogn', name: 'Abeokuta South', is_active: true, default_zone_id: 'z-sw-hub' },
    { id: 'lga-osg', state_id: 'st-osn', name: 'Osogbo', is_active: true, default_zone_id: 'z-sw-hub' },
    { id: 'lga-amac', state_id: 'st-fct', name: 'Abuja Municipal Area Council (AMAC)', is_active: false, default_zone_id: 'z-inactive' },
    { id: 'lga-phc', state_id: 'st-riv', name: 'Port Harcourt City', is_active: false, default_zone_id: 'z-inactive' },
    { id: 'lga-mdg', state_id: 'st-bor', name: 'Maiduguri', is_active: false, default_zone_id: 'z-inactive' },
  ];
  const cityLgas = [
    { city_id: 'ct-ib', lga_id: 'lga-ido' },
    { city_id: 'ct-ib', lga_id: 'lga-ibn' },
    { city_id: 'ct-ogb', lga_id: 'lga-ogbn' },
    { city_id: 'ct-lag-hub', lga_id: 'lga-ifa' },
    { city_id: 'ct-lek', lga_id: 'lga-eti' },
    { city_id: 'ct-ogn-hub', lga_id: 'lga-abs' },
    { city_id: 'ct-osn-hub', lga_id: 'lga-osg' },
    { city_id: 'ct-abj', lga_id: 'lga-amac' },
    { city_id: 'ct-ph', lga_id: 'lga-phc' },
    { city_id: 'ct-mdg', lga_id: 'lga-mdg' },
  ];
  const neighbourhoods = [
    { id: 'nb-apata', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ido', zone_id: 'z-oyo-1', name: 'Apata', delivery_fee: 2000, eta_text: '1–2 working days', is_active: true, sort_order: 10 },
    { id: 'nb-elebu', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ido', zone_id: 'z-oyo-2', name: 'Elebu', delivery_fee: 2500, eta_text: '1–2 working days', is_active: true, sort_order: 20 },
    { id: 'nb-olo', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ido', zone_id: 'z-oyo-4', name: 'Ologuneru', delivery_fee: 5500, eta_text: '2–3 working days', is_active: true, sort_order: 30 },
    { id: 'nb-apete', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ido', zone_id: 'z-oyo-6', name: 'Apete', delivery_fee: 7000, eta_text: '2–3 working days', is_active: true, sort_order: 40 },
    { id: 'nb-bod', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ibn', zone_id: 'z-oyo-4', name: 'Bodija', delivery_fee: 5500, eta_text: '2–3 working days', is_active: true, sort_order: 10 },
    { id: 'nb-takie', state_id: 'st-oyo', city_id: 'ct-ogb', lga_id: 'lga-ogbn', zone_id: 'z-inactive', name: 'Takie', delivery_fee: null, eta_text: 'Quote via WhatsApp or Snapchat', is_active: false, sort_order: 10 },
    { id: 'nb-lag-hub', state_id: 'st-lag', city_id: 'ct-lag-hub', lga_id: 'lga-ifa', zone_id: 'z-sw-hub', name: 'Sango / Abule-Egba Driver Pickup Point', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true, sort_order: 1 },
    { id: 'nb-lek-p1', state_id: 'st-lag', city_id: 'ct-lek', lga_id: 'lga-eti', zone_id: 'z-inactive', name: 'Lekki Phase 1', delivery_fee: null, eta_text: 'Quote via WhatsApp or Snapchat', is_active: false, sort_order: 10 },
    { id: 'nb-ogn-hub', state_id: 'st-ogn', city_id: 'ct-ogn-hub', lga_id: 'lga-abs', zone_id: 'z-sw-hub', name: 'Kuto Park Driver Pickup Point', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true, sort_order: 1 },
    { id: 'nb-osn-hub', state_id: 'st-osn', city_id: 'ct-osn-hub', lga_id: 'lga-osg', zone_id: 'z-sw-hub', name: 'Olaiya Park Driver Pickup Point', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true, sort_order: 1 },
  ];
  return { zones, states, cities, lgas, cityLgas, neighbourhoods, requests: [] };
}

function readOfflineStore() {
  try {
    const raw = localStorage.getItem(LOCAL_LOCATIONS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* fall through */ }
  const seeded = buildOfflineFallbackStore();
  try { localStorage.setItem(LOCAL_LOCATIONS_KEY, JSON.stringify(seeded)); } catch { /* ignore */ }
  return seeded;
}

function writeOfflineStore(store) {
  try {
    localStorage.setItem(LOCAL_LOCATIONS_KEY, JSON.stringify(store));
  } catch { /* ignore */ }
}

export function clearLocationCache(stateId = null) {
  if (stateId) {
    stateCache.delete(stateId);
  } else {
    stateCache.clear();
  }
}

/* ---------- Customer Checkout API (Dynamic DB Queries) ---------- */

export async function fetchDeliveryStates(country = 'Nigeria') {
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const zoneById = new Map(store.zones.map((z) => [z.id, z]));
    return store.states
      .filter((s) => s.country === country)
      .map((s) => ({ ...s, default_zone: zoneById.get(s.default_zone_id) || null }));
  }

  const { data, error } = await supabase
    .from('delivery_states')
    .select('*, default_zone:delivery_zones(*)')
    .eq('country', country)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) throw new Error(error.message);
  return data || [];
}

export async function fetchStateLocationHierarchy(stateId, { forceRefresh = false } = {}) {
  if (!stateId) return { cities: [], lgas: [], cityLgas: [], neighbourhoods: [] };
  if (!forceRefresh && stateCache.has(stateId)) {
    return stateCache.get(stateId);
  }

  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const zoneById = new Map(store.zones.map((z) => [z.id, z]));
    const cities = store.cities
      .filter((c) => c.state_id === stateId)
      .map((c) => ({ ...c, default_zone: zoneById.get(c.default_zone_id) || null }));
    const cityIds = new Set(cities.map((c) => c.id));
    const lgas = store.lgas
      .filter((l) => l.state_id === stateId)
      .map((l) => ({ ...l, default_zone: zoneById.get(l.default_zone_id) || null }));
    const cityLgas = store.cityLgas.filter((cl) => cityIds.has(cl.city_id));
    const neighbourhoods = store.neighbourhoods
      .filter((n) => n.state_id === stateId)
      .map((n) => ({ ...n, zone: zoneById.get(n.zone_id) || null }));
    const result = { cities, lgas, cityLgas, neighbourhoods };
    stateCache.set(stateId, result);
    return result;
  }

  const [citiesRes, lgasRes, neighbourhoodsRes] = await Promise.all([
    supabase
      .from('delivery_cities')
      .select('*, default_zone:delivery_zones(*)')
      .eq('state_id', stateId)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
    supabase
      .from('delivery_lgas')
      .select('*, default_zone:delivery_zones(*)')
      .eq('state_id', stateId)
      .order('name', { ascending: true }),
    supabase
      .from('delivery_neighbourhoods')
      .select('*, zone:delivery_zones(*)')
      .eq('state_id', stateId)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
  ]);

  if (citiesRes.error) throw new Error(citiesRes.error.message);
  if (lgasRes.error) throw new Error(lgasRes.error.message);
  if (neighbourhoodsRes.error) throw new Error(neighbourhoodsRes.error.message);

  const cities = citiesRes.data || [];
  const cityIds = cities.map((c) => c.id);
  let cityLgas = [];
  if (cityIds.length > 0) {
    const { data: clData, error: clErr } = await supabase
      .from('delivery_city_lgas')
      .select('city_id, lga_id')
      .in('city_id', cityIds);
    if (clErr) throw new Error(clErr.message);
    cityLgas = clData || [];
  }

  const result = {
    cities,
    lgas: lgasRes.data || [],
    cityLgas,
    neighbourhoods: neighbourhoodsRes.data || [],
  };
  stateCache.set(stateId, result);
  return result;
}

export async function reportUnlistedNeighbourhood({
  country = 'Nigeria',
  stateId = null,
  cityId = null,
  lgaId = null,
  stateName,
  cityName,
  lgaName,
  neighbourhoodName,
  nearestBusStop = '',
  customerEmail = '',
  notes = '',
}) {
  const cleanName = String(neighbourhoodName || '').trim();
  if (cleanName.length < 2) {
    throw new Error('Please enter your neighbourhood name (at least 2 characters).');
  }

  const record = {
    country: country || 'Nigeria',
    state_id: stateId || null,
    city_id: cityId || null,
    lga_id: lgaId || null,
    state_name: String(stateName || '').trim(),
    city_name: String(cityName || '').trim(),
    lga_name: String(lgaName || '').trim(),
    neighbourhood_name: cleanName,
    nearest_bus_stop: String(nearestBusStop || '').trim(),
    customer_email: String(customerEmail || '').trim(),
    notes: String(notes || '').trim(),
  };

  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const created = { ...record, id: uid(), status: 'pending', created_at: new Date().toISOString() };
    writeOfflineStore({ ...store, requests: [created, ...(store.requests || [])] });
    return created;
  }

  const { error } = await supabase.from('delivery_location_requests').insert(record);
  if (error) throw new Error(error.message);
  return { ...record, status: 'pending' };
}

/* ---------- Admin Location Management API ---------- */

export async function fetchDeliveryZones() {
  if (!isSupabaseConfigured) return readOfflineStore().zones;
  const { data, error } = await supabase
    .from('delivery_zones')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function saveDeliveryZone(input) {
  const row = {
    ...(input.id ? { id: input.id } : {}),
    code: input.code || input.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    name: String(input.name || '').trim(),
    description: String(input.description || '').trim(),
    delivery_fee: Math.max(0, Number(input.delivery_fee || 0)),
    eta_text: String(input.eta_text || '2–4 working days').trim(),
    is_active: input.is_active !== false,
    sort_order: Number(input.sort_order ?? 50),
  };
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const item = { ...row, id: row.id || uid() };
    const zones = store.zones.some((z) => z.id === item.id)
      ? store.zones.map((z) => (z.id === item.id ? item : z))
      : [...store.zones, item];
    writeOfflineStore({ ...store, zones });
    clearLocationCache();
    return item;
  }
  const { data, error } = await supabase.from('delivery_zones').upsert(row).select().single();
  if (error) throw new Error(error.message);
  clearLocationCache();
  return data;
}

export async function deleteDeliveryZone(id) {
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    writeOfflineStore({ ...store, zones: store.zones.filter((z) => z.id !== id) });
    clearLocationCache();
    return;
  }
  const { error } = await supabase.from('delivery_zones').delete().eq('id', id);
  if (error) throw new Error(error.message);
  clearLocationCache();
}

export async function saveDeliveryState(input) {
  const row = {
    ...(input.id ? { id: input.id } : {}),
    country: String(input.country || 'Nigeria').trim(),
    name: String(input.name || '').trim(),
    code: String(input.code || '').trim().toUpperCase(),
    is_active: input.is_active !== false,
    default_zone_id: input.default_zone_id || null,
    sort_order: Number(input.sort_order ?? 100),
  };
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const item = { ...row, id: row.id || uid() };
    const states = store.states.some((s) => s.id === item.id)
      ? store.states.map((s) => (s.id === item.id ? item : s))
      : [...store.states, item];
    writeOfflineStore({ ...store, states });
    clearLocationCache();
    return item;
  }
  const { data, error } = await supabase.from('delivery_states').upsert(row).select().single();
  if (error) throw new Error(error.message);
  clearLocationCache();
  return data;
}

export async function deleteDeliveryState(id) {
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    writeOfflineStore({ ...store, states: store.states.filter((s) => s.id !== id) });
    clearLocationCache();
    return;
  }
  const { error } = await supabase.from('delivery_states').delete().eq('id', id);
  if (error) throw new Error(error.message);
  clearLocationCache();
}

export async function saveDeliveryCity(input, linkedLgaIds = null) {
  const row = {
    ...(input.id ? { id: input.id } : {}),
    state_id: input.state_id,
    name: String(input.name || '').trim(),
    is_active: input.is_active !== false,
    default_zone_id: input.default_zone_id || null,
    sort_order: Number(input.sort_order ?? 50),
  };
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const item = { ...row, id: row.id || uid() };
    const cities = store.cities.some((c) => c.id === item.id)
      ? store.cities.map((c) => (c.id === item.id ? item : c))
      : [...store.cities, item];
    let cityLgas = store.cityLgas;
    if (Array.isArray(linkedLgaIds)) {
      cityLgas = [
        ...cityLgas.filter((cl) => cl.city_id !== item.id),
        ...linkedLgaIds.map((lgaId) => ({ city_id: item.id, lga_id: lgaId })),
      ];
    }
    writeOfflineStore({ ...store, cities, cityLgas });
    clearLocationCache(row.state_id);
    return item;
  }
  const { data, error } = await supabase.from('delivery_cities').upsert(row).select().single();
  if (error) throw new Error(error.message);

  if (Array.isArray(linkedLgaIds)) {
    const { error: delErr } = await supabase.from('delivery_city_lgas').delete().eq('city_id', data.id);
    if (delErr) throw new Error(delErr.message);
    if (linkedLgaIds.length > 0) {
      const { error: insErr } = await supabase
        .from('delivery_city_lgas')
        .insert(linkedLgaIds.map((lga_id) => ({ city_id: data.id, lga_id })));
      if (insErr) throw new Error(insErr.message);
    }
  }
  clearLocationCache(row.state_id);
  return data;
}

export async function deleteDeliveryCity(id, stateId) {
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    writeOfflineStore({
      ...store,
      cities: store.cities.filter((c) => c.id !== id),
      cityLgas: store.cityLgas.filter((cl) => cl.city_id !== id),
    });
    clearLocationCache(stateId);
    return;
  }
  const { error } = await supabase.from('delivery_cities').delete().eq('id', id);
  if (error) throw new Error(error.message);
  clearLocationCache(stateId);
}

export async function saveDeliveryLga(input) {
  const row = {
    ...(input.id ? { id: input.id } : {}),
    state_id: input.state_id,
    name: String(input.name || '').trim(),
    is_active: input.is_active !== false,
    default_zone_id: input.default_zone_id || null,
  };
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const item = { ...row, id: row.id || uid() };
    const lgas = store.lgas.some((l) => l.id === item.id)
      ? store.lgas.map((l) => (l.id === item.id ? item : l))
      : [...store.lgas, item];
    writeOfflineStore({ ...store, lgas });
    clearLocationCache(row.state_id);
    return item;
  }
  const { data, error } = await supabase.from('delivery_lgas').upsert(row).select().single();
  if (error) throw new Error(error.message);
  clearLocationCache(row.state_id);
  return data;
}

export async function deleteDeliveryLga(id, stateId) {
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    writeOfflineStore({ ...store, lgas: store.lgas.filter((l) => l.id !== id) });
    clearLocationCache(stateId);
    return;
  }
  const { error } = await supabase.from('delivery_lgas').delete().eq('id', id);
  if (error) throw new Error(error.message);
  clearLocationCache(stateId);
}

export async function saveDeliveryNeighbourhood(input) {
  const row = {
    ...(input.id ? { id: input.id } : {}),
    state_id: input.state_id,
    city_id: input.city_id,
    lga_id: input.lga_id,
    zone_id: input.zone_id || null,
    name: String(input.name || '').trim(),
    delivery_fee:
      input.delivery_fee === '' || input.delivery_fee === null || input.delivery_fee === undefined
        ? null
        : Math.max(0, Number(input.delivery_fee)),
    eta_text: String(input.eta_text || '').trim(),
    is_active: input.is_active !== false,
    sort_order: Number(input.sort_order ?? 50),
  };
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    const item = { ...row, id: row.id || uid() };
    const neighbourhoods = store.neighbourhoods.some((n) => n.id === item.id)
      ? store.neighbourhoods.map((n) => (n.id === item.id ? item : n))
      : [...store.neighbourhoods, item];
    writeOfflineStore({ ...store, neighbourhoods });
    clearLocationCache(row.state_id);
    return item;
  }
  const { data, error } = await supabase.from('delivery_neighbourhoods').upsert(row).select().single();
  if (error) throw new Error(error.message);
  clearLocationCache(row.state_id);
  return data;
}

export async function deleteDeliveryNeighbourhood(id, stateId) {
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    writeOfflineStore({ ...store, neighbourhoods: store.neighbourhoods.filter((n) => n.id !== id) });
    clearLocationCache(stateId);
    return;
  }
  const { error } = await supabase.from('delivery_neighbourhoods').delete().eq('id', id);
  if (error) throw new Error(error.message);
  clearLocationCache(stateId);
}

export async function fetchLocationRequests() {
  if (!isSupabaseConfigured) return readOfflineStore().requests || [];
  const { data, error } = await supabase
    .from('delivery_location_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function updateLocationRequestStatus(id, status) {
  if (!isSupabaseConfigured) {
    const store = readOfflineStore();
    writeOfflineStore({
      ...store,
      requests: (store.requests || []).map((r) => (r.id === id ? { ...r, status } : r)),
    });
    return;
  }
  const { error } = await supabase
    .from('delivery_location_requests')
    .update({ status })
    .eq('id', id);
  if (error) throw new Error(error.message);
}
