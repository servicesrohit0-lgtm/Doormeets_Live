import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiArrowLeft, FiCheck, FiPlus, FiTrash2, FiMapPin, FiPhone, FiHome, FiChevronDown, FiChevronUp } from 'react-icons/fi';
import { createRoomFromTemplate, createEmptyRoom, createEmptyWall, area } from './RoomScopingFlow/constants';
import {
  getQuotationByConsultationId,
  saveQuotationDraft,
  updateQuotationDraft,
  submitQuotationToAdmin,
  getPaintingBrands,
  getTemplateForConsultation,
  getOpeningPaints
} from '../../services/paintingConsultationService';

// The vendor's whole site survey on ONE page, built from the property template admin made
// (2BHK -> its rooms, walls, ceiling). Measure each wall, pick the paint brand + tier, and the
// quotation is priced live by the server (area x the admin's ₹/sq ft). Submit sends it to the customer, who picks add-ons and confirms the final bill before it reaches admin.

const RED = '#B33A35';
const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const num = (v) => (v === '' || v === null || v === undefined ? '' : v);

const stripLocalIds = (rooms) =>
  rooms.map((room) => {
    const clean = { ...room };
    delete clean._localId;
    clean.walls = (room.walls || []).map((wall) => {
      const w = { ...wall };
      delete w._localId;
      return w;
    });
    return clean;
  });

const sumDeductions = (wall) =>
  ['doors', 'windows', 'cupboards'].reduce(
    (s, k) => s + (wall.deductions?.[k] || []).reduce((a, d) => a + area(d.width, d.height), 0),
    0
  );
const wallNet = (wall) => (wall.paintingRequired === false ? 0 : Math.max(0, area(wall.width, wall.height) - sumDeductions(wall)));
const ceilingArea = (room) => (room.ceiling?.included && room.ceiling.paintingRequired !== false ? area(room.ceiling.length, room.ceiling.width) : 0);
const roomArea = (room) => Math.round(((room.walls || []).reduce((s, w) => s + wallNet(w), 0) + ceilingArea(room)) * 100) / 100;

const Input = ({ value, onChange, placeholder, className = '' }) => (
  <input
    type="number"
    inputMode="decimal"
    min="0"
    step="0.1"
    value={num(value) === 0 ? '' : num(value)}
    onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value) || 0)}
    placeholder={placeholder}
    className={`w-full border border-gray-200 rounded-lg px-2.5 py-2 text-sm font-semibold text-gray-900 text-center focus:outline-none focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35]/20 ${className}`}
  />
);

const DEDUCTIONS = [
  { key: 'doors', label: 'Door' },
  { key: 'windows', label: 'Window' },
  { key: 'cupboards', label: 'Cupboard' }
];

// statuses in which the vendor may still change the quotation (until the customer accepts it)
const EDITABLE = ['DRAFT', 'ADMIN_REJECTED', 'REVISION_REQUESTED', 'SENT_TO_CUSTOMER'];

