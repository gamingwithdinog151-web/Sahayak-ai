import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireOwner, requireShop } from '../middleware/auth.js';
import { ah, HttpError, logActivity, normalizeMobile, normalizeWhatsapp, parse } from '../utils/http.js';

const shopSchema = z.object({
  name: z.string().trim().min(2).max(80),
  ownerName: z.string().trim().max(80).optional().default(''),
  city: z.string().trim().max(60).optional().default(''),
  mobile: z.string().trim().max(16).optional().default(''),
  leadTimeDays: z.coerce.number().int().min(0).max(60).optional(),
  reviewDays: z.coerce.number().int().min(0).max(60).optional(),
  safetyDays: z.coerce.number().int().min(0).max(30).optional(),
});

const distributorSchema = z.object({
  name: z.string().trim().min(2).max(80),
  whatsapp: z.string().trim().min(10).max(16),
  deliveryDays: z.coerce.number().int().min(0).max(60).default(2),
  deliveryWeekdays: z.array(z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])).max(7).optional().default([]),
  minOrderValue: z.coerce.number().min(0).max(10000000).default(0),
});

function cleanShopMobile(m) {
  if (!m) return null;
  const n = normalizeMobile(m);
  if (!n) throw new HttpError(400, 'Shop mobile must be a valid Indian mobile number');
  return n;
}

