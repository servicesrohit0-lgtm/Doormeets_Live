import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';

// IMAGE_CONSULTANT booking, consultant side. The customer booked only the consultation; once the
// consultant has reached the home they confirm which catalog products suit it. The customer then
// sees exactly this list on their booking and can order it. After that the consultant confirms and
// delivers the order here. Backend: controllers/bookingControllers/consultantProductFlowController.js
const VISITED_STATUSES = ['visited', 'in_progress', 'work_done', 'work_done_submitted', 'final_settlement', 'completed'];

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const ORDER_LABEL = {
  awaiting_customer: 'Final bill sent - waiting for customer',
  awaiting_payment: 'Customer selected online payment',
  cash_pending: 'Customer confirmed - collect cash now',
  paid: 'Paid online - products booked',
  cash_collected: 'Cash collected - products booked',
  declined: 'No items booked - consultation only',
  cancelled: 'No items booked - consultation only'
};

export default function ConsultantProductRecommendation({ booking, onChanged }) {
  const rec = booking?.consultantRecommendation;
  const orderStatus = rec?.order?.status || 'none';
  const hasSent = !!(rec && rec.items && rec.items.length > 0);
  const locked = hasSent && ['awaiting_payment', 'cash_pending', 'paid', 'cash_collected'].includes(orderStatus);

  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(false);
  const [qty, setQty] = useState({}); // productId -> quantity (0 / missing = not chosen)
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [updating, setUpdating] = useState(false);

  const visited = VISITED_STATUSES.includes(booking?.status);
  const isImageBased = booking?.serviceId?.serviceType === 'image_base' || booking?.serviceType === 'image_base';
  const categoryId = booking?.categoryId?._id || booking?.categoryId;
  const zoneId = booking?.zoneId?._id || booking?.zoneId;
  const consultationOnly = ['declined', 'cancelled'].includes(orderStatus) && !!rec?.submittedAt;
  const showPicker = visited && !locked && !consultationOnly && (!hasSent || editing);

  useEffect(() => {
    if (!showPicker || !categoryId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const res = await api.get('/public/consultant-page', { params: { categoryId, zoneId: zoneId || undefined } });
        if (!cancelled) {
          const data = res.data?.data || {};
          const setLine = Number(data.page?.setPrice) > 0 ? [{
            _id: '__complete_set__',
            isSet: true,
            name: data.page?.setTitle || 'Complete set',
            price: Number(data.page.setPrice) || 0,
            images: data.page?.setImages?.[0] ? [{ url: data.page.setImages[0] }] : []
          }] : [];
          setCatalog([...setLine, ...(data.products || [])]);
        }
      } catch {
        if (!cancelled) toast.error('Could not load the product catalog');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [showPicker, categoryId, zoneId]);

  // Start from the products the customer picked while booking. The consultant may remove these,
  // change quantities, or add other products before sending the final list back to the customer.
  useEffect(() => {
    if (!showPicker || hasSent || catalog.length === 0) return;
    setQty((current) => {
      if (Object.keys(current).length > 0) return current;
      const customerChoices = Array.isArray(booking?.selectedConsultantProducts)
        ? booking.selectedConsultantProducts
        : [];
      const choseCompleteSet = customerChoices.some((p) => p?.isSet === true);
      if (choseCompleteSet) {
        const original = customerChoices.find((p) => p?.isSet === true);
        return { __complete_set__: original?.quantity || 1 };
      }
      return Object.fromEntries(
        customerChoices
          .map((p) => p?.isSet ? '__complete_set__' : String(p?.productId?._id || p?.productId || ''))
          .filter(Boolean)
          .map((id) => {
            const original = customerChoices.find((p) => p?.isSet ? id === '__complete_set__' : String(p?.productId?._id || p?.productId) === id);
            return [id, original?.quantity || 1];
          })
      );
    });
  }, [showPicker, hasSent, catalog, booking?.selectedConsultantProducts]);

  // Start the picker from what was already sent, so editing is not starting from zero.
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

  const bump = (id, delta) => setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(99, (q[id] || 0) + delta)) }));

  const send = async () => {
    if (chosen.length === 0) { toast.error('Choose at least one product'); return; }
    try {
      setSending(true);
      const res = await api.post(`/vendors/bookings/${booking._id || booking.id}/consultant-products`, {
        items: chosen.map((p) => ({ isSet: p.isSet === true, productId: p.isSet ? undefined : p._id, quantity: p.quantity })),
        note
      });
      toast.success(res.data?.message || 'Sent to the customer');
      setEditing(false);
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not send the recommendation');
    } finally {
      setSending(false);
    }
  };

  const completeWithoutProducts = async () => {
    if (!window.confirm('Complete this consultation without booking any products?')) return;
    try {
      setSending(true);
      const res = await api.post(`/vendors/bookings/${booking._id || booking.id}/consultant-products`, {
        items: [],
        note,
        completeWithoutProducts: true
      });
      toast.success(res.data?.message || 'Consultation completed');
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not complete the consultation');
    } finally {
      setSending(false);
    }
  };

  const setOrder = async (status) => {
    try {
      setUpdating(true);
      const res = await api.put(`/vendors/bookings/${booking._id || booking.id}/product-order/status`, { status });
      toast.success(res.data?.message || 'Updated');
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update the order');
    } finally {
      setUpdating(false);
    }
  };

  // This product-finalisation workflow belongs exclusively to IMAGE_BASED services.
  if (!isImageBased) return null;
  if (!visited && !hasSent) return null;

  return (
    <div className="bg-white border border-purple-100 rounded-2xl p-5 mb-6 shadow-sm space-y-4">
      <div>
        <h3 className="text-sm font-bold text-gray-900">Products for this customer</h3>
        <p className="text-xs text-gray-500 mt-0.5">
          After checking the home, choose the products that suit it. The customer sees this list and can order it.
        </p>
      </div>

      {!hasSent && booking?.selectedConsultantProducts?.length > 0 && (
        <div className="rounded-xl border border-blue-100 bg-blue-50 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Customer&apos;s initial selection</p>
          <p className="mt-1 text-xs text-blue-900">
            {booking.selectedConsultantProducts.map((p) => p.name).filter(Boolean).join(', ')}
          </p>
        </div>
      )}

      {consultationOnly && (
        <p className="text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
          No items booked - consultation only
        </p>
      )}

      {hasSent && !showPicker && (
        <div className="space-y-2">
          <div className="space-y-1.5">
            {rec.items.map((p, i) => (
              <div key={i} className="flex items-center gap-2 bg-purple-50 border border-purple-100 rounded-xl p-2.5">
                {p.image ? <img src={p.image} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" /> : null}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-gray-800 truncate">{p.name}</p>
                  <p className="text-[11px] text-gray-500">Qty {p.quantity} x {inr(p.price)}</p>
                </div>
                <span className="text-xs font-bold text-gray-900">{inr(p.price * p.quantity)}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-between text-sm font-bold text-gray-900">
            <span>Total</span><span>{inr(rec.itemsTotal)}</span>
          </div>
          {rec.note ? <p className="text-xs text-gray-500 italic">Your note: {rec.note}</p> : null}

          <p className="text-xs font-semibold text-purple-700 bg-purple-50 border border-purple-100 rounded-lg px-3 py-2">
            {orderStatus === 'none' ? 'Sent - waiting for the customer to order' : (ORDER_LABEL[orderStatus] || orderStatus)}
          </p>

          {orderStatus === 'cash_pending' && (
            <div className="flex gap-2">
              <button type="button" disabled={updating} onClick={() => setOrder('cash_collected')} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-60">
                Cash received {inr(rec.order?.total)} & complete
              </button>
              <button type="button" disabled={updating} onClick={() => setOrder('cancelled')} className="px-4 py-2.5 rounded-xl bg-red-50 text-red-600 text-xs font-bold disabled:opacity-60">Cancel</button>
            </div>
          )}
          {!locked && !consultationOnly && (
            <button type="button" onClick={() => setEditing(true)} className="text-xs font-bold text-purple-700 underline">Change the list</button>
          )}
        </div>
      )}

      {showPicker && (
        <div className="space-y-3">
          {loading ? (
            <p className="text-xs text-gray-400 py-4 text-center">Loading catalog…</p>
          ) : catalog.length === 0 ? (
            <p className="text-xs text-gray-500 py-4 text-center border border-dashed border-gray-300 rounded-xl">
              No products are available in this customer&apos;s zone.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 max-h-80 overflow-y-auto pr-1">
              {catalog.map((p) => {
                const n = qty[p._id] || 0;
                return (
                  <div key={p._id} className={`flex items-center gap-3 rounded-xl border p-2.5 ${n > 0 ? 'border-purple-300 bg-purple-50' : 'border-gray-200 bg-white'}`}>
                    {p.images?.[0]?.url ? <img src={p.images[0].url} alt="" className="w-11 h-11 rounded-lg object-cover shrink-0" /> : <div className="w-11 h-11 rounded-lg bg-gray-100 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-gray-800 truncate">{p.name}</p>
                      <p className="text-[11px] text-gray-500">{Number(p.price) > 0 ? inr(p.price) : 'Included'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button type="button" onClick={() => bump(p._id, -1)} disabled={n === 0} className="w-7 h-7 rounded-full border border-gray-300 text-sm font-bold disabled:opacity-30">-</button>
                      <span className="w-5 text-center text-sm font-bold">{n}</span>
                      <button type="button" onClick={() => bump(p._id, 1)} className="w-7 h-7 rounded-full bg-purple-600 text-white text-sm font-bold">+</button>
                    </div>
                  </div>
                );
              })}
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
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-gray-900">{chosen.length} selected · {inr(total)}</span>
            <div className="flex gap-2">
              {editing && (
                <button type="button" onClick={() => setEditing(false)} className="px-3 py-2 rounded-xl bg-gray-100 text-xs font-bold text-gray-600">Cancel</button>
              )}
              <button type="button" onClick={send} disabled={sending || chosen.length === 0} className="px-4 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold disabled:opacity-50">
                {sending ? 'Sending…' : 'Send Final Bill'}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={completeWithoutProducts}
            disabled={sending}
            className="w-full py-2 rounded-xl border border-gray-300 text-gray-600 text-xs font-bold disabled:opacity-50"
          >
            No suitable products - complete consultation only
          </button>
        </div>
      )}
    </div>
  );
}
