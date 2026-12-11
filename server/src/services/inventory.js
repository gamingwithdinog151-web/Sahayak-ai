/**
 * Explainable restocking engine.
 *
 * Daily sales are averaged over a 14-day window from non-flagged stock movements:
 *   dailySales = max(0, (prev - current + received) / days)
 *
 * Suggested order quantity:
 *   usable       = current - units expiring within leadTimeDays
 *   reorderPoint = dailySales * (leadTimeDays + safetyDays)
 *   target       = dailySales * (leadTimeDays + reviewDays + safetyDays)
 *   need         = target - usable - onOrder
 *   if usable > reorderPoint or need <= 0 -> 0
 *   cases        = ceil(need / caseSize)
 *   if usable + cases * caseSize > shelfCapacity + backStoreCapacity -> cases - 1 ("limited by space")
 *   cap so cases * caseSize <= dailySales * shelfLifeDays
 *   suggested    = cases * caseSize
 */
export const WINDOW_DAYS = 14;
export const DEFAULT_RESTOCK_SETTINGS = {
  leadTimeDays: 2,
  reviewDays: 3,
  safetyDays: 1,
};

export async function getConsumption(q, shopId, productIds = null) {
  const params = [shopId, WINDOW_DAYS];
  let filter = '';
  if (productIds) {
    params.push(productIds);
    filter = 'AND m.product_id = ANY($3)';
  }
  const { rows } = await q.query(
    `SELECT m.product_id,
            COALESCE(SUM(CASE WHEN m.type IN ('scan','manual') AND COALESCE(m.flagged, false) = false
                              THEN (m.previous_stock - m.new_stock) ELSE 0 END), 0)::int AS consumed,
            COALESCE(SUM(CASE WHEN m.type = 'delivery' AND COALESCE(m.flagged, false) = false
                              THEN m.delta ELSE 0 END), 0)::int AS received,
            MIN(m.created_at) FILTER (WHERE COALESCE(m.flagged, false) = false AND m.type <> 'initial') AS first_at,
            COUNT(*) FILTER (WHERE COALESCE(m.flagged, false) = false AND m.type <> 'initial')::int AS events,
            COUNT(*) FILTER (WHERE m.type = 'delivery' AND m.created_at > now() - interval '7 days')::int AS recent_deliveries
       FROM stock_movements m
      WHERE m.shop_id = $1
        AND m.created_at > now() - make_interval(days => $2::int)
        ${filter}
      GROUP BY m.product_id`,
    params
  );
  return new Map(rows.map((r) => [r.product_id, r]));
}

