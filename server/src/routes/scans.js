import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { computeDailySales, getConsumption, getRecommendations, setStock } from '../services/inventory.js';
import { aiHealth, analyzeShelf, matchProduct } from '../services/vision.js';
import { ah, HttpError, logActivity, parse } from '../utils/http.js';
import { detectImageType } from '../utils/images.js';

const MAX_IMAGES = 8;
const MIN_CONFIDENCE_FOR_AUTO_ACCEPT = 0.65;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: MAX_IMAGES },
});

const itemPatchSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  brand: z.string().trim().max(80).optional(),
  correctedCount: z.coerce.number().int().min(0).max(100000).nullable().optional(),
  estimatedDepth: z.coerce.number().int().min(1).max(20).optional(),
  depth: z.coerce.number().int().min(1).max(20).optional(),
  productId: z.coerce.number().int().positive().nullable().optional(),
  status: z.enum(['pending', 'accepted', 'rejected']).optional(),
});

const manualItemSchema = z.object({
  label: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).optional().default(''),
  count: z.coerce.number().int().min(0).max(100000),
  productId: z.coerce.number().int().positive().nullable().optional().default(null),
});

const confirmSchema = z.object({
  createMissingProducts: z.boolean().optional().default(true),
});

function getShelfCapacity(product) {
  if (!product) return null;
  const colsDepth = Number(product.shelf_columns || 0) * Number(product.shelf_depth || 0);
  if (colsDepth > 0) return colsDepth;
  if (Number(product.max_stock || 0) > 0) return Number(product.max_stock);
  return null;
}

function clampToCapacity(count, capacity) {
  const n = Math.max(0, Math.round(Number(count) || 0));
  return capacity !== null && capacity !== undefined ? Math.min(capacity, n) : n;
}

function computeSanityCheck(prevStock, detectedCount, consumption) {
  if (prevStock === null || prevStock === undefined) {
    return { unusualChange: false, unusualReason: null, dailySales: 0 };
  }
  const prev = Number(prevStock);
  const detected = Number(detectedCount);
  const dailySales = Math.round(computeDailySales(consumption) * 10) / 10;
  const hasRecentDelivery = Boolean(consumption?.recent_deliveries > 0);

  if (dailySales > 0 && prev - detected > 3 * dailySales) {
    return {
      unusualChange: true,
      dailySales,
      unusualReason: `Drop of ${prev - detected} exceeds 3× daily sales (~${dailySales}/day)`,
    };
  }
  if (detected > prev && !hasRecentDelivery) {
    return {
      unusualChange: true,
      dailySales,
      unusualReason: `Count (${detected}) exceeds previous stock (${prev}) with no delivery logged`,
    };
  }
  return { unusualChange: false, unusualReason: null, dailySales };
}

async function loadScan(shopId, scanId) {
  const { rows } = await db().query('SELECT * FROM scans WHERE id = $1 AND shop_id = $2', [scanId, shopId]);
  if (!rows[0]) throw new HttpError(404, 'Scan not found');
  return rows[0];
}

async function scanDetail(shopId, scanId) {
  const scan = await loadScan(shopId, scanId);
  const { rows: items } = await db().query(
    `SELECT i.*, p.name AS product_name, p.brand AS product_brand, p.current_stock AS product_stock,
            p.shelf_columns, p.shelf_depth, p.max_stock
       FROM scan_items i LEFT JOIN products p ON p.id = i.product_id
      WHERE i.scan_id = $1 ORDER BY i.confidence DESC, i.id`,
    [scanId]
  );
  const consumptionMap = await getConsumption(db(), shopId);
  const { image_paths: imagePaths, analysis_paths: _ap, ...rest } = scan;
  return {
    scan: { ...rest, image_count: imagePaths.length },
    items: items.map((i) => {
      const boxes = Array.isArray(i.boxes) ? i.boxes : [];
      const depth = Math.max(1, Number(i.estimated_depth || 1));
      const capacity = i.product_id ? getShelfCapacity(i) : null;
      const rawFinal =
        i.corrected_count !== null && i.corrected_count !== undefined
          ? i.corrected_count
          : boxes.length > 0
            ? boxes.length * depth
            : i.detected_count;
      const finalCount = clampToCapacity(rawFinal, capacity);
      const sanity = computeSanityCheck(
        i.previous_stock,
        finalCount,
        i.product_id ? consumptionMap.get(i.product_id) : null
      );
      const lowConfidence = Number(i.confidence || 0) < MIN_CONFIDENCE_FOR_AUTO_ACCEPT;
      const needsReview =
        (lowConfidence || !i.product_id || sanity.unusualChange) &&
        i.status !== 'accepted';

      return {
        ...i,
        depth,
        box_count: boxes.length,
        capacity,
        daily_sales: sanity.dailySales,
        unusual_change: sanity.unusualChange,
        unusual_reason: sanity.unusualReason,
        low_confidence: lowConfidence,
        final_count: finalCount,
        change:
          i.previous_stock === null || i.previous_stock === undefined
            ? null
            : finalCount - i.previous_stock,
        needs_review: needsReview,
      };
    }),
  };
}

