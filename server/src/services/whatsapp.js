import { config } from '../config.js';

const fmtInr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Builds the distributor-facing WhatsApp order text with saved rates, line subtotals, GST breakdown & trade schemes. */
export function buildOrderMessage({ shop, distributor, items, total }) {
  const activeItems = (items || []).filter((it) => !it.godown_override && Number(it.quantity) > 0);
  const lines = [];
  lines.push(`Hello ${distributor?.name || 'Distributor'},`);
  lines.push('');
  lines.push(`This is a restocking order from ${shop.name}${shop.city ? `, ${shop.city}` : ''}.`);
  lines.push('');
  lines.push('Please arrange the following products:');
  lines.push('');
  let totalUnits = 0;
  let totalFree = 0;
  activeItems.forEach((it, i) => {
    const qty = Number(it.quantity || 0);
    const rate = Number(it.unit_price || 0);
    const lineSub = Math.round(qty * rate * 100) / 100;
    totalUnits += qty;
    const unitLabel = it.unit || 'pack';
    const rateStr = rate > 0 ? ` @ ₹${rate.toFixed(2)} = ₹${lineSub.toFixed(2)}` : '';
    const freeQty = it.apply_scheme !== false ? Number(it.free_qty || 0) : 0;
    totalFree += freeQty;
    const schemeStr = freeQty > 0 ? ` (+${freeQty} FREE — ${it.scheme_label || 'Scheme'})` : '';
    lines.push(`${i + 1}. ${it.product_name} × ${qty} ${unitLabel}${rateStr}${schemeStr}`);
  });
  lines.push('');
  const grandTotal = Number(total || activeItems.reduce((s, it) => s + Number(it.unit_price || 0) * Number(it.quantity || 0), 0));
  const taxable = Math.round((grandTotal / 1.05) * 100) / 100;
  const gst = Math.round((grandTotal - taxable) * 100) / 100;
  lines.push(`Total billable units: ${totalUnits}${totalFree > 0 ? ` (+${totalFree} FREE scheme bonus)` : ''}`);
  lines.push(`Taxable: ${fmtInr(taxable)} + GST (5% incl.): ${fmtInr(gst)}`);
  lines.push(`Grand Total: ${fmtInr(grandTotal)}`);
  lines.push('');
  lines.push('Please confirm availability and delivery time.');
  lines.push('');
  lines.push('Thank you.');
  lines.push(shop.owner_name || 'Ramesh');
  return lines.join('\n');
}

/** wa.me click-to-chat link. Opening it does NOT send the message; the user must tap Send in WhatsApp. */
export function buildWaLink(whatsappDigits, message) {
  return `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(message)}`;
}

export function cloudApiConfigured() {
  return Boolean(config.whatsappCloud.token && config.whatsappCloud.phoneNumberId);
}

/** Optional: sends a text message through the WhatsApp Business Cloud API. */
export async function sendViaCloudApi(toDigits, message) {
  const c = config.whatsappCloud;
  const res = await fetch(`https://graph.facebook.com/${c.apiVersion}/${c.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: toDigits,
      type: 'text',
      text: { preview_url: false, body: message },
    }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `WhatsApp Cloud API error (${res.status})`;
    const err = new Error(msg);
    err.status = 502;
    throw err;
  }
  return { messageId: data?.messages?.[0]?.id || null };
}