async function getOpenOrderQty(q, shopId) {
  const { rows } = await q.query(
    `SELECT oi.product_id, SUM(oi.quantity + COALESCE(oi.free_qty, 0))::int AS qty
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.shop_id = $1 AND o.status IN ('pending','sent','confirmed')
        AND oi.product_id IS NOT NULL AND oi.godown_override = false AND oi.quantity > 0
      GROUP BY oi.product_id`,
    [shopId]
  );
  return new Map(rows.map((r) => [r.product_id, r.qty]));
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function computeDailySales(consumption) {
  const c = consumption || { consumed: 0, first_at: null, events: 0 };
  if (!c.events || c.consumed <= 0) return 0;
  const firstAt = c.first_at ? new Date(c.first_at).getTime() : null;
  const spanDays = firstAt
    ? Math.min(WINDOW_DAYS, Math.max(1, (Date.now() - firstAt) / 86400000))
    : WINDOW_DAYS;
  return Math.max(0, c.consumed / spanDays);
}

export function computeInsight(product, consumption, openQty = 0, settingsOrLeadDays = {}) {
  const settings =
    typeof settingsOrLeadDays === 'number'
      ? { leadTimeDays: settingsOrLeadDays }
      : settingsOrLeadDays || {};

  const leadTimeDays = Math.max(
    0,
    Number(settings.leadTimeDays ?? product.delivery_days ?? DEFAULT_RESTOCK_SETTINGS.leadTimeDays)
  );
  const reviewDays = Math.max(
    0,
    Number(settings.reviewDays ?? DEFAULT_RESTOCK_SETTINGS.reviewDays)
  );
  const safetyDays = Math.max(
    0,
    Number(settings.safetyDays ?? DEFAULT_RESTOCK_SETTINGS.safetyDays)
  );

  const current = Math.max(0, Number(product.current_stock ?? 0));
  const rawDailySales = computeDailySales(consumption);
  const dailySales = Math.max(0, round1(rawDailySales));

  const expiringWithinLead = Array.isArray(product.expiryBatches)
    ? product.expiryBatches
        .filter((b) => Number(b.daysLeft) <= leadTimeDays)
        .reduce((s, b) => s + Math.max(0, Number(b.qty || 0)), 0)
    : 0;
  const usable = Math.max(0, current - Math.min(current, expiringWithinLead));

  const coverDays = leadTimeDays + reviewDays + safetyDays;
  const reorderPoint = rawDailySales * (leadTimeDays + safetyDays);
  const target = rawDailySales * coverDays;
  const onOrder = Math.max(0, Number(openQty || 0));
  const need = target - usable - onOrder;

  const caseSize = Math.max(1, Number(product.pack_size || 1));
  const shelfCapacity = Math.max(
    1,
    Number((product.shelf_columns || 0) * (product.shelf_depth || 0)) ||
      Number(product.max_stock || 12)
  );
  const backStoreCapacity = Math.max(caseSize * 2, shelfCapacity * 2);
  const shelfLifeDays = Math.max(1, Number(product.shelf_life_days || 120));

  let cases = 0;
  let limitedBySpace = false;
  let limitedByShelfLife = false;

  if (usable <= reorderPoint && need > 0) {
    cases = Math.ceil(need / caseSize);
    if (cases > 0 && usable + cases * caseSize > shelfCapacity + backStoreCapacity) {
      cases = Math.max(0, cases - 1);
      limitedBySpace = true;
    }
    if (cases > 0 && rawDailySales > 0) {
      const maxCasesByLife = Math.floor((rawDailySales * shelfLifeDays) / caseSize);
      if (cases > maxCasesByLife) {
        cases = Math.max(0, maxCasesByLife);
        limitedByShelfLife = true;
      }
    }
  }

  const suggested = cases * caseSize;
  const daysLeft = rawDailySales > 0 ? round1(usable / rawDailySales) : null;
  const stockoutDate =
    daysLeft !== null ? new Date(Date.now() + daysLeft * 86400000).toISOString() : null;
  const status = current === 0 ? 'out' : current < Number(product.min_stock || 0) ? 'low' : 'ok';

  const reasonParts = [`Sells ~${dailySales}/day, ${usable} left, covers ${coverDays} days`];
  if (onOrder > 0) reasonParts.push(`${onOrder} on order`);
  if (limitedBySpace) reasonParts.push('limited by space');
  if (limitedByShelfLife) reasonParts.push('capped by shelf life');
  const reason = reasonParts.join(', ');

  return {
    productId: product.id,
    status,
    currentStock: current,
    usable,
    dailySales,
    consumed14d: consumption?.consumed ?? 0,
    consumed30d: consumption?.consumed ?? 0,
    hasHistory: Boolean(consumption?.events),
    leadDays: leadTimeDays,
    leadTimeDays,
    reviewDays,
    safetyDays,
    coverDays,
    reorderPoint: round1(reorderPoint),
    targetStock: round1(target),
    openOrderQty: onOrder,
    daysLeft,
    stockoutDate,
    caseSize,
    cases,
    shelfCapacity,
    backStoreCapacity,
    limitedBySpace,
    limitedByShelfLife,
    recommendedQty: suggested,
    reason,
    explanation: reason,
  };
}

export async function getInsights(q, shopId) {
  const { rows: shopRows } = await q.query(
    'SELECT lead_time_days, review_days, safety_days FROM shops WHERE id = $1',
    [shopId]
  );
  const shop = shopRows[0] || {};
  const shopSettings = {
    leadTimeDays: shop.lead_time_days ?? DEFAULT_RESTOCK_SETTINGS.leadTimeDays,
    reviewDays: shop.review_days ?? DEFAULT_RESTOCK_SETTINGS.reviewDays,
    safetyDays: shop.safety_days ?? DEFAULT_RESTOCK_SETTINGS.safetyDays,
  };

  const { rows: products } = await q.query(
    `SELECT p.*, d.name AS distributor_name, d.whatsapp AS distributor_whatsapp,
            d.delivery_days, d.min_order_value, d.delivery_weekdays
       FROM products p LEFT JOIN distributors d ON d.id = p.distributor_id
      WHERE p.shop_id = $1 ORDER BY p.name`,
    [shopId]
  );
  const consumption = await getConsumption(q, shopId);
  const open = await getOpenOrderQty(q, shopId);
  return products.map((p) => ({
    product: p,
    insight: computeInsight(p, consumption.get(p.id), open.get(p.id) || 0, {
      ...shopSettings,
      leadTimeDays: shop.lead_time_days ?? p.delivery_days ?? DEFAULT_RESTOCK_SETTINGS.leadTimeDays,
    }),
  }));
}

export async function getRecommendations(q, shopId) {
  const all = await getInsights(q, shopId);
  return all
    .filter((x) => x.insight.recommendedQty > 0)
    .sort((a, b) => (a.insight.daysLeft ?? 9999) - (b.insight.daysLeft ?? 9999) || a.insight.currentStock - b.insight.currentStock);
}

/** Applies a stock change and records an auditable movement. */
export async function setStock(q, { shopId, productId, newStock, type, userId, sourceRef = null, note = null, flagged = false }) {
  const { rows } = await q.query(
    'SELECT id, current_stock FROM products WHERE id = $1 AND shop_id = $2 FOR UPDATE',
    [productId, shopId]
  );
  if (!rows[0]) return null;
  const prev = rows[0].current_stock;
  const next = Math.max(0, Math.round(newStock));
  await q.query('UPDATE products SET current_stock = $1, updated_at = now() WHERE id = $2', [next, productId]);
  await q.query(
    `INSERT INTO stock_movements (shop_id, product_id, type, previous_stock, new_stock, delta, source_ref, note, user_id, flagged)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [shopId, productId, type, prev, next, next - prev, sourceRef, note, userId, Boolean(flagged)]
  );
  return { previous: prev, current: next };
}