/** Runs the AI pipeline for a stored scan and replaces its detected items. */
async function runAnalysis(shopId, scan, { demoMode = false, userPhoto = false } = {}) {
  const files = scan.image_paths.map((rel) => {
    const abs = path.resolve(config.uploadDir, rel);
    const buffer = fs.readFileSync(abs);
    const type = detectImageType(buffer);
    return { buffer, mimetype: type.mime, ext: type.ext };
  });
  const { rows: products } = await db().query(
    'SELECT id, name, brand, category, sku, current_stock, shelf_columns, shelf_depth, max_stock FROM products WHERE shop_id = $1',
    [shopId]
  );
  const catalog = products.map((p) => ({ name: p.name, brand: p.brand, category: p.category }));

  const ai = demoMode && userPhoto ? await aiHealth() : null;
  const blockFakeBoxesOnUserPhoto = Boolean(
    demoMode && userPhoto && !(ai?.gemini || ai?.mode === 'gemini' || ai?.mode === 'local')
  );

  let result;
  try {
    result = await analyzeShelf(files, catalog, {
      stitch: scan.stitch,
      demoMode: blockFakeBoxesOnUserPhoto ? false : demoMode,
    });
  } catch (err) {
    await db().query(`UPDATE scans SET status = 'failed', error = $1 WHERE id = $2`, [err.message, scan.id]);
    throw err;
  }

  const consumptionMap = await getConsumption(db(), shopId);

  const itemsList = blockFakeBoxesOnUserPhoto ? [] : result.items || [];
  const qualityList = (result.quality || []).map((q) => {
    const hasItems = itemsList.some((it) => Number(it.image_index) === Number(q.image_index));
    const issues = Array.isArray(q.issues) ? [...q.issues] : [];
    if (!hasItems && !issues.includes('No products visible')) {
      issues.push('No products visible');
    }
    return { ...q, issues, ok: issues.length === 0 };
  });

  const notesList = blockFakeBoxesOnUserPhoto
    ? ['Demo mode: detection unavailable, enter counts manually']
    : result.notes || [];
  const effectiveMode = blockFakeBoxesOnUserPhoto ? 'demo-manual' : result.mode || null;

  await db().tx(async (q) => {
    await q.query('DELETE FROM scan_items WHERE scan_id = $1', [scan.id]);
    for (const it of itemsList) {
      const boxes = Array.isArray(it.boxes) ? it.boxes : [];
      const depth = Math.max(1, Math.round(Number(it.depth || 1)));
      const { product, score } = matchProduct(it, products);
      const capacity = getShelfCapacity(product);
      const rawCount =
        boxes.length > 0
          ? boxes.length * depth
          : Math.max(0, Math.round(Number(it.count) || 0));
      const detected = clampToCapacity(rawCount, capacity);
      const conf = Math.max(0, Math.min(1, Number(it.confidence) || 0));
      const sanity = computeSanityCheck(
        product ? product.current_stock : null,
        detected,
        product ? consumptionMap.get(product.id) : null
      );
      const initialStatus =
        product && conf >= MIN_CONFIDENCE_FOR_AUTO_ACCEPT && !sanity.unusualChange
          ? 'accepted'
          : 'pending';

      await q.query(
        `INSERT INTO scan_items (scan_id, label, brand, category, detected_count, confidence, boxes, image_index, source, ocr_text, product_id, match_score, previous_stock, status, estimated_depth)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          scan.id,
          String(it.label || 'Unknown product').slice(0, 120),
          String(it.brand || '').slice(0, 80),
          it.category || null,
          detected,
          conf,
          JSON.stringify(boxes),
          Number(it.image_index) || 0,
          it.source || 'ai',
          it.ocr_text || null,
          product?.id ?? null,
          product ? score : null,
          product ? product.current_stock : null,
          initialStatus,
          depth,
        ]
      );
    }
    await q.query(
      `UPDATE scans SET status = 'review', mode = $1, model = $2, stitched = $3, quality = $4, empty_spaces = $5, notes = $6, error = NULL WHERE id = $7`,
      [
        effectiveMode,
        result.model || null,
        Boolean(result.stitched),
        JSON.stringify(qualityList),
        JSON.stringify(blockFakeBoxesOnUserPhoto ? [] : result.empty_spaces || []),
        JSON.stringify(notesList),
        scan.id,
      ]
    );
  });
}

export function scanRoutes() {
  const r = Router();

  r.get('/ai/status', ah(async (_req, res) => {
    res.json(await aiHealth());
  }));

  r.get('/scans', ah(async (req, res) => {
    const { rows } = await db().query(
      `SELECT s.id, s.status, s.mode, s.model, s.created_at, s.confirmed_at, s.error, jsonb_array_length(s.image_paths) AS image_count,
              COUNT(i.id)::int AS item_count, COALESCE(SUM(COALESCE(i.corrected_count, i.detected_count)),0)::int AS units,
              jsonb_array_length(s.empty_spaces) AS empty_count
         FROM scans s LEFT JOIN scan_items i ON i.scan_id = s.id AND i.status <> 'rejected'
        WHERE s.shop_id = $1 GROUP BY s.id ORDER BY s.created_at DESC LIMIT 50`,
      [req.shop.id]
    );
    res.json({ scans: rows });
  }));

  r.post('/scans', upload.array('images', MAX_IMAGES), ah(async (req, res) => {
    const files = req.files || [];
    if (!files.length) throw new HttpError(400, 'Add at least one shelf photo');
    const typed = files.map((f) => ({ f, type: detectImageType(f.buffer) }));
    if (typed.some((t) => !t.type)) throw new HttpError(400, 'Only JPEG, PNG or WebP photos are allowed');

    const clientRef = req.body.clientRef ? String(req.body.clientRef).slice(0, 64) : null;
    if (clientRef) {
      const { rows } = await db().query('SELECT id FROM scans WHERE shop_id = $1 AND client_ref = $2', [req.shop.id, clientRef]);
      if (rows[0]) return res.json({ ...(await scanDetail(req.shop.id, rows[0].id)), duplicate: true });
    }

    const dir = path.join('scans', String(req.shop.id));
    fs.mkdirSync(path.resolve(config.uploadDir, dir), { recursive: true });
    const rels = typed.map(({ f, type }) => {
      const rel = path.join(dir, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${type.ext}`);
      fs.writeFileSync(path.resolve(config.uploadDir, rel), f.buffer);
      return rel.split(path.sep).join('/');
    });

    const { rows } = await db().query(
      `INSERT INTO scans (shop_id, user_id, stitch, image_paths, client_ref) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [req.shop.id, req.user.id, req.body.stitch === 'true', JSON.stringify(rels), clientRef]
    );
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'create', entity: 'scan', entityId: rows[0].id, details: { images: rels.length } });

    try {
      const demoMode = req.body?.demoMode === 'true' || req.body?.demoMode === true;
      const userPhoto = req.body?.userPhoto === 'true' || req.body?.userPhoto === true;
      await runAnalysis(req.shop.id, rows[0], { demoMode, userPhoto });
    } catch (err) {
      return res.status(err.status || 502).json({ error: err.message, scanId: rows[0].id, ...(await scanDetail(req.shop.id, rows[0].id)) });
    }
    res.status(201).json(await scanDetail(req.shop.id, rows[0].id));
  }));

  r.get('/scans/:id', ah(async (req, res) => {
    res.json(await scanDetail(req.shop.id, Number(req.params.id)));
  }));

  r.post('/scans/:id/retry', ah(async (req, res) => {
    const scan = await loadScan(req.shop.id, Number(req.params.id));
    if (scan.status === 'confirmed') throw new HttpError(409, 'This scan is already confirmed');
    const demoMode = req.body?.demoMode === 'true' || req.body?.demoMode === true;
    const userPhoto = req.body?.userPhoto === 'true' || req.body?.userPhoto === true;
    await db().query(`UPDATE scans SET status = 'processing' WHERE id = $1`, [scan.id]);
    await runAnalysis(req.shop.id, scan, { demoMode, userPhoto });
    res.json(await scanDetail(req.shop.id, scan.id));
  }));

  r.get('/scans/:id/images/:idx', ah(async (req, res) => {
    const scan = await loadScan(req.shop.id, Number(req.params.id));
    const rel = scan.image_paths[Number(req.params.idx)];
    if (!rel) throw new HttpError(404, 'Image not found');
    const abs = path.resolve(config.uploadDir, rel);
    const root = path.resolve(config.uploadDir);
    if (!abs.startsWith(root + path.sep) || !fs.existsSync(abs)) throw new HttpError(404, 'Image not found');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(abs);
  }));

  r.patch('/scans/:id/items/:itemId', ah(async (req, res) => {
    const scan = await loadScan(req.shop.id, Number(req.params.id));
    if (scan.status === 'confirmed') throw new HttpError(409, 'This scan is already confirmed');
    const body = parse(itemPatchSchema, req.body);

    const { rows: existingRows } = await db().query(
      'SELECT * FROM scan_items WHERE id = $1 AND scan_id = $2',
      [Number(req.params.itemId), scan.id]
    );
    const existing = existingRows[0];
    if (!existing) throw new HttpError(404, 'Item not found');

    let targetProductId = body.productId !== undefined ? body.productId : existing.product_id;
    let previousStock;
    let capacity = null;
    if (targetProductId !== null && targetProductId !== undefined) {
      const { rows } = await db().query(
        'SELECT current_stock, shelf_columns, shelf_depth, max_stock FROM products WHERE id = $1 AND shop_id = $2',
        [targetProductId, req.shop.id]
      );
      if (!rows[0]) throw new HttpError(400, 'Product not found');
      previousStock = rows[0].current_stock;
      capacity = getShelfCapacity(rows[0]);
    }

    const sets = [];
    const params = [];
    const add = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    if (body.label !== undefined) add('label', body.label);
    if (body.brand !== undefined) add('brand', body.brand);

    const nextDepth = body.estimatedDepth ?? body.depth;
    if (nextDepth !== undefined) {
      add('estimated_depth', nextDepth);
    }

    const boxes = Array.isArray(existing.boxes) ? existing.boxes : [];
    if (body.correctedCount !== undefined && body.correctedCount !== null) {
      add('corrected_count', clampToCapacity(body.correctedCount, capacity));
    } else if (nextDepth !== undefined && boxes.length > 0) {
      add('corrected_count', clampToCapacity(boxes.length * nextDepth, capacity));
    } else if (body.productId !== undefined && capacity !== null) {
      const baseCount = existing.corrected_count ?? existing.detected_count;
      add('corrected_count', clampToCapacity(baseCount, capacity));
    }

    if (body.productId !== undefined) {
      add('product_id', body.productId);
      add('previous_stock', body.productId ? previousStock : null);
      add('source', 'manual_match');
    }
    if (body.status !== undefined) add('status', body.status);
    if (!sets.length) throw new HttpError(400, 'Nothing to update');
    params.push(Number(req.params.itemId), scan.id);
    await db().query(
      `UPDATE scan_items SET ${sets.join(', ')} WHERE id = $${params.length - 1} AND scan_id = $${params.length}`,
      params
    );
    res.json(await scanDetail(req.shop.id, scan.id));
  }));

  r.post('/scans/:id/items', ah(async (req, res) => {
    const scan = await loadScan(req.shop.id, Number(req.params.id));
    if (scan.status === 'confirmed') throw new HttpError(409, 'This scan is already confirmed');
    const body = parse(manualItemSchema, req.body);
    let prev = null;
    let capacity = null;
    if (body.productId) {
      const { rows } = await db().query(
        'SELECT current_stock, shelf_columns, shelf_depth, max_stock FROM products WHERE id = $1 AND shop_id = $2',
        [body.productId, req.shop.id]
      );
      if (!rows[0]) throw new HttpError(400, 'Product not found');
      prev = rows[0].current_stock;
      capacity = getShelfCapacity(rows[0]);
    }
    const clampedCount = clampToCapacity(body.count, capacity);
    await db().query(
      `INSERT INTO scan_items (scan_id, label, brand, detected_count, corrected_count, confidence, source, product_id, previous_stock, status, estimated_depth)
       VALUES ($1, $2, $3, $4, $4, 1, 'manual', $5, $6, 'accepted', 1)`,
      [scan.id, body.label, body.brand, clampedCount, body.productId, prev]
    );
    res.status(201).json(await scanDetail(req.shop.id, scan.id));
  }));

  r.post('/scans/:id/confirm', ah(async (req, res) => {
    const scan = await loadScan(req.shop.id, Number(req.params.id));
    if (scan.status === 'confirmed') throw new HttpError(409, 'This scan is already confirmed');
    if (scan.status !== 'review') throw new HttpError(409, 'This scan has no results to confirm yet');
    const { createMissingProducts } = parse(confirmSchema, req.body || {});

    const summary = await db().tx(async (q) => {
      const { rows: items } = await q.query(
        `SELECT i.*, p.shelf_columns, p.shelf_depth, p.max_stock
           FROM scan_items i LEFT JOIN products p ON p.id = i.product_id
          WHERE i.scan_id = $1 AND i.status = 'accepted'`,
        [scan.id]
      );
      const updates = [];
      let created = 0;
      for (const it of items) {
        const capacity = it.product_id ? getShelfCapacity(it) : null;
        const count = clampToCapacity(it.corrected_count ?? it.detected_count, capacity);
        let productId = it.product_id;
        if (!productId) {
          if (!createMissingProducts) continue;
          const { rows } = await q.query(
            `INSERT INTO products (shop_id, name, brand, category, current_stock) VALUES ($1, $2, $3, $4, 0) RETURNING id`,
            [req.shop.id, it.label, it.brand || '', it.category || 'General']
          );
          productId = rows[0].id;
          created += 1;
          await q.query('UPDATE scan_items SET product_id = $1, previous_stock = 0 WHERE id = $2', [productId, it.id]);
        }
        const r2 = await setStock(q, { shopId: req.shop.id, productId, newStock: count, type: 'scan', userId: req.user.id, sourceRef: `scan:${scan.id}` });
        if (r2) updates.push({ productId, label: it.label, ...r2 });
      }
      await q.query(`UPDATE scans SET status = 'confirmed', confirmed_at = now() WHERE id = $1`, [scan.id]);
      await logActivity(q, { shopId: req.shop.id, userId: req.user.id, action: 'confirm', entity: 'scan', entityId: scan.id, details: { updated: updates.length, created } });
      return { updates, created };
    });

    const recs = await getRecommendations(db(), req.shop.id);
    res.json({ ok: true, ...summary, recommendations: recs.map((x) => ({ product: x.product, ...x.insight })) });
  }));

  r.delete('/scans/:id', ah(async (req, res) => {
    const scan = await loadScan(req.shop.id, Number(req.params.id));
    if (scan.status === 'confirmed') throw new HttpError(409, 'Confirmed scans are kept for audit history');
    await db().query('DELETE FROM scans WHERE id = $1', [scan.id]);
    for (const rel of scan.image_paths) {
      fs.rmSync(path.resolve(config.uploadDir, rel), { force: true });
    }
    await logActivity(db(), { shopId: req.shop.id, userId: req.user.id, action: 'delete', entity: 'scan', entityId: scan.id });
    res.json({ ok: true });
  }));

  return r;
}