export function shopRoutes() {
  const r = Router();

  r.get('/shops', ah(async (req, res) => {
    const { rows } = await db().query(
      `SELECT s.*, m.role FROM shop_members m JOIN shops s ON s.id = m.shop_id WHERE m.user_id = $1 ORDER BY s.id`,
      [req.user.id]
    );
    res.json({ shops: rows });
  }));

  r.post('/shops', ah(async (req, res) => {
    const body = parse(shopSchema, req.body);
    const mobile = cleanShopMobile(body.mobile);
    const shop = await db().tx(async (q) => {
      const { rows } = await q.query(
        `INSERT INTO shops (name, owner_name, city, mobile) VALUES ($1, $2, $3, $4) RETURNING *`,
        [body.name, body.ownerName || null, body.city || null, mobile]
      );
      await q.query(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, 'owner')`, [rows[0].id, req.user.id]);
      await logActivity(q, { shopId: rows[0].id, userId: req.user.id, action: 'create', entity: 'shop', entityId: rows[0].id, details: { name: body.name } });
      return rows[0];
    });
    res.status(201).json({ shop: { ...shop, role: 'owner' } });
  }));

  // Creates a realistic kirana shop ("Sharma General Store") with 12 products, Gupta Agencies & Balaji Traders, and trade schemes.
  r.post('/shops/seed-demo', ah(async (req, res) => {
    const shop = await db().tx(async (q) => {
      const { rows: shopRows } = await q.query(
        `INSERT INTO shops (name, owner_name, city, mobile) VALUES ($1, $2, $3, $4) RETURNING *`,
        ['Sharma General Store', req.user.name || 'Ramesh', 'New Delhi', req.user.mobile]
      );
      const createdShop = shopRows[0];
      await q.query(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, 'owner')`, [createdShop.id, req.user.id]);

      const { rows: d1 } = await q.query(
        `INSERT INTO distributors (shop_id, name, whatsapp, delivery_days, delivery_weekdays, min_order_value)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [createdShop.id, 'Gupta Agencies', '919876543210', 2, 'Tue,Fri', 500]
      );
      const { rows: d2 } = await q.query(
        `INSERT INTO distributors (shop_id, name, whatsapp, delivery_days, delivery_weekdays, min_order_value)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [createdShop.id, 'Balaji Traders', '919812345670', 2, 'Mon,Thu', 600]
      );

      const guptaId = d1[0].id;
      const balajiId = d2[0].id;

      const demoProducts = [
        ['Maggi 70g', 'Nestlé', 'Noodles & Pasta', '8901058851298', 2, 6, 12, 11.50, 14.0, guptaId, 12, 8, 12, 1, 'Buy 12 Maggi 70g, Get 1 Free', 6, 2],
        ['Sunfeast Marie 120g', 'ITC', 'Biscuits & Snacks', '8901725121143', 3, 6, 12, 12.75, 15.0, guptaId, 12, 8, 12, 1, 'Buy 12 Sunfeast Marie 120g, Get 1 Free', 6, 2],
        ['Parle-G 70g', 'Parle', 'Biscuits & Snacks', '8901719110016', 5, 10, 18, 8.50, 10.0, balajiId, 24, 12, 24, 2, 'Buy 24 Parle-G 70g, Get 2 Free', 6, 3],
        ['Lays 52g', 'PepsiCo', 'Biscuits & Snacks', '8901491101837', 3, 8, 12, 16.50, 20.0, balajiId, 12, 14, 12, 1, 'Buy 12 Lays 52g, Get 1 Free', 6, 2],
        ['Tata Salt 1kg', 'Tata', 'Staples', '8904043901015', 0, 5, 10, 24.0, 28.0, balajiId, 10, 10, 10, 1, 'Buy 10 Tata Salt 1kg, Get 1 Free', 5, 2],
        ['Britannia Good Day 72g', 'Britannia', 'Biscuits & Snacks', '8901063141117', 15, 8, 36, 8.8, 10.0, balajiId, 24, 18, 24, 2, 'Buy 24 Good Day, Get 2 Free', 6, 3],
        ['Fortune Sunflower Oil 1L', 'Fortune', 'Staples', '8906007280123', 7, 4, 16, 122.0, 135.0, balajiId, 12, 9, 0, 0, null, 4, 2],
        ['Surf Excel 500g', 'HUL', 'Household', '8901030843211', 9, 5, 10, 68.0, 78.0, guptaId, 12, 10, 12, 1, 'Buy 12 Surf Excel 500g, Get 1 Free', 5, 2],
        ['Brooke Bond Red Label Tea 250g', 'Brooke Bond', 'Beverages', '8901030702112', 6, 4, 18, 124.0, 140.0, guptaId, 12, 12, 0, 0, null, 5, 2],
        ['Amul Pasteurised Butter 100g', 'Amul', 'Dairy', '8901262010016', 8, 4, 20, 53.0, 60.0, balajiId, 10, 14, 0, 0, null, 5, 2],
        ['Clinic Plus Shampoo Sachet', 'HUL', 'Personal Care', '8901030612343', 26, 12, 72, 1.6, 2.0, guptaId, 36, 30, 72, 6, 'Buy 72 Sachets, Get 6 Free', 6, 3],
        ['Haldiram Aloo Bhujia 200g', "Haldiram's", 'Biscuits & Snacks', '8904063210012', 11, 5, 24, 46.0, 55.0, balajiId, 12, 15, 12, 1, 'Buy 12 Bhujia, Get 1 Free', 5, 2],
      ];

      for (const [name, brand, category, sku, stock, minStock, maxStock, purchase, selling, distId, packSize, consumed12d, schemeBuy, schemeFree, schemeLabel, shelfDepth, shelfCols] of demoProducts) {
        const { rows: pRows } = await q.query(
          `INSERT INTO products (shop_id, name, brand, category, sku, current_stock, min_stock, max_stock,
             purchase_price, selling_price, distributor_id, pack_size, scheme_buy_qty, scheme_free_qty, scheme_label, shelf_depth, shelf_columns)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
          [createdShop.id, name, brand, category, sku, stock, minStock, maxStock, purchase, selling, distId, packSize, schemeBuy, schemeFree, schemeLabel, shelfDepth, shelfCols]
        );
        const productId = pRows[0].id;
        const startStock = stock + consumed12d;
        await q.query(
          `INSERT INTO stock_movements (shop_id, product_id, type, previous_stock, new_stock, delta, user_id, note, created_at)
           VALUES ($1, $2, 'initial', 0, $3, $3, $4, 'Initial demo catalogue', now() - make_interval(days => 12))`,
          [createdShop.id, productId, startStock, req.user.id]
        );

        // Spread historical consumption across 4 scan checkpoints over the past 10 days
        const steps = [10, 7, 4, 1];
        let running = startStock;
        let remaining = consumed12d;
        for (let idx = 0; idx < steps.length; idx += 1) {
          const daysAgo = steps[idx];
          const chunk = idx === steps.length - 1 ? remaining : Math.floor(consumed12d / steps.length);
          if (chunk <= 0) continue;
          const prev = running;
          running = Math.max(0, running - chunk);
          remaining -= chunk;
          await q.query(
            `INSERT INTO stock_movements (shop_id, product_id, type, previous_stock, new_stock, delta, user_id, note, created_at)
             VALUES ($1, $2, 'scan', $3, $4, $5, $6, 'Historical shelf scan', now() - make_interval(days => $7))`,
            [createdShop.id, productId, prev, running, running - prev, req.user.id, daysAgo]
          );
        }
      }

      await logActivity(q, {
        shopId: createdShop.id,
        userId: req.user.id,
        action: 'seed_demo',
        entity: 'shop',
        entityId: createdShop.id,
        details: { products: demoProducts.length, distributors: 2 },
      });
      return createdShop;
    });

    res.status(201).json({ shop: { ...shop, role: 'owner' } });
  }));

  r.get('/shop', requireShop, (req, res) => res.json({ shop: req.shop }));

  r.put('/shop', requireShop, requireOwner, ah(async (req, res) => {
    const body = parse(shopSchema, req.body);
    const mobile = cleanShopMobile(body.mobile);
    const leadTimeDays = body.leadTimeDays ?? req.shop.lead_time_days ?? 2;
    const reviewDays = body.reviewDays ?? req.shop.review_days ?? 3;
    const safetyDays = body.safetyDays ?? req.shop.safety_days ?? 1;
    const { rows } = await db().query(
      `UPDATE shops SET name = $1, owner_name = $2, city = $3, mobile = $4,
              lead_time_days = $5, review_days = $6, safety_days = $7
        WHERE id = $8 RETURNING *`,
      [body.name, body.ownerName || null, body.city || null, mobile, leadTimeDays, reviewDays, safetyDays, req.shop.id]
    );
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'update', entity: 'shop', entityId: req.shop.id, details: body });
    res.json({ shop: { ...rows[0], role: req.shop.role } });
  }));

  // Staff membership (owner only)
  r.get('/shop/members', requireShop, ah(async (req, res) => {
    const { rows } = await db().query(
      `SELECT u.id, u.mobile, u.name, m.role, m.created_at FROM shop_members m JOIN users u ON u.id = m.user_id
        WHERE m.shop_id = $1 ORDER BY m.role, u.id`,
      [req.shop.id]
    );
    res.json({ members: rows });
  }));

  r.post('/shop/members', requireShop, requireOwner, ah(async (req, res) => {
    const { mobile: raw } = parse(z.object({ mobile: z.string() }), req.body);
    const mobile = normalizeMobile(raw);
    if (!mobile) throw new HttpError(400, 'Enter a valid Indian mobile number');
    const { rows } = await db().query(
      `INSERT INTO users (mobile) VALUES ($1) ON CONFLICT (mobile) DO UPDATE SET mobile = EXCLUDED.mobile RETURNING id`,
      [mobile]
    );
    await db().query(
      `INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, 'staff') ON CONFLICT DO NOTHING`,
      [req.shop.id, rows[0].id]
    );
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'add_member', entity: 'user', entityId: rows[0].id, details: { mobile } });
    res.status(201).json({ ok: true });
  }));

  r.delete('/shop/members/:userId', requireShop, requireOwner, ah(async (req, res) => {
    const userId = Number(req.params.userId);
    if (userId === req.user.id) throw new HttpError(400, 'You cannot remove yourself');
    await db().query(`DELETE FROM shop_members WHERE shop_id = $1 AND user_id = $2 AND role = 'staff'`, [req.shop.id, userId]);
    res.json({ ok: true });
  }));

  // Distributors
  r.get('/distributors', requireShop, ah(async (req, res) => {
    const { rows } = await db().query(
      `SELECT d.*, (SELECT COUNT(*)::int FROM products p WHERE p.distributor_id = d.id) AS product_count
         FROM distributors d WHERE d.shop_id = $1 ORDER BY d.name`,
      [req.shop.id]
    );
    res.json({ distributors: rows.map(mapDistributor) });
  }));

  r.post('/distributors', requireShop, requireOwner, ah(async (req, res) => {
    const body = parse(distributorSchema, req.body);
    const wa = normalizeWhatsapp(body.whatsapp);
    if (!wa) throw new HttpError(400, 'Enter a valid WhatsApp number');
    const { rows } = await db().query(
      `INSERT INTO distributors (shop_id, name, whatsapp, delivery_days, delivery_weekdays, min_order_value)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.shop.id, body.name, wa, body.deliveryDays, body.deliveryWeekdays.join(','), body.minOrderValue]
    );
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'create', entity: 'distributor', entityId: rows[0].id, details: { name: body.name } });
    res.status(201).json({ distributor: mapDistributor(rows[0]) });
  }));

  r.put('/distributors/:id', requireShop, requireOwner, ah(async (req, res) => {
    const body = parse(distributorSchema, req.body);
    const wa = normalizeWhatsapp(body.whatsapp);
    if (!wa) throw new HttpError(400, 'Enter a valid WhatsApp number');
    const { rows } = await db().query(
      `UPDATE distributors SET name = $1, whatsapp = $2, delivery_days = $3, delivery_weekdays = $4, min_order_value = $5
        WHERE id = $6 AND shop_id = $7 RETURNING *`,
      [body.name, wa, body.deliveryDays, body.deliveryWeekdays.join(','), body.minOrderValue, Number(req.params.id), req.shop.id]
    );
    if (!rows[0]) throw new HttpError(404, 'Distributor not found');
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'update', entity: 'distributor', entityId: rows[0].id, details: { name: body.name } });
    res.json({ distributor: mapDistributor(rows[0]) });
  }));

  r.delete('/distributors/:id', requireShop, requireOwner, ah(async (req, res) => {
    const { rowCount } = await db().query('DELETE FROM distributors WHERE id = $1 AND shop_id = $2', [Number(req.params.id), req.shop.id]);
    if (!rowCount) throw new HttpError(404, 'Distributor not found');
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'delete', entity: 'distributor', entityId: Number(req.params.id) });
    res.json({ ok: true });
  }));

  return r;
}

