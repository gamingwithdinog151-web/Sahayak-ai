import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { getRecommendations, setStock } from '../services/inventory.js';
import { buildOrderMessage, buildWaLink, cloudApiConfigured, sendViaCloudApi } from '../services/whatsapp.js';
import { ah, HttpError, logActivity, parse, sendCsv, toCsv } from '../utils/http.js';
import { mapDistributor } from './shops.js';

const STATUSES = ['draft', 'pending', 'sent', 'confirmed', 'delivered', 'cancelled'];
const TRANSITIONS = {
  draft: ['pending', 'sent', 'cancelled'],
  pending: ['draft', 'sent', 'cancelled'],
  sent: ['confirmed', 'delivered', 'cancelled'],
  confirmed: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: ['draft'],
};

const itemSchema = z.object({
  productId: z.coerce.number().int().positive().nullable().optional().default(null),
  productName: z.string().trim().min(1).max(120).optional(),
  quantity: z.coerce.number().int().min(0).max(100000),
  unit: z.enum(['pcs', 'pack', 'box', 'kg']).optional().default('pack'),
  unitPrice: z.coerce.number().min(0).max(10000000).optional(),
  explanation: z.string().max(600).optional().nullable(),
  applyScheme: z.boolean().optional().default(true),
  godownOverride: z.boolean().optional().default(false),
});

const orderSchema = z.object({
  distributorId: z.coerce.number().int().positive().nullable().optional().default(null),
  status: z.enum(['draft', 'pending', 'sent']).optional().default('draft'),
  items: z.array(itemSchema).min(1, 'Add at least one product').max(200),
  notes: z.string().trim().max(500).optional().default(''),
  message: z.string().max(5000).optional().nullable(),
});

const generateSchema = z.object({
  distributorId: z.coerce.number().int().positive().nullable().optional(),
});

async function loadOrder(shopId, id) {
  const { rows } = await db().query(
    `SELECT o.*, d.name AS distributor_name, d.whatsapp AS distributor_whatsapp, d.min_order_value, d.delivery_days
       FROM orders o LEFT JOIN distributors d ON d.id = o.distributor_id WHERE o.id = $1 AND o.shop_id = $2`,
    [id, shopId]
  );
  if (!rows[0]) throw new HttpError(404, 'Order not found');
  const { rows: items } = await db().query(
    `SELECT oi.*, p.current_stock, p.pack_size, p.min_stock, p.selling_price, p.brand,
            p.scheme_buy_qty, p.scheme_free_qty, p.scheme_label AS product_scheme_label
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1 ORDER BY oi.id`,
    [id]
  );
  return { ...rows[0], items };
}

async function decorate(shop, order) {
  const distributor = order.distributor_id
    ? { name: order.distributor_name, whatsapp: order.distributor_whatsapp }
    : null;
  const generated = buildOrderMessage({ shop, distributor, items: order.items, total: order.total });
  const message = order.message || generated;
  return {
    ...order,
    message,
    generatedMessage: generated,
    whatsappLink: distributor?.whatsapp ? buildWaLink(distributor.whatsapp, message) : null,
    belowMinimum: order.min_order_value ? Number(order.total) < Number(order.min_order_value) : false,
    cloudApiAvailable: cloudApiConfigured(),
  };
}

async function writeItems(q, shopId, orderId, items) {
  await q.query('DELETE FROM order_items WHERE order_id = $1', [orderId]);
  let total = 0;
  for (const it of items) {
    let name = it.productName;
    let price = it.unitPrice;
    let schemeBuy = 0;
    let schemeFree = 0;
    let schemeLabel = null;
    if (it.productId) {
      const { rows } = await q.query(
        'SELECT name, brand, purchase_price, scheme_buy_qty, scheme_free_qty, scheme_label FROM products WHERE id = $1 AND shop_id = $2',
        [it.productId, shopId]
      );
      if (!rows[0]) throw new HttpError(400, 'A product in this order no longer exists');
      name = name || (rows[0].brand && !rows[0].name.toLowerCase().includes(rows[0].brand.toLowerCase()) ? `${rows[0].brand} ${rows[0].name}` : rows[0].name);
      price = price ?? rows[0].purchase_price;
      schemeBuy = Number(rows[0].scheme_buy_qty || 0);
      schemeFree = Number(rows[0].scheme_free_qty || 0);
      schemeLabel = rows[0].scheme_label || null;
    }
    if (!name) throw new HttpError(400, 'Each item needs a product name');
    const godownOverride = Boolean(it.godownOverride);
    const applyScheme = it.applyScheme !== false;
    const qty = godownOverride ? 0 : Math.max(0, Number(it.quantity || 0));
    const unit = it.unit || 'pack';
    price = Number(price || 0);
    const freeQty = !godownOverride && applyScheme && schemeBuy > 0 && qty >= schemeBuy
      ? Math.floor(qty / schemeBuy) * schemeFree
      : 0;
    total += price * qty;
    await q.query(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit, unit_price, explanation, apply_scheme, free_qty, scheme_label, godown_override)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [orderId, it.productId, name, qty, unit, price, it.explanation || null, applyScheme, freeQty, schemeLabel, godownOverride]
    );
  }
  total = Math.round(total * 100) / 100;
  await q.query('UPDATE orders SET total = $1, updated_at = now() WHERE id = $2', [total, orderId]);
  return total;
}

