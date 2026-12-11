/**
 * Single source of truth for Sahayak AI shelf products, geometry, pricing,
 * stock clamping, expiry status, exact restock formula, and box overlap helpers.
 */

export const DEFAULT_RESTOCK_SETTINGS = {
  leadTimeDays: 2,
  reviewDays: 3,
  safetyDays: 1,
};

export const SHELF_PRODUCTS = [
  {
    id: 'maggi',
    name: 'Maggi 70g',
    brand: 'Nestlé',
    category: 'Noodles & Pasta',
    mrp: 14,
    rate: 11.5,
    capacity: 12,
    backStoreCapacity: 24,
    shelfLifeDays: 180,
    defaultDailySales: 1.4,
    minStock: 6,
    stock: 2,
    caseSize: 12,
    distributor: 'Gupta Agencies',
    expiryBatches: [],
    shelfRow: 0,
    shelfPosition: 0,
    colour: '#F59E0B',
    cols: 2,
    depth: 6,
    xStart: -2.55,
    size: [0.46, 0.56, 0.34],
    spacing: [0.54, 0.42],
    conf: 98.4,
    weight: '70g',
    schemeLabel: 'Buy 12 Maggi 70g, Get 1 Free',
    matchers: ['maggi'],
  },
  {
    id: 'parle',
    name: 'Parle-G 70g',
    brand: 'Parle',
    category: 'Biscuits & Snacks',
    mrp: 10,
    rate: 8.5,
    capacity: 18,
    backStoreCapacity: 36,
    shelfLifeDays: 150,
    defaultDailySales: 2.2,
    minStock: 10,
    stock: 5,
    caseSize: 24,
    distributor: 'Balaji Traders',
    expiryBatches: [{ qty: 4, daysLeft: 9 }],
    shelfRow: 0,
    shelfPosition: 1,
    colour: '#EF4444',
    cols: 3,
    depth: 6,
    xStart: -0.95,
    size: [0.42, 0.52, 0.32],
    spacing: [0.5, 0.42],
    conf: 97.9,
    weight: '70g',
    schemeLabel: 'Buy 24 Parle-G 70g, Get 2 Free',
    matchers: ['parle-g'],
  },
  {
    id: 'sunfeast',
    name: 'Sunfeast Marie 120g',
    brand: 'ITC',
    category: 'Biscuits & Snacks',
    mrp: 15,
    rate: 12.75,
    capacity: 12,
    backStoreCapacity: 24,
    shelfLifeDays: 150,
    defaultDailySales: 1.5,
    minStock: 6,
    stock: 3,
    caseSize: 12,
    distributor: 'Gupta Agencies',
    expiryBatches: [],
    shelfRow: 0,
    shelfPosition: 2,
    colour: '#3B82F6',
    cols: 2,
    depth: 6,
    xStart: 1.35,
    size: [0.46, 0.52, 0.32],
    spacing: [0.54, 0.42],
    conf: 95.8,
    weight: '120g',
    schemeLabel: 'Buy 12 Sunfeast Marie 120g, Get 1 Free',
    matchers: ['sunfeast marie'],
  },
  {
    id: 'lays',
    name: 'Lays 52g',
    brand: 'PepsiCo',
    category: 'Biscuits & Snacks',
    mrp: 20,
    rate: 16.5,
    capacity: 12,
    backStoreCapacity: 24,
    shelfLifeDays: 120,
    defaultDailySales: 1.6,
    minStock: 8,
    stock: 3,
    caseSize: 12,
    distributor: 'Balaji Traders',
    expiryBatches: [{ qty: 2, daysLeft: 11 }],
    shelfRow: 1,
    shelfPosition: 0,
    colour: '#2563EB',
    cols: 2,
    depth: 6,
    xStart: -2.45,
    size: [0.52, 0.6, 0.34],
    spacing: [0.6, 0.42],
    conf: 96.2,
    weight: '52g',
    schemeLabel: 'Buy 12 Lays 52g, Get 1 Free',
    matchers: ['lays'],
  },
  {
    id: 'salt',
    name: 'Tata Salt 1kg',
    brand: 'Tata',
    category: 'Staples',
    mrp: 28,
    rate: 24,
    capacity: 10,
    backStoreCapacity: 20,
    shelfLifeDays: 365,
    defaultDailySales: 1.2,
    minStock: 5,
    stock: 0,
    caseSize: 10,
    distributor: 'Balaji Traders',
    expiryBatches: [],
    shelfRow: 1,
    shelfPosition: 1,
    colour: '#0EA5E9',
    cols: 2,
    depth: 5,
    xStart: -0.65,
    size: [0.48, 0.62, 0.36],
    spacing: [0.56, 0.44],
    conf: 99.1,
    weight: '1kg',
    schemeLabel: 'Buy 10 Tata Salt 1kg, Get 1 Free',
    matchers: ['tata salt'],
  },
  {
    id: 'surf',
    name: 'Surf Excel 500g',
    brand: 'HUL',
    category: 'Household',
    mrp: 78,
    rate: 68,
    capacity: 10,
    backStoreCapacity: 20,
    shelfLifeDays: 365,
    defaultDailySales: 1.0,
    minStock: 5,
    stock: 9,
    caseSize: 12,
    distributor: 'Gupta Agencies',
    expiryBatches: [{ qty: 3, daysLeft: 14 }],
    shelfRow: 1,
    shelfPosition: 2,
    colour: '#10B981',
    cols: 2,
    depth: 5,
    xStart: 1.2,
    size: [0.48, 0.58, 0.34],
    spacing: [0.56, 0.44],
    conf: 97.4,
    weight: '500g',
    schemeLabel: 'Buy 12 Surf Excel 500g, Get 1 Free',
    matchers: ['surf excel'],
  },
];

