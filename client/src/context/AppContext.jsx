import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, getShopId, getToken, setShopId, setToken } from '../lib/api.js';
import { listOfflineScans, syncOfflineScans } from '../lib/offlineQueue.js';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [shops, setShops] = useState([]);
  const [activeShopId, setActiveShopIdState] = useState(getShopId());
  const [authMode, setAuthMode] = useState('demo');
  const [loading, setLoading] = useState(Boolean(getToken()));
  const [notifications, setNotifications] = useState([]);
  const [aiStatus, setAiStatus] = useState({ reachable: false, mode: null });
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [offlineCount, setOfflineCount] = useState(0);
  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem('sahayak_lang') || 'en';
    } catch {
      return 'en';
    }
  });
  const [toasts, setToasts] = useState([]);

  const toggleLang = useCallback(() => {
    setLang((prev) => {
      const next = prev === 'en' ? 'hi' : 'en';
      try {
        localStorage.setItem('sahayak_lang', next);
      } catch {
        // Ignore storage restriction errors
      }
      return next;
    });
  }, []);

  const toast = useCallback((message, type = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const selectShop = useCallback((id) => {
    const str = id ? String(id) : '';
    setShopId(str);
    setActiveShopIdState(str);
  }, []);

  const refreshQueueCount = useCallback(async (shopIdOverride) => {
    try {
      const list = await listOfflineScans(shopIdOverride ?? activeShopId);
      setOfflineCount(list.length);
    } catch {
      setOfflineCount(0);
    }
  }, [activeShopId]);

  const refreshShopData = useCallback(async (shopIdOverride) => {
    const sid = shopIdOverride || getShopId();
    if (!getToken() || !sid) return;
    try {
      const [notifRes, aiRes] = await Promise.all([
        apiFetch('/api/notifications'),
        apiFetch('/api/ai/status').catch(() => ({ reachable: false })),
      ]);
      setNotifications(notifRes.notifications || []);
      setAiStatus(aiRes);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const loadSession = useCallback(async () => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch('/api/auth/me');
      setUser(data.user);
      setShops(data.shops || []);
      setAuthMode(data.authMode || 'demo');
      const current = getShopId();
      const valid = (data.shops || []).some((s) => String(s.id) === String(current));
      if (valid) {
        selectShop(current);
        await refreshShopData(current);
      } else if (data.shops?.length) {
        selectShop(data.shops[0].id);
        await refreshShopData(data.shops[0].id);
      } else {
        selectShop('');
      }
    } catch {
      setToken('');
      setShopId('');
      setUser(null);
      setShops([]);
    } finally {
      setLoading(false);
    }
  }, [refreshShopData, selectShop]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const syncQueueNow = useCallback(async () => {
    if (!activeShopId || !navigator.onLine || simulatedOffline) return { synced: 0, failed: 0 };
    const res = await syncOfflineScans(activeShopId);
    await refreshQueueCount(activeShopId);
    if (res.synced > 0) {
      toast(`Synced ${res.synced} queued shelf scan${res.synced > 1 ? 's' : ''}.`);
      refreshShopData(activeShopId);
    }
    return res;
  }, [activeShopId, simulatedOffline, refreshQueueCount, refreshShopData, toast]);

  const toggleSimulatedOffline = useCallback(() => {
    setSimulatedOffline((prev) => {
      const next = !prev;
      if (next) {
        toast('Offline Mode active — scans & drafts are cached locally on-device.', 'warning');
      } else {
        window.setTimeout(async () => {
          if (activeShopId && navigator.onLine) {
            const res = await syncOfflineScans(activeShopId);
            await refreshQueueCount(activeShopId);
            if (res.synced > 0) {
              toast(`Signal returned — auto-synced ${res.synced} queued scan(s)!`);
              refreshShopData(activeShopId);
            } else {
              toast('Back online — local drafts & scan queue synced.');
            }
          }
        }, 120);
      }
      return next;
    });
  }, [activeShopId, refreshQueueCount, refreshShopData, toast]);

  useEffect(() => {
    refreshQueueCount();
    const onOnline = () => {
      setOnline(true);
      syncQueueNow();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshQueueCount, syncQueueNow]);

  const applyLogin = useCallback(async (data) => {
    setToken(data.token);
    setUser(data.user);
    setShops(data.shops || []);
    setAuthMode(data.authMode || 'demo');
    if (data.shops?.length) {
      selectShop(data.shops[0].id);
      await refreshShopData(data.shops[0].id);
    } else {
      selectShop('');
    }
  }, [refreshShopData, selectShop]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session even if server unreachable
    }
    setToken('');
    setShopId('');
    setUser(null);
    setShops([]);
    setNotifications([]);
  }, []);

  const activeShop = shops.find((s) => String(s.id) === String(activeShopId)) || null;

  const [restockOverrides, setRestockOverrides] = useState(() => {
    try {
      const raw = localStorage.getItem('sahayak_restock_settings');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const restockSettings = {
    leadTimeDays: Number(activeShop?.lead_time_days ?? restockOverrides?.leadTimeDays ?? 2),
    reviewDays: Number(activeShop?.review_days ?? restockOverrides?.reviewDays ?? 3),
    safetyDays: Number(activeShop?.safety_days ?? restockOverrides?.safetyDays ?? 1),
  };

  const updateRestockSettings = useCallback((next) => {
    const cleaned = {
      leadTimeDays: Math.max(0, Math.min(60, Number(next.leadTimeDays ?? 2))),
      reviewDays: Math.max(0, Math.min(60, Number(next.reviewDays ?? 3))),
      safetyDays: Math.max(0, Math.min(30, Number(next.safetyDays ?? 1))),
    };
    setRestockOverrides(cleaned);
    try {
      localStorage.setItem('sahayak_restock_settings', JSON.stringify(cleaned));
    } catch {
      // Ignore storage restriction errors
    }
    setShops((prev) =>
      prev.map((s) =>
        String(s.id) === String(activeShopId)
          ? {
              ...s,
              lead_time_days: cleaned.leadTimeDays,
              review_days: cleaned.reviewDays,
              safety_days: cleaned.safetyDays,
            }
          : s
      )
    );
  }, [activeShopId]);

  const effectiveOnline = online && !simulatedOffline;

  return (
    <AppContext.Provider
      value={{
        user,
        setUser,
        shops,
        setShops,
        activeShop,
        activeShopId,
        selectShop,
        authMode,
        loading,
        notifications,
        aiStatus,
        online: effectiveOnline,
        realOnline: online,
        simulatedOffline,
        toggleSimulatedOffline,
        offlineCount,
        lang,
        toggleLang,
        toasts,
        toast,
        applyLogin,
        loadSession,
        logout,
        refreshShopData,
        refreshQueueCount,
        syncQueueNow,
        restockSettings,
        updateRestockSettings,
      }}
    >
      {children}
      <div className="fixed right-4 top-4 z-50 flex flex-col gap-2 pointer-events-none" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto max-w-xs rounded-xl border px-4 py-3 text-sm font-semibold shadow-2xl backdrop-blur-md ${
              t.type === 'error'
                ? 'border-[#ff5f57]/40 bg-[#18181e]/95 text-[#ff8b85]'
                : t.type === 'warning'
                  ? 'border-[#ffc044]/40 bg-[#18181e]/95 text-[#ffc044]'
                  : 'border-[#00d47e]/35 bg-[#111115]/95 text-[#00d47e]'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
