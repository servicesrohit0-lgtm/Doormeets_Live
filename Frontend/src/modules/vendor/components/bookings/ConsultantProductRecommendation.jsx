import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';

// IMAGE_CONSULTANT booking, consultant side ("Site visit" card under Visited Site).
// After reaching the home the consultant opens the Final Bill page (every Master Product -> Product ->
// Element with prices), picks what the customer wants and generates the final bill. The customer and
// admin see that bill; the consultant just marks Work Done here. Nothing else is tracked.
// Backend: controllers/bookingControllers/consultantProductFlowController.js
const VISITED_STATUSES = ['visited', 'in_progress', 'work_done', 'work_done_submitted', 'final_settlement', 'completed'];

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// Bills made before the Final Bill page existed went through customer confirmation / payment.
const LEGACY_STAGE = {
  awaiting_customer: { tone: 'amber', title: 'Final bill sent', text: 'Waiting for the customer to confirm.' },
  awaiting_payment: { tone: 'amber', title: 'Customer is paying online', text: 'Payment is in progress on the customer app.' },
  cash_pending: { tone: 'blue', title: 'Collect cash', text: 'Customer confirmed the items and chose cash.' },
  paid: { tone: 'green', title: 'Paid online', text: 'Items booked. Booking completed.' },
  cash_collected: { tone: 'green', title: 'Cash collected', text: 'Items booked. Booking completed.' },
  declined: { tone: 'gray', title: 'No items billed', text: 'Consultation only.' },
  cancelled: { tone: 'gray', title: 'No items billed', text: 'Consultation only.' }
};
const TONES = {
  amber: 'bg-amber-50 border-amber-200 text-amber-800',
  blue: 'bg-blue-50 border-blue-200 text-blue-800',
  green: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  gray: 'bg-gray-50 border-gray-200 text-gray-700'
};