export const SHELF_ROW_Y = {
  0: 0.72,
  1: -0.78,
};

export function computeMargin(mrp, rate) {
  const m = Number(mrp || 0);
  const r = Number(rate || 0);
  if (m <= 0) return 0;
  return Math.round(((m - r) / m) * 1000) / 10;
}

export function clampShelfStock(rawStock, capacity) {
  const cap = Math.max(1, Number(capacity || 1));
  const raw = Math.max(0, Number(rawStock || 0));
  const stock = Math.min(cap, raw);
  const overflow = Math.max(0, raw - cap);
  const emptySlots = Math.max(0, cap - stock);
  const fillPct = Math.min(100, Math.max(0, Math.round((stock / cap) * 100)));
  return { stock, rawStock: raw, overflow, emptySlots, fillPct };
}

export function getExpiringSoonBatches(expiryBatches = [], stock = 0) {
  let remaining = Math.max(0, Number(stock || 0));
  if (remaining === 0) return [];
  const active = [];
  for (const batch of expiryBatches || []) {
    if (remaining <= 0) break;
    const qty = Math.min(remaining, Math.max(0, Number(batch.qty || 0)));
    if (qty > 0 && Number(batch.daysLeft) <= 14) {
      active.push({ qty, daysLeft: Number(batch.daysLeft) });
      remaining -= qty;
    }
  }
  return active;
}

export function getProductStatus(product) {
  const stock = Math.max(0, Number(product?.stock ?? 0));
  const minStock = Math.max(0, Number(product?.minStock ?? 0));
  const expiringSoon =
    product?.expiringSoon ??
    getExpiringSoonBatches(product?.expiryBatches || [], stock);

  if (stock === 0) {
    return { key: 'out', label: 'Out of stock', tone: 'red' };
  }
  if (stock < minStock) {
    return { key: 'low', label: 'Low stock', tone: 'red' };
  }
  if (expiringSoon.length > 0) {
    return { key: 'expiring', label: 'Expiring soon', tone: 'amber' };
  }
  return { key: 'healthy', label: 'Healthy', tone: 'green' };
}

export function computeSuggestedOrder(product, settings = DEFAULT_RESTOCK_SETTINGS) {
  const leadTimeDays = Math.max(0, Number(settings?.leadTimeDays ?? 2));
  const reviewDays = Math.max(0, Number(settings?.reviewDays ?? 3));
  const safetyDays = Math.max(0, Number(settings?.safetyDays ?? 1));

  const current = Math.max(0, Number(product.stock ?? 0));
  const dailySales = Math.max(
    0,
    Math.round(Number(product.dailySales ?? product.defaultDailySales ?? 0) * 10) / 10
  );
  const expiringWithinLead = (product.expiryBatches || [])
    .filter((b) => Number(b.daysLeft) <= leadTimeDays)
    .reduce((s, b) => s + Math.max(0, Number(b.qty || 0)), 0);
  const usable = Math.max(0, current - Math.min(current, expiringWithinLead));

  const coverDays = leadTimeDays + reviewDays + safetyDays;
  const reorderPoint = Math.round(dailySales * (leadTimeDays + safetyDays) * 10) / 10;
  const target = Math.round(dailySales * coverDays * 10) / 10;
  const onOrder = Math.max(0, Number(product.inTransitQty || 0));
  const need = target - usable - onOrder;

  const caseSize = Math.max(1, Number(product.caseSize || 1));
  const shelfCapacity = Math.max(1, Number(product.capacity || 12));
  const backStoreCapacity = Math.max(
    caseSize * 2,
    Number(product.backStoreCapacity || shelfCapacity * 2)
  );
  const shelfLifeDays = Math.max(1, Number(product.shelfLifeDays || 120));

  let cases = 0;
  let limitedBySpace = false;
  let limitedByShelfLife = false;

  if (usable <= reorderPoint && need > 0) {
    cases = Math.ceil(need / caseSize);
    if (cases > 0 && usable + cases * caseSize > shelfCapacity + backStoreCapacity) {
      cases = Math.max(0, cases - 1);
      limitedBySpace = true;
    }
    if (cases > 0 && dailySales > 0) {
      const maxCasesByLife = Math.floor((dailySales * shelfLifeDays) / caseSize);
      if (cases > maxCasesByLife) {
        cases = Math.max(0, maxCasesByLife);
        limitedByShelfLife = true;
      }
    }
  }

  const suggested = cases * caseSize;
  const parts = [`Sells ~${dailySales}/day, ${usable} left, covers ${coverDays} days`];
  if (onOrder > 0) parts.push(`${onOrder} on order`);
  if (limitedBySpace) parts.push('limited by space');
  if (limitedByShelfLife) parts.push('capped by shelf life');

  return {
    dailySales,
    usable,
    reorderPoint,
    target,
    need: Math.round(need * 10) / 10,
    cases,
    suggested,
    coverDays,
    limitedBySpace,
    limitedByShelfLife,
    reason: parts.join(', '),
  };
}

