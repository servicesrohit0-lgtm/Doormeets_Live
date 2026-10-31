import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FiArrowLeft, FiChevronDown, FiImage, FiSearch, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import LogoLoader from '../../../../components/common/LogoLoader';

// IMAGE_CONSULTANT, consultant side: after reaching the customer's home the consultant opens this page,
// sees every Master Product -> Product -> Element with its price, picks what the customer wants
// (with quantities) and generates the final bill. The customer and admin see that bill; the
// consultant then marks Work Done. Backend: consultantProductFlowController.js (final_bill mode).

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const keyOf = (masterId, productId, elementId) => `${masterId}:${productId}:${elementId}`;

// A photo, or a clear placeholder when the admin has not uploaded one yet (never a blank box).
const Thumb = ({ src, className }) => {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img src={src} alt="" onError={() => setFailed(true)} className={`${className} object-cover shrink-0`} />
  ) : (
    <div className={`${className} bg-gray-100 border border-gray-200 flex items-center justify-center shrink-0`}>
      <FiImage className="w-4 h-4 text-gray-300" />
    </div>
  );
};

const Stepper = ({ value, onChange }) => (
  <div className="inline-flex items-stretch h-9 rounded-xl border border-gray-300 bg-gray-50 overflow-hidden shrink-0 divide-x divide-gray-300">
    <button type="button" aria-label="Decrease" disabled={value === 0} onClick={() => onChange(value - 1)} className="w-9 flex items-center justify-center text-lg font-bold text-gray-800 hover:bg-gray-100 disabled:opacity-30">−</button>
    <span className="w-10 flex items-center justify-center bg-white text-sm font-bold text-gray-900 tabular-nums">{value}</span>
    <button type="button" aria-label="Increase" onClick={() => onChange(value + 1)} className="w-9 flex items-center justify-center text-lg font-bold text-gray-800 hover:bg-gray-100">+</button>
  </div>
);

