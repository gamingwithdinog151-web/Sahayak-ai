import { SHELF_PRODUCTS, boxesOverlap } from './shelfCatalog.js';

export const SHELF_PLANKS = [
  { row: 0, plankTop: 0.44, plankHeight: 0.035 },
  { row: 1, plankTop: 0.88, plankHeight: 0.035 },
];

export const SLOT_SPANS = [
  { x: 0.06, w: 0.25 },
  { x: 0.35, w: 0.30 },
  { x: 0.69, w: 0.25 },
];

/**
 * Computes plank-aligned detection & gap boxes from the canonical shelfProducts array.
 * Product boxes only appear where stock > 0; GAP boxes only appear where stock === 0
 * and never overlap any product box.
 */
export function getSimulatedDetections(shelfProducts = SHELF_PRODUCTS) {
  const productBoxes = [];
  const gapBoxes = [];

  for (const product of shelfProducts) {
    const plank = SHELF_PLANKS[product.shelfRow] || SHELF_PLANKS[0];
    const span = SLOT_SPANS[product.shelfPosition] || SLOT_SPANS[0];
    const boxH = 0.285;
    const box = {
      x: span.x,
      y: Math.round((plank.plankTop - boxH) * 1000) / 1000,
      w: span.w,
      h: boxH,
    };

    if (Number(product.stock || 0) > 0) {
      productBoxes.push({
        id: product.id,
        product,
        box,
        confidence: product.conf,
        count: product.stock,
      });
    } else {
      gapBoxes.push({
        id: `gap-${product.id}`,
        product,
        box,
        label: `GAP · ${product.name}`,
      });
    }
  }

  const safeGapBoxes = gapBoxes.filter(
    (g) => !productBoxes.some((p) => boxesOverlap(p.box, g.box))
  );

  return { productBoxes, gapBoxes: safeGapBoxes };
}

function drawRetailPack(ctx, x, y, w, h, colour, brand, title, weight) {
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, colour);
  grad.addColorStop(1, '#111827');

  ctx.save();
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();

  ctx.fillStyle = colour;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h * 0.88, 8);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Gloss highlight
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x + 6, y + 6, Math.max(4, w * 0.16), h - 14);

  // Top brand band
  ctx.fillStyle = 'rgba(11,13,16,0.78)';
  ctx.fillRect(x + 4, y + 8, w - 8, 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(brand || '').toUpperCase().slice(0, 10), x + w / 2, y + 18);

  // Product short label
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px Inter, system-ui, sans-serif';
  const shortTitle = String(title || '').split(' ').slice(0, 2).join(' ');
  ctx.fillText(shortTitle.slice(0, 11), x + w / 2, y + h * 0.5);

  // Weight pill
  if (weight) {
    ctx.fillStyle = 'rgba(11,13,16,0.72)';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.18, y + h - 30, w * 0.64, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10px Inter, system-ui, sans-serif';
    ctx.fillText(weight, x + w / 2, y + h - 21);
  }
  ctx.restore();
}

/**
 * Renders an illustrated shelf onto a 2D canvas synced to shelfProducts.
 * Products with stock === 0 leave an empty plank bay (never drawn as stocked).
 */
export function renderIllustratedShelf(canvas, shelfProducts = SHELF_PRODUCTS) {
  if (!canvas) return;
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Dark kirana shelf backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#14171f');
  bg.addColorStop(1, '#0b0d10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle vertical bay dividers
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 2;
  for (const xNorm of [0.33, 0.67]) {
    ctx.beginPath();
    ctx.moveTo(xNorm * W, H * 0.05);
    ctx.lineTo(xNorm * W, H * 0.94);
    ctx.stroke();
  }

  // Draw shelf planks
  for (const plank of SHELF_PLANKS) {
    const py = plank.plankTop * H;
    const ph = plank.plankHeight * H;
    // Recessed shelf depth surface above the front lip
    ctx.fillStyle = 'rgba(75, 59, 41, 0.28)';
    ctx.fillRect(W * 0.03, py - H * 0.05, W * 0.94, H * 0.05);
    // Front wooden shelf plank
    const wood = ctx.createLinearGradient(0, py, 0, py + ph);
    wood.addColorStop(0, '#5a4631');
    wood.addColorStop(1, '#36291b');
    ctx.fillStyle = wood;
    ctx.fillRect(W * 0.03, py, W * 0.94, ph);
    // Subtle top edge highlight
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(W * 0.03, py, W * 0.94, 2);
  }

  // Draw product packs flush on each row's plank
  for (const product of shelfProducts) {
    const plank = SHELF_PLANKS[product.shelfRow] || SHELF_PLANKS[0];
    const span = SLOT_SPANS[product.shelfPosition] || SLOT_SPANS[0];
    const plankY = plank.plankTop * H;
    const bayX = span.x * W + 10;
    const bayW = span.w * W - 20;

    if (Number(product.stock || 0) <= 0) {
      // Honest empty bay (no product drawn)
      ctx.fillStyle = 'rgba(239, 68, 68, 0.06)';
      ctx.fillRect(bayX, plankY - H * 0.24, bayW, H * 0.24);
      continue;
    }

    const visibleCols = Math.min(product.cols || 2, Math.max(1, product.stock));
    const gap = 8;
    const packW = Math.min(92, (bayW - gap * (visibleCols - 1)) / visibleCols);
    const packH = H * 0.255;
    const totalW = visibleCols * packW + (visibleCols - 1) * gap;
    const startX = bayX + (bayW - totalW) / 2;

    // Back-row depth shadow when stock > front row
    if (product.stock > visibleCols) {
      ctx.save();
      ctx.globalAlpha = 0.38;
      for (let i = 0; i < visibleCols; i += 1) {
        const px = startX + i * (packW + gap) + 6;
        const py = plankY - packH - 12;
        ctx.fillStyle = product.colour;
        ctx.beginPath();
        ctx.roundRect(px, py, packW, packH, 8);
        ctx.fill();
      }
      ctx.restore();
    }

    for (let i = 0; i < visibleCols; i += 1) {
      const px = startX + i * (packW + gap);
      const py = plankY - packH;
      drawRetailPack(
        ctx,
        px,
        py,
        packW,
        packH,
        product.colour,
        product.brand,
        product.name,
        product.weight
      );
    }
  }
}

/** Generates a crisp synthetic kirana shelf PNG for instant desktop & demo testing. */
export async function generateSampleShelfFile(shelfProducts = SHELF_PRODUCTS) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 800;
  renderIllustratedShelf(canvas, shelfProducts);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return new File([blob], 'sample-kirana-shelf.png', { type: 'image/png' });
}
