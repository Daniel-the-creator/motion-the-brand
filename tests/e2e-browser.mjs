import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PREVIEW_PORT = 4179;
const CDP_PORT = 9229;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
const DIST_DIR = path.join(process.cwd(), 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

function startStaticSpaServer() {
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    let filePath = path.join(DIST_DIR, cleanUrl === '/' ? 'index.html' : cleanUrl);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => server.listen(PREVIEW_PORT, '127.0.0.1', () => resolve(server)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return;
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method && this.eventHandlers.has(msg.method)) {
        for (const fn of this.eventHandlers.get(msg.method)) {
          fn(msg.params);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.eventHandlers.has(method)) this.eventHandlers.set(method, []);
    this.eventHandlers.get(method).push(fn);
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function runE2E() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-cdp-'));
  const server = await startStaticSpaServer();

  let chromeProc = null;
  let cdp = null;

  try {
    await waitForHttp(BASE_URL, 10000);

    chromeProc = spawn(
      CHROME_PATH,
      [
        '--headless=new',
        '--disable-gpu',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: true },
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`, 15000);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'Chrome page target must expose WebSocket URL');

    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    const consoleErrors = [];
    const pageExceptions = [];
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        consoleErrors.push(p.args.map((a) => a.value || a.description).join(' '));
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      pageExceptions.push(p.exceptionDetails?.text || 'Uncaught exception');
    });

    // Enable Fetch interception for Supabase REST + Edge Functions so E2E runs cleanly offline
    await cdp.send('Fetch.enable', {
      patterns: [
        { urlPattern: '*supabase.co/functions/v1/*' },
        { urlPattern: '*supabase.co/rest/v1/*' },
      ],
    });

    const sampleReceipt = {
      id: 'uuid-test-1',
      order_number: 'ORD-0001',
      customer_name: 'Chidi Okonkwo',
      customer_email: 'chidi@example.com',
      customer_phone: '08012345678',
      delivery_address: '14 Admiralty Way, Lekki Phase 1',
      delivery_city: 'Lekki',
      delivery_state: 'Lagos',
      delivery_instructions: 'Call gate',
      subtotal: 30000,
      delivery_fee: 3500,
      discount: 0,
      discount_code: null,
      total_amount: 33500,
      currency: 'NGN',
      payment_reference: 'MTN-E2E-PAID-001',
      paystack_transaction_id: '987654321',
      payment_channel: 'card',
      payment_authorization: { brand: 'visa', last4: '4081', bank: 'TEST BANK' },
      payment_status: 'paid',
      order_status: 'processing',
      paid_at: '2026-12-04T00:00:00.000Z',
      created_at: '2026-12-04T00:00:00.000Z',
      items: [
        {
          id: 'item-1',
          product_id: 'p-believe',
          product_name: 'MOTION "For Those Who Believe" Tee',
          product_slug: 'motion-for-those-who-believe-tee',
          product_image: '/images/products/motion-believe-white.png',
          selected_size: 'L',
          selected_colour: 'White',
          quantity: 2,
          unit_price: 15000,
          total_price: 30000,
        },
      ],
    };

    let initRequestCaptured = null;

    cdp.on('Fetch.requestPaused', async (ev) => {
      const url = ev.request.url;
      let status = 200;
      let payload = {};

      if (ev.request.method === 'OPTIONS') {
        const reqHeaders =
          ev.request.headers['Access-Control-Request-Headers'] ||
          ev.request.headers['access-control-request-headers'] ||
          '*';
        await cdp.send('Fetch.fulfillRequest', {
          requestId: ev.requestId,
          responseCode: 204,
          responseHeaders: [
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: reqHeaders },
            { name: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
          ],
          body: '',
        });
        return;
      }

      if (url.includes('/rest/v1/')) {
        const u = new URL(url);
        let restBody = [];
        if (url.includes('/rest/v1/delivery_states')) {
          restBody = [
            { id: 'st-oyo', country: 'Nigeria', name: 'Oyo', code: 'OY', is_active: true, sort_order: 1, default_zone: null },
            { id: 'st-lag', country: 'Nigeria', name: 'Lagos', code: 'LA', is_active: true, sort_order: 2, default_zone: { id: 'z-sw', name: 'South-West Driver Hub', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true } },
            { id: 'st-ogn', country: 'Nigeria', name: 'Ogun', code: 'OG', is_active: true, sort_order: 4, default_zone: { id: 'z-sw', name: 'South-West Driver Hub', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true } },
            { id: 'st-osn', country: 'Nigeria', name: 'Osun', code: 'OS', is_active: true, sort_order: 5, default_zone: { id: 'z-sw', name: 'South-West Driver Hub', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true } },
            { id: 'st-fct', country: 'Nigeria', name: 'FCT - Abuja', code: 'FC', is_active: false, sort_order: 3, default_zone: null },
            { id: 'st-bor', country: 'Nigeria', name: 'Borno', code: 'BO', is_active: false, sort_order: 27, default_zone: null },
          ];
        } else if (url.includes('/rest/v1/delivery_cities')) {
          const stFilter = u.searchParams.get('state_id') || '';
          if (stFilter.includes('st-oyo')) {
            restBody = [
              { id: 'ct-ib', state_id: 'st-oyo', name: 'Ibadan', is_active: true, sort_order: 1, default_zone: null },
              { id: 'ct-ogb', state_id: 'st-oyo', name: 'Ogbomoso', is_active: false, sort_order: 2, default_zone: null },
            ];
          } else if (stFilter.includes('st-lag')) {
            restBody = [
              { id: 'ct-lag-hub', state_id: 'st-lag', name: 'Sango / Abule-Egba (Driver Hub)', is_active: true, sort_order: 0, default_zone: { id: 'z-sw', name: 'South-West Driver Hub', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true } },
              { id: 'ct-lek', state_id: 'st-lag', name: 'Lekki & Ajah', is_active: false, sort_order: 3, default_zone: null },
            ];
          } else if (stFilter.includes('st-ogn')) {
            restBody = [{ id: 'ct-ogn-hub', state_id: 'st-ogn', name: 'Abeokuta (Kuto Driver Hub)', is_active: true, sort_order: 0, default_zone: null }];
          } else if (stFilter.includes('st-osn')) {
            restBody = [{ id: 'ct-osn-hub', state_id: 'st-osn', name: 'Osogbo (Olaiya Driver Hub)', is_active: true, sort_order: 0, default_zone: null }];
          }
        } else if (url.includes('/rest/v1/delivery_lgas')) {
          const stFilter = u.searchParams.get('state_id') || '';
          if (stFilter.includes('st-oyo')) {
            restBody = [
              { id: 'lga-ido', state_id: 'st-oyo', name: 'Ido', is_active: true, default_zone: null },
              { id: 'lga-ogbn', state_id: 'st-oyo', name: 'Ogbomoso North', is_active: false, default_zone: null },
            ];
          } else if (stFilter.includes('st-lag')) {
            restBody = [
              { id: 'lga-ifa', state_id: 'st-lag', name: 'Ifako-Ijaiye', is_active: true, default_zone: null },
              { id: 'lga-eti', state_id: 'st-lag', name: 'Eti-Osa', is_active: false, default_zone: null },
            ];
          } else if (stFilter.includes('st-ogn')) {
            restBody = [{ id: 'lga-abs', state_id: 'st-ogn', name: 'Abeokuta South', is_active: true, default_zone: null }];
          } else if (stFilter.includes('st-osn')) {
            restBody = [{ id: 'lga-osg', state_id: 'st-osn', name: 'Osogbo', is_active: true, default_zone: null }];
          }
        } else if (url.includes('/rest/v1/delivery_city_lgas')) {
          restBody = [
            { city_id: 'ct-ib', lga_id: 'lga-ido' },
            { city_id: 'ct-ogb', lga_id: 'lga-ogbn' },
            { city_id: 'ct-lag-hub', lga_id: 'lga-ifa' },
            { city_id: 'ct-lek', lga_id: 'lga-eti' },
            { city_id: 'ct-ogn-hub', lga_id: 'lga-abs' },
            { city_id: 'ct-osn-hub', lga_id: 'lga-osg' },
          ];
        } else if (url.includes('/rest/v1/delivery_neighbourhoods')) {
          const stFilter = u.searchParams.get('state_id') || '';
          if (stFilter.includes('st-oyo')) {
            restBody = [
              { id: 'nb-apata', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ido', name: 'Apata', delivery_fee: 2000, eta_text: '1–2 working days', is_active: true, zone: { id: 'z-1', name: 'Zone 1 – Very close', delivery_fee: 2000, eta_text: '1–2 working days', is_active: true } },
              { id: 'nb-olo', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ido', name: 'Ologuneru', delivery_fee: 5500, eta_text: '2–3 working days', is_active: true, zone: { id: 'z-4', name: 'Zone 4 – Far', delivery_fee: 5500, eta_text: '2–3 working days', is_active: true } },
              { id: 'nb-apete', state_id: 'st-oyo', city_id: 'ct-ib', lga_id: 'lga-ido', name: 'Apete', delivery_fee: 7000, eta_text: '2–3 working days', is_active: true, zone: { id: 'z-6', name: 'Zone 6 – Extreme', delivery_fee: 7000, eta_text: '2–3 working days', is_active: true } },
              { id: 'nb-takie', state_id: 'st-oyo', city_id: 'ct-ogb', lga_id: 'lga-ogbn', name: 'Takie', delivery_fee: null, eta_text: 'Quote via WhatsApp or Snapchat', is_active: false, zone: null },
            ];
          } else if (stFilter.includes('st-lag')) {
            restBody = [
              { id: 'nb-lag-hub', state_id: 'st-lag', city_id: 'ct-lag-hub', lga_id: 'lga-ifa', name: 'Sango / Abule-Egba Driver Pickup Point', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true, zone: { id: 'z-sw', name: 'South-West Driver Hub', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true } },
              { id: 'nb-lek-p1', state_id: 'st-lag', city_id: 'ct-lek', lga_id: 'lga-eti', name: 'Lekki Phase 1', delivery_fee: null, eta_text: 'Quote via WhatsApp or Snapchat', is_active: false, zone: null },
            ];
          } else if (stFilter.includes('st-ogn')) {
            restBody = [
              { id: 'nb-ogn-hub', state_id: 'st-ogn', city_id: 'ct-ogn-hub', lga_id: 'lga-abs', name: 'Kuto Park Driver Pickup Point', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true, zone: { id: 'z-sw', name: 'South-West Driver Hub', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true } },
            ];
          } else if (stFilter.includes('st-osn')) {
            restBody = [
              { id: 'nb-osn-hub', state_id: 'st-osn', city_id: 'ct-osn-hub', lga_id: 'lga-osg', name: 'Olaiya Park Driver Pickup Point', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true, zone: { id: 'z-sw', name: 'South-West Driver Hub', delivery_fee: 6000, eta_text: '2–4 working days', is_active: true } },
            ];
          }
        } else if (url.includes('/rest/v1/delivery_location_requests') && ev.request.method === 'POST') {
          await cdp.send('Fetch.fulfillRequest', {
            requestId: ev.requestId,
            responseCode: 201,
            responseHeaders: [
              { name: 'Access-Control-Allow-Origin', value: '*' },
              { name: 'Content-Type', value: 'application/json' },
            ],
            body: Buffer.from('[]').toString('base64'),
          });
          return;
        }
        await cdp.send('Fetch.fulfillRequest', {
          requestId: ev.requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Content-Type', value: 'application/json' },
          ],
          body: Buffer.from(JSON.stringify(restBody)).toString('base64'),
        });
        return;
      }

      if (url.endsWith('/initialize-payment')) {
        initRequestCaptured = JSON.parse(ev.request.postData || '{}');
        payload = {
          authorization_url: `${BASE_URL}/payment/callback?order=ORD-0001&token=securetok123&reference=MTN-E2E-PAID-001`,
          access_code: 'ac_test',
          reference: 'MTN-E2E-PAID-001',
          order_number: 'ORD-0001',
          receipt_token: 'securetok123',
          subtotal: 30000,
          delivery_fee: 3500,
          discount: 0,
          total_amount: 33500,
          currency: 'NGN',
        };
      } else if (url.endsWith('/verify-payment')) {
        const body = JSON.parse(ev.request.postData || '{}');
        if (body.reference === 'MTN-E2E-ABANDONED') {
          payload = {
            verified: false,
            payment_status: 'abandoned',
            order_status: 'pending_payment',
            order_number: 'ORD-0002',
            message: 'Payment checkout was closed or abandoned before completion.',
            can_retry: true,
          };
        } else {
          payload = {
            verified: true,
            payment_status: 'paid',
            order_status: 'processing',
            order_number: 'ORD-0001',
            email_sent: false,
            receipt: sampleReceipt,
          };
        }
      } else if (url.endsWith('/get-receipt')) {
        const body = JSON.parse(ev.request.postData || '{}');
        if (body.token === 'securetok123' || body.email === 'chidi@example.com') {
          payload = { receipt: sampleReceipt, receipt_token: 'securetok123' };
        } else {
          status = 403;
          payload = { error: 'Order not found or invalid verification credentials.' };
        }
      }

      await cdp.send('Fetch.fulfillRequest', {
        requestId: ev.requestId,
        responseCode: status,
        responseHeaders: [
          { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Content-Type', value: 'application/json' },
        ],
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
      });
    });

    const goto = async (route, waitText) => {
      await cdp.send('Page.navigate', { url: `${BASE_URL}${route}` });
      for (let i = 0; i < 45; i++) {
        const ready = await cdp.evaluate(`document.body && document.body.innerText.toLowerCase().includes(${JSON.stringify(waitText.toLowerCase())})`);
        if (ready) return;
        await sleep(150);
      }
      const dump = await cdp.evaluate('document.body ? document.body.innerText.slice(0, 500) : ""');
      throw new Error(`Timed out waiting for "${waitText}" on ${route}. Saw: ${dump}`);
    };

    // 1. Desktop responsiveness & homepage check
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await goto('/', 'DECEMBER SALES');
    const heroSaleCheck = await cdp.evaluate(`
      Boolean(document.querySelector('[data-testid="hero-sale-countdown"]')) &&
      document.body.innerText.includes('₦12,000')
    `);
    assert.equal(heroSaleCheck, true, 'Homepage must display live December Sales countdown & ₦12,000 pricing');
    const desktopOverflow = await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth');
    assert.equal(desktopOverflow, true, 'Desktop viewport should have no horizontal overflow');
    console.log('✓ Desktop home + December sales countdown rendered cleanly with zero horizontal overflow');

    // 2. Mobile responsiveness check
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(300);
    const mobileOverflow = await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth');
    assert.equal(mobileOverflow, true, 'Mobile viewport (390px) should have no horizontal overflow');
    console.log('✓ Mobile viewport (390px) rendered cleanly with zero horizontal overflow');

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    // 3. Product selection -> Add to bag -> Cart persistence across refresh -> Quantity update
    await goto('/product/motion-for-those-who-believe-tee', 'Add to bag');
    const productSaleCheck = await cdp.evaluate(`
      Boolean(document.querySelector('[data-testid="sale-countdown"]')) &&
      Array.from(document.querySelectorAll('.line-through')).some(el => el.textContent.includes('₦15,000')) &&
      document.body.innerText.includes('₦12,000')
    `);
    assert.equal(productSaleCheck, true, 'Sale product page must show strikethrough original ₦15,000, ₦12,000 sale price, and countdown timer');
    await cdp.evaluate(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'L')?.click();
    `);
    await sleep(150);
    await cdp.evaluate(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.toLowerCase().includes('add to bag'))?.click();
    `);
    await sleep(350);
    const bagText1 = await cdp.evaluate('document.body.innerText.toLowerCase().includes("proceed to checkout")');
    assert.equal(bagText1, true, 'Cart drawer should open with Proceed to Checkout CTA');

    // Increase qty 1 -> 2 in cart drawer
    await cdp.evaluate(`document.querySelector('aside[aria-label="Shopping bag"] button[aria-label="Increase quantity"]')?.click()`);
    await sleep(200);
    // Refresh and verify persistence in localStorage
    await cdp.send('Page.reload');
    await sleep(700);
    const persistedCart = await cdp.evaluate('JSON.parse(localStorage.getItem("motion_cart_v1") || "[]")');
    assert.equal(persistedCart.length, 1);
    assert.equal(persistedCart[0].price, 12000, 'Cart item should carry ₦12,000 December sale price');
    assert.equal(persistedCart[0].quantity, 2, 'Cart quantity 2 must persist across page reload');
    console.log('✓ Shopping bag add (₦12,000 sale price + strikethrough + countdown), quantity update & refresh persistence verified');

    // 4. Checkout page validation & submission (including mobile 390px responsiveness check)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await goto('/checkout', 'Customer Information');
    const mobileCheckoutOverflow = await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth');
    assert.equal(mobileCheckoutOverflow, true, 'Mobile checkout (390px) must have zero horizontal overflow');
    console.log('✓ Mobile checkout (390px) rendered cleanly with zero horizontal overflow');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(150);

    // Toggle Pick Up at Studio and confirm fee switches to FREE and address field hides
    await cdp.evaluate(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Pick Up at Studio'))?.click()
    `);
    await sleep(150);
    const pickupActive = await cdp.evaluate(`
      document.body.innerText.includes('Studio Pickup (Ibadan)') &&
      document.body.innerText.toLowerCase().includes('ready within 2 days') &&
      document.body.innerText.includes('FREE') &&
      !document.querySelector('#checkout-address')
    `);
    assert.equal(pickupActive, true, 'Selecting Pick Up at Studio should show Studio Pickup (Ibadan) FREE and hide street address input');
    await cdp.evaluate(`
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Delivery / Driver Hub'))?.click()
    `);
    await sleep(150);
    console.log('✓ Pick Up at Studio toggle updates delivery fee to FREE and hides address fields');

    // Submit invalid empty form
    await cdp.evaluate(`document.querySelector('form button[type="submit"]')?.click()`);
    await sleep(200);
    const valMsg = await cdp.evaluate('document.body.innerText.toLowerCase().includes("please enter your full name.")');
    assert.equal(valMsg, true, 'Checkout form should validate required customer & delivery fields');
    console.log('✓ Checkout form validation caught empty fields');

    // Helper to choose from SearchableSelect (waits for async state hierarchy loads)
    const selectOption = async (buttonId, optionLabel) => {
      for (let w = 0; w < 25; w++) {
        const ready = await cdp.evaluate(`(() => { const b = document.querySelector(${JSON.stringify(buttonId)}); return Boolean(b && !b.disabled); })()`);
        if (ready) break;
        await sleep(100);
      }
      await cdp.evaluate(`document.querySelector(${JSON.stringify(buttonId)})?.click()`);
      await sleep(120);
      const clicked = await cdp.evaluate(`
        (() => {
          const btns = Array.from(document.querySelectorAll('[role="option"]'));
          const match = btns.find(b => b.textContent.includes(${JSON.stringify(optionLabel)}));
          if (match) { match.click(); return true; }
          return false;
        })()
      `);
      assert.equal(clicked, true, `Expected option "${optionLabel}" in ${buttonId}`);
      await sleep(200);
    };

    // On-Quote check for states outside Oyo/Lagos/Ogun/Osun (WhatsApp + Snapchat links with item & destination details)
    await selectOption('#checkout-state', 'FCT - Abuja');
    const quoteCheck = await cdp.evaluate(`
      (() => {
        const text = document.body.innerText.toLowerCase();
        const waLink = Array.from(document.querySelectorAll('a')).find(a => a.href.includes('wa.me'));
        const decodedWa = waLink ? decodeURIComponent(waLink.href) : '';
        return {
          hasBanner: text.includes('delivery on quote') && text.includes('whatsapp') && text.includes('snapchat'),
          hasOrderItemInWa: decodedWa.includes('ORDER ITEMS') && decodedWa.includes('Quantity: 2') && decodedWa.includes('FCT - Abuja'),
        };
      })()
    `);
    assert.equal(quoteCheck.hasBanner, true, 'Selecting a non-active state must clearly display WhatsApp/Snapchat quote option');
    assert.equal(quoteCheck.hasOrderItemInWa, true, 'WhatsApp quote link must include ordered items, quantities, and destination state');
    console.log('✓ Delivery-on-quote notice (WhatsApp & Snapchat) verified with full item & destination payload for FCT - Abuja');

    // Select Oyo -> verify On-Quote city (Ogbomoso) stays visible alongside Ibadan, then test Apata / Ologuneru / Apete
    await selectOption('#checkout-state', 'Oyo');
    await selectOption('#checkout-city', 'Ogbomoso');
    await selectOption('#checkout-lga', 'Ogbomoso North');
    await selectOption('#checkout-neighbourhood', 'Takie');
    const ogbQuote = await cdp.evaluate('document.body.innerText.toLowerCase().includes("delivery on quote")');
    assert.equal(ogbQuote, true, 'Ogbomoso must stay selectable as On Quote under Oyo');

    await selectOption('#checkout-city', 'Ibadan');
    await selectOption('#checkout-lga', 'Ido');
    await selectOption('#checkout-neighbourhood', 'Apata');
    assert.equal(await cdp.evaluate('document.body.innerText.includes("₦2,000")'), true, 'Apata should display ₦2,000');
    await selectOption('#checkout-neighbourhood', 'Ologuneru');
    assert.equal(await cdp.evaluate('document.body.innerText.includes("₦5,500")'), true, 'Ologuneru should display ₦5,500 within same Ido LGA');
    await selectOption('#checkout-neighbourhood', 'Apete');
    assert.equal(await cdp.evaluate('document.body.innerText.includes("₦7,000")'), true, 'Apete should display ₦7,000 within same Ido LGA');

    // Change State to Lagos -> verify On-Quote cities (Lekki & Ajah) stay selectable AND Driver Hub (₦6,000) works
    await selectOption('#checkout-state', 'Lagos');
    await selectOption('#checkout-city', 'Lekki & Ajah');
    await selectOption('#checkout-lga', 'Eti-Osa');
    await selectOption('#checkout-neighbourhood', 'Lekki Phase 1');
    const lekkiQuoteWa = await cdp.evaluate(`
      (() => {
        const wa = Array.from(document.querySelectorAll('a')).find(a => a.href.includes('wa.me'));
        const decoded = wa ? decodeURIComponent(wa.href) : '';
        return decoded.includes('Lekki Phase 1') && decoded.includes('ORDER ITEMS');
      })()
    `);
    assert.equal(lekkiQuoteWa, true, 'Selecting On-Quote Lekki Phase 1 must include exact area + items in WhatsApp quote');

    await selectOption('#checkout-city', 'Sango / Abule-Egba (Driver Hub)');
    await selectOption('#checkout-lga', 'Ifako-Ijaiye');
    await selectOption('#checkout-neighbourhood', 'Sango / Abule-Egba Driver Pickup Point');
    const lagosHubActive = await cdp.evaluate(`
      document.body.innerText.includes("Sango / Abule-Egba Driver Pickup Point") &&
      document.body.innerText.includes("₦6,000") &&
      !document.body.innerText.includes("Apete")
    `);
    assert.equal(lagosHubActive, true, 'Selecting Sango Driver Hub should display ₦6,000 fee');
    console.log('✓ All Oyo/Lagos On-Quote cities remain selectable alongside Ibadan Zones 1–6 & Lagos ₦6,000 Driver Hub');

    // Fill Customer Info + Nearest Bus Stop (text input) + Full House Address
    await cdp.evaluate(`
      (() => {
        const setVal = (sel, val) => {
          const el = document.querySelector(sel);
          const proto = Object.getOwnPropertyDescriptor(window[el.tagName === 'TEXTAREA' ? 'HTMLTextAreaElement' : 'HTMLInputElement'].prototype, 'value');
          proto.set.call(el, val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        setVal('#checkout-name', 'Chidi Okonkwo');
        setVal('#checkout-email', 'chidi@example.com');
        setVal('#checkout-phone', '08012345678');
        setVal('#checkout-bus-stop', 'Sango Garage');
        setVal('#checkout-address', '14 Old Abeokuta Express Road, Sango');
      })()
    `);
    assert.equal(await cdp.evaluate('document.querySelector("#checkout-bus-stop")?.tagName'), 'INPUT', 'Nearest Bus Stop must be a free-text INPUT, not a dropdown');
    await sleep(150);
    await cdp.evaluate(`document.querySelector('form button[type="submit"]')?.click()`);
    let receiptReady = false;
    for (let i = 0; i < 45; i++) {
      receiptReady = await cdp.evaluate('window.location.pathname.includes("/receipt/ORD-0001") && document.body.innerText.toLowerCase().includes("payment successful") && document.body.innerText.includes("MTN-E2E-PAID-001")');
      if (receiptReady) break;
      await sleep(150);
    }
    assert.ok(initRequestCaptured, 'initialize-payment Edge Function should be invoked');
    assert.equal(initRequestCaptured.total_amount, undefined, 'Frontend must NOT send authoritative total_amount to server');
    assert.equal(initRequestCaptured.delivery.country, 'Nigeria');
    assert.equal(initRequestCaptured.delivery.stateId, 'st-lag');
    assert.equal(initRequestCaptured.delivery.cityId, 'ct-lag-hub');
    assert.equal(initRequestCaptured.delivery.lgaId, 'lga-ifa');
    assert.equal(initRequestCaptured.delivery.neighbourhoodId, 'nb-lag-hub');
    assert.equal(initRequestCaptured.delivery.nearestBusStop, 'Sango Garage');
    assert.equal(initRequestCaptured.items[0].quantity, 2);
    assert.equal(receiptReady, true, 'Verified callback should land on receipt page with PAYMENT SUCCESSFUL');

    // Verify cart was cleared after verified payment
    const clearedCart = await cdp.evaluate('JSON.parse(localStorage.getItem("motion_cart_v1") || "[]")');
    assert.equal(clearedCart.length, 0, 'Cart should clear after verified payment');
    console.log('✓ Checkout -> Paystack init -> Verified callback -> Paid Receipt & Cart clear verified');

    // 5. Abandoned / failed payment callback must NOT show PAID or receipt
    await goto('/payment/callback?order=ORD-0002&token=securetok123&reference=MTN-E2E-ABANDONED', 'Payment Not Completed');
    const showsPaid = await cdp.evaluate('document.body.innerText.toLowerCase().includes("payment successful")');
    assert.equal(showsPaid, false, 'Abandoned payment must NEVER display PAYMENT SUCCESSFUL');
    const showsRetry = await cdp.evaluate('document.body.innerText.toLowerCase().includes("retry payment now")');
    assert.equal(showsRetry, true, 'Abandoned payment should offer Retry Payment Now');
    console.log('✓ Failed/abandoned payment blocked from showing PAID receipt and offers retry');

    // 6. Receipt access security with invalid token
    await goto('/receipt/ORD-0001?token=WRONG-TOKEN', 'Order not found or invalid verification credentials');
    const leaksCustomer = await cdp.evaluate('document.body.innerText.includes("14 Admiralty Way")');
    assert.equal(leaksCustomer, false, 'Invalid receipt token must never expose delivery address or receipt');
    console.log('✓ Receipt security blocks unauthorized token access');

    // 7. Admin Orders dashboard access check (unauthenticated must show Admin Portal login, hide email placeholder, and clear cached tokens)
    await cdp.evaluate(`localStorage.setItem('sb-ubdnxxkbgpisgigadcnk-auth-token', '{"access_token":"stale"}')`);
    await goto('/admin', 'Admin Portal');
    const adminChecks = await cdp.evaluate(`
      (() => {
        const emailInput = document.querySelector('input[type="email"]');
        return {
          placeholder: emailInput?.getAttribute('placeholder') || '',
          staleCleared: localStorage.getItem('sb-ubdnxxkbgpisgigadcnk-auth-token') === null,
        };
      })()
    `);
    assert.equal(adminChecks.placeholder.includes('@'), false, 'Admin login email placeholder must NOT show an email address');
    assert.equal(adminChecks.staleCleared, true, 'Stale Supabase auth token in localStorage must be cleared on load');
    console.log('✓ Unauthenticated /admin requires Admin Portal login, hides email placeholder, and clears stale tokens');

    assert.equal(pageExceptions.length, 0, `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Browser console errors: ${consoleErrors.join('; ')}`);
    console.log('✓ Zero console errors and zero uncaught page exceptions');
  } finally {
    cdp?.close();
    try { chromeProc?.kill(); } catch { /* ignore */ }
    try { server?.close(); } catch { /* ignore */ }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

runE2E().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
