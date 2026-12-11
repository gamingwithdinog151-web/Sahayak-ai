import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogOut, Plus, ShieldCheck, Sparkles, Store, Trash2, Truck, User, Users } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch } from '../lib/api.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function SettingsPage() {
  const { user, setUser, shops, activeShop, activeShopId, selectShop, authMode, loadSession, logout, restockSettings, updateRestockSettings, toast } = useApp();
  const navigate = useNavigate();

  const [shopForm, setShopForm] = useState({ name: '', ownerName: '', city: '', mobile: '' });
  const [restockForm, setRestockForm] = useState({
    leadTimeDays: restockSettings?.leadTimeDays ?? 2,
    reviewDays: restockSettings?.reviewDays ?? 3,
    safetyDays: restockSettings?.safetyDays ?? 1,
  });
  const [newShopForm, setNewShopForm] = useState({ name: '', ownerName: '', city: '', mobile: '' });
  const [distributors, setDistributors] = useState([]);
  const [distForm, setDistForm] = useState({
    id: null,
    name: '',
    whatsapp: '',
    deliveryDays: 2,
    deliveryWeekdays: ['Tue', 'Fri'],
    minOrderValue: 1000,
  });
  const [members, setMembers] = useState([]);
  const [staffMobile, setStaffMobile] = useState('');
  const [profileForm, setProfileForm] = useState({ name: '', email: '' });
  const [passwordForm, setPasswordForm] = useState({ password: '' });

  const loadAll = useCallback(async () => {
    if (!activeShop) return;
    setShopForm({
      name: activeShop.name || '',
      ownerName: activeShop.owner_name || '',
      city: activeShop.city || '',
      mobile: activeShop.mobile || '',
    });
    setRestockForm({
      leadTimeDays: activeShop.lead_time_days ?? restockSettings?.leadTimeDays ?? 2,
      reviewDays: activeShop.review_days ?? restockSettings?.reviewDays ?? 3,
      safetyDays: activeShop.safety_days ?? restockSettings?.safetyDays ?? 1,
    });
    const [dRes, mRes] = await Promise.all([
      apiFetch('/api/distributors'),
      apiFetch('/api/shop/members'),
    ]);
    setDistributors(dRes.distributors || []);
    setMembers(mRes.members || []);
  }, [activeShop]);

  useEffect(() => {
    if (user) {
      setProfileForm({ name: user.name || '', email: user.email || '' });
    }
  }, [user]);

  useEffect(() => {
    loadAll().catch(() => {});
  }, [loadAll]);

  const isOwner = activeShop?.role === 'owner';

  const saveShopProfile = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/shop', { method: 'PUT', body: JSON.stringify(shopForm) });
      await loadSession();
      toast('Shop profile saved.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveRestockSettings = async (e) => {
    e.preventDefault();
    const payload = {
      name: shopForm.name || activeShop?.name || 'Sharma General Store',
      ownerName: shopForm.ownerName || activeShop?.owner_name || '',
      city: shopForm.city || activeShop?.city || '',
      mobile: shopForm.mobile || activeShop?.mobile || '',
      leadTimeDays: Math.max(0, Math.min(60, Number(restockForm.leadTimeDays ?? 2))),
      reviewDays: Math.max(0, Math.min(60, Number(restockForm.reviewDays ?? 3))),
      safetyDays: Math.max(0, Math.min(30, Number(restockForm.safetyDays ?? 1))),
    };
    try {
      await apiFetch('/api/shop', { method: 'PUT', body: JSON.stringify(payload) });
      updateRestockSettings(payload);
      await loadSession();
      toast('Restock formula settings saved.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const createAnotherShop = async (e) => {
    e.preventDefault();
    if (!newShopForm.name.trim()) return;
    try {
      const res = await apiFetch('/api/shops', { method: 'POST', body: JSON.stringify(newShopForm) });
      selectShop(res.shop.id);
      await loadSession();
      setNewShopForm({ name: '', ownerName: '', city: '', mobile: '' });
      toast('New shop created and activated.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveDistributor = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        name: distForm.name,
        whatsapp: distForm.whatsapp,
        deliveryDays: Number(distForm.deliveryDays || 0),
        deliveryWeekdays: distForm.deliveryWeekdays,
        minOrderValue: Number(distForm.minOrderValue || 0),
      };
      if (distForm.id) {
        await apiFetch(`/api/distributors/${distForm.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast('Distributor updated.');
      } else {
        await apiFetch('/api/distributors', { method: 'POST', body: JSON.stringify(payload) });
        toast('Distributor added.');
      }
      setDistForm({ id: null, name: '', whatsapp: '', deliveryDays: 2, deliveryWeekdays: ['Tue', 'Fri'], minOrderValue: 1000 });
      await loadAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const deleteDistributor = async (id) => {
    if (!window.confirm('Remove this distributor?')) return;
    try {
      await apiFetch(`/api/distributors/${id}`, { method: 'DELETE' });
      toast('Distributor removed.');
      await loadAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addStaff = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/shop/members', { method: 'POST', body: JSON.stringify({ mobile: staffMobile }) });
      setStaffMobile('');
      await loadAll();
      toast('Staff member added to shop.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/auth/me', { method: 'PATCH', body: JSON.stringify(profileForm) });
      setUser(res.user);
      toast('User profile updated.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/password/set', { method: 'POST', body: JSON.stringify(passwordForm) });
      setPasswordForm({ password: '' });
      await loadSession();
      toast('Password saved with bcrypt hashing.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Settings</h1>
        <p className="text-xs text-[#99959f]">
          Manage shop profile, multiple stores, distributors, team roles, and account security.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Shop Profile */}
        <form onSubmit={saveShopProfile} className="rounded-2xl border border-white/10 bg-[#111115] p-5 space-y-3.5 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-[#ff8a1e]" />
              <h2 className="text-base font-bold">Active Shop Profile</h2>
            </div>
            <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#99959f]">
              Role: {activeShop?.role}
            </span>
          </div>

          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Shop Name</label>
            <input
              disabled={!isOwner}
              value={shopForm.name}
              onChange={(e) => setShopForm({ ...shopForm, name: e.target.value })}
              className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none disabled:opacity-60"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Owner Name</label>
              <input
                disabled={!isOwner}
                value={shopForm.ownerName}
                onChange={(e) => setShopForm({ ...shopForm, ownerName: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">City</label>
              <input
                disabled={!isOwner}
                value={shopForm.city}
                onChange={(e) => setShopForm({ ...shopForm, city: e.target.value })}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none disabled:opacity-60"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Shop Mobile Number</label>
            <input
              disabled={!isOwner}
              value={shopForm.mobile}
              onChange={(e) => setShopForm({ ...shopForm, mobile: e.target.value })}
              placeholder="+919876543210"
              className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none disabled:opacity-60"
            />
          </div>
          {isOwner ? (
            <button type="submit" className="h-10 rounded-xl bg-[#ff8a1e] px-4 font-bold text-[#1b0e02]">
              Save Shop Profile
            </button>
          ) : (
            <p className="text-[11px] text-[#ffc044]">Only the shop owner can edit shop details.</p>
          )}
        </form>

        {/* Restock Formula Settings */}
        <form onSubmit={saveRestockSettings} className="rounded-2xl border border-white/10 bg-[#111115] p-5 space-y-3.5 text-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#f5f1e8]">Restock Formula Settings</h2>
              <p className="text-[11px] text-[#99959f]">
                Cover window = {Number(restockForm.leadTimeDays || 0) + Number(restockForm.reviewDays || 0) + Number(restockForm.safetyDays || 0)} days (leadTimeDays + reviewDays + safetyDays).
              </p>
            </div>
            <span className="rounded-full bg-[#ff8a1e]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#ff8a1e]">
              14-day rolling average
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Lead Time Days</label>
              <input
                type="number"
                min={0}
                max={60}
                disabled={!isOwner}
                value={restockForm.leadTimeDays}
                onChange={(e) => setRestockForm((f) => ({ ...f, leadTimeDays: Number(e.target.value || 0) }))}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Review Days</label>
              <input
                type="number"
                min={0}
                max={60}
                disabled={!isOwner}
                value={restockForm.reviewDays}
                onChange={(e) => setRestockForm((f) => ({ ...f, reviewDays: Number(e.target.value || 0) }))}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Safety Days</label>
              <input
                type="number"
                min={0}
                max={30}
                disabled={!isOwner}
                value={restockForm.safetyDays}
                onChange={(e) => setRestockForm((f) => ({ ...f, safetyDays: Number(e.target.value || 0) }))}
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none disabled:opacity-60"
              />
            </div>
          </div>

          {isOwner && (
            <button type="submit" className="h-10 rounded-xl bg-[#00d47e] px-4 font-bold text-[#00180e]">
              Save Restock Settings
            </button>
          )}
        </form>

        {/* Account & Security */}
        <div className="rounded-2xl border border-white/10 bg-[#111115] p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-[#00d47e]" />
              <h2 className="text-base font-bold">Account & Security</h2>
            </div>
            <span className="rounded-full bg-[#00d47e]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#00d47e]">
              {user?.mobile} · {authMode} auth
            </span>
          </div>

          <form onSubmit={saveProfile} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Your Name</label>
              <input
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                placeholder="Ramesh Sharma"
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-[#99959f]">Email (optional)</label>
              <input
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                placeholder="shop@example.com"
                className="h-10 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" className="h-9 rounded-xl border border-white/15 bg-white/5 px-4 font-bold hover:bg-white/10">
                Update Profile
              </button>
            </div>
          </form>

          <form onSubmit={savePassword} className="border-t border-white/10 pt-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 font-bold text-[#f5f1e8]">
              <KeyRound className="h-3.5 w-3.5 text-[#ff8a1e]" />
              {user?.has_password ? 'Change Login Password (bcrypt)' : 'Set Login Password (optional fallback)'}
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                minLength={8}
                required
                value={passwordForm.password}
                onChange={(e) => setPasswordForm({ password: e.target.value })}
                placeholder="Minimum 8 characters"
                className="h-10 flex-1 rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
              />
              <button type="submit" className="h-10 rounded-xl bg-[#ff8a1e] px-4 font-bold text-[#1b0e02]">
                Save Password
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between border-t border-white/10 pt-3">
            <span className="text-[#99959f]">Revoke JWT tokens across all devices</span>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#ff5f57]/30 px-3.5 font-bold text-[#ff5f57] hover:bg-[#ff5f57]/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              Log Out
            </button>
          </div>
        </div>

        {/* Distributors */}
        <section className="rounded-2xl border border-white/10 bg-[#111115] p-5 space-y-4 text-xs lg:col-span-2">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-[#ff8a1e]" />
            <h2 className="text-base font-bold">Distributors ({distributors.length})</h2>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {distributors.map((d) => (
              <div key={d.id} className="flex items-start justify-between rounded-xl border border-white/10 bg-[#18181e] p-3.5">
                <div>
                  <div className="text-sm font-bold">{d.name}</div>
                  <div className="mt-0.5 text-[#00d47e]">WhatsApp: +{d.whatsapp}</div>
                  <div className="mt-1 text-[11px] text-[#99959f]">
                    Delivery: {d.delivery_days} day(s) ({d.delivery_weekdays?.join(', ') || 'Any day'}) · Min order: ₹{d.min_order_value}
                  </div>
                </div>
                {isOwner && (
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setDistForm({
                          id: d.id,
                          name: d.name,
                          whatsapp: d.whatsapp,
                          deliveryDays: d.delivery_days,
                          deliveryWeekdays: d.delivery_weekdays || [],
                          minOrderValue: d.min_order_value,
                        })
                      }
                      className="rounded-lg border border-white/10 px-2.5 py-1 font-bold hover:border-white/25"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteDistributor(d.id)}
                      className="rounded-lg p-1.5 text-[#ff5f57] hover:bg-[#ff5f57]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {isOwner && (
            <form onSubmit={saveDistributor} className="rounded-xl border border-white/10 bg-[#18181e]/70 p-4 space-y-3">
              <div className="font-bold text-[#f5f1e8]">
                {distForm.id ? 'Edit Distributor' : 'Add New Distributor'}
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  required
                  value={distForm.name}
                  onChange={(e) => setDistForm({ ...distForm, name: e.target.value })}
                  placeholder="Distributor name"
                  className="h-10 rounded-xl border border-white/15 bg-[#111115] px-3 outline-none"
                />
                <input
                  required
                  value={distForm.whatsapp}
                  onChange={(e) => setDistForm({ ...distForm, whatsapp: e.target.value })}
                  placeholder="WhatsApp (10 digits)"
                  className="h-10 rounded-xl border border-white/15 bg-[#111115] px-3 outline-none"
                />
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={distForm.deliveryDays}
                  onChange={(e) => setDistForm({ ...distForm, deliveryDays: e.target.value })}
                  placeholder="Delivery days"
                  className="h-10 rounded-xl border border-white/15 bg-[#111115] px-3 outline-none"
                />
                <input
                  type="number"
                  min={0}
                  value={distForm.minOrderValue}
                  onChange={(e) => setDistForm({ ...distForm, minOrderValue: e.target.value })}
                  placeholder="Min order ₹"
                  className="h-10 rounded-xl border border-white/15 bg-[#111115] px-3 outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[#99959f]">Delivery days:</span>
                  {WEEKDAYS.map((day) => {
                    const active = distForm.deliveryWeekdays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          setDistForm((prev) => ({
                            ...prev,
                            deliveryWeekdays: active
                              ? prev.deliveryWeekdays.filter((x) => x !== day)
                              : [...prev.deliveryWeekdays, day],
                          }))
                        }
                        className={`rounded-lg px-2.5 py-1 font-bold ${
                          active ? 'bg-[#ff8a1e] text-[#1b0e02]' : 'bg-[#111115] text-[#99959f]'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  {distForm.id && (
                    <button
                      type="button"
                      onClick={() =>
                        setDistForm({ id: null, name: '', whatsapp: '', deliveryDays: 2, deliveryWeekdays: ['Tue', 'Fri'], minOrderValue: 1000 })
                      }
                      className="h-9 rounded-xl border border-white/15 px-3 font-bold"
                    >
                      Cancel
                    </button>
                  )}
                  <button type="submit" className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#ff8a1e] px-4 font-bold text-[#1b0e02]">
                    <Plus className="h-3.5 w-3.5" />
                    {distForm.id ? 'Update' : 'Add Distributor'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>

        {/* Multi-Shop Management */}
        <section className="rounded-2xl border border-white/10 bg-[#111115] p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#ff8a1e]" />
              <h2 className="text-base font-bold">My Shops ({shops.length})</h2>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await apiFetch('/api/shops/seed-demo', { method: 'POST' });
                selectShop(res.shop.id);
                await loadSession();
                toast('Added a fresh Demo Kirana Shop.');
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-[#00d47e]/15 px-3 py-1.5 font-bold text-[#00d47e]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Seed Demo Shop
            </button>
          </div>

          <div className="space-y-2">
            {shops.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between rounded-xl border p-3 ${
                  String(s.id) === String(activeShopId)
                    ? 'border-[#ff8a1e]/40 bg-[#ff8a1e]/10'
                    : 'border-white/10 bg-[#18181e]'
                }`}
              >
                <div>
                  <strong className="text-[#f5f1e8]">{s.name}</strong>
                  <span className="ml-2 text-[#99959f]">{s.city || ''} · {s.role}</span>
                </div>
                {String(s.id) !== String(activeShopId) && (
                  <button
                    type="button"
                    onClick={() => selectShop(s.id)}
                    className="rounded-lg bg-white/10 px-3 py-1 font-bold hover:bg-white/20"
                  >
                    Switch
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={createAnotherShop} className="flex gap-2 pt-1">
            <input
              value={newShopForm.name}
              onChange={(e) => setNewShopForm({ ...newShopForm, name: e.target.value })}
              placeholder="New shop name"
              className="h-10 flex-1 rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
            />
            <input
              value={newShopForm.city}
              onChange={(e) => setNewShopForm({ ...newShopForm, city: e.target.value })}
              placeholder="City"
              className="h-10 w-32 rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
            />
            <button type="submit" className="h-10 rounded-xl bg-[#ff8a1e] px-4 font-bold text-[#1b0e02]">
              Create
            </button>
          </form>
        </section>

        {/* Shop Team */}
        <section className="rounded-2xl border border-white/10 bg-[#111115] p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#00d47e]" />
            <h2 className="text-base font-bold">Shop Team ({members.length})</h2>
          </div>

          <div className="space-y-2">
            {members.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-[#18181e] p-3">
                <div>
                  <strong className="text-[#f5f1e8]">{m.name || m.mobile}</strong>
                  <span className="ml-2 text-[#99959f]">{m.mobile} · {m.role}</span>
                </div>
                {isOwner && m.role === 'staff' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/shop/members/${m.id}`, { method: 'DELETE' });
                      await loadAll();
                      toast('Staff member removed.');
                    }}
                    className="text-[#ff5f57] hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>

          {isOwner && (
            <form onSubmit={addStaff} className="flex gap-2">
              <input
                value={staffMobile}
                onChange={(e) => setStaffMobile(e.target.value)}
                placeholder="Staff 10-digit mobile (+91)"
                className="h-10 flex-1 rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
              />
              <button type="submit" className="h-10 rounded-xl bg-[#00d47e] px-4 font-bold text-[#00180e]">
                Add Staff
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
