import React, { useState } from 'react';
import { Sparkles, Store } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch } from '../lib/api.js';

export default function OnboardingView() {
  const { user, loadSession, selectShop, toast } = useApp();
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState(user?.name || '');
  const [city, setCity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const createShop = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter your shop name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await apiFetch('/api/shops', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), ownerName: ownerName.trim(), city: city.trim() }),
      });
      selectShop(data.shop.id);
      await loadSession();
      toast('Shop created.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const seedDemo = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await apiFetch('/api/shops/seed-demo', { method: 'POST' });
      selectShop(data.shop.id);
      await loadSession();
      toast('Loaded Sharma General Store with 12 products and 2 distributors.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl py-8">
      <div className="mb-8">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ff8a1e]/30 bg-[#ff8a1e]/10 px-3 py-1 text-[11px] font-bold text-[#ff8a1e]">
          Welcome to Sahayak AI
        </span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Set up your Kirana shop</h1>
        <p className="mt-1 text-sm text-[#99959f]">
          Create your real shop profile or load our demo kirana store to explore AI scanning, forecasting, and WhatsApp orders immediately.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <form onSubmit={createShop} className="rounded-2xl border border-white/10 bg-[#111115] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#ff8a1e]/15 text-[#ff8a1e]">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Create your shop</h2>
              <p className="text-xs text-[#99959f]">Start with an empty catalogue.</p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#99959f]">
              Shop Name *
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sri Sai Kirana & General Store"
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3.5 text-sm outline-none focus:border-[#ff8a1e]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#99959f]">
              Owner Name
            </label>
            <input
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="e.g. Ramesh Sharma"
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3.5 text-sm outline-none focus:border-[#ff8a1e]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#99959f]">
              City / Area
            </label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Miryalaguda"
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3.5 text-sm outline-none focus:border-[#ff8a1e]"
            />
          </div>

          {error && <p className="text-xs text-[#ff5f57]">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-xl bg-[#ff8a1e] text-sm font-bold text-[#1b0e02] hover:bg-[#ff9c3c] disabled:opacity-50"
          >
            {busy ? 'Creating…' : 'Create Shop'}
          </button>
        </form>

        <div className="flex flex-col justify-between rounded-2xl border border-[#00d47e]/25 bg-[#111115] p-6">
          <div>
            <div className="mb-4 flex items-center gap-2.5">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#00d47e]/15 text-[#00d47e]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Load Demo Kirana Store</h2>
                <p className="text-xs text-[#99959f]">Quick-start sandbox data (labelled demo).</p>
              </div>
            </div>

            <ul className="space-y-2 text-xs text-[#99959f]">
              <li>• <strong className="text-[#f5f1e8]">Sharma General Store</strong> (New Delhi)</li>
              <li>• <strong className="text-[#f5f1e8]">12 authentic kirana SKUs</strong> (Maggi, Parle-G, Tata Salt, Surf Excel, Amul, etc.)</li>
              <li>• <strong className="text-[#f5f1e8]">12-day movement history</strong> powering daily sales velocity & stockout forecasts</li>
              <li>• <strong className="text-[#f5f1e8]">2 distributors</strong> pre-configured with WhatsApp numbers</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={seedDemo}
            disabled={busy}
            className="mt-6 h-11 w-full rounded-xl bg-[#00d47e] text-sm font-bold text-[#00180e] hover:opacity-90 disabled:opacity-50"
          >
            {busy ? 'Loading Demo Store…' : 'Load Demo Shop Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