const WallRow = ({ wall, onChange, onRemove, canRemove, paints = [], readOnly }) => {
  const [open, setOpen] = useState(false);
  const deducted = sumDeductions(wall);
  const net = wallNet(wall);
  const setDed = (key, items) => onChange({ ...wall, deductions: { ...wall.deductions, [key]: items } });
  const count = DEDUCTIONS.reduce((s, d) => s + (wall.deductions?.[d.key] || []).length, 0);

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-3">
      <div className="flex items-center gap-2">
        <span className="text-xs font-bold text-gray-700 w-14 shrink-0 truncate">{wall.name}</span>
        <Input value={wall.width} onChange={(v) => onChange({ ...wall, width: v })} placeholder="Length" />
        <span className="text-gray-300 text-xs">×</span>
        <Input value={wall.height} onChange={(v) => onChange({ ...wall, height: v })} placeholder="Height" />
        <span className="text-[11px] font-bold text-gray-500 w-16 text-right shrink-0">{net ? `${net} sq ft` : '—'}</span>
        {canRemove && (
          <button type="button" onClick={onRemove} className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50" aria-label="Remove wall">
            <FiTrash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="mt-2 flex items-center gap-1 text-[11px] font-bold"
        style={{ color: RED }}
      >
        {open ? <FiChevronUp /> : <FiChevronDown />}
        Doors, windows &amp; cupboards{count ? ` (${count} · −${deducted} sq ft)` : ''}
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          {DEDUCTIONS.map(({ key, label }) => {
            const items = wall.deductions?.[key] || [];
            return (
              <div key={key}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-bold text-gray-500">{label}s</span>
                  <button type="button" disabled={readOnly} onClick={() => setDed(key, [...items, { width: 0, height: 0 }])} className="text-[11px] font-bold flex items-center gap-1 disabled:opacity-30" style={{ color: RED }}>
                    <FiPlus className="w-3 h-3" /> Add {label.toLowerCase()}
                  </button>
                </div>
                {items.map((d, i) => {
                  const paint = paints.find((p) => String(p._id) === String(d.paintId || ''));
                  const canPaint = key !== 'cupboards' && paints.length > 0;
                  return (
                    <div key={i} className="mb-2">
                      <div className="flex items-center gap-2">
                        <Input value={d.width} onChange={(v) => setDed(key, items.map((x, j) => (j === i ? { ...x, width: v } : x)))} placeholder="Width" />
                        <span className="text-gray-300 text-xs">×</span>
                        <Input value={d.height} onChange={(v) => setDed(key, items.map((x, j) => (j === i ? { ...x, height: v } : x)))} placeholder="Height" />
                        <span className="text-[11px] text-gray-400 w-16 text-right shrink-0">−{area(d.width, d.height)}</span>
                        {!readOnly && (
                          <button type="button" onClick={() => setDed(key, items.filter((_, j) => j !== i))} className="p-1.5 text-gray-300 hover:text-red-500">
                            <FiTrash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {canPaint && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <select
                            value={d.paintId || ''}
                            disabled={readOnly}
                            onChange={(e) => setDed(key, items.map((x, j) => (j === i ? { ...x, paintId: e.target.value || null } : x)))}
                            className="flex-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#B33A35]"
                          >
                            <option value="">No paint on this {label.toLowerCase()}</option>
                            {paints.map((p) => <option key={p._id} value={p._id}>{p.name} · ₹{p.pricePerSqft}/sq ft</option>)}
                          </select>
                          {paint && (
                            <span className="text-[11px] font-bold text-gray-600 shrink-0">+{money(area(d.width, d.height) * (Number(paint.pricePerSqft) || 0))}</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const RoomCard = ({ room, onChange, onRemove, paints, readOnly }) => {
  const total = roomArea(room);
  const setWall = (id, next) => onChange({ ...room, walls: room.walls.map((w) => (w._localId === id ? next : w)) });
  const removeWall = (id) => onChange({ ...room, walls: room.walls.filter((w) => w._localId !== id) });
  const addWall = () => onChange({ ...room, walls: [...room.walls, createEmptyWall(`Wall ${room.walls.length + 1}`)] });
  const ceiling = room.ceiling || {};
  const setCeiling = (patch) => onChange({ ...room, ceiling: { ...ceiling, ...patch } });

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-black text-gray-900 truncate">{room.name}</h3>
          <p className="text-[11px] text-gray-400">{room.scope === 'EXTERIOR' ? 'Exterior' : 'Interior'}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-black px-2.5 py-1 rounded-full" style={{ background: '#FBEEED', color: RED }}>
            {total ? `${total} sq ft` : '0 sq ft'}
          </span>
          {onRemove && (
            <button type="button" onClick={onRemove} className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50" aria-label="Remove room">
              <FiTrash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {room.walls.map((w) => (
          <WallRow key={w._localId} wall={w} paints={paints} readOnly={readOnly} onChange={(next) => setWall(w._localId, next)} onRemove={() => removeWall(w._localId)} canRemove={!readOnly && room.walls.length > 1} />
        ))}
        <button type="button" disabled={readOnly} onClick={addWall} className="text-xs font-bold flex items-center gap-1 px-1 disabled:opacity-30" style={{ color: RED }}>
          <FiPlus className="w-3.5 h-3.5" /> Add wall
        </button>
      </div>

      <div className="mt-3 pt-3 border-t border-gray-100">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="text-xs font-bold text-gray-700">Ceiling</span>
          <input type="checkbox" checked={!!ceiling.included} onChange={(e) => setCeiling({ included: e.target.checked })} className="w-4 h-4 accent-[#B33A35]" />
        </label>
        {ceiling.included && (
          <div className="mt-2 flex items-center gap-2">
            <Input value={ceiling.length} onChange={(v) => setCeiling({ length: v })} placeholder="Length" />
            <span className="text-gray-300 text-xs">×</span>
            <Input value={ceiling.width} onChange={(v) => setCeiling({ width: v })} placeholder="Width" />
            <span className="text-[11px] font-bold text-gray-500 w-16 text-right shrink-0">{ceilingArea(room) ? `${ceilingArea(room)} sq ft` : '—'}</span>
          </div>
        )}
      </div>
    </section>
  );
};

const SurveyQuoteForm = ({ consultation, onBack, onComplete }) => {
  const [rooms, setRooms] = useState([]);
  const [brands, setBrands] = useState([]);
  const [brandId, setBrandId] = useState('');
  const [tierId, setTierId] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [custEstimate, setCustEstimate] = useState(consultation.estimate || null); // what the customer saw and picked
  const [details, setDetails] = useState({ painterDays: 0, jobStartDate: '' });
  const [quote, setQuote] = useState(null);
  const [unpriced, setUnpriced] = useState([]);
  const [pricing, setPricing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [extraName, setExtraName] = useState('');
  const [paints, setPaints] = useState([]); // admin's door / window paints
  const [quoteStatus, setQuoteStatus] = useState(''); // status of the saved quotation, '' = none yet
  const quoteIdRef = useRef(null);
  const ready = useRef(false);

  const customerName = consultation.userId?.name || 'Customer';
  const customerPhone = consultation.userId?.phone || consultation.userPhone || '';
  const address = consultation.address?.fullAddress || consultation.address?.street || '';

  // draft (if the vendor came back) -> otherwise the rooms of the admin's template
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [existing, brandRes, paintRes] = await Promise.all([
          getQuotationByConsultationId(consultation._id),
          getPaintingBrands(),
          getOpeningPaints().catch(() => null)
        ]);
        if (cancelled) return;
        setPaints(paintRes?.success ? (paintRes.data || []) : []);
        const list = brandRes?.success ? (brandRes.data || []).filter((b) => (b.tiers || []).length > 0) : [];
        setBrands(list);

        const q = existing?.success ? existing.data : null;
        if (q && q.status) {
          // an existing quotation: editable until the customer accepts it, read-only after that
          quoteIdRef.current = q._id;
          setQuote(q);
          setQuoteStatus(q.status);
          const loaded = (q.rooms || []).map((r) => ({
            ...r,
            _localId: `r_${Math.random()}`,
            walls: (r.walls || []).map((w) => ({ ...w, _localId: `w_${Math.random()}` }))
          }));
          setRooms(loaded);
          const first = loaded.find((r) => r.brandId && r.tierId);
          if (first) { setBrandId(String(first.brandId)); setTierId(String(first.tierId)); }
          setDetails({
            painterDays: q.painterDays || 0,
            jobStartDate: q.jobStartDate ? new Date(q.jobStartDate).toISOString().split('T')[0] : '',
          });
        } else {
          const t = await getTemplateForConsultation(consultation._id);
          if (!cancelled && t?.success && t.data?.rooms?.length) {
            setRooms(t.data.rooms.map(createRoomFromTemplate));
            setTemplateName(t.data.name || t.data.propertyType || '');
          }
          // start the quote from the brand & tier behind what the customer picked in the estimate
          const est = (t && t.estimate) || consultation.estimate || null;
          if (!cancelled && est) {
            setCustEstimate(est);
            const opt = (est.picked || []).flatMap((x) => x.options || []).find((o) => o.brandId && o.tierId);
            if (opt && list.some((b) => String(b._id) === String(opt.brandId))) { setBrandId(String(opt.brandId)); setTierId(String(opt.tierId)); }
          }
        }
      } catch {
        toast.error('Could not load the survey');
      } finally {
        if (!cancelled) { setLoading(false); setTimeout(() => { ready.current = true; }, 0); }
      }
    })();
    return () => { cancelled = true; };
  }, [consultation._id]);

  const readOnly = !!quoteStatus && !EDITABLE.includes(quoteStatus);
  const alreadySent = quoteStatus === 'SENT_TO_CUSTOMER' || (!!quote?.customerSharedAt && !readOnly);

  const chosenBrand = brands.find((b) => String(b._id) === String(brandId));
  const chosenTier = chosenBrand?.tiers.find((t) => String(t._id) === String(tierId));

  // the one brand + tier applies to every room
  const withPaint = useCallback((list) => list.map((r) => ({ ...r, brandId: brandId || '', tierId: tierId || '' })), [brandId, tierId]);

  const totalArea = useMemo(() => Math.round(rooms.reduce((s, r) => s + roomArea(r), 0) * 100) / 100, [rooms]);

  const priceNow = useCallback(async () => {
    const payload = {
      consultationId: consultation._id,
      rooms: stripLocalIds(withPaint(rooms)),
      discount: { type: 'NONE', value: 0, reason: '' }, // vendors cannot give a discount; the admin can on review
      painterCategory: 'POD',
      painterDays: Number(details.painterDays) || 0,
      jobStartDate: details.jobStartDate || null
    };
    setPricing(true);
    try {
      const id = quoteIdRef.current;
      const res = id ? await updateQuotationDraft(id, payload) : await saveQuotationDraft(payload);
      if (!res.success) { toast.error(res.message || 'Could not price the quote'); return null; }
      quoteIdRef.current = res.data._id;
      setQuote(res.data);
      setQuoteStatus(res.data.status);
      setUnpriced(res.unpricedRooms || []);
      return res.data;
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not price the quote');
      return null;
    } finally {
      setPricing(false);
    }
  }, [consultation._id, rooms, details, withPaint]);

  // live price: re-calculated shortly after any change, once there is something measured
  useEffect(() => {
    if (!ready.current || loading || totalArea <= 0 || readOnly) return undefined;
    const t = setTimeout(() => { priceNow(); }, 700);
    return () => clearTimeout(t);
  }, [rooms, brandId, tierId, details, totalArea, loading, priceNow]);

  const updateRoom = (id, next) => setRooms((list) => list.map((r) => (r._localId === id ? next : r)));
  const removeRoom = (id) => setRooms((list) => list.filter((r) => r._localId !== id));
  const addExtra = () => {
    const name = extraName.trim();
    if (!name) return;
    setRooms((list) => [...list, createEmptyRoom({ name, code: 'CUSTOM' }, 'INTERIOR')]);
    setExtraName('');
  };

  const submit = async () => {
    if (totalArea <= 0) return toast.error('Enter the wall sizes first');
    if (!chosenTier) return toast.error('Choose the paint brand and tier');
    setSubmitting(true);
    try {
      const priced = await priceNow();
      if (!priced) return;
      const res = await submitQuotationToAdmin(priced._id);
      if (res.success) {
        toast.success(alreadySent ? 'Updated quote sent to the customer' : 'Quote sent to the customer');
        onComplete?.();
      } else {
        toast.error(res.message || 'Could not submit the quote');
      }
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not submit the quote');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: RED, borderTopColor: 'transparent' }} />
      </div>
    );
  }

  const summary = quote?.summary || {};
  const breakdown = quote?.categoryBreakdown || {};
  const rows = [
    ['Interiors', breakdown.interiors],
    ['Exteriors', breakdown.exteriors],
    ['Doors, windows & others', breakdown.others],
    ['Delivery', breakdown.delivery]
  ].filter(([, v]) => Number(v) > 0);

  return (
    <div className="min-h-screen bg-gray-50 pb-60">
      {/* Header */}
      <header className="bg-white border-b border-gray-100 sticky top-0 z-30">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <button type="button" onClick={onBack} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600" aria-label="Back">
            <FiArrowLeft />
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-black text-gray-900 leading-tight">Site Survey Quote</h1>
            <p className="text-[11px] text-gray-400 truncate">{templateName || consultation.propertyType} · {totalArea} sq ft measured</p>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {readOnly && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
            <p className="font-black text-sm">The customer accepted this quotation</p>
            <p className="mt-0.5">It can no longer be changed. Your part of this job is complete — admin now assigns the painting work.</p>
          </div>
        )}
        {!readOnly && alreadySent && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            <p className="font-black text-sm">Already sent to the customer</p>
            <p className="mt-0.5">You can still fix it until they accept. While you edit, the customer will not see the quote — tap <b>Update &amp; Resend</b> to send the corrected one.</p>
          </div>
        )}

        {/* Customer */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-black text-gray-900"><FiHome style={{ color: RED }} /> {customerName}{consultation.propertyType ? ` · ${consultation.propertyType}` : ''}</div>
          {customerPhone && <div className="flex items-center gap-2 text-xs text-gray-500"><FiPhone className="text-gray-400" /> {customerPhone}</div>}
          {address && <div className="flex items-start gap-2 text-xs text-gray-500"><FiMapPin className="text-gray-400 mt-0.5 shrink-0" /> <span>{address}</span></div>}
        </section>

        {custEstimate && (
          <section className="bg-amber-50/70 border border-amber-100 rounded-2xl p-4">
            <h2 className="text-sm font-black text-gray-900">What the customer saw</h2>
            <p className="text-[11px] text-gray-500 mb-1.5">Approximate estimate: {money(custEstimate.total)} · the final price is your quotation below.</p>
            <ul className="text-xs text-gray-700 space-y-0.5">
              {(custEstimate.picked || []).map((x, i) => <li key={i}><span className="font-semibold">{x.group}:</span> {(x.options || []).map((o) => o.title).join(', ')}</li>)}
            </ul>
          </section>
        )}

        {/* Paint */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          <h2 className="text-sm font-black text-gray-900">Paint brand &amp; tier</h2>
          <p className="text-[11px] text-gray-400 mb-3">Used for every room. Price = painted area × the rate below.</p>
          {brands.length === 0 ? (
            <p className="text-xs text-amber-600">Admin has not added any brand rates yet.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {brands.map((b) => {
                  const on = String(b._id) === String(brandId);
                  return (
                    <button
                      key={b._id}
                      type="button"
                      onClick={() => { setBrandId(String(b._id)); setTierId(''); }}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${on ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200'}`}
                      style={on ? { background: RED } : undefined}
                    >
                      {b.name}
                    </button>
                  );
                })}
              </div>
              {chosenBrand && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {chosenBrand.tiers.map((t) => {
                    const on = String(t._id) === String(tierId);
                    return (
                      <button
                        key={t._id}
                        type="button"
                        onClick={() => setTierId(String(t._id))}
                        className={`text-left rounded-xl border p-3 transition ${on ? 'bg-[#FBEEED]' : 'bg-white border-gray-200'}`}
                        style={on ? { borderColor: RED } : undefined}
                      >
                        <p className="text-xs font-black text-gray-900 flex items-center justify-between">{t.name} {on && <FiCheck style={{ color: RED }} />}</p>
                        <p className="text-[11px] font-bold text-gray-500">₹{t.ratePerSqft} <span className="font-medium text-gray-400">/ sq ft</span></p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Rooms */}
        <div>
          <h2 className="text-xs font-black text-gray-400 uppercase tracking-wider px-1 mb-2">Rooms to measure</h2>
          <div className="space-y-3">
            {rooms.map((r) => (
              <RoomCard key={r._localId} room={r} paints={paints} readOnly={readOnly} onChange={(next) => { if (!readOnly) updateRoom(r._localId, next); }} onRemove={!readOnly && rooms.length > 1 ? () => removeRoom(r._localId) : null} />
            ))}
          </div>
          <div className={`mt-3 flex items-center gap-2 ${readOnly ? 'hidden' : ''}`}>
            <input
              value={extraName}
              onChange={(e) => setExtraName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addExtra(); }}
              placeholder="Another room / area (e.g. Passage)"
              className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-[#B33A35]"
            />
            <button type="button" onClick={addExtra} disabled={!extraName.trim()} className="px-4 py-2.5 rounded-xl text-white text-sm font-bold disabled:opacity-40" style={{ background: RED }}>
              Add
            </button>
          </div>
        </div>

        {/* Job details */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
          <h2 className="text-sm font-black text-gray-900">Job details</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-gray-500 mb-1">Painter days</label>
              <input type="number" min="0" value={details.painterDays || ''} onChange={(e) => setDetails({ ...details, painterDays: Number(e.target.value) || 0 })} placeholder="e.g. 4" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-[#B33A35]" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-gray-500 mb-1">Start date</label>
              <input type="date" min={new Date().toISOString().split('T')[0]} value={details.jobStartDate || ''} onChange={(e) => setDetails({ ...details, jobStartDate: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-[#B33A35]" />
            </div>
          </div>
        </section>

        {/* Price details */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          <h2 className="text-sm font-black text-gray-900 mb-2">Price details</h2>
          {totalArea <= 0 ? (
            <p className="text-xs text-gray-400">Enter the wall sizes above and the price appears here.</p>
          ) : (
            <div className="space-y-1.5 text-sm">
              {chosenTier && (
                <div className="flex justify-between text-gray-500"><span>{totalArea} sq ft × ₹{chosenTier.ratePerSqft}</span><span>{money(totalArea * chosenTier.ratePerSqft)}</span></div>
              )}
              {rows.map(([label, v]) => (
                <div key={label} className="flex justify-between text-gray-500"><span>{label}</span><span>{money(v)}</span></div>
              ))}
              {Number(summary.discount) > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>−{money(summary.discount)}</span></div>}
              <div className="flex justify-between text-gray-500"><span>GST</span><span>{money(summary.gst)}</span></div>
              <div className="flex justify-between pt-2 border-t border-gray-100 font-black text-gray-900"><span>Total</span><span>{money(summary.grandTotal)}</span></div>
              {unpriced.length > 0 && !pricing && <p className="text-[11px] text-amber-600 pt-1">Pick a brand and tier to price: {unpriced.join(', ')}</p>}
            </div>
          )}
        </section>
      </main>

      {/* Sticky total + submit — sits just above the vendor bottom nav */}
      <div className="fixed left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]" style={{ bottom: 'calc(54px + env(safe-area-inset-bottom, 0px))', zIndex: 70 }}>
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-gray-400 font-semibold">{pricing ? 'Calculating…' : 'Quote total'}</p>
            <p className="text-lg font-black text-gray-900 leading-tight">{money(summary.grandTotal)}</p>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={readOnly || submitting || pricing || totalArea <= 0 || !chosenTier}
            className="ml-auto px-6 py-3 rounded-xl text-white text-sm font-black disabled:opacity-40 flex items-center gap-2"
            style={{ background: RED }}
          >
            {readOnly ? 'Accepted' : submitting ? 'Sending…' : (alreadySent ? 'Update & Resend' : 'Submit Quote')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SurveyQuoteForm;
