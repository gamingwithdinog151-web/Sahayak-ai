import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'sahayak-uploads-'));

process.env.NODE_ENV = 'test';
process.env.DEMO_OTP_MODE = 'true';
process.env.JWT_SECRET = 'test-jwt-secret-must-be-at-least-32-characters';
process.env.OTP_HASH_SECRET = 'test-otp-secret-32-chars-minimum-000000';
process.env.PGLITE_DIR = 'memory://';
process.env.UPLOAD_DIR = tmpUploads;

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f80f000101010018dd8d240000000049454e44ae426082',
  'hex'
);

let app;
let closeDb;
let mockAiServer;

beforeAll(async () => {
  // Start lightweight mock FastAPI vision server on an ephemeral loopback port
  mockAiServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, mode: 'demo' }));
    }
    if (req.url === '/analyze' && req.method === 'POST') {
      req.on('data', () => {});
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            mode: 'demo',
            model: 'demo-catalog',
            stitched: false,
            quality: [{ image_index: 0, width: 1200, height: 800, sharpness: 140.2, brightness: 112.5, ok: true, issues: [] }],
            items: [
              {
                label: 'Maggi 70g',
                brand: 'Nestle',
                category: 'Noodles & Pasta',
                count: 2,
                confidence: 0.91,
                boxes: [
                  { x: 0.07, y: 0.155, w: 0.11, h: 0.285 },
                  { x: 0.19, y: 0.155, w: 0.11, h: 0.285 },
                ],
                image_index: 0,
                source: 'demo',
              },
              {
                label: 'Parle-G 70g',
                brand: 'Parle',
                category: 'Biscuits & Snacks',
                count: 3,
                confidence: 0.55,
                boxes: [
                  { x: 0.36, y: 0.155, w: 0.09, h: 0.285 },
                  { x: 0.46, y: 0.155, w: 0.09, h: 0.285 },
                  { x: 0.56, y: 0.155, w: 0.09, h: 0.285 },
                ],
                image_index: 0,
                source: 'demo',
              },
              {
                label: 'Sunfeast Marie Light',
                brand: 'ITC',
                category: 'Biscuits & Snacks',
                count: 1,
                confidence: 0.90,
                boxes: [{ x: 0.70, y: 0.155, w: 0.11, h: 0.285 }],
                image_index: 0,
                source: 'demo',
              },
            ],
            empty_spaces: [{ image_index: 0, box: { x: 0.7, y: 0.2, w: 0.2, h: 0.25 }, description: 'Empty shelf gap' }],
            notes: ['DEMO VISION MODE: Test response.'],
          })
        );
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockAiServer.listen(0, '127.0.0.1', resolve));
  const aiPort = mockAiServer.address().port;
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${aiPort}`;

  const { config } = await import('../src/config.js');
  config.aiServiceUrl = process.env.AI_SERVICE_URL;

  const dbMod = await import('../src/db/index.js');
  closeDb = dbMod.closeDb;
  await dbMod.initDb({ pgliteDir: 'memory://' });

  const { createApp } = await import('../src/app.js');
  app = createApp();
});

afterAll(async () => {
  if (closeDb) await closeDb();
  if (mockAiServer) await new Promise((resolve) => mockAiServer.close(resolve));
  fs.rmSync(tmpUploads, { recursive: true, force: true });
});

async function loginDemo(mobile) {
  const reqRes = await request(app).post('/api/auth/otp/request').send({ mobile }).expect(200);
  expect(reqRes.body.mode).toBe('demo');
  expect(reqRes.body.demoOtp).toMatch(/^\d{6}$/);
  const verRes = await request(app)
    .post('/api/auth/otp/verify')
    .send({ mobile, code: reqRes.body.demoOtp })
    .expect(200);
  return verRes.body;
}

describe('Sahayak AI End-to-End API', () => {
  let ownerToken;
  let shopId;
  let staffToken;

  it('authenticates via +91 demo OTP, supports bcrypt password login, and seeds demo shop', async () => {
    const health = await request(app).get('/api/health').expect(200);
    expect(health.body.ok).toBe(true);
    expect(health.body.otpMode).toBe('demo');

    const auth = await loginDemo('9999999999');
    ownerToken = auth.token;
    expect(auth.user.mobile).toBe('+919999999999');

    // Set password & log in with bcrypt
    await request(app)
      .post('/api/auth/password/set')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ password: 'KiranaStrongPass!99' })
      .expect(200);

    const pwLogin = await request(app)
      .post('/api/auth/password/login')
      .send({ mobile: '9999999999', password: 'KiranaStrongPass!99' })
      .expect(200);
    expect(pwLogin.body.token).toBeTruthy();

    await request(app)
      .post('/api/auth/password/login')
      .send({ mobile: '9999999999', password: 'WrongPassword' })
      .expect(401);

    // Seed demo kirana store
    const seedRes = await request(app)
      .post('/api/shops/seed-demo')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    shopId = seedRes.body.shop.id;
    expect(seedRes.body.shop.name).toBe('Sharma General Store');

    const dash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .expect(200);
    expect(dash.body.stats.totalProducts).toBe(12);
    expect(dash.body.stats.lowStock).toBeGreaterThanOrEqual(3);
    expect(dash.body.stats.outOfStock).toBe(1);
    expect(dash.body.recommendations.length).toBeGreaterThan(0);
    expect(dash.body.trend.length).toBe(14);
  });

  it('enforces owner vs staff role permissions cleanly', async () => {
    await request(app)
      .post('/api/shop/members')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ mobile: '9888888888' })
      .expect(201);

    const staffAuth = await loginDemo('9888888888');
    staffToken = staffAuth.token;

    // Staff can read products
    await request(app)
      .get('/api/products')
      .set('Authorization', `Bearer ${staffToken}`)
      .set('X-Shop-Id', String(shopId))
      .expect(200);

    // Staff cannot update shop settings
    await request(app)
      .put('/api/shop')
      .set('Authorization', `Bearer ${staffToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ name: 'Hijacked Name' })
      .expect(403);
  });

  it('scans a shelf, supports manual corrections, confirms stock, generates WhatsApp order, and receives delivery', async () => {
    const scanRes = await request(app)
      .post('/api/scans')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .field('stitch', 'false')
      .field('demoMode', 'true')
      .field('clientRef', 'offline-ref-001')
      .attach('images', TINY_PNG, 'shelf.png')
      .expect(201);

    const scanId = scanRes.body.scan.id;
    expect(scanRes.body.items.length).toBe(3);
    const parleItem = scanRes.body.items.find((i) => i.label === 'Parle-G 70g');
    const variantMismatch = scanRes.body.items.find((i) => i.label === 'Sunfeast Marie Light');
    expect(parleItem.needs_review).toBe(true); // confidence 0.55 < 0.65
    expect(parleItem.status).toBe('pending');
    expect(variantMismatch.product_id).toBeNull(); // exact SKU match rejects Sunfeast Marie Light != Sunfeast Marie 120g

    const { matchProduct } = await import('../src/services/vision.js');
    expect(matchProduct({ label: 'Parle-G Gold' }, [{ id: 1, name: 'Parle-G 70g', brand: 'Parle' }]).product).toBeNull();

    // Reject unmatched variant so only confirmed shelf items update
    await request(app)
      .patch(`/api/scans/${scanId}/items/${variantMismatch.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ status: 'rejected' })
      .expect(200);

    // Duplicate clientRef deduplication
    const dupRes = await request(app)
      .post('/api/scans')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .field('clientRef', 'offline-ref-001')
      .attach('images', TINY_PNG, 'shelf.png')
      .expect(200);
    expect(dupRes.body.duplicate).toBe(true);

    // Manual correction & accept low-confidence item
    await request(app)
      .patch(`/api/scans/${scanId}/items/${parleItem.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ correctedCount: 3, status: 'accepted' })
      .expect(200);

    const confirmRes = await request(app)
      .post(`/api/scans/${scanId}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ createMissingProducts: true })
      .expect(200);
    expect(confirmRes.body.updates.length).toBe(2);

    // Verify Parle-G stock updated to 3
    const prodSearch = await request(app)
      .get('/api/products?search=Parle-G')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .expect(200);
    const parle = prodSearch.body.products[0];
    expect(parle.current_stock).toBe(3);

    // Generate restocking orders — must auto-split between Gupta Agencies and Balaji Traders
    const genRes = await request(app)
      .post('/api/orders/generate')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({})
      .expect(201);
    expect(genRes.body.orders.length).toBe(2);
    const distNames = genRes.body.orders.map((o) => o.distributor_name).sort();
    expect(distNames).toEqual(['Balaji Traders', 'Gupta Agencies']);

    const order = genRes.body.orders.find((o) => o.distributor_name === 'Balaji Traders');
    const parleLine = order.items.find((it) => it.product_name.includes('Parle-G'));
    const laysLine = order.items.find((it) => it.product_name.includes('Lays'));
    expect(parleLine.free_qty).toBeGreaterThanOrEqual(2);
    expect(parleLine.unit_price).toBe(8.5);
    expect(laysLine.quantity).toBe(12);
    expect(laysLine.explanation).toContain('Sells ~');
    expect(laysLine.explanation).toContain('covers 6 days');
    expect(laysLine.unit_price).toBe(16.5);
    expect(order.whatsappLink).toMatch(/^https:\/\/wa\.me\/91\d+\?text=/);
    expect(order.message).toContain('Sharma General Store');
    expect(order.message).toContain('FREE');

    // Create custom manual item order locked in-transit & verify dashboard inTransit
    const customOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({
        distributorId: order.distributor_id,
        status: 'sent',
        items: [
          {
            productId: null,
            productName: 'Tata Tea Gold 250g',
            quantity: 10,
            unit: 'pack',
            unitPrice: 115,
          },
          {
            productId: laysLine.product_id,
            quantity: 24,
            unit: 'pack',
            unitPrice: 16.5,
          },
        ],
      })
      .expect(201);
    expect(customOrderRes.body.order.message).toContain('Tata Tea Gold 250g × 10 pack @ ₹115.00 = ₹1150.00');

    const dashAfterSent = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .expect(200);
    expect(dashAfterSent.body.inTransit.some((t) => t.product_id === laysLine.product_id && t.qty === 24)).toBe(true);
    // Double-order protection: Lays is no longer recommended because 24 (+2 free) is in transit
    expect(dashAfterSent.body.recommendations.some((r) => r.productId === laysLine.product_id)).toBe(false);

    // Test Godown Override (zeroes out Parle-G item cleanly)
    const godownRes = await request(app)
      .put(`/api/orders/${order.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({
        distributorId: order.distributor_id,
        items: order.items.map((it) => ({
          productId: it.product_id,
          quantity: it.id === parleLine.id ? 0 : it.quantity,
          godownOverride: it.id === parleLine.id,
        })),
      })
      .expect(200);
    expect(godownRes.body.order.items.find((i) => i.product_id === parleLine.product_id).godown_override).toBe(true);
    expect(godownRes.body.order.message).not.toContain('Parle-G');

    // Mark sent -> delivered (adds stock)
    await request(app)
      .post(`/api/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ status: 'sent' })
      .expect(200);

    await request(app)
      .post(`/api/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ status: 'delivered', receiveStock: true })
      .expect(200);

    // Verify CSV exports return valid CSV
    for (const csvPath of [
      '/api/products/export.csv',
      '/api/orders/export.csv',
      '/api/reports/daily.csv',
      '/api/reports/inventory.csv',
      '/api/activity.csv',
    ]) {
      const csvRes = await request(app)
        .get(csvPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Shop-Id', String(shopId))
        .expect(200);
      expect(csvRes.headers['content-type']).toContain('text/csv');
    }
  });

  it('supports product CRUD, restock settings persistence, Render URL normalization, and direct SPA route refreshes', async () => {
    const { normalizeServiceUrl } = await import('../src/config.js');
    expect(normalizeServiceUrl('sahayak-ai-vision:10000')).toBe('http://sahayak-ai-vision:10000');
    expect(normalizeServiceUrl('sahayak-ai-vision.onrender.com')).toBe('https://sahayak-ai-vision.onrender.com');
    expect(normalizeServiceUrl('https://custom-ai.example.com/')).toBe('https://custom-ai.example.com');

    // Health check includes live DB verification
    const health = await request(app).get('/api/health').expect(200);
    expect(health.body.db.ok).toBe(true);

    // Product CRUD + stock update
    const createProd = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({
        name: 'Tata Tea Agni 250g',
        brand: 'Tata',
        category: 'Beverages',
        sku: '8904043909999',
        currentStock: 8,
        minStock: 4,
        maxStock: 24,
        purchasePrice: 62,
        sellingPrice: 70,
        packSize: 12,
      })
      .expect(201);
    const createdId = createProd.body.product.id;

    await request(app)
      .post(`/api/products/${createdId}/stock`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({ stock: 6, type: 'manual', note: 'Evening count' })
      .expect(200);

    const prodDetail = await request(app)
      .get(`/api/products/${createdId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .expect(200);
    expect(prodDetail.body.product.current_stock).toBe(6);

    await request(app)
      .delete(`/api/products/${createdId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .expect(200);

    // Persist custom restock settings and verify /api/auth/me returns them on page refresh
    await request(app)
      .put('/api/shop')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .send({
        name: 'Sharma General Store',
        ownerName: 'Ramesh',
        city: 'New Delhi',
        leadTimeDays: 3,
        reviewDays: 4,
        safetyDays: 1,
      })
      .expect(200);

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const activeShop = meRes.body.shops.find((s) => s.id === shopId);
    expect(activeShop.lead_time_days).toBe(3);
    expect(activeShop.review_days).toBe(4);
    expect(activeShop.safety_days).toBe(1);

    // Verify SPA catch-all serves built index.html on direct navigation / refresh of every client route
    for (const spaRoute of ['/', '/login', '/app', '/app/scan', '/app/products', '/app/orders', '/app/reports', '/app/settings']) {
      const htmlRes = await request(app).get(spaRoute).expect(200);
      expect(htmlRes.headers['content-type']).toContain('text/html');
      expect(htmlRes.text).toContain('<div id="root"></div>');
    }

    // Unknown API route returns JSON 401 when unauthenticated and JSON 404 when authenticated (never SPA HTML)
    await request(app).get('/api/does-not-exist').expect(401);
    const notFound = await request(app)
      .get('/api/does-not-exist')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Shop-Id', String(shopId))
      .expect(404);
    expect(notFound.body.error).toBe('Not found');
  });
});
