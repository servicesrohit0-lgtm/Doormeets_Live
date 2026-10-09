import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';

// IMAGE_CONSULTANT booking, consultant side.
// The customer booked only the consultation for a category. After reaching the home the consultant
// sees EVERY product of that category (zone prices), adds / removes items and sets quantities as the
// customer wants, then taps "Generate Final Bill". The customer confirms on their booking and pays
// online or in cash. If they do not want anything the booking closes as "consultation only".
// Backend: controllers/bookingControllers/consultantProductFlowController.js
const VISITED_STATUSES = ['visited', 'in_progress', 'work_done', 'work_done_submitted', 'final_settlement', 'completed'];

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const ORDER_STAGE = {
  awaiting_customer: { tone: 'amber', title: 'Final bill sent', text: 'Waiting for the customer to confirm.' },
  awaiting_payment: { tone: 'amber', title: 'Customer is paying online', text: 'Payment is in progress on the customer app.' },
  cash_pending: { tone: 'blue', title: 'Collect cash', text: 'Customer confirmed the items and chose cash.' },
  paid: { tone: 'green', title: 'Paid online', text: 'Items booked. Booking completed.' },
  cash_collected: { tone: 'green', title: 'Cash collected', text: 'Items booked. Booking completed.' },
  declined: { tone: 'gray', title: 'No items booked', text: 'Consultation only.' },
  cancelled: { tone: 'gray', title: 'No items booked', text: 'Consultation only.' }
};
const TONES = {
  amber: 'bg-amber-50 border-amber-200 text-amber-800',
  blue: 'bg-blue-50 border-blue-200 text-blue-800',
  green: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  gray: 'bg-gray-50 border-gray-200 text-gray-700'
};

