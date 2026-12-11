import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Barcode,
  Box,
  Download,
  Edit3,
  History,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import BarcodeModal from '../components/BarcodeModal.jsx';
import Modal from '../components/Modal.jsx';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch, downloadCsv, resolveApiUrl } from '../lib/api.js';
import { formatDayOnly, formatInrExact, formatShortDate } from '../lib/format.js';

const EMPTY_FORM = {
  name: '',
  brand: '',
  category: 'Biscuits & Snacks',
  sku: '',
  currentStock: 0,
  minStock: 5,
  maxStock: 30,
  purchasePrice: 0,
  sellingPrice: 0,
  distributorId: '',
  packSize: 1,
};

export default function ProductsPage() {
  const { activeShopId, refreshShopData, toast } = useApp();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [distributors, setDistributors] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);

  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [photoFile, setPhotoFile] = useState(null);
  const [saving, setSaving] = useState(false);

  const [stockTarget, setStockTarget] = useState(null);
  const [stockForm, setStockForm] = useState({ stock: 0, type: 'manual', note: '' });

  const [historyData, setHistoryData] = useState(null);
  const [barcodeOpen, setBarcodeOpen] = useState(false);

  const load = useCallback(async () => {
    if (!activeShopId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (category) qs.set('category', category);
      if (status) qs.set('status', status);
      const [prodRes, distRes] = await Promise.all([
        apiFetch(`/api/products?${qs.toString()}`),
        apiFetch('/api/distributors-lite'),
      ]);
      setProducts(prodRes.products || []);
      setCategories(prodRes.categories || []);
      setDistributors(distRes.distributors || []);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [activeShopId, search, category, status, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, distributorId: distributors[0]?.id || '' });
    setPhotoFile(null);
    setEditOpen(true);
  };

  const openEdit = (p) => {
    setEditingId(p.id);
    setForm({
      name: p.name,
      brand: p.brand || '',
      category: p.category || 'General',
      sku: p.sku || '',
      currentStock: p.current_stock,
      minStock: p.min_stock,
      maxStock: p.max_stock,
      purchasePrice: p.purchase_price,
      sellingPrice: p.selling_price,
      distributorId: p.distributor_id || '',
      packSize: p.pack_size || 1,
    });
    setPhotoFile(null);
    setEditOpen(true);
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        distributorId: form.distributorId ? Number(form.distributorId) : null,
      };
      const res = editingId
        ? await apiFetch(`/api/products/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiFetch('/api/products', { method: 'POST', body: JSON.stringify(payload) });

      if (photoFile) {
        const fd = new FormData();
        fd.append('image', photoFile);
        await apiFetch(`/api/products/${res.product.id}/image`, { method: 'POST', body: fd });
      }
      toast(editingId ? 'Product updated.' : 'Product added.');
      setEditOpen(false);
      await load();
      await refreshShopData();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p) => {
    if (!window.confirm(`Delete "${p.name}" from catalogue?`)) return;
    try {
      await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
      toast('Product deleted.');
      await load();
      await refreshShopData();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleStockSave = async (e) => {
    e.preventDefault();
    if (!stockTarget) return;
    try {
      await apiFetch(`/api/products/${stockTarget.id}/stock`, {
        method: 'POST',
        body: JSON.stringify(stockForm),
      });
      toast('Stock level updated.');
      setStockTarget(null);
      await load();
      await refreshShopData();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const openHistory = async (p) => {
    try {
      const data = await apiFetch(`/api/products/${p.id}`);
      setHistoryData(data);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleBarcodeMatch = async (code) => {
    setSearch(code);
    const res = await apiFetch(`/api/products?sku=${encodeURIComponent(code)}`).catch(() => ({ products: [] }));
    if (res.products?.length) {
      toast(`Matched "${res.products[0].name}" (${code}).`);
    } else {
      toast(`No product with barcode ${code}. Click "+ Add Product" to add it.`, 'warning');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Product Catalogue</h1>
          <p className="text-xs text-[#99959f]">
            Manage SKUs, barcodes, stock thresholds, distributor mapping, and stock history.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/app?addCustom=1"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 px-3.5 text-xs font-bold text-[#10B981] hover:bg-[#10B981]/20"
          >
            <Box className="h-4 w-4" />
            Custom Draft Item + 3D View
          </Link>
          <button
            type="button"
            onClick={() => setBarcodeOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
          >
            <Barcode className="h-4 w-4 text-[#ff8a1e]" />
            Scan Barcode
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('/api/products/export.csv', 'sahayak-products.csv')}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02] hover:bg-[#ff9c3c]"
          >
            <Plus className="h-4 w-4" />
            Add Product
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#111115] p-3.5">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#99959f]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, brand, or barcode…"
            className="h-10 w-full rounded-xl border border-white/10 bg-[#18181e] pl-9 pr-3 text-xs outline-none focus:border-[#ff8a1e]"
          />
        </div>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
          className="h-10 rounded-xl border border-white/10 bg-[#18181e] px-3 text-xs outline-none"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <div className="flex gap-1">
          {[
            ['', 'All'],
            ['low', 'Low Stock'],
            ['out', 'Out of Stock'],
            ['ok', 'Healthy'],
          ].map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatus(val)}
              className={`h-9 rounded-xl px-3 text-xs font-bold transition ${
                status === val ? 'bg-[#ff8a1e] text-[#1b0e02]' : 'bg-[#18181e] text-[#99959f] hover:text-[#f5f1e8]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Products Grid */}
      {loading && products.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-52 animate-pulse rounded-2xl border border-white/10 bg-[#111115]" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#111115] p-12 text-center">
          <Package className="mx-auto mb-3 h-8 w-8 text-[#99959f]" />
          <h3 className="text-base font-bold">No products match your filter</h3>
          <p className="mt-1 text-xs text-[#99959f]">Clear your search or add a new SKU to the shop catalogue.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => {
            const stateBadge =
              p.current_stock === 0
                ? { label: 'Out of Stock', cls: 'bg-[#ff5f57]/15 text-[#ff5f57]' }
                : p.current_stock <= p.min_stock
                  ? { label: 'Low Stock', cls: 'bg-[#ffc044]/15 text-[#ffc044]' }
                  : { label: 'In Stock', cls: 'bg-[#00d47e]/15 text-[#00d47e]' };

            return (
              <article
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#111115] p-4 transition hover:border-[#ff8a1e]/35"
              >
                <div>
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {p.image_url ? (
                        <img
                          src={resolveApiUrl(p.image_url)}
                          alt={p.name}
                          className="h-12 w-12 rounded-xl border border-white/10 object-cover"
                        />
                      ) : (
                        <div className="grid h-12 w-12 place-items-center rounded-xl border border-white/10 bg-[#18181e] text-[#ff8a1e]">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                      <div>
                        <h3 className="text-sm font-bold leading-snug text-[#f5f1e8]">{p.name}</h3>
                        <p className="text-[11px] text-[#99959f]">
                          {p.brand || 'Unbranded'} · {p.category}
                        </p>
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${stateBadge.cls}`}>
                      {stateBadge.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-xl border border-white/5 bg-[#18181e] p-2.5">
                      <span className="block text-[9px] font-bold uppercase text-[#99959f]">Stock</span>
                      <strong className="font-display text-base">{p.current_stock}</strong>
                      <span className="ml-1 text-[10px] text-[#99959f]">/{p.min_stock} min</span>
                    </div>
                    <div className="rounded-xl border border-white/5 bg-[#18181e] p-2.5">
                      <span className="block text-[9px] font-bold uppercase text-[#99959f]">Buy / MRP</span>
                      <strong className="font-display text-xs">
                        {formatInrExact(p.purchase_price)} / {formatInrExact(p.selling_price)}
                      </strong>
                    </div>
                    <div className="rounded-xl border border-white/5 bg-[#18181e] p-2.5">
                      <span className="block text-[9px] font-bold uppercase text-[#99959f]">Pack</span>
                      <strong className="font-display text-base">{p.pack_size}</strong>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#99959f]">
                    <span>{p.distributor_name || 'No distributor'}</span>
                    <span>{p.sku ? `SKU: ${p.sku}` : ''} · {formatDayOnly(p.updated_at)}</span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setStockTarget(p);
                      setStockForm({ stock: p.current_stock, type: 'manual', note: '' });
                    }}
                    className="rounded-xl bg-[#ff8a1e]/15 px-3 py-1.5 text-xs font-bold text-[#ff8a1e] hover:bg-[#ff8a1e]/25"
                  >
                    Update Stock
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openHistory(p)}
                      title="View stock history"
                      className="rounded-lg border border-white/10 p-2 text-[#99959f] hover:text-[#f5f1e8]"
                    >
                      <History className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      title="Edit product"
                      className="rounded-lg border border-white/10 p-2 text-[#99959f] hover:text-[#f5f1e8]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p)}
                      title="Delete product"
                      className="rounded-lg border border-white/10 p-2 text-[#ff5f57] hover:bg-[#ff5f57]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={editingId ? 'Edit Product' : 'Add Product'}
        subtitle="Configure catalogue details, thresholds, pricing, and distributor."
      >
        <form onSubmit={handleSaveProduct} className="space-y-3.5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Product Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Brand</label>
              <input
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Category</label>
              <input
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">SKU / Barcode</label>
              <input
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Current Stock</label>
              <input
                type="number"
                min={0}
                value={form.currentStock}
                onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Min Stock / Max Stock</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={form.minStock}
                  onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                  className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
                />
                <input
                  type="number"
                  min={0}
                  value={form.maxStock}
                  onChange={(e) => setForm({ ...form, maxStock: e.target.value })}
                  className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Purchase Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.purchasePrice}
                onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Selling Price / MRP (₹)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.sellingPrice}
                onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Distributor</label>
              <select
                value={form.distributorId}
                onChange={(e) => setForm({ ...form, distributorId: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
              >
                <option value="">None</option>
                {distributors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Pack Size (units/case)</label>
              <input
                type="number"
                min={1}
                value={form.packSize}
                onChange={(e) => setForm({ ...form, packSize: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none focus:border-[#ff8a1e]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Product Photo (optional)</label>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-white/20 bg-[#18181e] px-3.5 py-2.5 text-[#99959f] hover:border-[#ff8a1e]">
              <Upload className="h-4 w-4 text-[#ff8a1e]" />
              <span>{photoFile ? photoFile.name : 'Choose JPEG, PNG or WebP image'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="h-10 rounded-xl border border-white/15 px-4 font-bold hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 rounded-xl bg-[#ff8a1e] px-5 font-bold text-[#1b0e02] hover:bg-[#ff9c3c] disabled:opacity-50"
            >
              {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Stock Update Modal */}
      <Modal
        open={Boolean(stockTarget)}
        onClose={() => setStockTarget(null)}
        title={`Update Stock: ${stockTarget?.name || ''}`}
        subtitle={`Current stock: ${stockTarget?.current_stock ?? 0}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleStockSave} className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">New Stock Count</label>
            <input
              type="number"
              min={0}
              required
              value={stockForm.stock}
              onChange={(e) => setStockForm({ ...stockForm, stock: e.target.value })}
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3.5 text-sm font-bold outline-none focus:border-[#ff8a1e]"
            />
          </div>
          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Movement Type</label>
            <select
              value={stockForm.type}
              onChange={(e) => setStockForm({ ...stockForm, type: e.target.value })}
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
            >
              <option value="manual">Manual count / sale</option>
              <option value="delivery">Supplier delivery received</option>
              <option value="correction">Inventory audit correction</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Note (optional)</label>
            <input
              value={stockForm.note}
              onChange={(e) => setStockForm({ ...stockForm, note: e.target.value })}
              placeholder="e.g. Morning counter check"
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3.5 outline-none focus:border-[#ff8a1e]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStockTarget(null)} className="h-10 rounded-xl border border-white/15 px-4 font-bold">
              Cancel
            </button>
            <button type="submit" className="h-10 rounded-xl bg-[#ff8a1e] px-5 font-bold text-[#1b0e02]">
              Save Stock
            </button>
          </div>
        </form>
      </Modal>

      {/* Product History & Forecast Modal */}
      <Modal
        open={Boolean(historyData)}
        onClose={() => setHistoryData(null)}
        title={historyData?.product?.name || 'Stock History'}
        subtitle="30-day velocity forecast & audited stock movements"
      >
        {historyData && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#ff8a1e]/25 bg-[#ff8a1e]/10 p-4 text-xs">
              <strong className="block text-sm text-[#ff8a1e]">
                Reorder Recommendation: {historyData.insight.recommendedQty} units
              </strong>
              <p className="mt-1 leading-relaxed text-[#f5f1e8]">{historyData.insight.explanation}</p>
            </div>

            <div className="max-h-72 divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10 bg-[#18181e] px-4">
              {historyData.history.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-3 text-xs">
                  <div>
                    <div className="font-bold capitalize">{m.type}</div>
                    <div className="text-[11px] text-[#99959f]">
                      {m.previous_stock} → {m.new_stock} {m.note ? `· ${m.note}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className={`font-display text-sm font-bold ${m.delta >= 0 ? 'text-[#00d47e]' : 'text-[#ff5f57]'}`}>
                      {m.delta >= 0 ? `+${m.delta}` : m.delta}
                    </span>
                    <div className="text-[10px] text-[#99959f]">{formatShortDate(m.created_at)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <BarcodeModal
        open={barcodeOpen}
        onClose={() => setBarcodeOpen(false)}
        onDetected={handleBarcodeMatch}
      />
    </div>
  );
}
