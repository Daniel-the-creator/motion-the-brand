/**
 * Data service — the ONLY place that talks to Supabase (or the local demo store).
 * Components use the context/hooks, never this file directly.
 *
 * With VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY set -> Supabase.
 * Without them -> local demo mode (seed data + localStorage), so the site runs out of the box.
 */
import { supabase, isSupabaseConfigured, STORAGE_BUCKET, SUPABASE_URL, SUPABASE_ANON_KEY } from '../lib/supabase';
import { seedProducts, seedCategories, seedCollections, seedContent } from '../data/seed';
import { SITE } from '../config/site';
import { slugify, uid } from '../utils/format';

const LOCAL_KEY = 'motion_store_db_v7';
const AUTH_SESSION_KEY = 'motion_admin_session_v1';
const AUTH_PWD_KEY = 'motion_admin_pwd_v1';
const RECENT_RECEIPTS_KEY = 'motion_recent_receipts_v1';
const authListeners = new Set();
let memorySessionUser = null;

if (typeof window !== 'undefined') {
  try {
    window.sessionStorage?.removeItem(AUTH_SESSION_KEY);
    window.localStorage?.removeItem(AUTH_SESSION_KEY);
  } catch { /* ignore */ }
}

function notifyAuth(user) {
  authListeners.forEach((cb) => cb(user));
}

/* ---------- row mapping (snake_case DB <-> camelCase app) ---------- */
const productFromRow = (r) => ({
  id: r.id, name: r.name, slug: r.slug, description: r.description || '',
  price: Number(r.price),
  salePrice: r.sale_price !== null && r.sale_price !== undefined ? Number(r.sale_price) : null,
  saleEndsAt: r.sale_ends_at || '',
  saleLabel: r.sale_label || '',
  categoryId: r.category_id, images: r.images || [],
  sizes: r.sizes || [], colors: r.colors || [], stock: r.stock ?? 0,
  isNew: !!r.is_new,
  isBooking: !!r.is_booking,
  bookingSlots: r.booking_slots ?? null,
  bookingDeadline: r.booking_deadline || '',
  bookingEndsAt: r.booking_ends_at || '',
  collectionIds: r.collection_ids || [], createdAt: r.created_at,
});
const productToRow = (p) => ({
  id: p.id, name: p.name, slug: p.slug, description: p.description, price: p.price,
  sale_price: p.salePrice !== null && p.salePrice !== undefined && p.salePrice !== '' ? Number(p.salePrice) : null,
  sale_ends_at: p.saleEndsAt || null,
  sale_label: p.saleLabel || null,
  category_id: p.categoryId || null, images: p.images, sizes: p.sizes, colors: p.colors,
  stock: p.stock, is_new: p.isNew,
  is_booking: !!p.isBooking,
  booking_slots: p.bookingSlots ?? null,
  booking_deadline: p.bookingDeadline || null,
  booking_ends_at: p.bookingEndsAt || null,
  collection_ids: p.collectionIds,
});
const categoryFromRow = (r) => ({ id: r.id, name: r.name, slug: r.slug, sortOrder: r.sort_order ?? 0 });
const categoryToRow = (c) => ({ id: c.id, name: c.name, slug: c.slug, sort_order: c.sortOrder ?? 0 });
const collectionFromRow = (r) => ({ id: r.id, name: r.name, slug: r.slug, description: r.description || '', coverImage: r.cover_image || '', sortOrder: r.sort_order ?? 0 });
const collectionToRow = (c) => ({ id: c.id, name: c.name, slug: c.slug, description: c.description, cover_image: c.coverImage, sort_order: c.sortOrder ?? 0 });

/* ---------- local demo store ---------- */
function readLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* fall through to seed */ }
  return { products: seedProducts, categories: seedCategories, collections: seedCollections, content: seedContent, subscribers: [] };
}
function writeLocal(db) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(db));
  } catch {
    throw new Error('Browser storage is full. Use smaller images or connect Supabase.');
  }
}
const upsertLocal = (list, item) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);

const assertOk = ({ error }) => { if (error) throw new Error(error.message); };