export function mapDistributor(d) {
  return { ...d, delivery_weekdays: d.delivery_weekdays ? d.delivery_weekdays.split(',').filter(Boolean) : [] };
}

/** Automatically upgrades pre-existing seeded Sharma General Store records to Gupta Agencies / Balaji Traders + schemes. */
export async function upgradeLegacyDemoShop(q, shopId) {
  const { rows: dists } = await q.query('SELECT id, name FROM distributors WHERE shop_id = $1', [shopId]);
  const legacyFmcg = dists.find((d) => d.name === 'Delhi FMCG Distributors');
  const legacyStaples = dists.find((d) => d.name === 'Metro Staples & Dairy Supply');
  if (legacyFmcg) {
    await q.query('UPDATE distributors SET name = $1, min_order_value = 500 WHERE id = $2', ['Gupta Agencies', legacyFmcg.id]);
  }
  if (legacyStaples) {
    await q.query('UPDATE distributors SET name = $1, min_order_value = 600 WHERE id = $2', ['Balaji Traders', legacyStaples.id]);
  }
  const { rows: updatedDists } = await q.query('SELECT id, name FROM distributors WHERE shop_id = $1', [shopId]);
  const gupta = updatedDists.find((d) => d.name === 'Gupta Agencies');
  const balaji = updatedDists.find((d) => d.name === 'Balaji Traders');
  if (balaji) {
    await q.query(
      `UPDATE products SET distributor_id = $1
        WHERE shop_id = $2 AND brand IN ('Parle', 'PepsiCo', 'Tata', 'Britannia', 'Amul', 'Fortune', 'Haldiram''s')`,
      [balaji.id, shopId]
    );
  }
  if (gupta) {
    await q.query(
      `UPDATE products SET distributor_id = $1
        WHERE shop_id = $2 AND brand IN ('Nestle', 'Nestlé', 'ITC', 'HUL', 'Brooke Bond')`,
      [gupta.id, shopId]
    );
  }
  const schemePatches = [
    ['Maggi%', 12, 1, 'Buy 12 Maggi 70g, Get 1 Free', 6, 2],
    ['Parle-G%', 24, 2, 'Buy 24 Parle-G, Get 2 Free', 6, 3],
    ['Lays%', 12, 1, 'Buy 12 Lays 52g, Get 1 Free', 6, 2],
    ['Tata Salt%', 10, 1, 'Buy 10 Tata Salt, Get 1 Free', 5, 2],
    ['Surf Excel%', 12, 1, 'Buy 12 Surf Excel, Get 1 Free', 5, 2],
  ];
  for (const [pattern, buy, free, label, depth, cols] of schemePatches) {
    await q.query(
      `UPDATE products SET scheme_buy_qty = $1, scheme_free_qty = $2, scheme_label = $3, shelf_depth = $4, shelf_columns = $5
        WHERE shop_id = $6 AND name ILIKE $7 AND scheme_buy_qty = 0`,
      [buy, free, label, depth, cols, shopId, pattern]
    );
  }
  await q.query(
    `UPDATE products SET name = 'Maggi 70g', purchase_price = 11.50, selling_price = 14.0, max_stock = 12
      WHERE shop_id = $1 AND name ILIKE 'Maggi%'`,
    [shopId]
  );
  await q.query(
    `UPDATE products SET name = 'Sunfeast Marie 120g', purchase_price = 12.75, selling_price = 15.0, max_stock = 12
      WHERE shop_id = $1 AND name ILIKE 'Sunfeast%'`,
    [shopId]
  );
  await q.query(
    `UPDATE products SET name = 'Parle-G 70g', purchase_price = 8.50, selling_price = 10.0, max_stock = 18
      WHERE shop_id = $1 AND name ILIKE 'Parle-G%'`,
    [shopId]
  );
  await q.query(
    `UPDATE products SET name = 'Lays 52g', purchase_price = 16.50, selling_price = 20.0, min_stock = 8, max_stock = 12
      WHERE shop_id = $1 AND name ILIKE 'Lays%'`,
    [shopId]
  );
  await q.query(
    `UPDATE products SET name = 'Tata Salt 1kg', purchase_price = 24.0, selling_price = 28.0, max_stock = 10
      WHERE shop_id = $1 AND name ILIKE 'Tata Salt%'`,
    [shopId]
  );
  await q.query(
    `UPDATE products SET name = 'Surf Excel 500g', purchase_price = 68.0, selling_price = 78.0, max_stock = 10
      WHERE shop_id = $1 AND name ILIKE 'Surf Excel%'`,
    [shopId]
  );
}