export function normalizeSkuKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function findCanonicalShelfProduct(nameOrProduct) {
  const name =
    typeof nameOrProduct === 'string'
      ? nameOrProduct
      : nameOrProduct?.name || nameOrProduct?.product_name || '';
  const norm = normalizeSkuKey(name);
  if (!norm) return null;
  return (
    SHELF_PRODUCTS.find((p) => normalizeSkuKey(p.name) === norm) ||
    SHELF_PRODUCTS.find((p) => p.matchers.some((m) => norm === normalizeSkuKey(m))) ||
    null
  );
}

export function mergeShelfProducts(
  apiProducts = [],
  inTransit = [],
  settings = DEFAULT_RESTOCK_SETTINGS
) {
  return SHELF_PRODUCTS.map((base) => {
    const baseKey = normalizeSkuKey(base.name);
    const p =
      apiProducts.find((x) => normalizeSkuKey(x.name) === baseKey) ||
      apiProducts.find((x) =>
        base.matchers.some((m) => normalizeSkuKey(x.name).startsWith(normalizeSkuKey(m)))
      );
    const transit = inTransit.find(
      (t) =>
        (p && t.product_id === p.id) ||
        normalizeSkuKey(t.product_name) === baseKey
    );

    const capacity = base.capacity;
    const rawStock = p ? Number(p.current_stock ?? base.stock) : base.stock;
    const { stock, overflow, emptySlots, fillPct } = clampShelfStock(rawStock, capacity);

    const mrp = p && Number(p.selling_price) > 0 ? Number(p.selling_price) : base.mrp;
    const rate = p && Number(p.purchase_price) > 0 ? Number(p.purchase_price) : base.rate;
    const minStock = p && p.min_stock !== undefined ? Number(p.min_stock) : base.minStock;
    const caseSize = p && Number(p.pack_size) > 0 ? Number(p.pack_size) : base.caseSize;
    const distributor = base.distributor;

    const inTransitQty = transit
      ? Math.max(0, Number(transit.qty || 0) + Number(transit.free_qty || 0))
      : 0;
    const transitDays = transit?.delivery_weekdays || 'Thu';
    const caseOverflow = Math.max(0, stock + caseSize - capacity);
    const transitOverflow = Math.max(0, stock + inTransitQty - capacity);

    const expiringSoon = getExpiringSoonBatches(base.expiryBatches, stock);
    const expiryAlert =
      expiringSoon.length > 0
        ? `${expiringSoon[0].qty} packs expire in ${expiringSoon[0].daysLeft}d`
        : null;

    const shelfY = SHELF_ROW_Y[base.shelfRow] ?? 0.72;
    const centerX = base.xStart + ((base.cols - 1) * base.spacing[0]) / 2;

    const merged = {
      ...base,
      productId: p?.id ?? null,
      sku: p?.sku || '',
      imageUrl: p?.image_url || null,
      mrp,
      rate,
      purchasePrice: rate,
      sellingPrice: mrp,
      margin: computeMargin(mrp, rate),
      minStock,
      caseSize,
      packSize: caseSize,
      distributor,
      distributorName: distributor,
      stock,
      rawStock,
      overflow,
      emptySlots,
      fillPct,
      caseOverflow,
      transitOverflow,
      inTransitQty,
      transitDays,
      expiringSoon,
      expiryAlert,
      shelfY,
      centerX,
      focusPosition: [centerX, shelfY + 0.05, 0.65],
      color: base.colour,
      title: base.name,
      fullName: base.name,
    };
    merged.status = getProductStatus(merged);
    merged.restockPlan = computeSuggestedOrder(merged, settings);
    return merged;
  });
}

export function boxesOverlap(a, b, pad = 0.002) {
  if (!a || !b) return false;
  return (
    a.x < b.x + b.w - pad &&
    a.x + a.w - pad > b.x &&
    a.y < b.y + b.h - pad &&
    a.y + a.h - pad > b.y
  );
}