/* ---------- catalog ---------- */
export async function fetchCatalog() {
  if (!isSupabaseConfigured) {
    return readLocal();
  }
  const [p, c, col, content] = await Promise.all([
    supabase.from('products').select('*').order('created_at', { ascending: false }),
    supabase.from('categories').select('*').order('sort_order'),
    supabase.from('collections').select('*').order('sort_order'),
    supabase.from('site_content').select('*'),
  ]);
  [p, c, col, content].forEach(assertOk);
  const contentMap = { ...seedContent };
  (content.data || []).forEach((row) => { contentMap[row.key] = { ...seedContent[row.key], ...row.value }; });

  // If Supabase tables are fresh/empty, fallback to seed data so store never appears blank
  const products = (p.data && p.data.length > 0) ? p.data.map(productFromRow) : seedProducts;
  const categories = (c.data && c.data.length > 0) ? c.data.map(categoryFromRow) : seedCategories;
  const collections = (col.data && col.data.length > 0) ? col.data.map(collectionFromRow) : seedCollections;

  return {
    products,
    categories,
    collections,
    content: contentMap,
  };
}

export async function saveProduct(input) {
  const product = {
    ...input,
    id: input.id || uid(),
    slug: input.slug || slugify(input.name),
    createdAt: input.createdAt || new Date().toISOString(),
  };
  if (!isSupabaseConfigured) {
    const db = readLocal();
    writeLocal({ ...db, products: upsertLocal(db.products, product) });
    return product;
  }
  const { data, error } = await supabase.from('products').upsert(productToRow(product)).select().single();
  if (error) throw new Error(error.message);
  return productFromRow(data);
}

export async function deleteProduct(id) {
  if (!isSupabaseConfigured) {
    const db = readLocal();
    return writeLocal({ ...db, products: db.products.filter((p) => p.id !== id) });
  }
  assertOk(await supabase.from('products').delete().eq('id', id));
}

export async function saveCategory(input) {
  const cat = { ...input, id: input.id || uid(), slug: input.slug || slugify(input.name) };
  if (!isSupabaseConfigured) {
    const db = readLocal();
    writeLocal({ ...db, categories: upsertLocal(db.categories, cat) });
    return cat;
  }
  assertOk(await supabase.from('categories').upsert(categoryToRow(cat)));
  return cat;
}

export async function deleteCategory(id) {
  if (!isSupabaseConfigured) {
    const db = readLocal();
    return writeLocal({
      ...db,
      categories: db.categories.filter((c) => c.id !== id),
      products: db.products.map((p) => (p.categoryId === id ? { ...p, categoryId: null } : p)),
    });
  }
  assertOk(await supabase.from('categories').delete().eq('id', id));
}

export async function saveCollection(input) {
  const col = { ...input, id: input.id || uid(), slug: input.slug || slugify(input.name) };
  if (!isSupabaseConfigured) {
    const db = readLocal();
    writeLocal({ ...db, collections: upsertLocal(db.collections, col) });
    return col;
  }
  assertOk(await supabase.from('collections').upsert(collectionToRow(col)));
  return col;
}

export async function deleteCollection(id) {
  if (!isSupabaseConfigured) {
    const db = readLocal();
    return writeLocal({
      ...db,
      collections: db.collections.filter((c) => c.id !== id),
      products: db.products.map((p) => ({ ...p, collectionIds: p.collectionIds.filter((x) => x !== id) })),
    });
  }
  assertOk(await supabase.from('collections').delete().eq('id', id));
  // detach from products (array column has no FK)
  const { data } = await supabase.from('products').select('id, collection_ids').contains('collection_ids', [id]);
  await Promise.all((data || []).map((r) =>
    supabase.from('products').update({ collection_ids: r.collection_ids.filter((x) => x !== id) }).eq('id', r.id)));
}

export async function saveContent(key, value) {
  if (!isSupabaseConfigured) {
    const db = readLocal();
    return writeLocal({ ...db, content: { ...db.content, [key]: value } });
  }
  assertOk(await supabase.from('site_content').upsert({ key, value }));
}

