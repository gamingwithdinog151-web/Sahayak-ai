import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import Modal from '../components/Modal.jsx';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch, downloadCsv } from '../lib/api.js';
import { formatInr, formatShortDate } from '../lib/format.js';

const STATUS_BADGE = {
  draft: 'bg-[#ff8a1e]/15 text-[#ff8a1e]',
  pending: 'bg-[#ffc044]/15 text-[#ffc044]',
  sent: 'bg-[#5794ff]/15 text-[#5794ff]',
  confirmed: 'bg-[#00d47e]/15 text-[#00d47e]',
  delivered: 'bg-[#00d47e]/25 text-[#00d47e]',
  cancelled: 'bg-[#ff5f57]/15 text-[#ff5f57]',
};

export default function OrdersPage() {
  const { activeShopId, refreshShopData, toast } = useApp();
  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [distributors, setDistributors] = useState([]);
  const [products, setProducts] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [orderDetails, setOrderDetails] = useState({}); // id -> decorated order
  const [loading, setLoading] = useState(true);
  const [receiveStock, setReceiveStock] = useState(true);

  const [waModalOrder, setWaModalOrder] = useState(null);
  const [waMessage, setWaMessage] = useState('');
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [newDistId, setNewDistId] = useState('');
  const [newItemProdId, setNewItemProdId] = useState('');
  const [newItemQty, setNewItemQty] = useState(12);

  const loadList = useCallback(async () => {
    if (!activeShopId) return;
    setLoading(true);
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : '';
      const [ordRes, distRes, prodRes] = await Promise.all([
        apiFetch(`/api/orders${qs}`),
        apiFetch('/api/distributors-lite'),
        apiFetch('/api/products'),
      ]);
      const list = ordRes.orders || [];
      setOrders(list);
      setDistributors(distRes.distributors || []);
      setProducts(prodRes.products || []);
      if (list.length && !openId) {
        const firstId = list[0].id;
        setOpenId(firstId);
        const det = await apiFetch(`/api/orders/${firstId}`);
        setOrderDetails((prev) => ({ ...prev, [firstId]: det.order }));
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [activeShopId, statusFilter, openId, toast]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const fetchDetail = async (id) => {
    const det = await apiFetch(`/api/orders/${id}`);
    setOrderDetails((prev) => ({ ...prev, [id]: det.order }));
    return det.order;
  };

  const toggleExpand = async (id) => {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    if (!orderDetails[id]) {
      await fetchDetail(id);
    }
  };

  const handleGenerate = async () => {
    try {
      const res = await apiFetch('/api/orders/generate', { method: 'POST', body: JSON.stringify({}) });
      toast(`Generated ${res.orders.length} draft restocking order(s).`);
      if (res.orders[0]) {
        setOpenId(res.orders[0].id);
        setOrderDetails((prev) => ({ ...prev, [res.orders[0].id]: res.orders[0] }));
      }
      await loadList();
      await refreshShopData();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const updateOrderItems = async (order, nextItems, nextDistributorId = order.distributor_id) => {
    if (!nextItems.length) {
      toast('An order needs at least 1 product (delete the order instead).', 'warning');
      return;
    }
    try {
      const res = await apiFetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          distributorId: nextDistributorId || null,
          notes: order.notes || '',
          message: null,
          items: nextItems.map((it) => ({
            productId: it.product_id,
            productName: it.product_name,
            quantity: Number(it.quantity),
            unitPrice: Number(it.unit_price),
            explanation: it.explanation,
          })),
        }),
      });
      setOrderDetails((prev) => ({ ...prev, [order.id]: res.order }));
      await loadList();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const transitionStatus = async (orderId, status) => {
    try {
      const res = await apiFetch(`/api/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, receiveStock }),
      });
      setOrderDetails((prev) => ({ ...prev, [orderId]: res.order }));
      await loadList();
      await refreshShopData();
      toast(`Order #${orderId} marked ${status}.`);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const deleteOrder = async (orderId) => {
    if (!window.confirm(`Delete order #${orderId}?`)) return;
    try {
      await apiFetch(`/api/orders/${orderId}`, { method: 'DELETE' });
      setOpenId(null);
      await loadList();
      await refreshShopData();
      toast(`Order #${orderId} deleted.`);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const openWaModal = async (orderId) => {
    const det = orderDetails[orderId] || (await fetchDetail(orderId));
    setWaModalOrder(det);
    setWaMessage(det.message || det.generatedMessage || '');
  };

  const saveEditedWaMessage = async () => {
    if (!waModalOrder) return;
    try {
      const res = await apiFetch(`/api/orders/${waModalOrder.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          distributorId: waModalOrder.distributor_id || null,
          notes: waModalOrder.notes || '',
          message: waMessage,
          items: waModalOrder.items.map((it) => ({
            productId: it.product_id,
            productName: it.product_name,
            quantity: Number(it.quantity),
            unitPrice: Number(it.unit_price),
            explanation: it.explanation,
          })),
        }),
      });
      setWaModalOrder(res.order);
      setOrderDetails((prev) => ({ ...prev, [waModalOrder.id]: res.order }));
      toast('Saved custom order message.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(waMessage);
      if (waModalOrder) {
        await apiFetch(`/api/orders/${waModalOrder.id}/handoff`, {
          method: 'POST',
          body: JSON.stringify({ channel: 'copy' }),
        });
      }
      toast('Order message copied to clipboard.');
    } catch {
      toast('Copy failed — select and copy manually.', 'error');
    }
  };

  const launchWhatsApp = async () => {
    if (!waModalOrder?.distributor_whatsapp) {
      toast('Assign a distributor with a WhatsApp number first.', 'warning');
      return;
    }
    const url = `https://wa.me/${waModalOrder.distributor_whatsapp}?text=${encodeURIComponent(waMessage)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    await apiFetch(`/api/orders/${waModalOrder.id}/handoff`, {
      method: 'POST',
      body: JSON.stringify({ channel: 'whatsapp_link' }),
    }).catch(() => {});
    toast('Opened WhatsApp chat with pre-filled message. Press Send inside WhatsApp to deliver.');
  };

  const createManualOrder = async (e) => {
    e.preventDefault();
    const prod = products.find((p) => String(p.id) === String(newItemProdId));
    if (!prod) {
      toast('Select a product.', 'warning');
      return;
    }
    try {
      const res = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          distributorId: newDistId ? Number(newDistId) : prod.distributor_id || null,
          items: [{ productId: prod.id, quantity: Number(newItemQty || 1) }],
        }),
      });
      setNewOrderOpen(false);
      setOpenId(res.order.id);
      setOrderDetails((prev) => ({ ...prev, [res.order.id]: res.order }));
      await loadList();
      toast(`Created draft order #${res.order.id}.`);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Smart Restocking Orders</h1>
          <p className="text-xs text-[#99959f]">
            Adjust quantities, switch distributors, track statuses, and open pre-filled WhatsApp orders.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadCsv('/api/orders/export.csv', 'sahayak-orders.csv')}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setNewDistId(distributors[0]?.id || '');
              setNewItemProdId(products[0]?.id || '');
              setNewOrderOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
          >
            <Plus className="h-4 w-4" />
            New Order
          </button>
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02] hover:bg-[#ff9c3c]"
          >
            <Sparkles className="h-4 w-4" />
            Auto-Generate from Stock
          </button>
        </div>
      </div>

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {['', 'draft', 'pending', 'sent', 'confirmed', 'delivered', 'cancelled'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`h-9 rounded-xl px-3.5 text-xs font-bold capitalize transition ${
              statusFilter === st ? 'bg-[#ff8a1e] text-[#1b0e02]' : 'bg-[#111115] text-[#99959f] hover:text-[#f5f1e8]'
            }`}
          >
            {st || 'All Orders'}
          </button>
        ))}
      </div>

      {loading && orders.length === 0 ? (
        <div className="h-48 animate-pulse rounded-2xl border border-white/10 bg-[#111115]" />
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#111115] p-12 text-center">
          <h3 className="text-base font-bold">No orders yet</h3>
          <p className="mt-1 text-xs text-[#99959f]">
            Click "Auto-Generate from Stock" to create distributor orders from your low-stock items.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => {
            const isOpen = openId === o.id;
            const det = orderDetails[o.id];
            const editable = det && ['draft', 'pending'].includes(det.status);

            return (
              <article key={o.id} className="overflow-hidden rounded-2xl border border-white/10 bg-[#111115]">
                <div
                  onClick={() => toggleExpand(o.id)}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-5 hover:bg-white/[0.02]"
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-bold">Order #{o.id}</h3>
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[o.status] || ''}`}>
                        {o.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#99959f]">
                      {o.distributor_name || 'Unassigned distributor'} · {o.item_count} item(s) ·{' '}
                      {formatShortDate(o.created_at)}
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <strong className="font-display text-lg font-bold">{formatInr(o.total)}</strong>
                    <ChevronDown className={`h-4 w-4 text-[#99959f] transition ${isOpen ? 'rotate-180' : ''}`} />
                  </div>
                </div>

                {isOpen && det && (
                  <div className="border-t border-white/10 p-5 space-y-4">
                    {/* Distributor selector + Min order warning */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold uppercase text-[#99959f]">Distributor:</span>
                        <select
                          disabled={!editable}
                          value={det.distributor_id || ''}
                          onChange={(e) =>
                            updateOrderItems(det, det.items, e.target.value ? Number(e.target.value) : null)
                          }
                          className="h-9 rounded-xl border border-white/15 bg-[#18181e] px-3 text-xs outline-none disabled:opacity-60"
                        >
                          <option value="">Select distributor…</option>
                          {distributors.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} (+{d.whatsapp})
                            </option>
                          ))}
                        </select>
                      </div>

                      {det.belowMinimum && (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#ffc044]/30 bg-[#ffc044]/10 px-3 py-1.5 text-xs text-[#ffd77a]">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Below distributor minimum order ({formatInr(det.min_order_value)})
                        </div>
                      )}
                    </div>

                    {/* Items list */}
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#18181e] px-4">
                      {det.items.map((it, idx) => (
                        <div key={it.id} className="grid gap-3 py-3.5 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-[#f5f1e8]">{it.product_name}</span>
                              {it.godown_override && (
                                <span className="rounded bg-[#F59E0B]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#F59E0B]">
                                  Godown Stock (0)
                                </span>
                              )}
                              {Number(it.free_qty) > 0 && (
                                <span className="rounded bg-[#10B981]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#10B981]">
                                  +{it.free_qty} FREE ({it.scheme_label || 'Scheme'})
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#99959f]">
                              Rate: ₹{Number(it.unit_price || 0).toFixed(2)} {it.explanation ? `· ${it.explanation}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center rounded-xl border border-white/10 bg-[#111115]">
                            <button
                              type="button"
                              disabled={!editable || it.quantity <= 1}
                              onClick={() => {
                                const step = it.pack_size || 1;
                                const next = det.items.map((x, i) =>
                                  i === idx ? { ...x, quantity: Math.max(1, x.quantity - step) } : x
                                );
                                updateOrderItems(det, next);
                              }}
                              className="h-8 w-8 text-xs font-bold hover:text-[#ff8a1e] disabled:opacity-35"
                            >
                              −
                            </button>
                            <span className="w-12 text-center text-xs font-bold">{it.quantity}</span>
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => {
                                const step = it.pack_size || 1;
                                const next = det.items.map((x, i) =>
                                  i === idx ? { ...x, quantity: x.quantity + step } : x
                                );
                                updateOrderItems(det, next);
                              }}
                              className="h-8 w-8 text-xs font-bold hover:text-[#ff8a1e] disabled:opacity-35"
                            >
                              +
                            </button>
                          </div>

                          <div className="text-right text-xs font-bold">
                            {formatInr(it.unit_price * it.quantity)}
                          </div>

                          {editable && det.items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => updateOrderItems(det, det.items.filter((_, i) => i !== idx))}
                              className="rounded-lg p-1.5 text-[#ff5f57] hover:bg-[#ff5f57]/10"
                              title="Remove item"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Footer actions */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openWaModal(det.id)}
                          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#00d47e] px-4 text-xs font-bold text-[#00180e] hover:opacity-90"
                        >
                          <MessageSquare className="h-4 w-4" />
                          WhatsApp Order Preview
                        </button>

                        {det.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => transitionStatus(det.id, 'pending')}
                            className="h-10 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
                          >
                            Save as Pending
                          </button>
                        )}
                        {['draft', 'pending'].includes(det.status) && (
                          <button
                            type="button"
                            onClick={() => transitionStatus(det.id, 'sent')}
                            className="h-10 rounded-xl border border-[#5794ff]/35 bg-[#5794ff]/15 px-3.5 text-xs font-bold text-[#8cb5ff]"
                          >
                            Mark Sent
                          </button>
                        )}
                        {det.status === 'sent' && (
                          <button
                            type="button"
                            onClick={() => transitionStatus(det.id, 'confirmed')}
                            className="h-10 rounded-xl border border-[#00d47e]/35 bg-[#00d47e]/15 px-3.5 text-xs font-bold text-[#00d47e]"
                          >
                            Mark Confirmed
                          </button>
                        )}
                        {['sent', 'confirmed'].includes(det.status) && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => transitionStatus(det.id, 'delivered')}
                              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#ff8a1e] px-3.5 text-xs font-bold text-[#1b0e02]"
                            >
                              <Check className="h-4 w-4" />
                              Mark Delivered
                            </button>
                            <label className="flex items-center gap-1.5 text-[11px] text-[#99959f]">
                              <input
                                type="checkbox"
                                checked={receiveStock}
                                onChange={(e) => setReceiveStock(e.target.checked)}
                                className="accent-[#00d47e]"
                              />
                              Add to stock
                            </label>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {['draft', 'pending', 'sent', 'confirmed'].includes(det.status) && (
                          <button
                            type="button"
                            onClick={() => transitionStatus(det.id, 'cancelled')}
                            className="h-9 rounded-xl border border-[#ff5f57]/25 px-3 text-xs font-bold text-[#ff5f57] hover:bg-[#ff5f57]/10"
                          >
                            Cancel Order
                          </button>
                        )}
                        {['draft', 'cancelled'].includes(det.status) && (
                          <button
                            type="button"
                            onClick={() => deleteOrder(det.id)}
                            className="h-9 rounded-xl border border-white/15 px-3 text-xs font-bold text-[#99959f] hover:text-[#ff5f57]"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* WhatsApp Preview Modal */}
      <Modal
        open={Boolean(waModalOrder)}
        onClose={() => setWaModalOrder(null)}
        title="WhatsApp Order Handoff"
        subtitle="Opening WhatsApp pre-fills this message for the distributor — you still press Send inside WhatsApp."
        maxWidth="max-w-lg"
      >
        {waModalOrder && (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-[#18181e] p-3 text-xs">
              Distributor:{' '}
              <strong className="text-[#f5f1e8]">
                {waModalOrder.distributor_name || 'Not assigned'}
              </strong>{' '}
              {waModalOrder.distributor_whatsapp && (
                <span className="text-[#00d47e]">(+{waModalOrder.distributor_whatsapp})</span>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label className="font-bold uppercase text-[#99959f]">Order Message (Editable)</label>
                <button
                  type="button"
                  onClick={() => setWaMessage(waModalOrder.generatedMessage || '')}
                  className="text-[11px] font-semibold text-[#ff8a1e] hover:underline"
                >
                  Reset to auto-generated
                </button>
              </div>
              <textarea
                rows={11}
                value={waMessage}
                onChange={(e) => setWaMessage(e.target.value)}
                className="w-full rounded-xl border border-[#00d47e]/25 bg-[#0d1d17] p-3.5 font-mono text-xs leading-relaxed text-[#cde7d9] outline-none focus:border-[#00d47e]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={copyMessage}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Message
                </button>
                {['draft', 'pending'].includes(waModalOrder.status) && (
                  <button
                    type="button"
                    onClick={saveEditedWaMessage}
                    className="h-10 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold hover:bg-white/10"
                  >
                    Save Text
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {waModalOrder.distributor_whatsapp ? (
                  <a
                    href={`https://wa.me/${waModalOrder.distributor_whatsapp}?text=${encodeURIComponent(waMessage)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      apiFetch(`/api/orders/${waModalOrder.id}/handoff`, {
                        method: 'POST',
                        body: JSON.stringify({ channel: 'whatsapp_link' }),
                      }).catch(() => {});
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#10B981] px-4 text-xs font-bold text-[#00180e] hover:opacity-90"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open WhatsApp Chat
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={launchWhatsApp}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#10B981] px-4 text-xs font-bold text-[#00180e] hover:opacity-90"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open WhatsApp Chat
                  </button>
                )}

                {['draft', 'pending'].includes(waModalOrder.status) && (
                  <button
                    type="button"
                    onClick={async () => {
                      await transitionStatus(waModalOrder.id, 'sent');
                      setWaModalOrder(null);
                    }}
                    className="h-10 rounded-xl bg-[#ff8a1e] px-3.5 text-xs font-bold text-[#1b0e02]"
                  >
                    I Sent It → Mark Sent
                  </button>
                )}

                {waModalOrder.cloudApiAvailable && ['draft', 'pending'].includes(waModalOrder.status) && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/orders/${waModalOrder.id}/send-cloud`, { method: 'POST' });
                        toast('Sent via WhatsApp Business Cloud API!');
                        setWaModalOrder(null);
                        await loadList();
                      } catch (err) {
                        toast(err.message, 'error');
                      }
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#5794ff] px-3.5 text-xs font-bold text-white"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send via Cloud API
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* New Manual Order Modal */}
      <Modal
        open={newOrderOpen}
        onClose={() => setNewOrderOpen(false)}
        title="Create New Draft Order"
        maxWidth="max-w-md"
      >
        <form onSubmit={createManualOrder} className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Product</label>
            <select
              value={newItemProdId}
              onChange={(e) => setNewItemProdId(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock: {p.current_stock})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Distributor</label>
            <select
              value={newDistId}
              onChange={(e) => setNewDistId(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
            >
              <option value="">Unassigned</option>
              {distributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-bold uppercase text-[#99959f]">Quantity</label>
            <input
              type="number"
              min={1}
              value={newItemQty}
              onChange={(e) => setNewItemQty(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] px-3 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewOrderOpen(false)} className="h-10 rounded-xl border border-white/15 px-4 font-bold">
              Cancel
            </button>
            <button type="submit" className="h-10 rounded-xl bg-[#ff8a1e] px-5 font-bold text-[#1b0e02]">
              Create Draft
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
