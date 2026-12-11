import { Router } from 'express';
import { db } from '../db/index.js';
import { getInsights } from '../services/inventory.js';
import { ah, HttpError, sendCsv, toCsv } from '../utils/http.js';
import { mapDistributor, upgradeLegacyDemoShop } from './shops.js';

function istDayBounds(dateStr) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || '') ? dateStr : new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const start = new Date(`${d}T00:00:00+05:30`);
  if (Number.isNaN(start.getTime())) throw new HttpError(400, 'Invalid date');
  return { date: d, start, end: new Date(start.getTime() + 86400000) };
}

async function dailyReport(shopId, dateStr) {
  const { date, start, end } = istDayBounds(dateStr);
  const { rows: movements } = await db().query(
    `SELECT m.*, p.name AS product_name, p.brand, u.name AS user_name, u.mobile AS user_mobile
       FROM stock_movements m JOIN products p ON p.id = m.product_id LEFT JOIN users u ON u.id = m.user_id
      WHERE m.shop_id = $1 AND m.created_at >= $2 AND m.created_at < $3 ORDER BY m.created_at`,
    [shopId, start, end]
  );
  const { rows: scans } = await db().query(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed
       FROM scans WHERE shop_id = $1 AND created_at >= $2 AND created_at < $3`,
    [shopId, start, end]
  );
  const { rows: orders } = await db().query(
    `SELECT status, COUNT(*)::int AS count, COALESCE(SUM(total),0)::float AS value
       FROM orders WHERE shop_id = $1 AND created_at >= $2 AND created_at < $3 GROUP BY status`,
    [shopId, start, end]
  );
  const consumed = movements.filter((m) => m.delta < 0 && ['scan', 'manual'].includes(m.type)).reduce((s, m) => s - m.delta, 0);
  const received = movements.filter((m) => m.type === 'delivery').reduce((s, m) => s + m.delta, 0);
  return { date, movements, scans: scans[0], orders, unitsConsumed: consumed, unitsReceived: received };
}

export function dashboardRoutes() {
  const r = Router();

  r.get('/dashboard', ah(async (req, res) => {
    const shopId = req.shop.id;
    await upgradeLegacyDemoShop(db(), shopId);
    const insights = await getInsights(db(), shopId);
    const products = insights.map((x) => x.product);
    const low = insights.filter((x) => x.insight.status === 'low');
    const out = insights.filter((x) => x.insight.status === 'out');
    const value = products.reduce((s, p) => s + p.current_stock * Number(p.purchase_price || 0), 0);
    const retailValue = products.reduce((s, p) => s + p.current_stock * Number(p.selling_price || 0), 0);

    const { rows: pending } = await db().query(
      `SELECT COUNT(*)::int AS n FROM orders WHERE shop_id = $1 AND status IN ('draft','pending','sent','confirmed')`,
      [shopId]
    );
    const { rows: scans } = await db().query(
      `SELECT s.id, s.status, s.mode, s.created_at, COUNT(i.id)::int AS item_count,
              COALESCE(SUM(COALESCE(i.corrected_count, i.detected_count)),0)::int AS units
         FROM scans s LEFT JOIN scan_items i ON i.scan_id = s.id AND i.status <> 'rejected'
        WHERE s.shop_id = $1 GROUP BY s.id ORDER BY s.created_at DESC LIMIT 5`,
      [shopId]
    );
    const { rows: changes } = await db().query(
      `SELECT m.id, m.type, m.previous_stock, m.new_stock, m.delta, m.created_at, p.name AS product_name, p.id AS product_id
         FROM stock_movements m JOIN products p ON p.id = m.product_id
        WHERE m.shop_id = $1 AND m.type <> 'initial' ORDER BY m.created_at DESC LIMIT 8`,
      [shopId]
    );
    const { rows: trend } = await db().query(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
              COALESCE(SUM(CASE WHEN m.delta < 0 AND m.type IN ('scan','manual') THEN -m.delta ELSE 0 END),0)::int AS consumed,
              COALESCE(SUM(CASE WHEN m.type = 'delivery' THEN m.delta ELSE 0 END),0)::int AS received
         FROM generate_series(
                ((now() AT TIME ZONE 'Asia/Kolkata')::date - 13)::timestamp,
                ((now() AT TIME ZONE 'Asia/Kolkata')::date)::timestamp,
                interval '1 day'
              ) AS d(day)
         LEFT JOIN stock_movements m ON m.shop_id = $1 AND (m.created_at AT TIME ZONE 'Asia/Kolkata')::date = d.day::date
        GROUP BY d.day ORDER BY d.day`,
      [shopId]
    );
    const byCategory = {};
    for (const p of products) {
      byCategory[p.category] = byCategory[p.category] || { category: p.category, products: 0, units: 0, value: 0 };
      byCategory[p.category].products += 1;
      byCategory[p.category].units += p.current_stock;
      byCategory[p.category].value += p.current_stock * Number(p.purchase_price || 0);
    }
    const recommendations = insights
      .filter((x) => x.insight.recommendedQty > 0)
      .sort((a, b) => (a.insight.daysLeft ?? 9999) - (b.insight.daysLeft ?? 9999))
      .slice(0, 20)
      .map((x) => ({ product: x.product, ...x.insight }));

    const { rows: distRows } = await db().query(
      'SELECT * FROM distributors WHERE shop_id = $1 ORDER BY id',
      [shopId]
    );

    const { rows: inTransitRows } = await db().query(
      `SELECT oi.product_id, oi.product_name,
              SUM(oi.quantity)::int AS qty,
              SUM(COALESCE(oi.free_qty, 0))::int AS free_qty,
              MAX(d.name) AS distributor_name,
              MAX(d.delivery_weekdays) AS delivery_weekdays,
              MAX(o.id)::int AS order_id,
              MAX(o.status) AS status
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN distributors d ON d.id = o.distributor_id
        WHERE o.shop_id = $1
          AND o.status IN ('pending','sent','confirmed')
          AND oi.godown_override = false
          AND oi.quantity > 0
        GROUP BY oi.product_id, oi.product_name`,
      [shopId]
    );

    res.json({
      stats: {
        totalProducts: products.length,
        totalUnits: products.reduce((s, p) => s + p.current_stock, 0),
        lowStock: low.length,
        outOfStock: out.length,
        pendingOrders: pending[0].n,
        inventoryValue: Math.round(value * 100) / 100,
        retailValue: Math.round(retailValue * 100) / 100,
      },
      stockSummary: { ok: products.length - low.length - out.length, low: low.length, out: out.length },
      categories: Object.values(byCategory).sort((a, b) => b.value - a.value),
      trend,
      recentScans: scans,
      recentChanges: changes,
      recommendations,
      allProducts: products,
      distributors: distRows.map(mapDistributor),
      inTransit: inTransitRows,
    });
  }));

  r.get('/notifications', ah(async (req, res) => {
    const insights = await getInsights(db(), req.shop.id);
    const items = insights
      .filter((x) => x.insight.status !== 'ok' || (x.insight.daysLeft !== null && x.insight.daysLeft <= x.insight.leadDays))
      .map((x) => ({
        productId: x.product.id,
        name: x.product.name,
        status: x.insight.status,
        currentStock: x.insight.currentStock,
        daysLeft: x.insight.daysLeft,
        message: x.insight.status === 'out'
          ? `${x.product.name} is out of stock`
          : x.insight.status === 'low'
            ? `${x.product.name} is low (${x.insight.currentStock} left)`
            : `${x.product.name} may run out in ~${x.insight.daysLeft} days`,
      }));
    res.json({ notifications: items });
  }));

  r.get('/reports/daily', ah(async (req, res) => {
    res.json(await dailyReport(req.shop.id, req.query.date));
  }));

  r.get('/reports/daily.csv', ah(async (req, res) => {
    const rep = await dailyReport(req.shop.id, req.query.date);
    sendCsv(res, `daily-report-${rep.date}.csv`, toCsv(rep.movements, [
      { label: 'Time', key: 'created_at' }, { label: 'Product', key: 'product_name' }, { label: 'Brand', key: 'brand' },
      { label: 'Type', key: 'type' }, { label: 'Previous', key: 'previous_stock' }, { label: 'New', key: 'new_stock' },
      { label: 'Change', key: 'delta' }, { label: 'Reference', key: 'source_ref' }, { label: 'Note', key: 'note' },
      { label: 'By', value: (m) => m.user_name || m.user_mobile || '' },
    ]));
  }));

  r.get('/reports/inventory.csv', ah(async (req, res) => {
    const insights = await getInsights(db(), req.shop.id);
    sendCsv(res, `inventory-forecast-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(insights, [
      { label: 'Product', value: (x) => x.product.name }, { label: 'Brand', value: (x) => x.product.brand },
      { label: 'Category', value: (x) => x.product.category }, { label: 'Current stock', value: (x) => x.insight.currentStock },
      { label: 'Daily sales (est.)', value: (x) => x.insight.dailySales }, { label: 'Days left', value: (x) => x.insight.daysLeft ?? '' },
      { label: 'Expected stockout', value: (x) => x.insight.stockoutDate?.slice(0, 10) ?? '' },
      { label: 'Reorder point', value: (x) => x.insight.reorderPoint }, { label: 'Recommended qty', value: (x) => x.insight.recommendedQty },
      { label: 'Explanation', value: (x) => x.insight.explanation },
    ]));
  }));

  r.get('/activity', ah(async (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const entity = req.query.entity ? String(req.query.entity) : null;
    const { rows } = await db().query(
      `SELECT a.*, u.name AS user_name, u.mobile AS user_mobile FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.shop_id = $1 ${entity ? 'AND a.entity = $3' : ''} ORDER BY a.created_at DESC LIMIT $2`,
      entity ? [req.shop.id, limit, entity] : [req.shop.id, limit]
    );
    res.json({ activity: rows });
  }));

  r.get('/activity.csv', ah(async (req, res) => {
    const { rows } = await db().query(
      `SELECT a.*, u.name AS user_name, u.mobile AS user_mobile FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.shop_id = $1 ORDER BY a.created_at DESC LIMIT 5000`,
      [req.shop.id]
    );
    sendCsv(res, `audit-history-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, [
      { label: 'Time', key: 'created_at' }, { label: 'User', value: (a) => a.user_name || a.user_mobile || '' },
      { label: 'Action', key: 'action' }, { label: 'Entity', key: 'entity' }, { label: 'Entity ID', key: 'entity_id' },
      { label: 'Details', value: (a) => JSON.stringify(a.details) },
    ]));
  }));

  return r;
}