async function assertDistributor(shopId, id) {
  if (!id) return;
  const { rows } = await db().query('SELECT id FROM distributors WHERE id = $1 AND shop_id = $2', [id, shopId]);
  if (!rows[0]) throw new HttpError(400, 'Distributor not found for this shop');
}

export function orderRoutes() {
  const r = Router();

  r.get('/recommendations', ah(async (req, res) => {
    const recs = await getRecommendations(db(), req.shop.id);
    res.json({ recommendations: recs.map((x) => ({ product: x.product, ...x.insight })) });
  }));

  r.get('/orders', ah(async (req, res) => {
    const status = STATUSES.includes(req.query.status) ? req.query.status : null;
    const { rows } = await db().query(
      `SELECT o.*, d.name AS distributor_name, (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count
         FROM orders o LEFT JOIN distributors d ON d.id = o.distributor_id
        WHERE o.shop_id = $1 ${status ? 'AND o.status = $2' : ''} ORDER BY o.created_at DESC LIMIT 200`,
      status ? [req.shop.id, status] : [req.shop.id]
    );
    res.json({ orders: rows });
  }));

  r.get('/orders/export.csv', ah(async (req, res) => {
    const { rows } = await db().query(
      `SELECT o.id, o.status, o.total, o.created_at, o.sent_at, o.delivered_at, d.name AS distributor_name,
              oi.product_name, oi.quantity, oi.unit_price
         FROM orders o LEFT JOIN distributors d ON d.id = o.distributor_id JOIN order_items oi ON oi.order_id = o.id
        WHERE o.shop_id = $1 ORDER BY o.created_at DESC, oi.id`,
      [req.shop.id]
    );
    sendCsv(res, `orders-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, [
      { label: 'Order #', key: 'id' }, { label: 'Status', key: 'status' }, { label: 'Distributor', key: 'distributor_name' },
      { label: 'Product', key: 'product_name' }, { label: 'Quantity', key: 'quantity' }, { label: 'Unit price', key: 'unit_price' },
      { label: 'Order total', key: 'total' }, { label: 'Created', key: 'created_at' }, { label: 'Sent', key: 'sent_at' },
      { label: 'Delivered', key: 'delivered_at' },
    ]));
  }));

  // Creates one draft per distributor from current recommendations.
  r.post('/orders/generate', ah(async (req, res) => {
    const { distributorId } = parse(generateSchema, req.body || {});
    const recs = await getRecommendations(db(), req.shop.id);
    const filtered = distributorId ? recs.filter((x) => x.product.distributor_id === distributorId) : recs;
    if (!filtered.length) throw new HttpError(409, 'Nothing needs restocking right now');
    const groups = new Map();
    for (const x of filtered) {
      const key = x.product.distributor_id || 0;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    }
    const ids = [];
    await db().tx(async (q) => {
      for (const [distId, list] of groups) {
        const { rows } = await q.query(
          `INSERT INTO orders (shop_id, distributor_id, status, created_by) VALUES ($1, $2, 'draft', $3) RETURNING id`,
          [req.shop.id, distId || null, req.user.id]
        );
        await writeItems(q, req.shop.id, rows[0].id, list.map((x) => ({
          productId: x.product.id, quantity: x.insight.recommendedQty, explanation: x.insight.explanation,
        })));
        await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'generate', entity: 'order', entityId: rows[0].id, details: { items: list.length } });
        ids.push(rows[0].id);
      }
    });
    const orders = await Promise.all(ids.map(async (id) => decorate(req.shop, await loadOrder(req.shop.id, id))));
    res.status(201).json({ orders });
  }));

  r.post('/orders', ah(async (req, res) => {
    const body = parse(orderSchema, req.body);
    await assertDistributor(req.shop.id, body.distributorId);
    const targetStatus = body.status || 'draft';
    const id = await db().tx(async (q) => {
      const { rows } = await q.query(
        `INSERT INTO orders (shop_id, distributor_id, status, notes, message, created_by, sent_at)
         VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $3 = 'sent' THEN now() ELSE NULL END) RETURNING id`,
        [req.shop.id, body.distributorId, targetStatus, body.notes || null, body.message || null, req.user.id]
      );
      await writeItems(q, req.shop.id, rows[0].id, body.items);
      await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'create', entity: 'order', entityId: rows[0].id });
      return rows[0].id;
    });
    res.status(201).json({ order: await decorate(req.shop, await loadOrder(req.shop.id, id)) });
  }));

  r.get('/orders/:id', ah(async (req, res) => {
    res.json({ order: await decorate(req.shop, await loadOrder(req.shop.id, Number(req.params.id))) });
  }));

  r.put('/orders/:id', ah(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await loadOrder(req.shop.id, id);
    if (!['draft', 'pending'].includes(existing.status)) throw new HttpError(409, 'Only draft or pending orders can be edited');
    const body = parse(orderSchema, req.body);
    await assertDistributor(req.shop.id, body.distributorId);
    await db().tx(async (q) => {
      await q.query('UPDATE orders SET distributor_id = $1, notes = $2, message = $3, updated_at = now() WHERE id = $4',
        [body.distributorId, body.notes || null, body.message || null, id]);
      await writeItems(q, req.shop.id, id, body.items);
      await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'update', entity: 'order', entityId: id });
    });
    res.json({ order: await decorate(req.shop, await loadOrder(req.shop.id, id)) });
  }));

  r.post('/orders/:id/status', ah(async (req, res) => {
    const id = Number(req.params.id);
    const { status, receiveStock } = parse(z.object({ status: z.enum(STATUSES), receiveStock: z.boolean().optional().default(true) }), req.body);
    const order = await loadOrder(req.shop.id, id);
    if (!TRANSITIONS[order.status].includes(status)) {
      throw new HttpError(409, `Cannot change an order from ${order.status} to ${status}`);
    }
    await db().tx(async (q) => {
      await q.query(
        `UPDATE orders SET status = $1, updated_at = now(),
           sent_at = CASE WHEN $1 = 'sent' THEN now() ELSE sent_at END,
           delivered_at = CASE WHEN $1 = 'delivered' THEN now() ELSE delivered_at END
         WHERE id = $2`,
        [status, id]
      );
      if (status === 'delivered' && receiveStock) {
        for (const it of order.items) {
          if (!it.product_id || it.godown_override || it.quantity <= 0) continue;
          const { rows } = await q.query('SELECT current_stock FROM products WHERE id = $1', [it.product_id]);
          if (!rows[0]) continue;
          const deliveredUnits = it.quantity + Number(it.free_qty || 0);
          await setStock(q, { shopId: req.shop.id, productId: it.product_id, newStock: rows[0].current_stock + deliveredUnits, type: 'delivery', userId: req.user.id, sourceRef: `order:${id}` });
        }
      }
      await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'status', entity: 'order', entityId: id, details: { from: order.status, to: status } });
    });
    res.json({ order: await decorate(req.shop, await loadOrder(req.shop.id, id)) });
  }));

  // Records that the user opened WhatsApp (handoff), without claiming the message was delivered.
  r.post('/orders/:id/handoff', ah(async (req, res) => {
    const id = Number(req.params.id);
    const { channel } = parse(z.object({ channel: z.enum(['whatsapp_link', 'copy']) }), req.body);
    await loadOrder(req.shop.id, id);
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'handoff', entity: 'order', entityId: id, details: { channel } });
    res.json({ ok: true });
  }));

  r.post('/orders/:id/send-cloud', ah(async (req, res) => {
    if (!cloudApiConfigured()) throw new HttpError(501, 'WhatsApp Business Cloud API is not configured on the server');
    const id = Number(req.params.id);
    const order = await decorate(req.shop, await loadOrder(req.shop.id, id));
    if (!order.distributor_whatsapp) throw new HttpError(400, 'Choose a distributor with a WhatsApp number first');
    if (!['draft', 'pending'].includes(order.status)) throw new HttpError(409, 'This order was already sent');
    const result = await sendViaCloudApi(order.distributor_whatsapp, order.message);
    await db().query(`UPDATE orders SET status = 'sent', sent_at = now(), updated_at = now() WHERE id = $1`, [id]);
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'sent_cloud', entity: 'order', entityId: id, details: result });
    res.json({ ok: true, ...result, order: await decorate(req.shop, await loadOrder(req.shop.id, id)) });
  }));

  r.delete('/orders/:id', ah(async (req, res) => {
    const id = Number(req.params.id);
    const order = await loadOrder(req.shop.id, id);
    if (!['draft', 'cancelled'].includes(order.status)) throw new HttpError(409, 'Only draft or cancelled orders can be deleted');
    await db().query('DELETE FROM orders WHERE id = $1', [id]);
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'delete', entity: 'order', entityId: id });
    res.json({ ok: true });
  }));

  r.get('/distributors-lite', ah(async (req, res) => {
    const { rows } = await db().query('SELECT * FROM distributors WHERE shop_id = $1 ORDER BY name', [req.shop.id]);
    res.json({ distributors: rows.map(mapDistributor) });
  }));

  return r;
}