/* ---------- images ---------- */
function compressToDataUrl(file, maxSize = 900, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Invalid image file.'));
      image.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const ctx = canvas.getContext('2d');
        // Fill white background so transparent PNGs don't render black when exported as JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** Uploads an image and returns its public URL. */
export async function uploadImage(file, folder = 'products') {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Image must be under 10MB.');
  if (!isSupabaseConfigured) return compressToDataUrl(file);
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${folder}/${uid()}.${ext}`;
  const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, { cacheControl: '31536000', contentType: file.type });
  if (error) throw new Error(error.message);
  return supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

/* ---------- newsletter ---------- */
export async function subscribeNewsletter(email) {
  if (!isSupabaseConfigured) {
    const db = readLocal();
    if (db.subscribers?.includes(email)) return;
    return writeLocal({ ...db, subscribers: [...(db.subscribers || []), email] });
  }
  const { error } = await supabase.from('newsletter_subscribers').insert({ email });
  if (error && error.code !== '23505') throw new Error(error.message); // ignore duplicates
}

export async function fetchSubscribers() {
  if (!isSupabaseConfigured) return (readLocal().subscribers || []).map((email) => ({ email }));
  const { data, error } = await supabase.from('newsletter_subscribers').select('email, created_at').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data;
}

export async function seedSupabaseData() {
  if (!isSupabaseConfigured) return;
  // Upsert categories
  for (const cat of seedCategories) {
    await supabase.from('categories').upsert(categoryToRow(cat));
  }
  // Upsert collections
  for (const col of seedCollections) {
    await supabase.from('collections').upsert(collectionToRow(col));
  }
  // Upsert products
  for (const prod of seedProducts) {
    await supabase.from('products').upsert(productToRow(prod));
  }
}

export async function resetDemoData() {
  if (!isSupabaseConfigured) {
    localStorage.removeItem(LOCAL_KEY);
  } else {
    await seedSupabaseData();
  }
}

/* ---------- auth ---------- */
function getExpectedPassword() {
  try {
    return localStorage.getItem(AUTH_PWD_KEY) || SITE.admin.defaultPassword;
  } catch {
    return SITE.admin.defaultPassword;
  }
}

export async function signIn(email, password) {
  const normalizedEmail = (email || '').trim().toLowerCase();
  const cleanPassword = (password || '').trim();
  if (!normalizedEmail || !cleanPassword) {
    throw new Error('Please enter both your admin email and password.');
  }

  // 1. Try Supabase Auth first when configured
  if (isSupabaseConfigured) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: cleanPassword,
    });
    if (!error && data?.user) {
      return data.user;
    }
  }

  // 2. Local admin check fallback
  const isAllowedEmail = SITE.admin.emails.includes(normalizedEmail);
  const expectedPassword = getExpectedPassword();

  if (isAllowedEmail) {
    if (cleanPassword !== expectedPassword && password !== expectedPassword) {
      throw new Error('Incorrect admin password.');
    }
    const sessionUser = {
      id: 'admin-local',
      email: normalizedEmail,
      role: 'admin',
      signedInAt: new Date().toISOString(),
    };
    memorySessionUser = sessionUser;
    notifyAuth(sessionUser);
    return sessionUser;
  }

  throw new Error('Incorrect admin email or password.');
}

export async function signOut() {
  memorySessionUser = null;
  try {
    sessionStorage.removeItem(AUTH_SESSION_KEY);
  } catch { /* ignore */ }
  notifyAuth(null);
  if (isSupabaseConfigured) await supabase.auth.signOut();
}

export async function updateAdminPassword(currentPassword, newPassword) {
  if (!newPassword || newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  if (isSupabaseConfigured) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
    return;
  }
  const expected = getExpectedPassword();
  if (currentPassword !== expected) {
    throw new Error('Current password is incorrect.');
  }
  localStorage.setItem(AUTH_PWD_KEY, newPassword);
}

/** Returns true if the current session belongs to an authorized admin. */
export async function checkIsAdmin(user) {
  if (!user) return false;
  if (!isSupabaseConfigured) {
    return SITE.admin.emails.includes((user.email || '').toLowerCase());
  }
  const { data, error } = await supabase.from('admin_users').select('user_id').eq('user_id', user.id).maybeSingle();
  return (!error && !!data) || SITE.admin.emails.includes((user.email || '').toLowerCase());
}

export function onAuthChange(callback) {
  authListeners.add(callback);
  let unsubSupabase = () => {};
  if (isSupabaseConfigured) {
    const { data } = supabase.auth.onAuthStateChange((_e, session) => callback(session?.user ?? null));
    unsubSupabase = () => data.subscription.unsubscribe();
  }
  return () => {
    authListeners.delete(callback);
    unsubSupabase();
  };
}

export async function getCurrentUser() {
  if (isSupabaseConfigured) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) return data.session.user;
  }
  return memorySessionUser;
}

/* ---------- edge function helper (payments, verification & receipts) ---------- */
async function callEdgeFunction(fnName, body, accessToken = null) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Backend payment service is not configured.');
  }
  const res = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/${fnName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken || SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(body || {}),
  });

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    throw new Error(payload?.error || payload?.message || `Service request failed (${res.status}).`);
  }
  return payload;
}

export async function initializeOrderPayment({ customer, delivery, items, discountCode }) {
  return callEdgeFunction('initialize-payment', {
    customer,
    delivery,
    items: items.map((i) => ({
      productId: i.productId,
      size: i.size || null,
      color: i.color || null,
      quantity: i.quantity,
    })),
    discountCode: discountCode || undefined,
    redirectOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
  });
}

export async function verifyOrderPayment({ reference, token }) {
  return callEdgeFunction('verify-payment', { reference, token });
}

export async function fetchOrderReceipt({ orderNumber, token, email }) {
  return callEdgeFunction('get-receipt', { orderNumber, token, email });
}

export async function retryOrderPayment({ orderNumber, token, email }) {
  return callEdgeFunction('retry-payment', {
    orderNumber,
    token,
    email,
    redirectOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
  });
}

export async function validateDiscountCode(code, subtotal) {
  return callEdgeFunction('validate-discount', { code, subtotal });
}

export function saveRecentReceiptRef({ orderNumber, token, reference }) {
  if (!orderNumber || !token) return;
  try {
    const existing = getRecentReceiptRefs().filter((r) => r.orderNumber !== orderNumber);
    const next = [{ orderNumber, token, reference: reference || '', savedAt: new Date().toISOString() }, ...existing].slice(0, 8);
    localStorage.setItem(RECENT_RECEIPTS_KEY, JSON.stringify(next));
  } catch { /* ignore storage restrictions */ }
}

export function getRecentReceiptRefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_RECEIPTS_KEY));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/* ---------- admin order management ---------- */
export async function fetchAdminOrders({ paymentStatus = 'all', orderStatus = 'all', search = '' } = {}) {
  const res = await fetchAdminOrdersState({ paymentStatus, orderStatus, search });
  return res.orders;
}

export async function fetchAdminOrdersState({ paymentStatus = 'all', orderStatus = 'all', search = '' } = {}) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is required to manage customer orders.');
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) {
    throw new Error('You are currently in a local offline admin session. Sign out and sign back in with your Supabase Admin email & password to view live orders.');
  }

  const res = await callEdgeFunction('admin-orders', {
    action: 'list',
    paymentStatus,
    orderStatus,
    search,
  }, token);
  return {
    orders: res.orders || [],
    whatsappAlertStatus: res.whatsappAlertStatus || null,
  };
}

export async function testAdminWhatsAppAlert() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is required to test WhatsApp notifications.');
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) {
    throw new Error('Please sign in with your Supabase Admin password first.');
  }
  return callEdgeFunction('admin-orders', { action: 'test_whatsapp' }, token);
}

export async function resendOrderWhatsAppAlert(orderId) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is required to resend WhatsApp alerts.');
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) {
    throw new Error('Please sign in with your Supabase Admin password first.');
  }
  return callEdgeFunction('admin-orders', { action: 'resend_whatsapp', orderId }, token);
}

export async function updateAdminOrderStatus(orderId, orderStatus) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is required to update orders.');
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) {
    throw new Error('Please sign in with your Supabase Admin password to update order fulfilment status.');
  }
  const res = await callEdgeFunction('admin-orders', {
    action: 'update_status',
    orderId,
    orderStatus,
  }, token);
  return res.order;
}

