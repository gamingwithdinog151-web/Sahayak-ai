import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { getConsumption, computeInsight, setStock } from '../services/inventory.js';
import { ah, HttpError, logActivity, parse, sendCsv, toCsv } from '../utils/http.js';
import { detectImageType } from '../utils/images.js';

const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).optional().default(''),
  category: z.string().trim().min(1).max(60).default('General'),
  sku: z.string().trim().max(64).optional().default(''),
  currentStock: z.coerce.number().int().min(0).max(1000000).default(0),
  minStock: z.coerce.number().int().min(0).max(1000000).default(5),
  maxStock: z.coerce.number().int().min(0).max(1000000).default(30),
  purchasePrice: z.coerce.number().min(0).max(10000000).default(0),
  sellingPrice: z.coerce.number().min(0).max(10000000).default(0),
  distributorId: z.coerce.number().int().positive().nullable().optional().default(null),
  packSize: z.coerce.number().int().min(1).max(10000).default(1),
}).refine((p) => p.maxStock >= p.minStock, { message: 'Maximum stock must be at least the minimum stock', path: ['maxStock'] });

const stockSchema = z.object({
  stock: z.coerce.number().int().min(0).max(1000000),
  type: z.enum(['manual', 'delivery', 'correction']).default('manual'),
  note: z.string().trim().max(200).optional().default(''),
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
});

async function assertDistributor(shopId, distributorId) {
  if (!distributorId) return;
  const { rows } = await db().query('SELECT id FROM distributors WHERE id = $1 AND shop_id = $2', [distributorId, shopId]);
  if (!rows[0]) throw new HttpError(400, 'Distributor not found for this shop');
}

function uniqueSkuError(err) {
  if (err?.code === '23505') return new HttpError(409, 'Another product already uses this SKU / barcode');
  return err;
}

