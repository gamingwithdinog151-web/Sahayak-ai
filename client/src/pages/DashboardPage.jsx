import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  ClipboardList,
  IndianRupee,
  Package,
  PackageX,
  PlayCircle,
  RotateCcw,
  ShoppingCart,
} from 'lucide-react';
import Modal from '../components/Modal.jsx';
import ShelfTwin3D from '../components/ShelfTwin3D.jsx';
import SplitDraftOrderPanel from '../components/SplitDraftOrderPanel.jsx';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch } from '../lib/api.js';
import { formatInr, formatShortDate } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { mergeShelfProducts } from '../lib/shelfCatalog.js';

export default function DashboardPage() {
  const { activeShop, aiStatus, lang, restockSettings, toast } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [hoverDay, setHoverDay] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [customItems, setCustomItems] = useState([]);

  const [scanCompleteOpen, setScanCompleteOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [demoProgress, setDemoProgress] = useState(0);
  const [demoStatus, setDemoStatus] = useState('Starting shelf capture…');

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch('/api/dashboard');
      setData(res);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  const handleQuickStockAdjust = useCallback(async (lane, delta) => {
    const capacity = Math.max(1, Number(lane.capacity || 12));
    const prevStock = Math.min(capacity, Math.max(0, Number(lane.stock ?? 0)));
    const nextStock = Math.min(capacity, Math.max(0, prevStock + delta));
    const actualDelta = nextStock - prevStock;
    if (actualDelta === 0) {
      if (delta > 0 && prevStock >= capacity) {
        toast(`${lane.name} shelf full (${capacity}/${capacity}) — overflow goes to back store.`, 'warning');
      }
      return;
    }

    const prevSnapshot = data;
    setData((cur) => {
      if (!cur) return cur;
      const updatedProducts = (cur.allProducts || []).map((p) =>
        (lane.productId && p.id === lane.productId) ||
        (!lane.productId && lane.matchers?.some((m) => (p.name || '').toLowerCase().includes(m)))
          ? { ...p, current_stock: nextStock }
          : p
      );
      return {
        ...cur,
        allProducts: updatedProducts,
        stats: {
          ...cur.stats,
          totalUnits: Math.max(0, Number(cur.stats?.totalUnits ?? 0) + actualDelta),
        },
      };
    });

    if (lane.productId) {
      try {
        await apiFetch(`/api/products/${lane.productId}/stock`, {
          method: 'POST',
          body: JSON.stringify({
            stock: nextStock,
            type: 'manual',
            note: '3D Shelf quick adjust',
          }),
        });
        toast(
          actualDelta > 0
            ? `+${actualDelta} ${lane.name} added to shelf`
            : `${actualDelta} ${lane.name} updated on shelf`
        );
        load({ silent: true });
      } catch (err) {
        setData(prevSnapshot);
        toast(err.message, 'error');
      }
    } else {
      toast(
        actualDelta > 0
          ? `+${actualDelta} ${lane.name} added to shelf`
          : `${actualDelta} ${lane.name} updated on shelf`
      );
    }
  }, [data, load, toast]);

  const handleAddShelfItem = useCallback((item) => {
    const dist = data?.distributors?.[0];
    const created = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: item.name,
      price: Number(item.price || 0),
      qty: Math.max(1, Number(item.qty || 1)),
      unit: item.unit || 'pack',
      color: item.color,
      brand: item.brand,
      category: item.category,
      distributorId: dist?.id || null,
      distributorName: dist?.name || 'Gupta Agencies',
      distributorWhatsapp: dist?.whatsapp || '',
      godown: false,
    };
    setCustomItems((prev) => [...prev, created]);
    toast(`Added ${created.name} ×${created.qty} to 3D shelf & draft order`);
  }, [data?.distributors, toast]);

  useEffect(() => {
    if (activeShop?.id) load();
  }, [activeShop?.id, load]);

  const handleGenerateOrder = async () => {
    setGenerating(true);
    try {
      const res = await apiFetch('/api/orders/generate', { method: 'POST', body: JSON.stringify({}) });
      toast(`Generated ${res.orders.length} split draft order(s) by distributor.`);
      navigate('/app/orders');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const runQuickDemo = () => {
    setDemoOpen(true);
    setDemoProgress(15);
    setDemoStatus('Capturing multi-angle depth frames…');
    window.setTimeout(() => {
      setDemoProgress(55);
      setDemoStatus('Running CLAHE contrast fix & X-Ray depth reconstruction…');
    }, 550);
    window.setTimeout(() => {
      setDemoProgress(100);
      setDemoStatus('Split draft orders ready for Gupta Agencies & Balaji Traders.');
    }, 1250);
  };

  const shelfProducts = useMemo(
    () => mergeShelfProducts(data?.allProducts || [], data?.inTransit || [], restockSettings),
    [data?.allProducts, data?.inTransit, restockSettings]
  );

  if (loading && !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl border border-white/10 bg-[#12151B]" />
        ))}
      </div>
    );
  }

  const stats = data?.stats || {};
  const trend = data?.trend || [];
  const maxTrend = Math.max(1, ...trend.map((d) => Math.max(d.consumed, d.received)));
  const summary = data?.stockSummary || { ok: 0, low: 0, out: 0 };
  const totalSummary = Math.max(1, summary.ok + summary.low + summary.out);
  const firstName = activeShop?.owner_name ? activeShop.owner_name.split(' ')[0] : 'Ramesh';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#F59E0B]">
            <span>{activeShop?.name || 'Sharma General Store'}</span>
            <span>·</span>
            <span>{activeShop?.city || 'New Delhi'}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {tr(lang, 'greeting')}, {firstName}
          </h1>
          <p className="text-xs text-[#9ca3af]">{tr(lang, 'dashSubtitle')}</p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={runQuickDemo}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-[#12151B] px-3.5 text-xs font-bold text-[#f5f1e8] hover:border-[#F59E0B]/40"
          >
            <PlayCircle className="h-4 w-4 text-[#F59E0B]" />
            Live shelf-to-order demo
          </button>
          <Link
            to="/app/scan"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#0B0D10] hover:bg-[#fbbf24]"
          >
            <Camera className="h-4 w-4" />
            New Camera Scan
          </Link>
          <button
            type="button"
            onClick={handleGenerateOrder}
            disabled={generating || !(data?.recommendations?.length)}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#10B981] px-4 text-xs font-bold text-[#00180e] hover:opacity-90 disabled:opacity-45"
          >
            <ShoppingCart className="h-4 w-4" />
            {generating ? 'Splitting Orders…' : 'Sync Split Orders'}
          </button>
        </div>
      </div>

      {/* Top KPI Bar */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-2xl border border-white/10 bg-[#12151B] p-5">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">
            <span>{tr(lang, 'totalProducts')}</span>
            <Package className="h-4 w-4 text-[#F59E0B]" />
          </div>
          <div className="font-display text-3xl font-bold">{stats.totalProducts ?? 0}</div>
          <div className="mt-1 text-[11px] text-[#9ca3af]">{stats.totalUnits ?? 0} total units tracked</div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#12151B] p-5">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">
            <span>{tr(lang, 'runningLow')}</span>
            <AlertTriangle className="h-4 w-4 text-[#F59E0B]" />
          </div>
          <div className="font-display text-3xl font-bold text-[#F59E0B]">{stats.lowStock ?? 0}</div>
          <div className="mt-1 text-[11px] text-[#9ca3af]">At or below min stock</div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#12151B] p-5">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">
            <span>{tr(lang, 'outOfStock')}</span>
            <PackageX className="h-4 w-4 text-[#EF4444]" />
          </div>
          <div className="font-display text-3xl font-bold text-[#EF4444]">{stats.outOfStock ?? 0}</div>
          <div className="mt-1 text-[11px] text-[#9ca3af]">Empty shelf gaps</div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#12151B] p-5">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">
            <span>{tr(lang, 'pendingOrders')}</span>
            <ClipboardList className="h-4 w-4 text-[#5794ff]" />
          </div>
          <div className="font-display text-3xl font-bold text-[#5794ff]">{stats.pendingOrders ?? 0}</div>
          <div className="mt-1 text-[11px] text-[#9ca3af]">Draft / sent / confirmed</div>
        </div>

        <div className="col-span-2 rounded-2xl border border-white/10 bg-[#12151B] p-5 lg:col-span-1">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">
            <span>{tr(lang, 'inventoryValue')}</span>
            <IndianRupee className="h-4 w-4 text-[#10B981]" />
          </div>
          <div className="font-display text-3xl font-bold text-[#10B981]">{formatInr(stats.inventoryValue)}</div>
          <div className="mt-1 text-[11px] text-[#9ca3af]">Retail: {formatInr(stats.retailValue)}</div>
        </div>
      </div>

      {/* Defect 1 (3D Interactive Shelf Twin) + Defect 2 (Auto-Split Distributor Draft Orders) */}
      <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr] items-start">
        <ShelfTwin3D
          products={data?.allProducts || []}
          inTransit={data?.inTransit || []}
          shelfProducts={shelfProducts}
          aiStatus={aiStatus}
          customItems={customItems}
          onRescanComplete={() => setScanCompleteOpen(true)}
          onQuickStockAdjust={handleQuickStockAdjust}
          onAddCustomItem={handleAddShelfItem}
        />

        <SplitDraftOrderPanel
          shop={activeShop}
          recommendations={data?.recommendations || []}
          distributors={data?.distributors || []}
          inTransit={data?.inTransit || []}
          customItems={customItems}
          onCustomItemsChange={setCustomItems}
          initialShowCustom={searchParams.get('addCustom') === '1'}
          onOrderSaved={() => load({ silent: true })}
          toast={toast}
        />
      </div>

      {/* Charts Row */}
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="rounded-2xl border border-white/10 bg-[#12151B] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold">14-Day Stock Consumption & Deliveries</h2>
              <p className="text-xs text-[#9ca3af]">
                {hoverDay
                  ? `${hoverDay.day}: ${hoverDay.consumed} sold/consumed · ${hoverDay.received} delivered`
                  : 'Hover bars to inspect daily stock movement'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1.5 text-[#F59E0B]">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#F59E0B]" /> Consumed
              </span>
              <span className="flex items-center gap-1.5 text-[#10B981]">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#10B981]" /> Delivered
              </span>
            </div>
          </div>

          <div className="grid h-44 grid-cols-14 items-end gap-1.5 pt-4">
            {trend.map((d) => (
              <div
                key={d.day}
                onMouseEnter={() => setHoverDay(d)}
                onMouseLeave={() => setHoverDay(null)}
                className="group flex h-full flex-col items-center justify-end gap-1"
              >
                <div className="flex h-36 w-full items-end justify-center gap-0.5">
                  <div
                    className="w-1/2 rounded-t bg-[#F59E0B]/85 transition-all group-hover:bg-[#F59E0B]"
                    style={{ height: `${Math.max(d.consumed ? 6 : 2, (d.consumed / maxTrend) * 100)}%` }}
                  />
                  <div
                    className="w-1/2 rounded-t bg-[#10B981]/85 transition-all group-hover:bg-[#10B981]"
                    style={{ height: `${Math.max(d.received ? 6 : 2, (d.received / maxTrend) * 100)}%` }}
                  />
                </div>
                <span className="text-[9px] text-[#9ca3af]">{d.day.slice(8)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#12151B] p-5">
          <h2 className="text-base font-bold">Stock Health & Categories</h2>
          <p className="mb-4 text-xs text-[#9ca3af]">Distribution across active shop products.</p>

          <div className="mb-5">
            <div className="mb-2 flex h-3 overflow-hidden rounded-full bg-[#181C24]">
              <div className="bg-[#10B981]" style={{ width: `${(summary.ok / totalSummary) * 100}%` }} />
              <div className="bg-[#F59E0B]" style={{ width: `${(summary.low / totalSummary) * 100}%` }} />
              <div className="bg-[#EF4444]" style={{ width: `${(summary.out / totalSummary) * 100}%` }} />
            </div>
            <div className="flex justify-between text-[11px] font-semibold">
              <span className="text-[#10B981]">Healthy ({summary.ok})</span>
              <span className="text-[#F59E0B]">Low ({summary.low})</span>
              <span className="text-[#EF4444]">Out ({summary.out})</span>
            </div>
          </div>

          <div className="space-y-2.5">
            {(data?.categories || []).slice(0, 5).map((c) => (
              <div key={c.category} className="flex items-center justify-between rounded-xl border border-white/5 bg-[#181C24] px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold text-[#f5f1e8]">{c.category}</span>
                  <span className="ml-2 text-[11px] text-[#9ca3af]">{c.products} SKUs · {c.units} units</span>
                </div>
                <strong className="font-display text-[#f5f1e8]">{formatInr(c.value)}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Bottom Row: Recent Scans + Recent Inventory Changes */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-[#12151B]">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <div>
              <h3 className="text-sm font-bold">Recent Shelf Scans</h3>
              <p className="text-[11px] text-[#9ca3af]">Camera & uploaded shelf runs</p>
            </div>
            <Link to="/app/scan" className="text-xs font-semibold text-[#F59E0B] hover:underline">
              Scanner →
            </Link>
          </div>
          <div className="divide-y divide-white/5 px-5">
            {(data?.recentScans || []).length === 0 ? (
              <p className="py-8 text-center text-xs text-[#9ca3af]">
                No photo scans saved yet. Use the 3D Twin above or open Camera Scanner.
              </p>
            ) : (
              data.recentScans.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => navigate(`/app/scan?id=${s.id}`)}
                  className="flex w-full items-center justify-between py-3.5 text-left hover:opacity-85"
                >
                  <div>
                    <div className="text-xs font-bold">
                      Scan #{s.id} · {s.item_count} SKUs ({s.units} units)
                    </div>
                    <div className="text-[11px] text-[#9ca3af]">
                      {formatShortDate(s.created_at)} {s.mode ? `· ${s.mode}` : ''}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      s.status === 'confirmed'
                        ? 'bg-[#10B981]/15 text-[#10B981]'
                        : s.status === 'failed'
                          ? 'bg-[#EF4444]/15 text-[#EF4444]'
                          : 'bg-[#F59E0B]/15 text-[#F59E0B]'
                    }`}
                  >
                    {s.status}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#12151B]">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <div>
              <h3 className="text-sm font-bold">Recent Inventory Changes</h3>
              <p className="text-[11px] text-[#9ca3af]">Audited stock movements</p>
            </div>
            <Link to="/app/products" className="text-xs font-semibold text-[#F59E0B] hover:underline">
              Products →
            </Link>
          </div>
          <div className="divide-y divide-white/5 px-5">
            {(data?.recentChanges || []).length === 0 ? (
              <p className="py-8 text-center text-xs text-[#9ca3af]">No stock movements yet.</p>
            ) : (
              data.recentChanges.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#f5f1e8]">{m.product_name}</div>
                    <div className="text-[11px] text-[#9ca3af]">
                      {m.previous_stock} → {m.new_stock} ({m.type}) · {formatShortDate(m.created_at)}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-0.5 font-display text-sm font-bold ${
                      m.delta >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                    }`}
                  >
                    {m.delta >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                    {m.delta >= 0 ? `+${m.delta}` : m.delta}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Shelf Scan Complete Modal */}
      <Modal
        open={scanCompleteOpen}
        onClose={() => setScanCompleteOpen(false)}
        title="Shelf scan complete"
        subtitle="Counts synced to single shelf catalog with back-row depth & overflow check."
      >
        <div className="space-y-2.5">
          {shelfProducts
            .filter((p) => p.stock < p.minStock)
            .slice(0, 4)
            .map((p) => {
              const lineCost = Math.round(p.caseSize * p.rate * 100) / 100;
              return (
                <div key={p.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-xl border border-white/10 bg-[#181C24] p-3 text-xs">
                  <div>
                    <div className="font-bold text-[#f5f1e8]">{p.name}</div>
                    <div className="text-[11px] text-[#9ca3af]">
                      {p.distributor} · {p.stock} on shelf, {p.emptySlots} empty ({p.caseSize} × ₹{p.rate.toFixed(2)} = {formatInr(lineCost)})
                      {p.caseOverflow > 0 ? ` · Overflow: ${p.caseOverflow} units to back store` : ''}
                    </div>
                  </div>
                  <span className="font-bold text-[#EF4444]">
                    {p.stock}/{p.capacity}
                  </span>
                  <span className="rounded-lg bg-[#F59E0B]/15 px-2.5 py-1 text-[11px] font-bold text-[#F59E0B]">
                    Order {p.caseSize}
                  </span>
                </div>
              );
            })}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setScanCompleteOpen(false)}
            className="h-10 rounded-xl border border-white/15 px-4 text-xs font-bold hover:bg-white/5"
          >
            Scan again
          </button>
          <button
            type="button"
            onClick={() => {
              setScanCompleteOpen(false);
              navigate('/app/orders');
            }}
            className="h-10 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#0B0D10]"
          >
            Review split orders
          </button>
        </div>
      </Modal>

      {/* Live Shelf-to-Order Demo Modal */}
      <Modal
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        title="Live shelf-to-order demo"
        subtitle={demoStatus}
      >
        <div className="space-y-4">
          <div className="h-2 overflow-hidden rounded-full bg-[#181C24]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#F59E0B] to-[#10B981] transition-all duration-300"
              style={{ width: `${demoProgress}%` }}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            {['Gupta Agencies', 'Balaji Traders'].map((distName, idx) => {
              const items = shelfProducts.filter((p) => p.distributor === distName && p.stock < p.minStock);
              return (
                <div
                  key={distName}
                  className={`rounded-xl border bg-[#181C24] p-3.5 ${
                    idx === 0 ? 'border-[#F59E0B]/30' : 'border-[#10B981]/30'
                  }`}
                >
                  <strong className={idx === 0 ? 'text-[#F59E0B]' : 'text-[#10B981]'}>
                    {distName} Split
                  </strong>
                  <p className="mt-1 text-[#9ca3af]">
                    {items
                      .map((p) => `${p.name} × ${p.caseSize} @ ₹${p.rate.toFixed(2)} = ₹${Math.round(p.caseSize * p.rate)}`)
                      .join(' · ') || 'Shelf stock healthy'}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={runQuickDemo}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-bold"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Replay
            </button>
            <button
              type="button"
              onClick={() => setDemoOpen(false)}
              className="h-10 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#0B0D10]"
            >
              Continue on Dashboard
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