export default function ConsultantProductRecommendation({ booking, onChanged }) {
  const rec = booking?.consultantRecommendation;
  const orderStatus = rec?.order?.status || 'none';
  const hasSent = !!(rec && rec.items && rec.items.length > 0);
  const locked = hasSent && ['awaiting_payment', 'cash_pending', 'paid', 'cash_collected'].includes(orderStatus);
  const consultationOnly = ['declined', 'cancelled'].includes(orderStatus) && !!rec?.submittedAt;

  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(false);
  const [qty, setQty] = useState({}); // productId -> quantity
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const visited = VISITED_STATUSES.includes(booking?.status);
  const isImageBased = booking?.serviceId?.serviceType === 'image_base' || booking?.serviceType === 'image_base';
  const categoryId = booking?.categoryId?._id || booking?.categoryId;
  const zoneId = booking?.zoneId?._id || booking?.zoneId;
  const bookingId = booking?._id || booking?.id;
  const showPicker = visited && !locked && !consultationOnly && (!hasSent || editing);

  useEffect(() => {
    if (!showPicker || !categoryId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        // includeInterior: Master Product -> Product -> Element catalog consultations book on this category too.
        const res = await api.get('/public/consultant-page', { params: { categoryId, zoneId: zoneId || undefined, includeInterior: '1' } });
        if (cancelled) return;
        const data = res.data?.data || {};
        const setLine = Number(data.page?.setPrice) > 0 ? [{
          _id: '__complete_set__',
          isSet: true,
          name: data.page?.setTitle || 'Complete set',
          price: Number(data.page.setPrice) || 0,
          images: data.page?.setImages?.[0] ? [{ url: data.page.setImages[0] }] : []
        }] : [];
        setCatalog([...setLine, ...(data.products || [])]);
      } catch {
        if (!cancelled) toast.error('Could not load the product catalog');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [showPicker, categoryId, zoneId]);

  // Editing an already sent bill starts from its items.
  useEffect(() => {
    if (editing && hasSent) {
      const next = {};
      rec.items.forEach((i) => { next[i.isSet ? '__complete_set__' : String(i.productId)] = i.quantity || 1; });
      setQty(next);
      setNote(rec.note || '');
    }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = useMemo(
    () => catalog.filter((p) => (qty[p._id] || 0) > 0).map((p) => ({ ...p, quantity: qty[p._id] })),
    [catalog, qty]
  );
  const total = chosen.reduce((s, p) => s + (Number(p.price) || 0) * p.quantity, 0);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? catalog.filter((p) => String(p.name || '').toLowerCase().includes(q)) : catalog;
  }, [catalog, search]);

  const bump = (id, delta) => setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(99, (q[id] || 0) + delta)) }));

  const sendBill = async () => {
    if (chosen.length === 0) { toast.error('Add at least one item to the bill'); return; }
    if (!window.confirm(`Send the final bill of ${inr(total)} (${chosen.length} item${chosen.length > 1 ? 's' : ''}) to the customer?`)) return;
    try {
      setBusy(true);
      const res = await api.post(`/vendors/bookings/${bookingId}/consultant-products`, {
        items: chosen.map((p) => ({ isSet: p.isSet === true, productId: p.isSet ? undefined : p._id, quantity: p.quantity })),
        note
      });
      toast.success(res.data?.message || 'Final bill sent to the customer');
      setEditing(false);
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not send the final bill');
    } finally {
      setBusy(false);
    }
  };

  const completeWithoutProducts = async () => {
    if (!window.confirm('Close this booking as consultation only? No items will be billed.')) return;
    try {
      setBusy(true);
      const res = await api.post(`/vendors/bookings/${bookingId}/consultant-products`, { items: [], note, completeWithoutProducts: true });
      toast.success(res.data?.message || 'Consultation completed');
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not complete the consultation');
    } finally {
      setBusy(false);
    }
  };

  const setOrder = async (status) => {
    if (status === 'cash_collected' && !window.confirm(`Confirm you received ${inr(rec?.order?.total)} in cash?`)) return;
    try {
      setBusy(true);
      const res = await api.put(`/vendors/bookings/${bookingId}/product-order/status`, { status });
      toast.success(res.data?.message || 'Updated');
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update the order');
    } finally {
      setBusy(false);
    }
  };

  if (!isImageBased) return null;
  if (!visited && !hasSent) return null;

  const stage = ORDER_STAGE[orderStatus];

  return (
    <div className="bg-white border border-indigo-100 rounded-2xl mb-6 shadow-sm overflow-hidden">
      <div className="px-4 py-3 bg-gradient-to-r from-[#0F2444] to-[#1e3a8a] text-white">
        <h3 className="text-sm font-bold">Site visit · Items &amp; final bill</h3>
        <p className="text-[11px] text-white/70 mt-0.5">
          {showPicker
            ? 'Add what the customer wants from this category, set quantities, then generate the final bill.'
            : 'Bill status for this customer.'}
        </p>
      </div>

      <div className="p-4 space-y-4">
        {stage && (
          <div className={`rounded-xl border px-3 py-2.5 ${TONES[stage.tone]}`}>
            <p className="text-xs font-bold">{stage.title}</p>
            <p className="text-[11px] mt-0.5">{stage.text}</p>
          </div>
        )}

        {hasSent && !showPicker && (
          <div className="space-y-2">
            <div className="rounded-xl border border-gray-100 divide-y divide-gray-100">
              {rec.items.map((p, i) => (
                <div key={i} className="flex items-center gap-2.5 p-2.5">
                  {p.image ? <img src={p.image} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" /> : <div className="w-10 h-10 rounded-lg bg-gray-100 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-gray-800 truncate">{p.name}</p>
                    <p className="text-[11px] text-gray-500">{p.quantity} × {inr(p.price)}</p>
                  </div>
                  <span className="text-xs font-bold text-gray-900">{inr(p.price * p.quantity)}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-sm font-bold text-gray-900 px-1">
              <span>Final bill</span><span>{inr(rec.itemsTotal)}</span>
            </div>
            {rec.note ? <p className="text-xs text-gray-500 italic px-1">Note: {rec.note}</p> : null}

            {orderStatus === 'cash_pending' && (
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={busy} onClick={() => setOrder('cash_collected')} className="flex-1 py-3 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-60">
                  Cash received {inr(rec.order?.total)} · Complete
                </button>
                <button type="button" disabled={busy} onClick={() => setOrder('cancelled')} className="px-4 py-3 rounded-xl bg-red-50 text-red-600 text-xs font-bold disabled:opacity-60">Cancel</button>
              </div>
            )}
            {!locked && !consultationOnly && (
              <button type="button" onClick={() => setEditing(true)} className="text-xs font-bold text-indigo-700 underline px-1">Edit the bill</button>
            )}
          </div>
        )}

        {showPicker && (
          <div className="space-y-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items..."
              className="w-full border border-gray-200 bg-gray-50 rounded-xl px-3.5 py-2.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-300"
            />
            {loading ? (
              <p className="text-xs text-gray-400 py-6 text-center">Loading items…</p>
            ) : catalog.length === 0 ? (
              <p className="text-xs text-gray-500 py-6 text-center border border-dashed border-gray-300 rounded-xl">
                No items are available in this customer&apos;s zone.
              </p>
            ) : (
              <div className="max-h-[26rem] overflow-y-auto rounded-2xl border border-gray-200 bg-white divide-y divide-gray-100 shadow-sm">
                {visible.map((p) => {
                  const n = qty[p._id] || 0;
                  return (
                    <div key={p._id} className={`flex items-center gap-3 p-3 transition-colors ${n > 0 ? 'bg-indigo-50/40' : 'bg-white'}`}>
                      {p.images?.[0]?.url
                        ? <img src={p.images[0].url} alt="" className="w-[72px] h-[60px] rounded-xl object-cover shrink-0" />
                        : <div className="w-[72px] h-[60px] rounded-xl bg-gray-100 shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-900 leading-tight">{p.name}</p>
                        {p.isSet && <span className="inline-block mt-0.5 text-[9px] font-bold uppercase tracking-wide text-indigo-700 bg-indigo-100 rounded px-1.5 py-0.5">Complete set</span>}
                        <p className="text-sm font-bold text-gray-800 mt-1">{Number(p.price) > 0 ? inr(p.price) : 'Included'}</p>
                      </div>
                      <div className="inline-flex items-stretch h-9 rounded-xl border border-gray-300 bg-gray-50 overflow-hidden shrink-0 divide-x divide-gray-300">
                        <button type="button" aria-label="Decrease" disabled={n === 0} onClick={() => bump(p._id, -1)} className="w-9 flex items-center justify-center text-lg font-bold text-gray-800 hover:bg-gray-100 active:bg-gray-200 disabled:opacity-30 disabled:hover:bg-gray-50 transition-colors">−</button>
                        <span className="w-9 flex items-center justify-center bg-white text-sm font-bold text-gray-900 tabular-nums">{n}</span>
                        <button type="button" aria-label="Increase" onClick={() => bump(p._id, 1)} className="w-9 flex items-center justify-center text-lg font-bold text-gray-800 hover:bg-gray-100 active:bg-gray-200 transition-colors">+</button>
                      </div>
                    </div>
                  );
                })}
                {visible.length === 0 && <p className="text-xs text-gray-400 text-center py-4">No item matches your search.</p>}
              </div>
            )}

            {chosen.length > 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm">
                <div className="flex items-center justify-between px-3.5 py-2 bg-gray-50 border-b border-gray-200">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Bill preview</p>
                  <span className="text-[11px] font-semibold text-gray-500">{chosen.length} item{chosen.length > 1 ? 's' : ''}</span>
                </div>
                <div className="divide-y divide-dashed divide-gray-200">
                  {chosen.map((p) => (
                    <div key={p._id} className="flex items-center gap-2 px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-gray-900 truncate">{p.name}</p>
                        <p className="text-[11px] text-gray-500">{p.quantity} × {inr(p.price)}</p>
                      </div>
                      <span className="text-xs font-bold text-gray-900 shrink-0">{inr((Number(p.price) || 0) * p.quantity)}</span>
                      <button type="button" aria-label="Remove item" onClick={() => setQty((q) => ({ ...q, [p._id]: 0 }))} className="w-6 h-6 rounded-full bg-red-50 text-red-500 text-xs font-bold flex items-center justify-center hover:bg-red-100 shrink-0">×</button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between px-3.5 py-3 bg-[#0F2444] text-white">
                  <span className="text-xs font-semibold uppercase tracking-wide text-white/80">Total payable</span>
                  <span className="text-lg font-extrabold">{inr(total)}</span>
                </div>
              </div>
            )}

            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Note for the customer (optional) - size, placement, finish"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs"
            />

            <button
              type="button"
              onClick={sendBill}
              disabled={busy || chosen.length === 0}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-700 hover:to-emerald-600 text-white text-sm font-bold shadow-md shadow-emerald-600/20 active:scale-[0.99] transition-all disabled:opacity-50 disabled:shadow-none"
            >
              {busy ? 'Sending…' : `Generate Final Bill${chosen.length ? ` · ${inr(total)}` : ''}`}
            </button>
            <div className="flex gap-2">
              {editing && (
                <button type="button" onClick={() => setEditing(false)} className="px-4 py-2.5 rounded-xl bg-gray-100 text-xs font-bold text-gray-600">Cancel</button>
              )}
              <button
                type="button"
                onClick={completeWithoutProducts}
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl border border-gray-300 text-gray-600 text-xs font-bold disabled:opacity-50"
              >
                Customer wants no items · Close as consultation only
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