export function productRoutes() {
  const r = Router();

  r.get('/products', ah(async (req, res) => {
    const { search = '', category = '', status = '', sku = '' } = req.query;
    const params = [req.shop.id];
    const where = ['p.shop_id = $1'];
    if (search) {
      params.push(`%${String(search).slice(0, 80)}%`);
      where.push(`(p.name ILIKE $${params.length} OR p.brand ILIKE $${params.length} OR p.sku ILIKE $${params.length})`);
    }
    if (category) {
      params.push(String(category));
      where.push(`p.category = $${params.length}`);
    }
    if (sku) {
      params.push(String(sku));
      where.push(`p.sku = $${params.length}`);
    }
    if (status === 'out') where.push('p.current_stock = 0');
    if (status === 'low') where.push('p.current_stock > 0 AND p.current_stock <= p.min_stock');
    if (status === 'ok') where.push('p.current_stock > p.min_stock');
    const { rows } = await db().query(
      `SELECT p.*, d.name AS distributor_name FROM products p LEFT JOIN distributors d ON d.id = p.distributor_id
        WHERE ${where.join(' AND ')} ORDER BY p.name`,
      params
    );
    const { rows: cats } = await db().query('SELECT DISTINCT category FROM products WHERE shop_id = $1 ORDER BY category', [req.shop.id]);
    res.json({ products: rows, categories: cats.map((c) => c.category) });
  }));

  r.get('/products/export.csv', ah(async (req, res) => {
    const { rows } = await db().query(
      `SELECT p.*, d.name AS distributor_name FROM products p LEFT JOIN distributors d ON d.id = p.distributor_id
        WHERE p.shop_id = $1 ORDER BY p.name`,
      [req.shop.id]
    );
    const csv = toCsv(rows, [
      { label: 'Name', key: 'name' }, { label: 'Brand', key: 'brand' }, { label: 'Category', key: 'category' },
      { label: 'SKU/Barcode', key: 'sku' }, { label: 'Current stock', key: 'current_stock' },
      { label: 'Min stock', key: 'min_stock' }, { label: 'Max stock', key: 'max_stock' },
      { label: 'Purchase price', key: 'purchase_price' }, { label: 'Selling price', key: 'selling_price' },
      { label: 'Pack size', key: 'pack_size' }, { label: 'Distributor', key: 'distributor_name' },
      { label: 'Status', value: (p) => (p.current_stock === 0 ? 'Out of stock' : p.current_stock <= p.min_stock ? 'Low' : 'OK') },
      { label: 'Last updated', key: 'updated_at' },
    ]);
    sendCsv(res, `products-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }));

  r.get('/products/:id', ah(async (req, res) => {
    const id = Number(req.params.id);
    const { rows } = await db().query(
      `SELECT p.*, d.name AS distributor_name, d.delivery_days FROM products p
         LEFT JOIN distributors d ON d.id = p.distributor_id WHERE p.id = $1 AND p.shop_id = $2`,
      [id, req.shop.id]
    );
    if (!rows[0]) throw new HttpError(404, 'Product not found');
    const { rows: history } = await db().query(
      `SELECT m.*, u.name AS user_name, u.mobile AS user_mobile FROM stock_movements m
         LEFT JOIN users u ON u.id = m.user_id WHERE m.product_id = $1 ORDER BY m.created_at DESC LIMIT 100`,
      [id]
    );
    const consumption = await getConsumption(db(), req.shop.id, [id]);
    const { rows: open } = await db().query(
      `SELECT COALESCE(SUM(oi.quantity),0)::int AS qty FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE oi.product_id = $1 AND o.status IN ('pending','sent','confirmed')`,
      [id]
    );
    const insight = computeInsight(rows[0], consumption.get(id), open[0].qty, {
      leadTimeDays: req.shop.lead_time_days ?? rows[0].delivery_days ?? 2,
      reviewDays: req.shop.review_days ?? 3,
      safetyDays: req.shop.safety_days ?? 1,
    });
    res.json({ product: rows[0], history, insight });
  }));

  r.post('/products', ah(async (req, res) => {
    const body = parse(productSchema, req.body);
    await assertDistributor(req.shop.id, body.distributorId);
    try {
      const product = await db().tx(async (q) => {
        const { rows } = await q.query(
          `INSERT INTO products (shop_id, name, brand, category, sku, current_stock, min_stock, max_stock,
             purchase_price, selling_price, distributor_id, pack_size)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [req.shop.id, body.name, body.brand, body.category, body.sku || null, body.currentStock, body.minStock,
            body.maxStock, body.purchasePrice, body.sellingPrice, body.distributorId, body.packSize]
        );
        await q.query(
          `INSERT INTO stock_movements (shop_id, product_id, type, previous_stock, new_stock, delta, user_id, note)
           VALUES ($1, $2, 'initial', 0, $3, $3, $4, 'Product created')`,
          [req.shop.id, rows[0].id, body.currentStock, req.user.id]
        );
        await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'create', entity: 'product', entityId: rows[0].id, details: { name: body.name } });
        return rows[0];
      });
      res.status(201).json({ product });
    } catch (err) {
      throw uniqueSkuError(err);
    }
  }));

  r.put('/products/:id', ah(async (req, res) => {
    const id = Number(req.params.id);
    const body = parse(productSchema, req.body);
    await assertDistributor(req.shop.id, body.distributorId);
    try {
      const product = await db().tx(async (q) => {
        const { rows } = await q.query(
          `UPDATE products SET name=$1, brand=$2, category=$3, sku=$4, min_stock=$5, max_stock=$6, purchase_price=$7,
             selling_price=$8, distributor_id=$9, pack_size=$10, updated_at=now()
           WHERE id=$11 AND shop_id=$12 RETURNING *`,
          [body.name, body.brand, body.category, body.sku || null, body.minStock, body.maxStock, body.purchasePrice,
            body.sellingPrice, body.distributorId, body.packSize, id, req.shop.id]
        );
        if (!rows[0]) throw new HttpError(404, 'Product not found');
        let result = rows[0];
        if (body.currentStock !== result.current_stock) {
          await setStock(q, { shopId: req.shop.id, productId: id, newStock: body.currentStock, type: 'manual', userId: req.user.id, note: 'Edited in product form' });
          result = { ...result, current_stock: body.currentStock };
        }
        await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'update', entity: 'product', entityId: id, details: { name: body.name } });
        return result;
      });
      res.json({ product });
    } catch (err) {
      throw uniqueSkuError(err);
    }
  }));

  r.delete('/products/:id', ah(async (req, res) => {
    const id = Number(req.params.id);
    const { rows } = await db().query('DELETE FROM products WHERE id = $1 AND shop_id = $2 RETURNING name, image_url', [id, req.shop.id]);
    if (!rows[0]) throw new HttpError(404, 'Product not found');
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'delete', entity: 'product', entityId: id, details: { name: rows[0].name } });
    res.json({ ok: true });
  }));

  r.post('/products/:id/stock', ah(async (req, res) => {
    const id = Number(req.params.id);
    const body = parse(stockSchema, req.body);
    const result = await db().tx(async (q) => {
      const r2 = await setStock(q, { shopId: req.shop.id, productId: id, newStock: body.stock, type: body.type, userId: req.user.id, note: body.note || null });
      if (!r2) throw new HttpError(404, 'Product not found');
      await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'stock_update', entity: 'product', entityId: id, details: { ...r2, type: body.type } });
      return r2;
    });
    res.json({ ok: true, ...result });
  }));

  r.post('/products/:id/image', imageUpload.single('image'), ah(async (req, res) => {
    const id = Number(req.params.id);
    if (!req.file) throw new HttpError(400, 'Choose an image');
    const type = detectImageType(req.file.buffer);
    if (!type) throw new HttpError(400, 'Only JPEG, PNG or WebP images are allowed');
    const { rows } = await db().query('SELECT image_url FROM products WHERE id = $1 AND shop_id = $2', [id, req.shop.id]);
    if (!rows[0]) throw new HttpError(404, 'Product not found');
    const dir = path.resolve(config.uploadDir, 'products', String(req.shop.id));
    fs.mkdirSync(dir, { recursive: true });
    const name = `${id}-${crypto.randomBytes(8).toString('hex')}${type.ext}`;
    fs.writeFileSync(path.join(dir, name), req.file.buffer);
    const url = `/api/media/products/${req.shop.id}/${name}`;
    await db().query('UPDATE products SET image_url = $1, updated_at = now() WHERE id = $2', [url, id]);
    res.json({ imageUrl: url });
  }));

  return r;
}
