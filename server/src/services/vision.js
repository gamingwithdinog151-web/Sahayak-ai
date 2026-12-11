import { config } from '../config.js';

/** Normalizes a SKU name while preserving every variant and pack-size token. */
export function normalizeSkuKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokens(s) {
  const norm = normalizeSkuKey(s);
  return norm ? norm.split(' ') : [];
}

/** Strict exact-SKU similarity (1 on exact match, 0 otherwise — no partial variant bleed). */
export function similarity(label, brand, product) {
  const labelKey = normalizeSkuKey(label);
  const nameKey = normalizeSkuKey(product.name);
  if (!labelKey || !nameKey) return 0;
  if (labelKey === nameKey) return 1;
  const brandKey = normalizeSkuKey(product.brand);
  if (brandKey && labelKey === `${brandKey} ${nameKey}`) return 1;
  return 0;
}

/**
 * Matches by exact SKU code or exact normalized (name + variant + size).
 * Variants like "Sunfeast Marie Light" vs "Sunfeast Marie" or
 * "Parle-G Gold" vs "Parle-G" do NOT match.
 */
export function matchProduct(item, products) {
  const itemSku = String(item?.sku || '').trim().toLowerCase();
  if (itemSku) {
    const bySku = products.find((p) => String(p.sku || '').trim().toLowerCase() === itemSku);
    if (bySku) return { product: bySku, score: 1 };
  }

  for (const p of products) {
    const s = similarity(item?.label, item?.brand, p);
    if (s === 1) return { product: p, score: 1 };
  }
  return { product: null, score: 0 };
}

export async function aiHealth({ timeoutMs = config.aiHealthTimeoutMs, retries = 1 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(`${config.aiServiceUrl}/health`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return { reachable: false };
      return { reachable: true, ...(await res.json()) };
    } catch {
      if (attempt === retries) return { reachable: false };
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  return { reachable: false };
}

/** Sends shelf images + the shop's catalogue to the FastAPI vision service. */
export async function analyzeShelf(files, catalog, { stitch, demoMode = false }) {
  const form = new FormData();
  files.forEach((f, i) => {
    form.append('images', new Blob([f.buffer], { type: f.mimetype }), `shelf_${i}${f.ext}`);
  });
  form.append('catalog', JSON.stringify(catalog));
  form.append('stitch', stitch ? 'true' : 'false');
  form.append('demo_mode', demoMode ? 'true' : 'false');
  const headers = config.aiServiceKey ? { 'X-Service-Key': config.aiServiceKey } : {};
  let res;
  try {
    res = await fetch(`${config.aiServiceUrl}/analyze`, {
      method: 'POST',
      body: form,
      headers,
      signal: AbortSignal.timeout(config.aiTimeoutMs),
    });
  } catch {
    const err = new Error('The AI vision service is waking up or unreachable. Wait a few seconds and retry this scan.');
    err.status = 503;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.detail || `AI service error (${res.status})`);
    err.status = res.status === 422 ? 422 : 502;
    throw err;
  }
  return data;
}