export default function ConsultantProductRecommendation({ booking, onChanged }) {
  const navigate = useNavigate();
  const rec = booking?.consultantRecommendation;
  const orderStatus = rec?.order?.status || 'none';
  const isFinalBill = rec?.mode === 'final_bill';
  const hasSent = !!(rec && rec.items && rec.items.length > 0);
  const done = booking?.status === 'completed';
  const legacyLocked = hasSent && !isFinalBill && ['cash_pending', 'paid', 'cash_collected'].includes(orderStatus);
  const consultationOnly = ['declined', 'cancelled'].includes(orderStatus) && !!rec?.submittedAt;
  const [busy, setBusy] = useState(false);

  const visited = VISITED_STATUSES.includes(booking?.status);
  const isImageBased = booking?.serviceId?.serviceType === 'image_base' || booking?.serviceType === 'image_base';
  const bookingId = booking?._id || booking?.id;
  const billPage = `/vendor/booking/${bookingId}/final-bill`;

  // The bill grouped Master Product > Product, in the order the lines were added.
  const groups = useMemo(() => {
    const map = new Map();
    (rec?.items || []).forEach((i) => {
      const k = `${i.masterTitle || ''}›${i.productTitle || ''}`;
      if (!map.has(k)) map.set(k, { master: i.masterTitle, product: i.productTitle, items: [] });
      map.get(k).items.push(i);
    });
    return Array.from(map.values());
  }, [rec]);

  const post = async (url, body, okMessage) => {
    try {
      setBusy(true);
      const res = await api.post(url, body);
      toast.success(res.data?.message || okMessage);
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const workDone = () => {
    if (!window.confirm('Mark Work Done? The booking will be completed.')) return;
    post(`/vendors/bookings/${bookingId}/final-bill/work-done`, {}, 'Work done. Booking completed.');
  };
  const consultationOnlyClose = () => {
    if (!window.confirm('Close this booking as consultation only? No items will be billed.')) return;
    post(`/vendors/bookings/${bookingId}/consultant-products`, { items: [], completeWithoutProducts: true }, 'Consultation completed');
  };
  const cashReceived = async () => {
    if (!window.confirm(`Confirm you received ${inr(rec?.order?.total)} in cash?`)) return;
    try {
      setBusy(true);
      const res = await api.put(`/vendors/bookings/${bookingId}/product-order/status`, { status: 'cash_collected' });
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

  const stage = !isFinalBill ? LEGACY_STAGE[orderStatus] : null;
  const canEdit = !done && !consultationOnly && !legacyLocked;

  return (
    <div className="bg-white border border-indigo-100 rounded-2xl mb-6 shadow-sm overflow-hidden">
      <div className="px-4 py-3 bg-gradient-to-r from-[#0F2444] to-[#1e3a8a] text-white">
        <h3 className="text-sm font-bold">Site visit · Items &amp; final bill</h3>
        <p className="text-[11px] text-white/70 mt-0.5">
          {hasSent ? 'Final bill for this customer.' : 'Pick the items the customer wants and generate the final bill.'}
        </p>
      </div>

      <div className="p-4 space-y-4">
        {stage && (
          <div className={`rounded-xl border px-3 py-2.5 ${TONES[stage.tone]}`}>
            <p className="text-xs font-bold">{stage.title}</p>
            <p className="text-[11px] mt-0.5">{stage.text}</p>
          </div>
        )}

        {/* No bill yet */}
        {!hasSent && !consultationOnly && !done && (
          <div className="space-y-2.5">
            <button type="button" onClick={() => navigate(billPage)}
              className="w-full py-2.5 rounded-lg bg-[#B33A35] hover:bg-[#9E2E2A] text-white text-xs font-bold active:scale-[0.99] transition-colors">
              Add Items &amp; Generate Final Bill
            </button>
            <button type="button" onClick={consultationOnlyClose} disabled={busy}
              className="w-full py-2 rounded-lg border border-gray-300 text-gray-600 text-[11px] font-bold disabled:opacity-50">
              Customer wants no items · Close as consultation only
            </button>
          </div>
        )}

        {/* The bill */}
        {hasSent && (
          <div className="space-y-3">
            {groups.map((g, gi) => (
              <div key={gi} className="rounded-xl border border-gray-100 overflow-hidden">
                {(g.master || g.product) && (
                  <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-100">
                    <p className="text-[11px] font-bold text-[#0F2444] truncate">{g.master}{g.master && g.product ? ' › ' : ''}{g.product}</p>
                  </div>
                )}
                <div className="divide-y divide-gray-100">
                  {g.items.map((p, i) => (
                    <div key={i} className="flex items-center gap-2.5 p-2.5">
                      {p.image ? <img src={p.image} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" /> : <div className="w-10 h-10 rounded-lg bg-gray-100 border border-gray-200 shrink-0 flex items-center justify-center text-[10px] font-bold text-gray-400">{String(p.name || '?').charAt(0).toUpperCase()}</div>}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-gray-800 truncate">{p.name}</p>
                        <p className="text-[11px] text-gray-500">{p.quantity} × {inr(p.price)}</p>
                      </div>
                      <span className="text-xs font-bold text-gray-900">{inr(p.price * p.quantity)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex justify-between text-sm font-bold text-gray-900 px-1">
              <span>Final bill</span><span>{inr(rec.itemsTotal)}</span>
            </div>
            {rec.note ? <p className="text-xs text-gray-500 italic px-1">Note: {rec.note}</p> : null}

            {isFinalBill && done && (
              <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2.5">Work done · Booking completed.</p>
            )}

            {isFinalBill && !done && (
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={busy} onClick={() => navigate(billPage)} className="px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 text-xs font-bold disabled:opacity-60">Edit bill</button>
                <button type="button" disabled={busy} onClick={workDone} className="flex-1 py-2.5 rounded-lg bg-[#B33A35] hover:bg-[#9E2E2A] text-white text-xs font-bold transition-colors disabled:opacity-60">
                  {busy ? 'Please wait…' : 'Work Done'}
                </button>
              </div>
            )}

            {/* Bills from before the Final Bill page: unchanged customer-confirmation flow */}
            {!isFinalBill && orderStatus === 'cash_pending' && (
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={busy} onClick={cashReceived} className="flex-1 py-2.5 rounded-lg bg-[#B33A35] hover:bg-[#9E2E2A] text-white text-xs font-bold transition-colors disabled:opacity-60">
                  Cash received {inr(rec.order?.total)} · Complete
                </button>
              </div>
            )}
            {!isFinalBill && canEdit && (
              <button type="button" onClick={() => navigate(billPage)} className="text-xs font-bold text-[#B33A35] underline px-1">Edit the bill</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
