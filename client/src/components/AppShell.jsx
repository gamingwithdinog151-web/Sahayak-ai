import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Camera,
  ClipboardList,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Settings,
  Store,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { tr } from '../lib/i18n.js';

const NAV = [
  { to: '/app', end: true, key: 'navDashboard', icon: LayoutDashboard },
  { to: '/app/scan', key: 'navScanner', icon: Camera },
  { to: '/app/products', key: 'navProducts', icon: Package },
  { to: '/app/reports', key: 'navReports', icon: FileBarChart2 },
  { to: '/app/orders', key: 'navOrders', icon: ClipboardList },
  { to: '/app/settings', key: 'navSettings', icon: Settings },
];

export default function AppShell({ children }) {
  const {
    shops,
    activeShop,
    activeShopId,
    selectShop,
    refreshShopData,
    notifications,
    online,
    simulatedOffline,
    toggleSimulatedOffline,
    offlineCount,
    lang,
    toggleLang,
    syncQueueNow,
    logout,
  } = useApp();
  const [notifOpen, setNotifOpen] = useState(false);
  const navigate = useNavigate();

  const handleShopChange = async (e) => {
    const val = e.target.value;
    if (val === '__new__') {
      navigate('/app/settings?tab=shops');
      return;
    }
    selectShop(val);
    await refreshShopData(val);
  };

  return (
    <div className="min-h-screen bg-[#0B0D10] text-[#f5f1e8] pb-20 lg:pb-0">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B0D10]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-2.5 text-lg font-bold tracking-tight"
            >
              <span className="font-devanagari grid h-9 w-9 place-items-center rounded-xl border border-[#ff8a1e]/40 bg-[#ff8a1e]/10 text-lg text-[#ff8a1e]">
                स
              </span>
              <span className="font-display">Sahayak</span>
            </button>

            {shops.length > 0 && (
              <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-[#111115] px-2.5 py-1.5 sm:flex">
                <Store className="h-3.5 w-3.5 text-[#00d47e]" />
                <select
                  aria-label="Active shop"
                  value={activeShopId}
                  onChange={handleShopChange}
                  className="bg-transparent text-xs font-semibold text-[#f5f1e8] outline-none"
                >
                  {shops.map((s) => (
                    <option key={s.id} value={s.id} className="bg-[#111115]">
                      {s.name} ({s.role})
                    </option>
                  ))}
                  <option value="__new__" className="bg-[#111115]">
                    + Add / manage shops
                  </option>
                </select>
              </div>
            )}
          </div>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary navigation">
            {NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      isActive
                        ? 'border-[#ff8a1e]/30 bg-[#ff8a1e]/10 text-[#f5f1e8]'
                        : 'border-transparent text-[#99959f] hover:bg-white/5 hover:text-[#f5f1e8]'
                    }`
                  }
                >
                  <Icon className="h-4 w-4" />
                  {tr(lang, item.key)}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLang}
              aria-label="Toggle language"
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/15 bg-[#12151B] px-2.5 text-[11px] font-bold hover:border-[#F59E0B]/50"
            >
              <span className={lang === 'en' ? 'text-[#F59E0B]' : 'text-[#9ca3af]'}>EN</span>
              <span className="text-white/25">|</span>
              <span className={`font-devanagari ${lang === 'hi' ? 'text-[#F59E0B]' : 'text-[#9ca3af]'}`}>हिं</span>
            </button>

            {offlineCount > 0 && (
              <button
                type="button"
                onClick={syncQueueNow}
                className="flex items-center gap-1.5 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-2.5 py-1.5 text-xs font-semibold text-[#F59E0B]"
                title="Sync queued offline shelf scans"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync ({offlineCount})
              </button>
            )}

            <button
              type="button"
              onClick={toggleSimulatedOffline}
              aria-pressed={simulatedOffline}
              title="Toggle simulated Offline Scan Queue Mode"
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition ${
                online
                  ? 'border-[#10B981]/25 bg-[#10B981]/10 text-[#10B981] hover:border-[#F59E0B]/40'
                  : 'border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]'
              }`}
            >
              {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">
                {online ? tr(lang, 'onlineLabel') : tr(lang, 'offlineSimOn')}
              </span>
            </button>

            {activeShop && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-label="Low stock alerts"
                  className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-[#111115] text-[#f5f1e8] hover:border-white/25"
                >
                  <Bell className="h-4 w-4" />
                  {notifications.length > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ff5f57] px-1 text-[10px] font-bold text-white">
                      {notifications.length}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-white/15 bg-[#111115] p-3 shadow-2xl">
                    <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#99959f]">
                        Stock Notifications ({notifications.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate('/app/orders');
                        }}
                        className="text-xs font-semibold text-[#ff8a1e] hover:underline"
                      >
                        Restock →
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-3 text-center text-xs text-[#99959f]">All items healthy.</p>
                    ) : (
                      <ul className="max-h-64 space-y-1.5 overflow-y-auto">
                        {notifications.map((n) => (
                          <li
                            key={n.productId}
                            className="flex items-center justify-between rounded-xl border border-white/5 bg-[#18181e] px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-[#f5f1e8]">{n.message}</span>
                            <span
                              className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                n.status === 'out'
                                  ? 'bg-[#ff5f57]/15 text-[#ff5f57]'
                                  : 'bg-[#ffc044]/15 text-[#ffc044]'
                              }`}
                            >
                              {n.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
              aria-label="Log out"
              className="flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-[#111115] px-3 text-xs font-semibold text-[#99959f] hover:border-white/25 hover:text-[#f5f1e8]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-white/10 bg-[#09090b]/95 backdrop-blur-xl lg:hidden"
        aria-label="Mobile navigation"
      >
        {NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-semibold ${
                  isActive ? 'text-[#ff8a1e]' : 'text-[#99959f]'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{tr(lang, item.key).split(' ')[0]}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
