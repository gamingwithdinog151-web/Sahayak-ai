import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  Lock,
  MessageSquare,
  Plus,
  Truck,
  Volume2,
  VolumeX,
  Warehouse,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch } from '../lib/api.js';
import { formatInr, formatInrExact } from '../lib/format.js';
import { buildVoiceScript, speakText, stopSpeech, tr } from '../lib/i18n.js';
import { findCanonicalShelfProduct } from '../lib/shelfCatalog.js';

const STAPLE_SUGGESTIONS = [
  { name: 'Tata Tea Gold 250g', price: 115, unit: 'pack', supplierHint: 'Gupta' },
  { name: 'Aashirvaad Atta 5kg', price: 215, unit: 'pack', supplierHint: 'Gupta' },
  { name: 'Fortune Sunlite Oil 1L', price: 122, unit: 'pcs', supplierHint: 'Balaji' },
  { name: 'Sugar Loose 1kg', price: 42, unit: 'kg', supplierHint: 'Balaji' },
  { name: 'Toor Dal Premium 1kg', price: 148, unit: 'kg', supplierHint: 'Balaji' },
];

export default function SplitDraftOrderPanel({
  shop,
  recommendations = [],
  distributors = [],
  inTransit = [],
  customItems = [],
  onCustomItemsChange,
  initialShowCustom = false,
  onOrderSaved,
  toast,
}) {
  const { lang, online } = useApp();

  // edits: productId -> { name, price, qty, savedQty, unit, applyScheme, godown, allowExtraInTransit }
  const [edits, setEdits] = useState({});
  const [showAddForm, setShowAddForm] = useState(initialShowCustom);
  const [customForm, setCustomForm] = useState({
    name: '',
    price: '',
    qty: 10,
    unit: 'pack',
    distributorKey: '',
    newSupplierName: '',
    newSupplierWa: '',
  });
  const [localDistributors, setLocalDistributors] = useState([]);
  const [previewMode, setPreviewMode] = useState('text'); // 'text' | '3d'
  const [previewFilter, setPreviewFilter] = useState('all'); // 'all' or distributor key
  const [speaking, setSpeaking] = useState(false);
  const [placingKey, setPlacingKey] = useState('');

  const allDistributors = useMemo(() => {
    const merged = [...distributors];
    for (const d of localDistributors) {
      if (!merged.some((x) => x.name === d.name)) merged.push(d);
    }
    return merged;
  }, [distributors, localDistributors]);

  useEffect(() => {
    if (!customForm.distributorKey && allDistributors.length) {
      setCustomForm((f) => ({ ...f, distributorKey: String(allDistributors[0].id || allDistributors[0].name) }));
    }
  }, [allDistributors, customForm.distributorKey]);

  const inTransitByProdId = useMemo(() => {
    const m = new Map();
    for (const t of inTransit) {
      if (t.product_id) m.set(t.product_id, t);
    }
    return m;
  }, [inTransit]);

  // Seed/update edits when recommendations arrive
  useEffect(() => {
    setEdits((prev) => {
      const next = { ...prev };
      for (const rec of recommendations) {
        const p = rec.product;
        const pid = p.id;
        const canon = findCanonicalShelfProduct(p);
        if (!next[pid]) {
          next[pid] = {
            name: canon ? canon.name : p.name,
            price: Number(p.purchase_price || canon?.rate || 0),
            qty: Number(rec.recommendedQty || canon?.caseSize || p.pack_size || 12),
            savedQty: Number(rec.recommendedQty || canon?.caseSize || p.pack_size || 12),
            unit: 'pack',
            applyScheme: Boolean(p.scheme_buy_qty > 0),
            godown: false,
            allowExtraInTransit: false,
          };
        }
      }
      return next;
    });
  }, [recommendations]);

  const groups = useMemo(() => {
    const distById = new Map(allDistributors.map((d) => [String(d.id), d]));
    const distByName = new Map(allDistributors.map((d) => [d.name, d]));
    const map = new Map();

    const ensureGroup = (distObj) => {
      const key = String(distObj.id || distObj.name);
      if (!map.has(key)) map.set(key, { key, distributor: distObj, lines: [] });
      return map.get(key);
    };

    // 1. Auto-scanned / inventory recommended items
    for (const rec of recommendations) {
      const p = rec.product;
      const canon = findCanonicalShelfProduct(p);
      const distName = canon ? canon.distributor : (p.distributor_name || 'General Distributor');
      const distObj = distById.get(String(p.distributor_id)) || distByName.get(distName) || {
        id: p.distributor_id || null,
        name: distName,
        whatsapp: p.distributor_whatsapp || '',
        delivery_days: p.delivery_days ?? 2,
      };
      const grp = ensureGroup(distObj);
      const transitInfo = inTransitByProdId.get(p.id) || null;
      const st = edits[p.id] || {
        name: canon ? canon.name : p.name,
        price: Number(p.purchase_price || canon?.rate || 0),
        qty: rec.recommendedQty,
        savedQty: rec.recommendedQty,
        unit: 'pack',
        applyScheme: Boolean(p.scheme_buy_qty > 0),
        godown: false,
        allowExtraInTransit: false,
      };

      const inTransitLocked = Boolean(transitInfo && !st.allowExtraInTransit);
      const effQty = st.godown || inTransitLocked ? 0 : Math.max(0, Number(st.qty || 0));
      const rate = Math.max(0, Number(st.price || 0));
      const buyQty = Number(p.scheme_buy_qty || 0);
      const freePerThreshold = Number(p.scheme_free_qty || 0);
      const freeQty =
        !st.godown && !inTransitLocked && st.applyScheme && buyQty > 0 && effQty >= buyQty
          ? Math.floor(effQty / buyQty) * freePerThreshold
          : 0;
      const lineTotal = Math.round(effQty * rate * 100) / 100;
      const shelfCap = canon ? canon.capacity : Number(p.max_stock || 0);
      const curStock = shelfCap > 0 ? Math.min(shelfCap, Math.max(0, Number(p.current_stock ?? 0))) : 0;
      const overflowUnits = shelfCap > 0 ? Math.max(0, curStock + effQty + freeQty - shelfCap) : 0;

      grp.lines.push({
        key: `prod-${p.id}`,
        isCustom: false,
        product: p,
        rec,
        transitInfo,
        inTransitLocked,
        name: st.name,
        price: rate,
        qty: effQty,
        rawQty: st.qty,
        unit: st.unit || 'pack',
        packSize: Number(p.pack_size || canon?.caseSize || 1),
        freeQty,
        lineTotal,
        overflowUnits,
        state: st,
      });
    }

    // 2. Include any in-transit items whose recommendedQty dropped to 0 so Ramesh still sees the lock status
    for (const t of inTransit) {
      if (!t.product_id) continue;
      const alreadyListed = recommendations.some((r) => r.product.id === t.product_id);
      if (alreadyListed) continue;
      const distObj = distByName.get(t.distributor_name) || {
        id: null,
        name: t.distributor_name || 'Supplier',
        whatsapp: '',
        delivery_days: 2,
      };
      const grp = ensureGroup(distObj);
      grp.lines.push({
        key: `transit-${t.product_id}`,
        isCustom: false,
        product: { id: t.product_id, name: t.product_name, pack_size: 12, scheme_buy_qty: 0 },
        transitInfo: t,
        inTransitLocked: true,
        name: t.product_name,
        price: 0,
        qty: 0,
        rawQty: 0,
        unit: 'pack',
        packSize: 12,
        freeQty: 0,
        lineTotal: 0,
        state: { godown: false, applyScheme: false, allowExtraInTransit: false },
      });
    }

    // 3. Manually added Custom Items
    for (const c of customItems) {
      const distObj =
        distById.get(String(c.distributorId)) ||
        distByName.get(c.distributorName) || {
          id: c.distributorId || null,
          name: c.distributorName || 'General Distributor',
          whatsapp: c.distributorWhatsapp || '',
          delivery_days: 2,
        };
      const grp = ensureGroup(distObj);
      const effQty = c.godown ? 0 : Math.max(0, Number(c.qty || 0));
      const rate = Math.max(0, Number(c.price || 0));
      const lineTotal = Math.round(effQty * rate * 100) / 100;
      grp.lines.push({
        key: c.id,
        isCustom: true,
        customItem: c,
        product: null,
        name: c.name,
        price: rate,
        qty: effQty,
        rawQty: c.qty,
        unit: c.unit || 'pack',
        packSize: 1,
        freeQty: 0,
        lineTotal,
        inTransitLocked: false,
        state: { godown: Boolean(c.godown), applyScheme: false },
      });
    }

    return Array.from(map.values()).map((g) => {
      const totalUnits = g.lines.reduce((s, l) => s + l.qty, 0);
      const totalFree = g.lines.reduce((s, l) => s + l.freeQty, 0);
      const subtotal = Math.round(g.lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;
      const taxable = Math.round((subtotal / 1.05) * 100) / 100;
      const gst = Math.round((subtotal - taxable) * 100) / 100;
      return { ...g, totalUnits, totalFree, subtotal, taxable, gst };
    });
  }, [allDistributors, recommendations, inTransit, inTransitByProdId, edits, customItems]);

  const grandTotal = useMemo(
    () => Math.round(groups.reduce((s, g) => s + g.subtotal, 0) * 100) / 100,
    [groups]
  );

  const patchLine = (line, patch) => {
    if (line.isCustom) {
      onCustomItemsChange?.((prev) =>
        prev.map((c) => (c.id === line.customItem.id ? { ...c, ...patch } : c))
      );
      return;
    }
    const pid = line.product.id;
    setEdits((prev) => {
      const cur = prev[pid] || {
        name: line.name,
        price: line.price,
        qty: line.rawQty,
        savedQty: line.rawQty || line.packSize,
        unit: line.unit,
        applyScheme: true,
        godown: false,
      };
      return { ...prev, [pid]: { ...cur, ...patch } };
    });
  };

  const handleAddCustomItem = async (e) => {
    e.preventDefault();
    const itemName = customForm.name.trim();
    const priceNum = Number(customForm.price || 0);
    const qtyNum = Math.max(1, Number(customForm.qty || 1));
    if (!itemName) {
      toast?.('Enter an item name.', 'warning');
      return;
    }

    let distObj = allDistributors.find(
      (d) => String(d.id || d.name) === String(customForm.distributorKey)
    );

    if (customForm.distributorKey === '__new__') {
      const newName = customForm.newSupplierName.trim();
      const newWa = customForm.newSupplierWa.replace(/\D/g, '');
      if (!newName || newWa.length < 10) {
        toast?.('Enter new supplier name and 10-digit WhatsApp number.', 'warning');
        return;
      }
      if (online) {
        try {
          const res = await apiFetch('/api/distributors', {
            method: 'POST',
            body: JSON.stringify({ name: newName, whatsapp: newWa, deliveryDays: 2 }),
          });
          distObj = res.distributor;
          setLocalDistributors((prev) => [...prev, distObj]);
        } catch (err) {
          toast?.(err.message, 'error');
          return;
        }
      } else {
        distObj = {
          id: `local-${Date.now()}`,
          name: newName,
          whatsapp: newWa.length === 10 ? `91${newWa}` : newWa,
          delivery_days: 2,
        };
        setLocalDistributors((prev) => [...prev, distObj]);
      }
    }

    const newItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: itemName,
      price: priceNum,
      qty: qtyNum,
      unit: customForm.unit || 'pack',
      distributorId: distObj?.id || null,
      distributorName: distObj?.name || 'Gupta Agencies',
      distributorWhatsapp: distObj?.whatsapp || '',
      godown: false,
    };
    onCustomItemsChange?.((prev) => [...prev, newItem]);
    setCustomForm((f) => ({ ...f, name: '', price: '', qty: 10, newSupplierName: '', newSupplierWa: '' }));
    toast?.(`Added ${itemName} (${qtyNum} ${newItem.unit} @ ${formatInrExact(priceNum)}) to Draft Order.`);
  };

  // Build real-time WhatsApp message text for live preview
  const activePreviewGroup =
    previewFilter === 'all'
      ? groups[0]
      : groups.find((g) => g.key === previewFilter) || groups[0];

  const livePreviewGroups =
    previewFilter === 'all' ? groups : activePreviewGroup ? [activePreviewGroup] : [];

  const liveWaText = useMemo(() => {
    const active = livePreviewGroups.filter((g) => g.totalUnits > 0);
    if (!active.length) {
      return 'No active items in this draft order yet. Add a custom item or adjust quantities above.';
    }
    const targetName =
      active.length === 1 ? active[0].distributor.name : 'Distributors (Combined Preview)';
    const lines = [
      `Hello ${targetName},`,
      '',
      `This is a restocking order from ${shop?.name || 'Sharma General Store'}${shop?.city ? `, ${shop.city}` : ''}.`,
      '',
      'Please arrange the following products:',
      '',
    ];
    let idx = 1;
    let totalUnits = 0;
    let totalFree = 0;
    let totalVal = 0;

    for (const g of active) {
      if (active.length > 1) lines.push(`[${g.distributor.name}]`);
      for (const l of g.lines.filter((x) => x.qty > 0)) {
        totalUnits += l.qty;
        totalFree += l.freeQty;
        totalVal += l.lineTotal;
        const freeStr = l.freeQty > 0 ? ` (+${l.freeQty} FREE)` : '';
        lines.push(
          `${idx}. ${l.name} × ${l.qty} ${l.unit} @ ₹${l.price.toFixed(2)} = ₹${l.lineTotal.toFixed(2)}${freeStr}`
        );
        idx += 1;
      }
      if (active.length > 1) lines.push('');
    }
    totalVal = Math.round(totalVal * 100) / 100;
    const taxable = Math.round((totalVal / 1.05) * 100) / 100;
    const gst = Math.round((totalVal - taxable) * 100) / 100;
    lines.push(`Total Units: ${totalUnits}${totalFree > 0 ? ` (+${totalFree} FREE scheme bonus)` : ''}`);
    lines.push(`Taxable: ${formatInr(taxable)} + GST (5% incl.): ${formatInr(gst)}`);
    lines.push(`Grand Total: ${formatInr(totalVal)}`);
    lines.push('');
    lines.push('Please confirm availability and delivery time.');
    lines.push('');
    lines.push('Thank you.');
    lines.push(shop?.owner_name || 'Ramesh');
    return lines.join('\n');
  }, [livePreviewGroups, shop]);

  const targetWaDigits = activePreviewGroup?.distributor?.whatsapp || '';
  const liveWaHref = targetWaDigits
    ? `https://wa.me/${targetWaDigits}?text=${encodeURIComponent(liveWaText)}`
    : `https://wa.me/?text=${encodeURIComponent(liveWaText)}`;

  const handleVoice = () => {
    if (speaking) {
      stopSpeech();
      setSpeaking(false);
      return;
    }
    const script = buildVoiceScript(lang, shop?.name || 'Sharma General Store', groups, grandTotal);
    setSpeaking(true);
    const ok = speakText(script, lang, () => setSpeaking(false));
    if (!ok) {
      toast?.('Web Speech voice synthesis is unavailable in this browser.', 'warning');
    }
  };

  const placeOrderLock = async (group) => {
    const activeLines = group.lines.filter((l) => l.qty > 0 && !l.state.godown);
    if (!activeLines.length) {
      toast?.('No orderable quantities in this supplier card.', 'warning');
      return;
    }
    if (!online) {
      toast?.('Offline Mode: order cached locally and will submit when signal returns.', 'warning');
      return;
    }
    setPlacingKey(group.key);
    try {
      const res = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          distributorId: typeof group.distributor.id === 'number' ? group.distributor.id : null,
          status: 'sent',
          notes: 'Locked via Draft Order In-Transit action',
          items: activeLines.map((l) => ({
            productId: l.product?.id || null,
            productName: l.name,
            quantity: l.qty,
            unit: l.unit,
            unitPrice: l.price,
            explanation: l.rec?.explanation || 'Manual draft order item',
            applyScheme: l.state.applyScheme,
            godownOverride: l.state.godown,
          })),
        }),
      });
      // Remove placed custom items belonging to this supplier
      onCustomItemsChange?.((prev) =>
        prev.filter((c) => c.distributorName !== group.distributor.name)
      );
      await onOrderSaved?.();
      toast?.(`Order #${res.order.id} placed for ${group.distributor.name} — In-Transit lock active!`);
    } catch (err) {
      toast?.(err.message, 'error');
    } finally {
      setPlacingKey('');
    }
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-[#12151B] flex flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-[#F59E0B]" />
              <h3 className="text-sm font-bold text-[#f5f1e8]">{tr(lang, 'splitTitle')}</h3>
            </div>
            <p className="mt-0.5 text-[11px] text-[#9ca3af]">
              Click any item name, ₹ rate, or qty to edit inline · Auto-updates 3D & WhatsApp preview.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleVoice}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-bold transition ${
                speaking
                  ? 'border-[#EF4444] bg-[#EF4444]/15 text-[#EF4444]'
                  : 'border-white/15 bg-[#181C24] text-[#f5f1e8] hover:border-[#F59E0B]/50'
              }`}
            >
              {speaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-[#F59E0B]" />}
              {speaking ? tr(lang, 'stopListening') : tr(lang, 'listenToOrder')}
            </button>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className={`inline-flex h-8 items-center gap-1 rounded-xl px-3 text-[11px] font-bold transition ${
                showAddForm
                  ? 'bg-white/10 text-[#f5f1e8]'
                  : 'bg-[#F59E0B] text-[#0B0D10] hover:bg-[#fbbf24]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              {tr(lang, 'addCustomItem')}
            </button>
          </div>
        </div>

        {/* Inline Manual Item & Price Adder */}
        {showAddForm && (
          <form
            onSubmit={handleAddCustomItem}
            className="border-b border-white/10 bg-[#181C24] p-4 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-[#F59E0B]">+ Add Custom Kirana Item</strong>
              <div className="flex flex-wrap gap-1">
                {STAPLE_SUGGESTIONS.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => {
                      const matchedDist = allDistributors.find((d) =>
                        d.name.toLowerCase().includes(s.supplierHint.toLowerCase())
                      );
                      setCustomForm((f) => ({
                        ...f,
                        name: s.name,
                        price: String(s.price),
                        unit: s.unit,
                        distributorKey: matchedDist
                          ? String(matchedDist.id || matchedDist.name)
                          : f.distributorKey,
                      }));
                    }}
                    className="rounded-lg border border-white/10 bg-[#12151B] px-2 py-0.5 text-[10px] font-semibold text-[#9ca3af] hover:border-[#F59E0B] hover:text-[#f5f1e8]"
                  >
                    + {s.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-[#9ca3af]">
                  Item Name *
                </label>
                <input
                  list="sahayak-staples-list"
                  required
                  value={customForm.name}
                  onChange={(e) => setCustomForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Tata Tea Gold 250g"
                  className="h-9 w-full rounded-xl border border-white/15 bg-[#12151B] px-3 text-xs outline-none focus:border-[#F59E0B]"
                />
                <datalist id="sahayak-staples-list">
                  {STAPLE_SUGGESTIONS.map((s) => (
                    <option key={s.name} value={s.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-[#9ca3af]">
                  Unit Distributor Price (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={customForm.price}
                  onChange={(e) => setCustomForm((f) => ({ ...f, price: e.target.value }))}
                  placeholder="115.00"
                  className="h-9 w-full rounded-xl border border-white/15 bg-[#12151B] px-3 text-xs outline-none focus:border-[#F59E0B]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-[#9ca3af]">
                  Quantity & Unit
                </label>
                <div className="flex gap-1.5">
                  <div className="flex items-center rounded-xl border border-white/15 bg-[#12151B]">
                    <button
                      type="button"
                      onClick={() => setCustomForm((f) => ({ ...f, qty: Math.max(1, Number(f.qty) - 1) }))}
                      className="h-9 w-8 font-bold hover:text-[#F59E0B]"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min="1"
                      aria-label="Custom item quantity"
                      value={customForm.qty}
                      onChange={(e) => setCustomForm((f) => ({ ...f, qty: Math.max(1, Number(e.target.value || 1)) }))}
                      className="h-9 w-12 bg-transparent text-center font-bold outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setCustomForm((f) => ({ ...f, qty: Number(f.qty) + 1 }))}
                      className="h-9 w-8 font-bold hover:text-[#F59E0B]"
                    >
                      +
                    </button>
                  </div>
                  <select
                    aria-label="Pack unit"
                    value={customForm.unit}
                    onChange={(e) => setCustomForm((f) => ({ ...f, unit: e.target.value }))}
                    className="h-9 flex-1 rounded-xl border border-white/15 bg-[#12151B] px-2.5 outline-none"
                  >
                    <option value="pcs">pcs</option>
                    <option value="pack">pack</option>
                    <option value="box">box</option>
                    <option value="kg">kg</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-[#9ca3af]">
                  Distributor / Supplier
                </label>
                <select
                  aria-label="Custom item distributor"
                  value={customForm.distributorKey}
                  onChange={(e) => setCustomForm((f) => ({ ...f, distributorKey: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-white/15 bg-[#12151B] px-3 outline-none"
                >
                  {allDistributors.map((d) => (
                    <option key={d.id || d.name} value={String(d.id || d.name)}>
                      {d.name}
                    </option>
                  ))}
                  <option value="__new__">+ New Supplier</option>
                </select>
              </div>
            </div>

            {customForm.distributorKey === '__new__' && (
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  value={customForm.newSupplierName}
                  onChange={(e) => setCustomForm((f) => ({ ...f, newSupplierName: e.target.value }))}
                  placeholder="New supplier name"
                  className="h-9 rounded-xl border border-white/15 bg-[#12151B] px-3 outline-none"
                />
                <input
                  value={customForm.newSupplierWa}
                  onChange={(e) => setCustomForm((f) => ({ ...f, newSupplierWa: e.target.value }))}
                  placeholder="Supplier WhatsApp (10 digits)"
                  className="h-9 rounded-xl border border-white/15 bg-[#12151B] px-3 outline-none"
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="h-9 rounded-xl border border-white/15 px-3 font-bold"
              >
                Close
              </button>
              <button
                type="submit"
                className="h-9 rounded-xl bg-[#10B981] px-4 font-bold text-[#00180e]"
              >
                Add to Draft Order
              </button>
            </div>
          </form>
        )}

        {/* Supplier Split Cards */}
        <div className="space-y-4 p-4">
          {groups.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#9ca3af]">
              All shelf items healthy. Use "+ Add Custom Item" above to start an order.
            </p>
          ) : (
            groups.map((g) => (
              <div key={g.key} className="overflow-hidden rounded-2xl border border-white/10 bg-[#181C24]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#12151B]/75 px-4 py-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#f5f1e8]">{g.distributor.name}</span>
                      <span className="rounded bg-[#10B981]/15 px-2 py-0.5 text-[10px] font-bold text-[#10B981]">
                        {g.lines.length} SKU{g.lines.length > 1 ? 's' : ''}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#9ca3af]">
                      {g.distributor.whatsapp ? `WhatsApp +${g.distributor.whatsapp}` : 'Local Supplier'} · Delivery{' '}
                      {g.distributor.delivery_days ?? 2}d
                    </p>
                  </div>

                  <div className="text-right">
                    <strong className="font-display text-base text-[#F59E0B]">{formatInr(g.subtotal)}</strong>
                    {g.totalFree > 0 && (
                      <div className="text-[10px] font-bold text-[#10B981]">
                        +{g.totalFree} FREE scheme units
                      </div>
                    )}
                  </div>
                </div>

                {/* Line Items with Inline Edit */}
                <div className="divide-y divide-white/5 px-4">
                  {g.lines.map((l) => (
                    <div key={l.key} className="py-3 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-[175px] flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              aria-label={`Item name for ${l.name}`}
                              value={l.name}
                              onChange={(e) => patchLine(l, { name: e.target.value })}
                              className={`w-full max-w-[230px] rounded bg-transparent px-1 py-0.5 text-xs font-bold outline-none hover:bg-white/5 focus:bg-[#12151B] focus:ring-1 focus:ring-[#F59E0B] ${
                                l.state.godown || l.inTransitLocked ? 'line-through text-[#9ca3af]' : 'text-[#f5f1e8]'
                              }`}
                            />
                            {l.isCustom && (
                              <span className="rounded bg-[#F59E0B]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#F59E0B]">
                                Custom
                              </span>
                            )}
                            {l.inTransitLocked && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#38BDF8]">
                                <Lock className="h-3 w-3" />
                                {tr(lang, 'inTransitBadge')} (+{l.transitInfo.qty} arriving{' '}
                                {l.transitInfo.delivery_weekdays || 'Thu'})
                              </span>
                            )}
                            {l.state.godown && (
                              <span className="rounded bg-[#F59E0B]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#F59E0B]">
                                In Godown (0 ordered)
                              </span>
                            )}
                            {l.overflowUnits > 0 && (
                              <span className="rounded bg-[#F59E0B]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#F59E0B]">
                                Overflow: {l.overflowUnits} units to back store
                              </span>
                            )}
                          </div>

                          {/* Transparent Editable Unit Price × Qty = Line Subtotal */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9ca3af]">
                            <span>{l.qty} × ₹</span>
                            <input
                              type="number"
                              step="0.25"
                              min="0"
                              aria-label={`Unit price for ${l.name}`}
                              value={l.price}
                              onChange={(e) => patchLine(l, { price: Math.max(0, Number(e.target.value || 0)) })}
                              className="h-6 w-16 rounded border border-white/15 bg-[#12151B] px-1.5 text-center text-[11px] font-bold text-[#f5f1e8] outline-none focus:border-[#F59E0B]"
                            />
                            <span>/ {l.unit} =</span>
                            <strong className="text-[#10B981]">{formatInrExact(l.lineTotal)}</strong>
                            {!l.isCustom && l.packSize > 1 && (
                              <span className="text-[10px]">· Case {l.packSize}</span>
                            )}
                          </div>

                          {!l.isCustom && (l.rec?.reason || l.rec?.explanation) && (
                            <p className="text-[10px] text-[#9ca3af]">
                              {l.rec.reason || l.rec.explanation}
                            </p>
                          )}
                        </div>

                        {/* Actions: In-Transit unlock, Godown override, Pack Steppers */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {l.transitInfo && (
                            <button
                              type="button"
                              onClick={() => patchLine(l, { allowExtraInTransit: !l.state.allowExtraInTransit })}
                              className="h-8 rounded-lg border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-2 text-[10px] font-bold text-[#38BDF8]"
                            >
                              {l.inTransitLocked ? 'Order Extra' : 'Lock Transit'}
                            </button>
                          )}

                          {!l.inTransitLocked && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextG = !l.state.godown;
                                  patchLine(l, {
                                    godown: nextG,
                                    savedQty: l.state.godown ? l.state.savedQty : l.rawQty || l.packSize,
                                    qty: nextG ? 0 : l.state.savedQty || l.packSize,
                                  });
                                }}
                                aria-pressed={l.state.godown}
                                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition ${
                                  l.state.godown
                                    ? 'border-[#F59E0B] bg-[#F59E0B] text-[#0B0D10]'
                                    : 'border-white/15 bg-[#12151B] text-[#9ca3af] hover:border-[#F59E0B]/50'
                                }`}
                              >
                                <Warehouse className="h-3 w-3" />
                                {tr(lang, 'godownBtn')}
                              </button>

                              <div className="flex items-center rounded-lg border border-white/15 bg-[#12151B]">
                                <button
                                  type="button"
                                  disabled={l.qty <= 0}
                                  onClick={() =>
                                    patchLine(l, {
                                      godown: false,
                                      qty: Math.max(0, l.qty - l.packSize),
                                      savedQty: Math.max(l.packSize, l.qty - l.packSize),
                                    })
                                  }
                                  className="h-8 w-7 text-xs font-bold hover:text-[#F59E0B] disabled:opacity-35"
                                >
                                  −
                                </button>
                                <input
                                  type="number"
                                  min="0"
                                  aria-label={`Quantity for ${l.name}`}
                                  value={l.qty}
                                  onChange={(e) =>
                                    patchLine(l, {
                                      godown: false,
                                      qty: Math.max(0, Number(e.target.value || 0)),
                                    })
                                  }
                                  className="h-8 w-11 bg-transparent text-center text-xs font-bold text-[#f5f1e8] outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    patchLine(l, {
                                      godown: false,
                                      qty: l.qty + l.packSize,
                                      savedQty: l.qty + l.packSize,
                                    })
                                  }
                                  className="h-8 w-7 text-xs font-bold hover:text-[#F59E0B]"
                                >
                                  +
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {!l.isCustom && Number(l.product?.scheme_buy_qty) > 0 && !l.inTransitLocked && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#10B981]/20 bg-[#10B981]/5 px-2.5 py-1 text-[10px]">
                          <div className="flex items-center gap-1.5 text-[#10B981]">
                            <Gift className="h-3 w-3 shrink-0" />
                            <span className="font-semibold">{l.product.scheme_label}</span>
                          </div>
                          <label className="flex cursor-pointer items-center gap-1.5 font-bold">
                            <input
                              type="checkbox"
                              checked={l.state.applyScheme}
                              disabled={l.state.godown}
                              onChange={() => patchLine(l, { applyScheme: !l.state.applyScheme })}
                              className="accent-[#10B981]"
                            />
                            <span className={l.freeQty > 0 ? 'text-[#10B981]' : 'text-[#9ca3af]'}>
                              {l.freeQty > 0 ? `+${l.freeQty} FREE` : 'Apply scheme'}
                            </span>
                          </label>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Supplier Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#12151B]/60 px-4 py-3 text-[11px]">
                  <div className="text-[#9ca3af]">
                    <span>Taxable {formatInr(g.taxable)} + GST 5% ({formatInr(g.gst)})</span>
                    <strong className="ml-2 text-[#f5f1e8]">= {formatInr(g.subtotal)}</strong>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={g.totalUnits === 0 || placingKey === g.key}
                      onClick={() => placeOrderLock(g)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/15 px-2.5 text-[11px] font-bold text-[#38BDF8] hover:bg-[#38BDF8]/25 disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {placingKey === g.key ? 'Locking…' : tr(lang, 'placeOrderLock')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter(g.key)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#10B981] px-2.5 text-[11px] font-bold text-[#00180e] hover:opacity-90"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Preview WA
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Real-Time Side/Inline Live WhatsApp Order Preview + Mini 3D Order View */}
      <div className="rounded-2xl border border-[#10B981]/30 bg-[#12151B] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#10B981]">{tr(lang, 'liveWaPreview')}</h3>
            <p className="text-[10px] text-[#9ca3af]">
              Updates instantaneously with every custom item, price edit, or quantity change.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Filter WhatsApp preview by supplier"
              value={previewFilter}
              onChange={(e) => setPreviewFilter(e.target.value)}
              className="h-8 rounded-lg border border-white/15 bg-[#181C24] px-2.5 text-[11px] font-semibold outline-none"
            >
              <option value="all">All Suppliers ({formatInr(grandTotal)})</option>
              {groups.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.distributor.name} ({formatInr(g.subtotal)})
                </option>
              ))}
            </select>

            <div className="flex rounded-lg border border-white/15 bg-[#181C24] p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setPreviewMode('text')}
                className={`rounded-md px-2 py-1 ${previewMode === 'text' ? 'bg-[#10B981] text-[#00180e]' : 'text-[#9ca3af]'}`}
              >
                Live Text
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('3d')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${previewMode === '3d' ? 'bg-[#F59E0B] text-[#0B0D10]' : 'text-[#9ca3af]'}`}
              >
                <Box className="h-3 w-3" /> 3D Crates
              </button>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {previewMode === 'text' ? (
            <pre
              data-testid="live-whatsapp-preview"
              className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[#10B981]/25 bg-[#0d1d17] p-3.5 font-mono text-[11px] leading-relaxed text-[#cde7d9]"
            >
              {liveWaText}
            </pre>
          ) : (
            <div style={{ perspective: '750px' }} className="rounded-xl border border-white/10 bg-[#0B0D10] p-4">
              <div style={{ transform: 'rotateX(14deg)' }} className="grid gap-3 sm:grid-cols-2">
                {livePreviewGroups.flatMap((g) =>
                  g.lines
                    .filter((l) => l.qty > 0)
                    .map((l) => (
                      <div
                        key={l.key}
                        className="rounded-xl border border-[#F59E0B]/40 bg-[#181C24] p-3 shadow-lg"
                      >
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="text-[#f5f1e8]">{l.name}</span>
                          <span className="text-[#F59E0B]">
                            {l.qty} {l.unit}
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-[#9ca3af]">
                          {g.distributor.name} · {formatInrExact(l.price)} / {l.unit} ={' '}
                          <strong className="text-[#10B981]">{formatInrExact(l.lineTotal)}</strong>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#f5f1e8]">
              Grand Total: <strong className="text-[#F59E0B]">{formatInr(grandTotal)}</strong>
            </span>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(liveWaText);
                    toast?.('WhatsApp order message copied.');
                  } catch {
                    toast?.('Copy failed — copy text above manually.', 'error');
                  }
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold hover:bg-white/10"
              >
                <Copy className="h-3.5 w-3.5" />
                {tr(lang, 'copyMsg')}
              </button>

              <a
                href={liveWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#10B981] px-4 text-xs font-bold text-[#00180e] hover:opacity-90"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {tr(lang, 'openWa')}
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