export default function FinalBill() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [masters, setMasters] = useState([]);
  const [qty, setQty] = useState({}); // key -> quantity
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState({}); // masterId -> bool
  const [review, setReview] = useState(false);
  // The sheet closes from its backdrop only when the press BEGAN on the backdrop. Tapping the note box
  // opens the phone keyboard, the layout shifts, and the browser can then deliver that tap as a click
  // on the backdrop, which used to close the sheet while typing.
  const backdropPress = useRef(false);
  const [saving, setSaving] = useState(false);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get(`/vendors/bookings/${id}/final-bill/catalog`);
        if (!alive) return;
        const data = res.data?.data || {};
        setMasters(data.masters || []);
        setOpen(data.masters?.length ? { [data.masters[0].id]: true } : {});
        setLocked(data.status === 'completed');
        // Editing an existing bill starts from its lines.
        if (data.bill?.items?.length) {
          const next = {};
          data.bill.items.forEach((i) => {
            next[keyOf(i.masterProductId, i.interiorProductId, i.productId)] = i.quantity || 1;
          });
          setQty(next);
          setNote(data.bill.note || '');
        }
      } catch (err) {
        if (alive) setError(err?.response?.data?.message || 'Could not load the catalog');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [id]);

  // Every selected line with its context, for the summary and the request.
  const lines = useMemo(() => {
    const out = [];
    masters.forEach((m) => m.products.forEach((p) => p.elements.forEach((e) => {
      const n = qty[keyOf(m.id, p.id, e.elementId)] || 0;
      if (n > 0) out.push({ key: keyOf(m.id, p.id, e.elementId), masterId: m.id, masterTitle: m.title, productId: p.id, productTitle: p.title, ...e, qty: n });
    })));
    return out;
  }, [masters, qty]);
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);

  const setLine = (key, n) => setQty((q) => ({ ...q, [key]: Math.max(0, Math.min(999, n)) }));
  const addAll = (m, p) => setQty((q) => {
    const next = { ...q };
    p.elements.forEach((e) => { next[keyOf(m.id, p.id, e.elementId)] = next[keyOf(m.id, p.id, e.elementId)] || e.quantity; });
    return next;
  });
  const clearProduct = (m, p) => setQty((q) => {
    const next = { ...q };
    p.elements.forEach((e) => { next[keyOf(m.id, p.id, e.elementId)] = 0; });
    return next;
  });

  const term = search.trim().toLowerCase();
  const visibleMasters = useMemo(() => {
    if (!term) return masters;
    return masters
      .map((m) => ({
        ...m,
        products: m.products
          .map((p) => ({
            ...p,
            elements: (m.title + ' ' + p.title).toLowerCase().includes(term) ? p.elements : p.elements.filter((e) => e.name.toLowerCase().includes(term))
          }))
          .filter((p) => p.elements.length > 0)
      }))
      .filter((m) => m.products.length > 0);
  }, [masters, term]);

  const generate = async () => {
    try {
      setSaving(true);
      await api.post(`/vendors/bookings/${id}/consultant-products`, {
        billItems: lines.map((l) => ({ masterProductId: l.masterId, productId: l.productId, elementId: l.elementId, quantity: l.qty })),
        note
      });
      toast.success('Final bill generated');
      navigate(`/vendor/booking/${id}`, { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not generate the final bill');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen bg-white flex items-center justify-center"><LogoLoader /></div>;
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-44">
      <div className="bg-white px-4 py-3 flex items-center gap-3 sticky top-0 z-20 shadow-sm border-b border-gray-100">
        <button onClick={() => navigate(`/vendor/booking/${id}`)} className="p-1 hover:bg-gray-50 rounded-lg"><FiArrowLeft className="w-5 h-5 text-gray-800" /></button>
        <div className="min-w-0">
          <h1 className="text-base font-bold text-gray-900 leading-tight">Final Bill</h1>
          <p className="text-[11px] text-gray-500">Pick what the customer wants</p>
        </div>
      </div>

      <div className="px-4 pt-3 space-y-3">
        {error ? (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl p-4 text-center">{error}</p>
        ) : locked ? (
          <p className="text-sm text-gray-600 bg-gray-100 border border-gray-200 rounded-xl p-4 text-center">This booking is completed, so its bill can no longer be changed.</p>
        ) : masters.length === 0 ? (
          <p className="text-sm text-gray-500 border border-dashed border-gray-300 rounded-xl p-6 text-center">No items are available in this customer&apos;s zone.</p>
        ) : (
          <>
            <div className="relative">
              <FiSearch className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search master product, product or element…"
                className="w-full border border-gray-200 bg-white rounded-xl pl-10 pr-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#B33A35]/20 focus:border-[#B33A35]/40" />
            </div>

            {visibleMasters.length === 0 && <p className="text-xs text-gray-400 text-center py-6">Nothing matches your search.</p>}

            {visibleMasters.map((m) => {
              const isOpen = term ? true : !!open[m.id];
              const picked = m.products.reduce((s, p) => s + p.elements.filter((e) => (qty[keyOf(m.id, p.id, e.elementId)] || 0) > 0).length, 0);
              return (
                <div key={m.id} className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
                  <button type="button" onClick={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))} className="w-full flex items-center gap-3 px-3.5 py-3 text-left">
                    <Thumb src={m.image} className="w-10 h-10 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-gray-900 truncate">{m.title}</p>
                      <p className="text-[11px] text-gray-500">{m.products.length} product{m.products.length === 1 ? '' : 's'}{picked > 0 ? ` · ${picked} selected` : ''}</p>
                    </div>
                    <FiChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isOpen && (
                    <div className="border-t border-gray-100 divide-y divide-gray-100">
                      {m.products.map((p) => (
                        <div key={p.id} className="bg-gray-50/60">
                          <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                            <p className="text-xs font-bold text-gray-800 truncate">{p.title}</p>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button type="button" onClick={() => addAll(m, p)} className="text-[11px] font-bold text-[#B33A35] bg-[#B33A35]/10 hover:bg-[#B33A35]/20 rounded-lg px-2.5 py-1">Add all</button>
                              <button type="button" onClick={() => clearProduct(m, p)} className="text-[11px] font-semibold text-gray-500 hover:text-red-600 px-1.5 py-1">Clear</button>
                            </div>
                          </div>
                          <div className="bg-white divide-y divide-gray-100">
                            {p.elements.map((e) => {
                              const key = keyOf(m.id, p.id, e.elementId);
                              const n = qty[key] || 0;
                              return (
                                <div key={key} className={`flex items-center gap-3 px-3.5 py-3 ${n > 0 ? 'bg-[#B33A35]/5' : ''}`}>
                                  <Thumb src={e.image} className="w-14 h-12 rounded-xl" />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-gray-900 leading-tight">{e.name}</p>
                                    <p className="text-xs font-bold text-gray-800 mt-0.5">{e.price > 0 ? <>{inr(e.price)} <span className="font-medium text-gray-500">/ {e.priceUnit}</span></> : 'Included'}</p>
                                    {e.quantity > 1 && <p className="text-[10px] text-gray-400">Design uses {e.quantity} {e.priceUnit}</p>}
                                  </div>
                                  <Stepper value={n} onChange={(v) => setLine(key, v)} />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* Sticky bill bar */}
      {!error && !locked && masters.length > 0 && (
        <div className="fixed bottom-16 inset-x-0 z-30 bg-white border-t border-gray-200 px-4 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
          <div className="max-w-md mx-auto flex items-center gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide leading-none">{lines.length} item{lines.length === 1 ? '' : 's'}</p>
              <p className="text-lg font-extrabold text-[#B33A35] leading-tight mt-0.5">{inr(total)}</p>
            </div>
            <button type="button" disabled={lines.length === 0} onClick={() => setReview(true)}
              className="flex-1 py-2.5 rounded-lg bg-[#B33A35] hover:bg-[#9E2E2A] active:scale-[0.98] text-white text-xs font-bold transition-colors disabled:opacity-50">
              Review &amp; Generate Final Bill
            </button>
          </div>
        </div>
      )}

      {/* Review sheet */}
      {review && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 pb-16 sm:pb-0"
          onPointerDown={(e) => { backdropPress.current = e.target === e.currentTarget; }}
          onClick={(e) => { if (backdropPress.current && e.target === e.currentTarget && !saving && !note.trim()) setReview(false); backdropPress.current = false; }}
        >
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">Final bill</h3>
              <button type="button" onClick={() => setReview(false)} disabled={saving} className="p-1.5 rounded-full hover:bg-gray-100"><FiX className="w-4 h-4" /></button>
            </div>
            <div className="overflow-y-auto px-4 py-3 space-y-3">
              <div className="divide-y divide-dashed divide-gray-200 border border-gray-200 rounded-2xl">
                {lines.map((l) => (
                  <div key={l.key} className="flex items-center gap-2 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-gray-900 truncate">{l.name}</p>
                      <p className="text-[10px] text-gray-400 truncate">{l.masterTitle} › {l.productTitle}</p>
                      <p className="text-[11px] text-gray-500">{l.qty} × {inr(l.price)}</p>
                    </div>
                    <span className="text-xs font-bold text-gray-900 shrink-0">{inr(l.price * l.qty)}</span>
                    <button type="button" aria-label="Remove" onClick={() => setLine(l.key, 0)} className="w-6 h-6 rounded-full bg-red-50 text-red-500 text-xs font-bold shrink-0">×</button>
                  </div>
                ))}
              </div>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Note for the customer (optional)"
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-base sm:text-xs" />
              <div className="flex items-center justify-between rounded-xl bg-[#B33A35] text-white px-3.5 py-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-white/80">Final bill</span>
                <span className="text-lg font-extrabold">{inr(total)}</span>
              </div>
              <p className="text-[11px] text-gray-500">The customer and admin will see this bill. After this, just mark Work Done on the booking.</p>
            </div>
            <div className="px-4 py-3 border-t border-gray-100 flex gap-2">
              <button type="button" disabled={saving} onClick={() => setReview(false)} className="px-4 py-2.5 rounded-lg bg-gray-100 text-xs font-bold text-gray-700">Back</button>
              <button type="button" disabled={saving || lines.length === 0} onClick={generate} className="flex-1 py-2.5 rounded-lg bg-[#B33A35] hover:bg-[#9E2E2A] text-white text-xs font-bold transition-colors disabled:opacity-60">
                {saving ? 'Generating…' : 'Generate Final Bill'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
