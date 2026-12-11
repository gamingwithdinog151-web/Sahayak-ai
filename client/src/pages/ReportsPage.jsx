import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileSpreadsheet, History, ShoppingCart, TrendingDown } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch, downloadCsv } from '../lib/api.js';
import { formatDayOnly, formatShortDate } from '../lib/format.js';

export default function ReportsPage() {
  const { activeShopId, toast } = useApp();
  const navigate = useNavigate();
  const [tab, setTab] = useState('forecast');
  const [recs, setRecs] = useState([]);
  const [dailyDate, setDailyDate] = useState(() => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10));
  const [daily, setDaily] = useState(null);
  const [activity, setActivity] = useState([]);
  const [entityFilter, setEntityFilter] = useState('');

  const loadForecast = useCallback(async () => {
    if (!activeShopId) return;
    const res = await apiFetch('/api/recommendations');
    setRecs(res.recommendations || []);
  }, [activeShopId]);

  const loadDaily = useCallback(async () => {
    if (!activeShopId) return;
    const res = await apiFetch(`/api/reports/daily?date=${dailyDate}`);
    setDaily(res);
  }, [activeShopId, dailyDate]);

  const loadActivity = useCallback(async () => {
    if (!activeShopId) return;
    const qs = entityFilter ? `?entity=${entityFilter}` : '';
    const res = await apiFetch(`/api/activity${qs}`);
    setActivity(res.activity || []);
  }, [activeShopId, entityFilter]);

  useEffect(() => {
    loadForecast().catch((e) => toast(e.message, 'error'));
  }, [loadForecast, toast]);

  useEffect(() => {
    if (tab === 'daily') loadDaily().catch((e) => toast(e.message, 'error'));
    if (tab === 'audit') loadActivity().catch((e) => toast(e.message, 'error'));
  }, [tab, loadDaily, loadActivity, toast]);

  const generateAll = async () => {
    try {
      const res = await apiFetch('/api/orders/generate', { method: 'POST', body: JSON.stringify({}) });
      toast(`Generated ${res.orders.length} draft restocking order(s).`);
      navigate('/app/orders');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Inventory & Audit Reports</h1>
          <p className="text-xs text-[#99959f]">
            Explainable reorder forecasts, daily IST movement reports, and full compliance audit trail.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadCsv('/api/reports/inventory.csv', 'sahayak-forecast.csv')}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
          >
            <Download className="h-4 w-4" />
            Forecast CSV
          </button>
          <button
            type="button"
            onClick={generateAll}
            disabled={!recs.length}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02] disabled:opacity-45"
          >
            <ShoppingCart className="h-4 w-4" />
            Auto-Generate Orders
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          ['forecast', 'Smart Stock Forecast', TrendingDown],
          ['daily', 'Daily Inventory Report', FileSpreadsheet],
          ['audit', 'Activity & Audit History', History],
        ].map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-xs font-bold transition ${
              tab === id
                ? 'border-[#ff8a1e]/40 bg-[#ff8a1e] text-[#1b0e02]'
                : 'border-white/10 bg-[#111115] text-[#99959f] hover:text-[#f5f1e8]'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'forecast' && (
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#111115]">
          {recs.length === 0 ? (
            <p className="p-10 text-center text-xs text-[#99959f]">
              Every product is above its reorder point.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {recs.map((r) => (
                <div key={r.productId} className="grid gap-3 p-5 md:grid-cols-[1.2fr_auto_1.5fr] md:items-center">
                  <div>
                    <div className="text-sm font-bold text-[#f5f1e8]">{r.product.name}</div>
                    <div className="mt-1 text-xs text-[#99959f]">
                      Stock: <strong className="text-[#f5f1e8]">{r.currentStock}</strong> · Sales/day:{' '}
                      <strong className="text-[#f5f1e8]">{r.dailySales}</strong> · Stockout:{' '}
                      <strong className="text-[#ff5f57]">
                        {r.stockoutDate ? formatDayOnly(r.stockoutDate) : 'Low threshold'}
                      </strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-xl bg-[#ff8a1e]/15 px-3 py-1.5 text-xs font-extrabold text-[#ff8a1e]">
                      Order {r.recommendedQty}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#99959f]">{r.explanation}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'daily' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111115] p-4">
            <div className="flex items-center gap-3 text-xs">
              <label className="font-bold uppercase text-[#99959f]">Date (IST)</label>
              <input
                type="date"
                value={dailyDate}
                onChange={(e) => setDailyDate(e.target.value)}
                className="h-9 rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => downloadCsv(`/api/reports/daily.csv?date=${dailyDate}`, `daily-${dailyDate}.csv`)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Download Daily CSV
            </button>
          </div>

          {daily && (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-2xl border border-white/10 bg-[#111115] p-4">
                  <span className="text-[10px] font-bold uppercase text-[#99959f]">Units Consumed</span>
                  <div className="font-display mt-1 text-2xl font-bold text-[#ff8a1e]">{daily.unitsConsumed}</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#111115] p-4">
                  <span className="text-[10px] font-bold uppercase text-[#99959f]">Units Received</span>
                  <div className="font-display mt-1 text-2xl font-bold text-[#00d47e]">{daily.unitsReceived}</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#111115] p-4">
                  <span className="text-[10px] font-bold uppercase text-[#99959f]">Scans (Confirmed)</span>
                  <div className="font-display mt-1 text-2xl font-bold">
                    {daily.scans?.total || 0} ({daily.scans?.confirmed || 0})
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#111115] p-4">
                  <span className="text-[10px] font-bold uppercase text-[#99959f]">Movements</span>
                  <div className="font-display mt-1 text-2xl font-bold">{daily.movements?.length || 0}</div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#111115] divide-y divide-white/10 px-4">
                {daily.movements?.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#99959f]">No stock movements on {daily.date}.</p>
                ) : (
                  daily.movements.map((m) => (
                    <div key={m.id} className="flex items-center justify-between py-3 text-xs">
                      <div>
                        <strong className="text-[#f5f1e8]">{m.product_name}</strong>
                        <span className="ml-2 text-[#99959f]">
                          {m.type} · {m.previous_stock} → {m.new_stock}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className={`font-display font-bold ${m.delta >= 0 ? 'text-[#00d47e]' : 'text-[#ff5f57]'}`}>
                          {m.delta >= 0 ? `+${m.delta}` : m.delta}
                        </span>
                        <div className="text-[10px] text-[#99959f]">{formatShortDate(m.created_at)}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'audit' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111115] p-4">
            <div className="flex flex-wrap gap-1.5">
              {['', 'product', 'scan', 'order', 'shop', 'distributor'].map((ent) => (
                <button
                  key={ent}
                  type="button"
                  onClick={() => setEntityFilter(ent)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                    entityFilter === ent ? 'bg-[#ff8a1e] text-[#1b0e02]' : 'bg-[#18181e] text-[#99959f]'
                  }`}
                >
                  {ent || 'All'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => downloadCsv('/api/activity.csv', 'sahayak-audit-log.csv')}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Download Audit CSV
            </button>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#111115] divide-y divide-white/10 px-4">
            {activity.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#99959f]">No activity recorded yet.</p>
            ) : (
              activity.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                  <div>
                    <span className="rounded bg-[#ff8a1e]/15 px-2 py-0.5 text-[10px] font-bold uppercase text-[#ff8a1e]">
                      {a.entity} · {a.action}
                    </span>
                    <span className="ml-2 text-[#f5f1e8]">
                      {a.user_name || a.user_mobile || 'System'}
                    </span>
                    {a.details && Object.keys(a.details).length > 0 && (
                      <span className="ml-2 text-[11px] text-[#99959f]">{JSON.stringify(a.details)}</span>
                    )}
                  </div>
                  <span className="text-[11px] text-[#99959f]">{formatShortDate(a.created_at)}</span>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
