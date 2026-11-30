import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { createPortal } from 'react-dom';
import MaterialList from '../../../../components/painting/MaterialList';
import RoomSummary from '../../../../components/painting/RoomSummary';
import CostGroup from '../../components/painting/CostGroup';
import compressImage from '../../utils/compressImage';
import {
  FiArrowLeft, FiArrowRight, FiCheck, FiPlus, FiTrash2, FiMapPin, FiPhone, FiHome, FiChevronDown, FiChevronUp,
  FiSend, FiX, FiLayers, FiDroplet, FiFileText, FiImage, FiSearch
} from 'react-icons/fi';
import { createRoomFromTemplate, createEmptyRoom, createEmptyWall, createExteriorBlock, isExteriorBlock, area } from './RoomScopingFlow/constants';
import {
  getQuotationByConsultationId,
  saveQuotationDraft,
  updateQuotationDraft,
  submitQuotationToAdmin,
  getPaintingBrands,
  getTemplateForConsultation,
  getOpeningPaints,
  getPaintingExtras,
  uploadWallPhoto,
  getPaintColors
} from '../../services/paintingConsultationService';

/**
 * The vendor's site survey, in three steps:
 *   1  Measure      every room's walls (+ ceiling) and the doors / windows / cupboards to subtract
 *   2  Finish       how the paint goes on (Roller / Spray), the brand + tier, then for a whole room or
 *                   wall by wall: putty / primer / other finishes by coats, paint coats, colour;
 *                   at the end: paint for the doors & windows, the add-ons, and "Add exterior"
 *   3  Review       the whole quotation, priced by the server — sent to the customer from here
 * The price is worked out by the server (area x the admin's rates, labour = area x coats x its rate)
 * as the vendor goes; nothing the app computes is trusted.
 */

const RED = '#B33A35';
const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const num = (v) => (v === '' || v === null || v === undefined ? '' : v);
// statuses in which the vendor may still change the quotation (until the customer accepts it)
const EDITABLE = ['DRAFT', 'ADMIN_REJECTED', 'REVISION_REQUESTED', 'SENT_TO_CUSTOMER'];
const STEPS = [{ id: 1, label: 'Measure', icon: FiLayers }, { id: 2, label: 'Finish & colour', icon: FiDroplet }, { id: 3, label: 'Review & send', icon: FiFileText }];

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
  ['doors', 'windows', 'cupboards'].reduce((s, k) => s + (wall.deductions?.[k] || []).reduce((a, d) => a + area(d.width, d.height), 0), 0);
const isMeasured = (wall) => area(wall.width, wall.height) > 0;
const wallNet = (wall) => (wall.paintingRequired === false ? 0 : Math.max(0, area(wall.width, wall.height) - sumDeductions(wall)));
const ceilingGross = (room) => (room.ceiling?.included ? area(room.ceiling.length, room.ceiling.width) : 0);
const ceilingArea = (room) => (room.ceiling?.included && room.ceiling.paintingRequired !== false ? ceilingGross(room) : 0);
const roomArea = (room) => Math.round(((room.walls || []).reduce((s, w) => s + wallNet(w), 0) + ceilingArea(room)) * 100) / 100;
const roomMeasured = (room) => (room.walls || []).some(isMeasured) || ceilingGross(room) > 0;

const Input = ({ value, onChange, placeholder, className = '', disabled }) => (
  <input
    type="number" inputMode="decimal" min="0" step="0.1" disabled={disabled}
    value={num(value) === 0 ? '' : num(value)}
    onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value) || 0)}
    placeholder={placeholder}
    className={`w-full border border-gray-200 rounded-lg px-2.5 py-2 text-sm font-semibold text-gray-900 text-center bg-white focus:outline-none focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35]/20 disabled:bg-gray-50 ${className}`}
  />
);

const Swatch = ({ color, size = 'w-9 h-9' }) => (
  <span className={`${size} rounded-lg border border-black/10 shrink-0 inline-block`}
    style={color?.image ? { backgroundImage: `url(${color.image})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: color?.hex || color?.colorHex || '#e5e7eb' }} />
);

// Putty / primer / finishes: 1, 2 and 3 coats have their own rate; 4 or more = the 3-coat rate + the 1-coat rate for each coat beyond 3.
const coatLabel = (n) => `${n} coat${n === 1 ? '' : 's'}`;
// which coats are done: 1 -> "1st coat", 2 -> "1st + 2nd coat"
const coatWords = (n) => (n === 1 ? '1st coat' : n === 2 ? '1st + 2nd coat' : n === 3 ? '1st, 2nd & 3rd coat' : `${n} coats`);
const FINISH_KEYS = ['puttyCoats', 'primerCoats', 'extraCoats', 'paintCoats', 'colorId'];
const pickFinish = (x) => ({ puttyCoats: x?.puttyCoats || 0, primerCoats: x?.primerCoats || 0, extraCoats: x?.extraCoats || {}, paintCoats: x?.paintCoats || 2, colorId: x?.colorId || null });
const coatRateFor = (n, p = {}) => {
  const r1 = Number(p.single) || 0; const r2 = Number(p.double) || 0; const r3 = Number(p.triple) || 0;
  if (!n || n < 1) return 0;
  if (n === 1) return r1;
  if (n === 2) return r2;
  return Math.round((r3 + (n - 3) * r1) * 100) / 100;
};
const puttyRateFor = coatRateFor;

const Stepper = ({ value, onChange, min = 0, max = 10, disabled, unit = 'coat' }) => (
  <div className="inline-flex items-center rounded-full border border-gray-200 bg-white shadow-sm overflow-hidden shrink-0">
    <button type="button" disabled={disabled || value <= min} onClick={() => onChange(Math.max(min, value - 1))}
      className="w-9 h-9 flex items-center justify-center text-lg font-bold text-gray-600 active:bg-gray-100 disabled:opacity-30" aria-label="Less">−</button>
    <span className={`min-w-[64px] px-1 text-center text-xs font-bold ${value ? 'text-gray-900' : 'text-gray-400'}`}>{value === 0 ? 'None' : `${value} ${unit}${value === 1 ? '' : 's'}`}</span>
    <button type="button" disabled={disabled || value >= max} onClick={() => onChange(Math.min(max, value + 1))}
      className="w-9 h-9 flex items-center justify-center text-lg font-bold active:bg-red-50 disabled:opacity-30" style={{ color: RED }} aria-label="More">+</button>
  </div>
);

/** One line of the finish list: the name (with its rate underneath) on the left, the stepper on the right. */
const FinishLine = ({ label, note, children }) => (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <div className="min-w-0">
      <p className="text-[13px] font-bold text-gray-900 truncate">{label}</p>
      {note ? <p className="text-[11px] text-gray-500 truncate">{note}</p> : null}
    </div>
    {children}
  </div>
);

const Segmented = ({ value, options, onChange, disabled }) => (
  <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 gap-0.5">
    {options.map((o) => {
      const on = String(value) === String(o.value);
      return (
        <button key={o.value} type="button" disabled={disabled} onClick={() => onChange(o.value)}
          className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold whitespace-nowrap transition ${on ? 'text-white shadow-sm' : 'text-gray-500 hover:bg-gray-50'}`}
          style={on ? { background: RED } : undefined}>
          {o.label}
        </button>
      );
    })}
  </div>
);

// ─── Step 1 ───────────────────────────────────────────────────────────────────
const DEDUCTIONS = [{ key: 'doors', label: 'Door' }, { key: 'windows', label: 'Window' }, { key: 'cupboards', label: 'Cupboard' }];

/** Photos of one wall (up to 5): tap Add photo (camera or gallery), tap a photo to see it, x to remove it. */
const WallPhotos = ({ wall, onChange, readOnly }) => {
  const [busy, setBusy] = useState(false);
  const photos = wall.photos || [];
  const pick = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 5 - photos.length);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      const added = [];
      for (const f of files) {
        const res = await uploadWallPhoto(await compressImage(f));
        if (res?.success && res.url) added.push(res.url); else toast.error(res?.message || 'Could not upload the photo');
      }
      if (added.length) onChange({ ...wall, photos: [...photos, ...added].slice(0, 5) });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not upload the photo');
    } finally {
      setBusy(false);
    }
  };
  if (readOnly && !photos.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2">
      {photos.map((u, i) => (
        <div key={u} className="relative w-11 h-11 rounded-lg overflow-hidden border border-gray-200 bg-white">
          <a href={u} target="_blank" rel="noreferrer"><img src={u} alt={`${wall.name} ${i + 1}`} className="w-full h-full object-cover" /></a>
          {!readOnly && (
            <button type="button" onClick={() => onChange({ ...wall, photos: photos.filter((x) => x !== u) })}
              className="absolute top-0 right-0 w-5 h-5 flex items-center justify-center bg-black/60 text-white rounded-bl-lg" aria-label="Remove photo"><FiX className="w-3 h-3" /></button>
          )}
        </div>
      ))}
      {!readOnly && photos.length < 5 && (
        <label className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-gray-200 bg-white text-[11px] font-bold text-gray-600 cursor-pointer active:bg-gray-50 ${busy ? 'opacity-60 pointer-events-none' : ''}`}>
          <FiImage className="w-3.5 h-3.5" /> {busy ? 'Uploading…' : (photos.length ? 'Add more' : 'Add photo')}
          <input type="file" accept="image/*" multiple className="hidden" onChange={pick} />
        </label>
      )}
    </div>
  );
};

/** Seepage on this wall: tick it, enter the damp patch (width x height) and the area of crack seal; the cost follows the admin's rates. */
const WallSeepage = ({ wall, onChange, readOnly, extras }) => {
  const sp = wall.seepage || {};
  const on = !!sp.enabled;
  const rate = Number(extras?.seepageRatePerSqft) || 0;
  const crack = extras?.crackSeal || {};
  const crackRate = Number(crack.coverageSqft) > 0 ? (Number(crack.price) || 0) / Number(crack.coverageSqft) : 0;
  const set = (patch) => onChange({ ...wall, seepage: { ...sp, ...patch } });
  const area = Math.round((Number(sp.width) || 0) * (Number(sp.height) || 0) * 100) / 100;
  const cost = Math.round(area * rate * 100) / 100;
  const crackArea = Number(sp.crackSealArea) || 0;
  const crackCost = Math.round(crackArea * crackRate * 100) / 100;
  return (
    <div className={`mt-2.5 rounded-xl border ${on ? 'border-amber-300 bg-amber-50/50' : 'border-gray-200 bg-white'} px-3 py-2.5`}>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" disabled={readOnly} checked={on} onChange={(e) => set({ enabled: e.target.checked })} className="w-4 h-4 accent-[#B33A35]" />
        <span className="text-xs font-bold text-gray-800">Seepage on this wall</span>
        {on && (area > 0 || crackArea > 0) && <span className="ml-auto text-[11px] font-bold text-amber-800">₹{(cost + crackCost).toLocaleString('en-IN')}</span>}
      </label>
      {on && (
        <div className="mt-2.5 space-y-2.5">
          <div className="flex items-end gap-2">
            <label className="flex-1 min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">Seepage width (ft)</span>
              <Input value={sp.width} disabled={readOnly} onChange={(v) => set({ width: v })} placeholder="0" />
            </label>
            <span className="pb-2.5 text-gray-300 text-sm">×</span>
            <label className="flex-1 min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">Height (ft)</span>
              <Input value={sp.height} disabled={readOnly} onChange={(v) => set({ height: v })} placeholder="0" />
            </label>
          </div>
          <p className="text-[11px] text-gray-500">{area} sq ft × ₹{rate}/sq ft = <b className="text-gray-800">₹{cost.toLocaleString('en-IN')}</b>{rate <= 0 ? ' (admin has not set the seepage rate yet)' : ''}</p>
          <label className="block">
            <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">Crack seal area (sq ft)</span>
            <Input value={sp.crackSealArea} disabled={readOnly} onChange={(v) => set({ crackSealArea: v })} placeholder="0" />
          </label>
          <p className="text-[11px] text-gray-500">
            {Number(crack.coverageSqft) > 0
              ? <>{crackArea} sq ft × ₹{Math.round(crackRate * 100) / 100}/sq ft (₹{crack.price} per {crack.coverageSqft} sq ft pack) = <b className="text-gray-800">₹{crackCost.toLocaleString('en-IN')}</b></>
              : 'Admin has not set the crack seal price and coverage yet.'}
          </p>
        </div>
      )}
    </div>
  );
};

const MeasureWall = ({ wall, onChange, onRemove, canRemove, readOnly, extras }) => {
  const [open, setOpen] = useState(false);
  const deducted = sumDeductions(wall);
  const net = wallNet(wall);
  const setDed = (key, items) => onChange({ ...wall, deductions: { ...wall.deductions, [key]: items } });
  const count = DEDUCTIONS.reduce((s, d) => s + (wall.deductions?.[d.key] || []).length, 0);

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-gray-800 truncate">{wall.name}</span>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${net ? 'bg-[#FBEEED] text-[#B33A35]' : 'bg-gray-100 text-gray-400'}`}>{net ? `${net} sq ft` : 'Not measured'}</span>
          {canRemove && !readOnly && (
            <button type="button" onClick={onRemove} className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50" aria-label="Remove wall"><FiTrash2 className="w-4 h-4" /></button>
          )}
        </div>
      </div>
      <div className="mt-2.5 flex items-end gap-2">
        <label className="flex-1 min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">Length (ft)</span>
          <Input value={wall.width} disabled={readOnly} onChange={(v) => onChange({ ...wall, width: v })} placeholder="0" />
        </label>
        <span className="pb-2.5 text-gray-300 text-sm">×</span>
        <label className="flex-1 min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">Height (ft)</span>
          <Input value={wall.height} disabled={readOnly} onChange={(v) => onChange({ ...wall, height: v })} placeholder="0" />
        </label>
      </div>

      <WallPhotos wall={wall} readOnly={readOnly} onChange={onChange} />

      <WallSeepage wall={wall} readOnly={readOnly} onChange={onChange} extras={extras} />

      <button type="button" onClick={() => setOpen((o) => !o)} className="mt-2 flex items-center gap-1 text-[11px] font-bold" style={{ color: RED }}>
        {open ? <FiChevronUp /> : <FiChevronDown />}
        Doors, windows &amp; cupboards to subtract{count ? ` (${count} · −${deducted} sq ft)` : ''}
      </button>

      {open && (
        <div className="mt-2 space-y-2.5">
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
                {items.map((d, i) => (
                  <div key={i} className="flex items-center gap-2 mb-1">
                    <Input value={d.width} disabled={readOnly} onChange={(v) => setDed(key, items.map((x, j) => (j === i ? { ...x, width: v } : x)))} placeholder="Width" />
                    <span className="text-gray-300 text-xs">×</span>
                    <Input value={d.height} disabled={readOnly} onChange={(v) => setDed(key, items.map((x, j) => (j === i ? { ...x, height: v } : x)))} placeholder="Height" />
                    <span className="text-[11px] text-gray-400 w-16 text-right shrink-0">−{area(d.width, d.height)}</span>
                    {!readOnly && <button type="button" onClick={() => setDed(key, items.filter((_, j) => j !== i))} className="p-1.5 text-gray-300 hover:text-red-500"><FiTrash2 className="w-3.5 h-3.5" /></button>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const MeasureRoom = ({ room, onChange, onRemove, readOnly, extras }) => {
  const total = roomArea(room);
  const setWall = (id, next) => onChange({ ...room, walls: room.walls.map((w) => (w._localId === id ? next : w)) });
  const removeWall = (id) => onChange({ ...room, walls: room.walls.filter((w) => w._localId !== id) });
  const addWall = () => onChange({ ...room, walls: [...room.walls, createEmptyWall(`Wall ${room.walls.length + 1}`)] });
  const ceiling = room.ceiling || {};
  const setCeiling = (patch) => onChange({ ...room, ceiling: { ...ceiling, ...patch } });

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-gray-900 truncate">{room.name}</h3>
          <p className="text-[11px] text-gray-400">{room.scope === 'EXTERIOR' ? 'Exterior' : 'Interior'}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-bold px-2.5 py-1 rounded-full" style={{ background: '#FBEEED', color: RED }}>{total ? `${total} sq ft` : 'Not measured'}</span>
          {onRemove && !readOnly && <button type="button" onClick={onRemove} className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50" aria-label="Remove room"><FiTrash2 className="w-4 h-4" /></button>}
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {room.walls.map((w) => (
          <MeasureWall key={w._localId} wall={w} readOnly={readOnly} extras={extras} onChange={(next) => setWall(w._localId, next)} onRemove={() => removeWall(w._localId)} canRemove={room.walls.length > 1} />
        ))}
        <button type="button" disabled={readOnly} onClick={addWall} className="text-xs font-bold flex items-center gap-1 px-1 disabled:opacity-30" style={{ color: RED }}><FiPlus className="w-3.5 h-3.5" /> Add wall</button>
      </div>

      <div className="mt-3 pt-3 border-t border-gray-100">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="text-xs font-bold text-gray-700">Ceiling</span>
          <input type="checkbox" disabled={readOnly} checked={!!ceiling.included} onChange={(e) => setCeiling({ included: e.target.checked })} className="w-4 h-4 accent-[#B33A35]" />
        </label>
        {ceiling.included && (
          <div className="mt-2 flex items-center gap-2">
            <Input value={ceiling.length} disabled={readOnly} onChange={(v) => setCeiling({ length: v })} placeholder="Length" />
            <span className="text-gray-300 text-xs">×</span>
            <Input value={ceiling.width} disabled={readOnly} onChange={(v) => setCeiling({ width: v })} placeholder="Width" />
            <span className="text-[11px] font-bold text-gray-500 w-16 text-right shrink-0">{ceilingArea(room) ? `${ceilingArea(room)} sq ft` : '—'}</span>
          </div>
        )}
      </div>
    </section>
  );
};

// ─── Step 2 ───────────────────────────────────────────────────────────────────
/** Pick a colour of the chosen brand: a grid of swatches with name, code and any extra rate. */
const ColorPicker = ({ colors, value, onPick, onClose }) => {
  const [q, setQ] = useState('');
  const shown = colors.filter((c) => !q.trim() || `${c.name} ${c.code}`.toLowerCase().includes(q.trim().toLowerCase()));
  // sits above the app's bottom bar and does not let the page scroll behind it
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  const sheet = (
    <div className="fixed inset-0 z-[2000] bg-black/50 flex items-end sm:items-center justify-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[88vh] flex flex-col shadow-2xl">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-gray-200 sm:hidden" />
        <div className="px-5 pt-3 pb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-gray-900">Choose a colour</h3>
            <p className="text-[11px] text-gray-400">{colors.length ? `${colors.length} shade${colors.length === 1 ? '' : 's'} for this brand` : 'Shades of the chosen brand'}</p>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 flex items-center justify-center rounded-full bg-gray-100 text-gray-500 active:bg-gray-200" aria-label="Close"><FiX /></button>
        </div>
        <div className="px-5 pb-3">
          <div className="relative">
            <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or code" className="w-full border border-gray-200 bg-gray-50 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:bg-white focus:border-[#B33A35]" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-4">
          {value ? (
            <button type="button" onClick={() => onPick(null)} className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-3 py-1.5 text-xs font-bold text-gray-600 active:bg-gray-50"><FiX className="w-3.5 h-3.5" /> Remove the chosen colour</button>
          ) : null}
          {shown.length === 0 ? (
            <p className="text-xs text-gray-400 py-10 text-center">{colors.length ? 'No colour matches your search.' : 'Admin has not added colours for this brand yet.'}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {shown.map((c) => {
                const on = String(value) === String(c._id);
                const hasLook = c.image || c.hex;
                return (
                  <button key={c._id} type="button" onClick={() => onPick(c)} className={`relative text-left rounded-2xl border bg-white overflow-hidden transition active:scale-[0.98] ${on ? 'border-[#B33A35] ring-2 ring-[#B33A35]/25' : 'border-gray-200'}`}>
                    <div className="h-20 flex items-center justify-center" style={c.image ? { backgroundImage: `url(${c.image})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: c.hex || 'linear-gradient(135deg,#f3f4f6,#e5e7eb)' }}>
                      {!hasLook && <FiDroplet className="text-gray-300 w-6 h-6" />}
                    </div>
                    {on && <span className="absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center text-white shadow" style={{ background: RED }}><FiCheck className="w-4 h-4" /></span>}
                    <div className="px-3 py-2.5">
                      <p className="text-[13px] font-bold text-gray-900 truncate">{c.name}</p>
                      <p className="text-[10px] font-mono text-gray-500 truncate">{c.code}</p>
                      <p className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${Number(c.ratePerSqft) > 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>{Number(c.ratePerSqft) > 0 ? `+₹${c.ratePerSqft}/sq ft` : 'No extra charge'}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="px-5 py-3 border-t border-gray-100" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <button type="button" onClick={onClose} className="w-full rounded-xl bg-gray-900 py-3 text-sm font-bold text-white active:bg-black">Done</button>
        </div>
      </div>
    </div>
  );
  return createPortal(sheet, document.body);
};

const FinishRow = ({ title, areaSqft, item, onChange, colors, putty, primer, extraFinishes, readOnly, canToggle, noColor }) => {
  const [picking, setPicking] = useState(false);
  const color = colors.find((c) => String(c._id) === String(item.colorId || ''));
  const painted = item.paintingRequired !== false;
  const puttyRate = puttyRateFor(Number(item.puttyCoats) || 0, putty);
  const puttyCoats = Number(item.puttyCoats) || 0;
  const primerCoats = Number(item.primerCoats) || 0;
  const primerRate = coatRateFor(primerCoats, primer);
  return (
    <div className={`rounded-xl border p-3 ${painted ? 'border-gray-100 bg-gray-50/60' : 'border-dashed border-gray-200 bg-white opacity-70'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xs font-bold text-gray-800">{title}</span>
          <span className="ml-2 text-[11px] text-gray-400">{areaSqft} sq ft</span>
        </div>
        {canToggle && (
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 cursor-pointer">
            <input type="checkbox" disabled={readOnly} className="accent-[#B33A35]" checked={painted} onChange={(e) => onChange({ ...item, paintingRequired: e.target.checked })} /> Paint
          </label>
        )}
      </div>

      {painted && (
        <div className="mt-2 divide-y divide-gray-100">
          <FinishLine label="Putty" note={puttyCoats > 0 ? `${coatWords(puttyCoats)} of putty · ₹${puttyRate}/sq ft${puttyCoats > 3 ? ` (3 coats ₹${putty.triple || 0} + ${puttyCoats - 3} × 1 coat ₹${putty.single || 0})` : ''}` : 'Not needed'}>
            <Stepper disabled={readOnly} value={puttyCoats} max={10} onChange={(n) => onChange({ ...item, puttyCoats: n })} />
          </FinishLine>
          <FinishLine label="Primer" note={primerCoats > 0 ? `${coatWords(primerCoats)} of primer · ₹${primerRate}/sq ft` : 'Not needed'}>
            <Stepper disabled={readOnly} value={primerCoats} max={10} onChange={(n) => onChange({ ...item, primerCoats: n })} />
          </FinishLine>
          {(extraFinishes || []).map((f) => {
            const n = Number(item.extraCoats?.[f._id]) || 0;
            return (
              <FinishLine key={f._id} label={f.name} note={n > 0 ? `${coatWords(n)} of ${f.name.toLowerCase()} · ₹${coatRateFor(n, f)}/sq ft` : 'Not needed'}>
                <Stepper disabled={readOnly} value={n} max={10} onChange={(v) => onChange({ ...item, extraCoats: { ...(item.extraCoats || {}), [f._id]: v } })} />
              </FinishLine>
            );
          })}
          <FinishLine label="Paint" note={`${coatLabel(Number(item.paintCoats) === 1 ? 1 : 2)} of paint`}>
            <Segmented disabled={readOnly} value={item.paintCoats || 2} onChange={(v) => onChange({ ...item, paintCoats: Number(v) })}
              options={[{ value: 1, label: '1 coat' }, { value: 2, label: '2 coats' }]} />
          </FinishLine>
          {/* an exterior face has no shade list of its own, so it is not asked for one */}
          {!noColor && (
            <div className="pt-2.5">
              <p className="text-[13px] font-bold text-gray-900 mb-1.5">Colour</p>
              <button type="button" disabled={readOnly} onClick={() => setPicking(true)} className="w-full flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-left active:bg-gray-50 disabled:opacity-60">
                {color ? <Swatch color={color} size="w-10 h-10" /> : <span className="w-10 h-10 rounded-lg border border-dashed border-gray-300 flex items-center justify-center text-gray-300 shrink-0"><FiDroplet /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-bold text-gray-900 truncate">{color ? color.name : 'Choose a colour'}</span>
                  <span className="block text-[11px] text-gray-500 truncate">{color ? `${color.code}${Number(color.ratePerSqft) > 0 ? ` · +₹${color.ratePerSqft}/sq ft` : ''}` : 'Optional'}</span>
                </span>
                <FiChevronDown className="text-gray-400 shrink-0" />
              </button>
            </div>
          )}
        </div>
      )}
      {picking && !noColor && <ColorPicker colors={colors} value={item.colorId} onClose={() => setPicking(false)} onPick={(c) => { onChange({ ...item, colorId: c ? c._id : null }); setPicking(false); }} />}
    </div>
  );
};

const FinishRoom = ({ room, onChange, colors, putty, primer, extraFinishes, readOnly }) => {
  const [open, setOpen] = useState(true);
  const walls = room.walls.filter(isMeasured);
  const ceiling = room.ceiling || {};
  const hasCeiling = ceilingGross(room) > 0;
  const roomWise = room.finishMode === 'ROOM';
  const setWall = (id, next) => onChange({ ...room, walls: room.walls.map((w) => (w._localId === id ? next : w)) });
  const setCeiling = (next) => onChange({ ...room, ceiling: next });
  // ROOM mode: one setting for the room; every wall and the ceiling follow it
  const applyRoomFinish = (f) => ({
    ...room, finishMode: 'ROOM', finish: pickFinish(f),
    walls: room.walls.map((w) => (isMeasured(w) ? { ...w, ...pickFinish(f) } : w)),
    ceiling: hasCeiling ? { ...ceiling, ...pickFinish(f) } : ceiling
  });
  const setMode = (wise) => {
    if (wise) onChange(applyRoomFinish(room.finish || walls[0] || {}));
    else onChange({ ...room, finishMode: 'WALL' });
  };

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="block text-sm font-bold text-gray-900 truncate">{room.name}</span>
          <span className="block text-[11px] text-gray-400">{walls.length} wall{walls.length === 1 ? '' : 's'}{hasCeiling ? ' + ceiling' : ''} · {roomArea(room)} sq ft</span>
        </span>
        {open ? <FiChevronUp className="text-gray-400" /> : <FiChevronDown className="text-gray-400" />}
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          <div className="flex rounded-xl border border-gray-200 bg-gray-50 p-1 gap-1">
            {[[true, 'Whole room', 'one setting for every wall'], [false, 'Wall by wall', 'each wall its own']].map(([wise, label, hint]) => (
              <button key={label} type="button" disabled={readOnly} onClick={() => (roomWise !== wise ? setMode(wise) : null)}
                className={`flex-1 rounded-lg px-3 py-2 text-left transition ${roomWise === wise ? 'bg-white shadow-sm ring-1 ring-[#B33A35]/30' : 'text-gray-500'}`}>
                <span className={`block text-xs font-bold ${roomWise === wise ? 'text-[#B33A35]' : 'text-gray-700'}`}>{label}</span>
                <span className="block text-[10px] text-gray-400">{hint}</span>
              </button>
            ))}
          </div>

          {roomWise ? (
            <FinishRow title={`${room.name} — all walls${hasCeiling ? ' + ceiling' : ''}`} areaSqft={roomArea(room)} item={room.finish || pickFinish(walls[0])}
              colors={colors} putty={putty} primer={primer} extraFinishes={extraFinishes} readOnly={readOnly} onChange={(next) => onChange(applyRoomFinish(next))} />
          ) : (
            <>
              {walls.map((w) => (
                <FinishRow key={w._localId} title={w.name} areaSqft={wallNet(w)} item={w} colors={colors} putty={putty} primer={primer} extraFinishes={extraFinishes} readOnly={readOnly} canToggle onChange={(next) => setWall(w._localId, next)} />
              ))}
              {hasCeiling && (
                <FinishRow title="Ceiling" areaSqft={ceilingGross(room)} item={ceiling} colors={colors} putty={putty} primer={primer} extraFinishes={extraFinishes} readOnly={readOnly} canToggle onChange={setCeiling} />
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
};

/** Last part of step 2: the admin's add-ons (Roller ...). Seepage is ticked on the wall itself, in step 1. */
const ExtrasSection = ({ extras, picked, setPicked, readOnly }) => {
  const pickedOf = (id) => picked.find((p) => String(p.addOnId) === String(id));
  const toggle = (a) => setPicked(pickedOf(a._id) ? picked.filter((p) => String(p.addOnId) !== String(a._id)) : [...picked, { addOnId: String(a._id), qty: 1 }]);
  const setQty = (a, qty) => setPicked(picked.map((p) => (String(p.addOnId) === String(a._id) ? { ...p, qty: Math.max(1, Math.min(999, qty)) } : p)));
  const addOns = extras.addOns || [];
  if (!addOns.length) return null;

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4">
      <p className="text-sm font-bold text-gray-900">Add-ons</p>
      <p className="text-[11px] text-gray-400">Extras you can add to this quotation. Their price is set by admin.</p>
      <div className="mt-3 space-y-2">
        {addOns.map((a) => {
          const p = pickedOf(a._id);
          const perSqft = a.unit === 'PER_SQFT';
          return (
            <div key={a._id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${p ? 'border-[#B33A35] bg-red-50/30' : 'border-gray-100'}`}>
              <label className="flex items-center gap-2 flex-1 min-w-[160px] cursor-pointer">
                <input type="checkbox" disabled={readOnly} checked={!!p} onChange={() => toggle(a)} className="accent-[#B33A35]" />
                <span>
                  <span className="block text-xs font-bold text-gray-900">{a.name}</span>
                  <span className="block text-[10px] text-gray-500">{a.description ? `${a.description} · ` : ''}₹{a.price}{perSqft ? '/sq ft of painted area' : ' each'}</span>
                </span>
              </label>
              {p && !perSqft && (
                <div className="inline-flex items-center rounded-lg border border-gray-200 bg-white overflow-hidden">
                  <button type="button" disabled={readOnly || p.qty <= 1} onClick={() => setQty(a, p.qty - 1)} className="w-7 h-7 font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-30">−</button>
                  <span className="min-w-[32px] text-center text-xs font-bold">{p.qty}</span>
                  <button type="button" disabled={readOnly} onClick={() => setQty(a, p.qty + 1)} className="w-7 h-7 font-bold text-gray-600 hover:bg-gray-50">+</button>
                </div>
              )}
              {p && !perSqft && <span className="text-xs font-bold text-gray-800 w-20 text-right">₹{(a.price * p.qty).toLocaleString('en-IN')}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
};

/** End of step 2: "Do you want to paint windows & doors?" — the openings measured in step 1, each with the admin's paints. */
const OpeningsPaint = ({ rooms, paints, onChange, readOnly }) => {
  const items = [];
  rooms.forEach((room) => (room.walls || []).forEach((w) => ['doors', 'windows'].forEach((k) => (w.deductions?.[k] || []).forEach((d, i) => {
    if (area(d.width, d.height) > 0) items.push({ key: `${w._localId}-${k}-${i}`, room, wall: w, kind: k, index: i, d });
  }))));
  const anyPainted = items.some((x) => x.d.paintId);
  const [want, setWant] = useState(anyPainted);
  useEffect(() => { if (anyPainted) setWant(true); }, [anyPainted]);

  const setPaint = (it, paintId) => onChange(it.room._localId, {
    ...it.room,
    walls: it.room.walls.map((w) => (w._localId === it.wall._localId
      ? { ...w, deductions: { ...w.deductions, [it.kind]: w.deductions[it.kind].map((x, j) => (j === it.index ? { ...x, paintId } : x)) } }
      : w))
  });
  const choose = (yes) => {
    setWant(yes);
    if (!yes) {
      // clear every room in one go (separate updates would each start from the same stale room)
      rooms.forEach((room) => onChange(room._localId, {
        ...room,
        walls: (room.walls || []).map((w) => ({
          ...w,
          deductions: { ...w.deductions, doors: (w.deductions?.doors || []).map((d) => ({ ...d, paintId: null })), windows: (w.deductions?.windows || []).map((d) => ({ ...d, paintId: null })) }
        }))
      }));
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4">
      <h3 className="text-sm font-bold text-gray-900">Do you want to paint the windows &amp; doors?</h3>
      <p className="text-[11px] text-gray-400 mt-0.5">The doors and windows you subtracted in step 1. Each paint adds its rate × the size.</p>
      {items.length === 0 ? (
        <p className="mt-3 text-xs text-gray-400 bg-gray-50 rounded-xl px-3 py-2.5">No door or window was measured in step 1.</p>
      ) : paints.length === 0 ? (
        <p className="mt-3 text-xs text-gray-400 bg-gray-50 rounded-xl px-3 py-2.5">Admin has not added door / window paints yet.</p>
      ) : (
        <>
          <div className="mt-3"><Segmented disabled={readOnly} value={want ? 'yes' : 'no'} onChange={(v) => choose(v === 'yes')} options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes, paint them' }]} /></div>
          {want && (
            <div className="mt-3 space-y-2">
              {items.map((it) => {
                const paint = paints.find((p) => String(p._id) === String(it.d.paintId || ''));
                const sq = area(it.d.width, it.d.height);
                return (
                  <div key={it.key} className="rounded-xl border border-gray-100 bg-gray-50/60 p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-gray-800">{it.kind === 'doors' ? 'Door' : 'Window'} <span className="font-medium text-gray-400">· {it.room.name} – {it.wall.name}</span></span>
                      <span className="text-gray-500 font-semibold">{it.d.width} × {it.d.height} = {sq} sq ft</span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <select disabled={readOnly} value={it.d.paintId || ''} onChange={(e) => setPaint(it, e.target.value || null)}
                        className="flex-1 border border-gray-200 rounded-lg px-2.5 py-2 text-xs font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#B33A35]">
                        <option value="">Don't paint this {it.kind === 'doors' ? 'door' : 'window'}</option>
                        {paints.map((p) => <option key={p._id} value={p._id}>{p.name} · ₹{p.pricePerSqft}/sq ft</option>)}
                      </select>
                      {paint && <span className="text-xs font-bold text-gray-700 shrink-0">+{money(sq * (Number(paint.pricePerSqft) || 0))}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
};

/**
 * "Add exterior": the outside of the building on its own page. The vendor measures each face
 * (Front / Back / sides, and any more they add), picks one of the admin's exterior paints and sets
 * putty / primer / paint coats per face. The paint AND the labour come from that exterior paint;
 * putty and primer cost the same as inside.
 */
const ExteriorSheet = ({ block, paints, putty, primer, extras, readOnly, onChange, onRemove, onClose, priced, pricing }) => {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const paint = paints.find((p) => String(p._id) === String(block.exteriorPaintId || ''));
  const faces = block.walls || [];
  const totalArea = Math.round(faces.reduce((s, w) => s + wallNet(w), 0) * 100) / 100;
  // the exterior block as the server last priced it (it re-prices shortly after every change)
  const pricedTotal = totalArea > 0 ? Number(priced?.cost?.total) || 0 : 0;

  const setFace = (id, next) => onChange({ ...block, walls: faces.map((w) => (w._localId === id ? next : w)) });
  const removeFace = (id) => onChange({ ...block, walls: faces.filter((w) => w._localId !== id) });
  const addFace = () => onChange({ ...block, walls: [...faces, createEmptyWall(`Side ${faces.length + 1}`)] });

  const sheet = (
    <div className="fixed inset-0 z-[2000] bg-gray-50 overflow-y-auto">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600" aria-label="Back"><FiArrowLeft /></button>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-gray-900 leading-tight">Exterior</h2>
            <p className="text-[11px] text-gray-400">{totalArea ? `${totalArea} sq ft measured` : 'Enter the size of each side'}</p>
          </div>
          {!readOnly && onRemove && (
            <button type="button" onClick={onRemove} className="text-[11px] font-bold text-red-500 px-2 py-1 rounded-lg hover:bg-red-50">Remove</button>
          )}
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-4 space-y-4 pb-36">
        <section className="bg-white rounded-2xl border border-gray-200 p-4">
          <h3 className="text-sm font-bold text-gray-900">Exterior paint</h3>
          <p className="text-[11px] text-gray-400 mb-2.5">Admin's exterior paints. The rate and the labour are both this paint's own.</p>
          {paints.length === 0 ? (
            <p className="text-xs text-amber-600">Admin has not added any exterior paint yet.</p>
          ) : (
            <div className="space-y-2">
              {paints.map((p) => {
                const on = String(p._id) === String(block.exteriorPaintId || '');
                return (
                  <button key={p._id} type="button" disabled={readOnly} onClick={() => onChange({ ...block, exteriorPaintId: String(p._id) })}
                    className={`w-full text-left rounded-xl border p-3 transition ${on ? 'bg-[#FBEEED]' : 'bg-white border-gray-200'}`} style={on ? { borderColor: RED } : undefined}>
                    <p className="text-xs font-bold text-gray-900 flex items-center justify-between">{p.name} {on && <FiCheck style={{ color: RED }} />}</p>
                    <p className="text-[11px] font-semibold text-gray-500">₹{p.ratePerSqft} <span className="font-medium text-gray-400">/ sq ft paint</span> · ₹{p.labourRatePerSqft} <span className="font-medium text-gray-400">/ sq ft labour (per coat)</span></p>
                    {p.description ? <p className="text-[11px] text-gray-400 mt-0.5">{p.description}</p> : null}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <div>
          <h3 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-2">Size of each side</h3>
          <div className="space-y-2">
            {faces.map((w) => (
              <MeasureWall key={w._localId} wall={w} readOnly={readOnly} extras={extras}
                onChange={(next) => setFace(w._localId, next)} onRemove={() => removeFace(w._localId)} canRemove={faces.length > 1} />
            ))}
          </div>
          {!readOnly && (
            <button type="button" onClick={addFace} className="mt-2 text-xs font-bold flex items-center gap-1 px-1" style={{ color: RED }}><FiPlus className="w-3.5 h-3.5" /> Add another side</button>
          )}
        </div>

        <div>
          <h3 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-2">Putty, primer &amp; paint coats</h3>
          <p className="text-[11px] text-gray-400 px-1 mb-2">Putty and primer are charged at the same rates as inside.</p>
          <div className="space-y-2">
            {faces.filter(isMeasured).length === 0 ? (
              <p className="text-xs text-gray-400 bg-white rounded-2xl border border-gray-200 px-4 py-6 text-center">Enter a size above first.</p>
            ) : faces.filter(isMeasured).map((w) => (
              <FinishRow key={w._localId} title={w.name} areaSqft={wallNet(w)} item={w} colors={[]} putty={putty} primer={primer} extraFinishes={[]}
                readOnly={readOnly} canToggle noColor onChange={(next) => setFace(w._localId, next)} />
            ))}
          </div>
        </div>

        {pricedTotal > 0 && <CostGroup title="Exterior total" rooms={[priced]} />}
      </main>

      <div className="fixed left-0 right-0 bottom-0 bg-white border-t border-gray-200 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-gray-400 font-semibold">{totalArea} sq ft{!paint ? ' · choose a paint' : pricing ? ' · calculating…' : ''}</p>
            <p className="text-lg font-bold text-gray-900 leading-tight">{money(pricedTotal)}</p>
          </div>
          <button type="button" onClick={onClose} className="ml-auto px-6 py-3 rounded-xl text-white text-sm font-bold" style={{ background: RED }}>Done</button>
        </div>
      </div>
    </div>
  );
  return createPortal(sheet, document.body);
};

/** What the vendor earns on this quotation: the admin's labour rate and what it adds up to. */
const LabourCard = ({ brand, methodName, labourSummary }) => {
  if (!brand) return null;
  const rate = Number(brand.labour?.ratePerSqft) || 0;
  const s = labourSummary || null;
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4">
      <h2 className="text-sm font-bold text-gray-900">Labour cost</h2>
      <p className="text-[11px] text-gray-400 mb-2.5">Set by admin for {brand.name}{methodName ? ` · ${methodName}` : ''}. This is your earning on this job.</p>
      <div className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2.5 flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[13px] font-bold text-gray-900">Labour rate</span>
          <span className="block text-[11px] text-gray-500">per sq ft, for each coat</span>
        </span>
        <span className="text-lg font-bold text-gray-900 shrink-0">₹{rate}</span>
      </div>
      {rate <= 0 && (
        <p className="mt-2 text-[11px] text-amber-600">Admin has not set the labour rate for {brand.name} — no labour will be charged.</p>
      )}
      {s && (
        <div className="mt-3 flex justify-between border-t border-gray-100 pt-2.5 text-sm font-bold text-gray-900"><span>Labour charge</span><span>{money(s.total)}</span></div>
      )}
    </section>
  );
};

// ─── Main ─────────────────────────────────────────────────────────────────────
const SurveyQuoteForm = ({ consultation, onBack, onComplete }) => {
  const [step, setStep] = useState(1);
  const [rooms, setRooms] = useState([]);
  const [brands, setBrands] = useState([]);
  const [methods, setMethods] = useState([]);      // how the paint goes on (Roller / Spray ...)
  const [methodId, setMethodId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [tierId, setTierId] = useState('');
  const [extOpen, setExtOpen] = useState(false);   // the "Add exterior" page
  const [colors, setColors] = useState([]);
  const [putty, setPutty] = useState({ single: 0, double: 0, triple: 0 });
  const [primer, setPrimer] = useState({ single: 0, double: 0, triple: 0 });
  const [extraFinishes, setExtraFinishes] = useState([]);
  const [extras, setExtras] = useState({ seepageRatePerSqft: 0, addOns: [] });
  const [pickedAddOns, setPickedAddOns] = useState([]);
  const [templateName, setTemplateName] = useState('');
  const [custEstimate, setCustEstimate] = useState(consultation.estimate || null);
  const [details, setDetails] = useState({ painterDays: 0, jobStartDate: '' });
  const [quote, setQuote] = useState(null);
  const [unpriced, setUnpriced] = useState([]);
  const [pricing, setPricing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [extraName, setExtraName] = useState('');
  const [paints, setPaints] = useState([]);
  const [quoteStatus, setQuoteStatus] = useState('');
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
          getQuotationByConsultationId(consultation._id), getPaintingBrands(), getOpeningPaints().catch(() => null)
        ]);
        getPaintingExtras().then((r) => { if (!cancelled && r?.success) setExtras(r.data || { seepageRatePerSqft: 0, crackSeal: {}, addOns: [] }); }).catch(() => {});
        if (cancelled) return;
        setPaints(paintRes?.success ? (paintRes.data || []) : []);
        const list = brandRes?.success ? (brandRes.data || []).filter((b) => (b.tiers || []).length > 0) : [];
        setBrands(list);
        const methodList = brandRes?.success ? (brandRes.methods || []) : [];
        setMethods(methodList);

        const q = existing?.success ? existing.data : null;
        if (q && q.status) {
          quoteIdRef.current = q._id;
          setQuote(q);
          setQuoteStatus(q.status);
          const loaded = (q.rooms || []).map((r) => ({
            ...r,
            _localId: `r_${Math.random()}`,
            walls: (r.walls || []).map((w) => ({ ...w, _localId: `w_${Math.random()}` }))
          }));
          setRooms(loaded);
          setPickedAddOns((q.vendorExtras?.addOns || []).map((a) => ({ addOnId: String(a.addOnId), qty: a.qty || 1 })));
          const first = loaded.find((r) => !isExteriorBlock(r) && r.brandId && r.tierId);
          if (first) { setBrandId(String(first.brandId)); setTierId(String(first.tierId)); }
          if (q.applicationMethod?.methodId) setMethodId(String(q.applicationMethod.methodId));
          else if (methodList.length === 1) setMethodId(String(methodList[0]._id));
          setDetails({ painterDays: q.painterDays || 0, jobStartDate: q.jobStartDate ? new Date(q.jobStartDate).toISOString().split('T')[0] : '' });
          if (q.rooms?.length) setStep(q.status === 'DRAFT' ? 1 : 3);
        } else {
          if (methodList.length === 1) setMethodId(String(methodList[0]._id));
          const t = await getTemplateForConsultation(consultation._id);
          if (!cancelled && t?.success && t.data?.rooms?.length) {
            setRooms(t.data.rooms.map(createRoomFromTemplate));
            setTemplateName(t.data.name || t.data.propertyType || '');
          }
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

  // the colours of the chosen brand (+ the putty rates)
  useEffect(() => {
    let alive = true;
    getPaintColors(brandId).then((r) => { if (alive && r?.success) { setColors(r.data || []); setPutty(r.putty || { single: 0, double: 0, triple: 0 }); setPrimer(r.primer || { single: 0, double: 0, triple: 0 }); setExtraFinishes(r.extraFinishes || []); } }).catch(() => {});
    return () => { alive = false; };
  }, [brandId]);

  const readOnly = !!quoteStatus && !EDITABLE.includes(quoteStatus);
  const alreadySent = quoteStatus === 'SENT_TO_CUSTOMER' || (!!quote?.customerSharedAt && !readOnly);
  // only the brands admin allows with the chosen method (no method chosen = all of them)
  const methodBrands = useMemo(
    () => brands.filter((b) => !methodId || !(b.applicationMethodIds || []).length || (b.applicationMethodIds || []).includes(String(methodId))),
    [brands, methodId]
  );
  const chosenMethod = methods.find((m) => String(m._id) === String(methodId));
  const chosenBrand = methodBrands.find((b) => String(b._id) === String(brandId));
  const chosenTier = chosenBrand?.tiers.find((t) => String(t._id) === String(tierId));
  const exteriorPaints = extras.exteriorPaints || [];

  // an exterior block keeps its own paint — the room brand / tier never goes on it
  const withPaint = useCallback(
    (list) => list.map((r) => (isExteriorBlock(r) ? r : { ...r, brandId: brandId || '', tierId: tierId || '' })),
    [brandId, tierId]
  );
  const totalArea = useMemo(() => Math.round(rooms.reduce((s, r) => s + roomArea(r), 0) * 100) / 100, [rooms]);
  const interiorRooms = useMemo(() => rooms.filter((r) => !isExteriorBlock(r)), [rooms]);
  const measuredRooms = useMemo(() => interiorRooms.filter(roomMeasured), [interiorRooms]);
  const extBlock = useMemo(() => rooms.find(isExteriorBlock) || null, [rooms]);
  const extArea = extBlock ? roomArea(extBlock) : 0;
  // the brand + tier are only needed when a room is being painted; an exterior-only quote does not need them
  const needsBrand = measuredRooms.length > 0;

  const priceNow = useCallback(async () => {
    const payload = {
      consultationId: consultation._id,
      rooms: stripLocalIds(withPaint(rooms)),
      extraAddOns: pickedAddOns,
      applicationMethodId: methodId || null,
      discount: { type: 'NONE', value: 0, reason: '' },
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
  }, [consultation._id, rooms, details, withPaint, pickedAddOns, methodId]);

  // live price: re-calculated shortly after any change, once there is something measured
  useEffect(() => {
    if (!ready.current || loading || totalArea <= 0 || readOnly) return undefined;
    const t = setTimeout(() => { priceNow(); }, 700);
    return () => clearTimeout(t);
  }, [rooms, brandId, tierId, methodId, details, totalArea, loading, priceNow, readOnly, pickedAddOns]);

  const updateRoom = (id, next) => setRooms((list) => list.map((r) => (r._localId === id ? next : r)));
  const removeRoom = (id) => setRooms((list) => list.filter((r) => r._localId !== id));
  const addExtra = () => {
    const name = extraName.trim();
    if (!name) return;
    setRooms((list) => [...list, createEmptyRoom({ name, code: 'CUSTOM' }, 'INTERIOR')]);
    setExtraName('');
  };

  // another brand's colours do not apply: clear them when the brand changes
  const pickBrand = (id) => {
    setBrandId(String(id)); setTierId('');
    setRooms((list) => list.map((r) => ({
      ...r,
      walls: r.walls.map((w) => ({ ...w, colorId: null })),
      ceiling: r.ceiling ? { ...r.ceiling, colorId: null } : r.ceiling
    })));
  };

  // Roller / Spray is chosen once for the whole quotation; a brand that is not for the new method
  // (and its colours) cannot stay picked.
  const pickMethod = (id) => {
    const next = String(id);
    setMethodId(next);
    const stillOk = brands.some((b) => String(b._id) === String(brandId) && (!(b.applicationMethodIds || []).length || (b.applicationMethodIds || []).includes(next)));
    if (brandId && !stillOk) pickBrand('');
  };

  // the exterior block: added once, edited on its own page
  const addExterior = () => {
    const block = createExteriorBlock();
    setRooms((list) => [...list, block]);
    setExtOpen(true);
  };
  const removeExterior = () => {
    if (!extBlock) return;
    if (!window.confirm('Remove the exterior from this quotation?')) return;
    setRooms((list) => list.filter((r) => r._localId !== extBlock._localId));
    setExtOpen(false);
  };

  const goNext = () => {
    if (step === 1) {
      if (totalArea <= 0) return toast.error('Enter the length and height of at least one wall');
    }
    if (step === 2) {
      if (methods.length > 0 && !methodId) return toast.error('Choose how the paint goes on (Roller / Spray)');
      if (needsBrand && !chosenTier) return toast.error('Choose the paint brand and tier');
    }
    setStep((s) => Math.min(3, s + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const goBack = () => { setStep((s) => Math.max(1, s - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const gotoStep = (n) => {
    if (n > 1 && totalArea <= 0) return toast.error('Measure the walls first');
    if (n > 2 && needsBrand && !chosenTier) return toast.error('Choose the paint brand and tier first');
    setStep(n);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = async () => {
    if (totalArea <= 0) return toast.error('Enter the wall sizes first');
    if (methods.length > 0 && !methodId) return toast.error('Choose how the paint goes on (Roller / Spray)');
    if (needsBrand && !chosenTier) return toast.error('Choose the paint brand and tier');
    if (extBlock && extArea > 0 && !extBlock.exteriorPaintId) return toast.error('Choose the exterior paint');
    setSubmitting(true);
    try {
      const priced = await priceNow();
      if (!priced) return;
      const res = await submitQuotationToAdmin(priced._id);
      if (res.success) {
        toast.success(alreadySent ? 'Updated quotation sent to the customer' : 'Quotation sent to the customer');
        onComplete?.();
      } else {
        toast.error(res.message || 'Could not send the quotation');
      }
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not send the quotation');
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
  const charges = quote?.additionalCharges || [];
  const breakdown = quote?.categoryBreakdown || {};
  const sentRooms = (quote?.rooms || []).filter((r) => (r.sqft || 0) > 0);
  // Price details: everything priced room by room is shown as one Interior and one Exterior total;
  // what belongs to the whole quote (add-ons, delivery ...) stays as its own line.
  const costedRooms = sentRooms.filter((r) => Number(r.cost?.total) > 0);
  const interiorPriced = costedRooms.filter((r) => r.scope !== 'EXTERIOR');
  const exteriorPriced = costedRooms.filter((r) => r.scope === 'EXTERIOR');
  const quoteLines = [
    ...(quote?.vendorExtras?.addOns || []).map((a) => ({ title: a.name, amount: a.cost })),
    ...(Number(quote?.deliveryCharge) > 0 ? [{ title: 'Project Delivery Charges', amount: quote.deliveryCharge }] : []),
    ...charges.filter((c) => c.kind === 'ADDON')
  ];
  const sumOf = (list, pick) => list.reduce((t, x) => t + (Number(pick(x)) || 0), 0);
  const unexplained = Math.round((sumOf(charges, (c) => c.amount) - sumOf(costedRooms, (r) => r.cost.total) - sumOf(quoteLines, (l) => l.amount)) * 100) / 100;
  // an old quotation without room costs (or one that does not add up this way) keeps the plain line list
  const grouped = costedRooms.length > 0 && unexplained > -1;
  const otherLines = grouped ? [...quoteLines, ...(unexplained >= 1 ? [{ title: 'Other charges', amount: unexplained }] : [])] : charges;

  return (
    <div className="pj-ui min-h-screen bg-gray-50 pb-48">
      {/* Header + stepper */}
      <header className="bg-white border-b border-gray-100 sticky top-0 z-30">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <button type="button" onClick={step > 1 ? goBack : onBack} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600" aria-label="Back"><FiArrowLeft /></button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold text-gray-900 leading-tight">Site survey quotation</h1>
            <p className="text-[11px] text-gray-400 truncate">{templateName || consultation.propertyType} · {totalArea} sq ft measured</p>
          </div>
        </div>
        <div className="max-w-2xl mx-auto px-4 pb-3">
          <ol className="flex items-center">
            {STEPS.map((s, i) => {
              const done = step > s.id; const on = step === s.id;
              return (
                <li key={s.id} className={`flex items-center ${i < STEPS.length - 1 ? 'flex-1' : ''}`}>
                  <button type="button" onClick={() => gotoStep(s.id)} className="flex items-center gap-2 min-w-0">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 border-2 ${done ? 'bg-emerald-500 border-emerald-500 text-white' : on ? 'bg-white text-[#B33A35]' : 'bg-white border-gray-200 text-gray-400'}`} style={on ? { borderColor: RED } : undefined}>
                      {done ? <FiCheck className="w-3.5 h-3.5" /> : s.id}
                    </span>
                    <span className={`text-[11px] font-bold truncate ${on ? 'text-gray-900' : 'text-gray-400'}`}>{s.label}</span>
                  </button>
                  {i < STEPS.length - 1 && <span className={`flex-1 h-0.5 mx-2 rounded ${done ? 'bg-emerald-500' : 'bg-gray-200'}`} />}
                </li>
              );
            })}
          </ol>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {readOnly && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
            <p className="font-bold text-sm">The customer accepted this quotation</p>
            <p className="mt-0.5">It can no longer be changed. Your part of this job is complete — admin now assigns the painting work.</p>
          </div>
        )}
        {!readOnly && alreadySent && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            <p className="font-bold text-sm">Already sent to the customer</p>
            <p className="mt-0.5">You can still fix it until they accept. While you edit, the customer will not see it — tap <b>Update &amp; resend</b> in step 3.</p>
          </div>
        )}

        {/* customer (every step) */}
        <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-bold text-gray-900"><FiHome style={{ color: RED }} /> {customerName}{consultation.propertyType ? ` · ${consultation.propertyType}` : ''}</div>
          {customerPhone && <div className="flex items-center gap-2 text-xs text-gray-500"><FiPhone className="text-gray-400" /> {customerPhone}</div>}
          {address && <div className="flex items-start gap-2 text-xs text-gray-500"><FiMapPin className="text-gray-400 mt-0.5 shrink-0" /> <span>{address}</span></div>}
        </section>

        {/* ─── STEP 1 ─── */}
        {step === 1 && (
          <>
            {custEstimate && (
              <section className="bg-amber-50/70 border border-amber-100 rounded-2xl p-4">
                <h2 className="text-sm font-bold text-gray-900">What the customer saw</h2>
                <p className="text-[11px] text-gray-500 mb-1.5">Approximate estimate: {money(custEstimate.total)} · the final price is your quotation.</p>
                <ul className="text-xs text-gray-700 space-y-0.5">{(custEstimate.picked || []).map((x, i) => <li key={i}><span className="font-semibold">{x.group}:</span> {(x.options || []).map((o) => o.title).join(', ')}</li>)}</ul>
              </section>
            )}
            <div>
              <h2 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-2">Step 1 · Measure rooms &amp; walls</h2>
              <div className="space-y-3">
                {interiorRooms.map((r) => (
                  <MeasureRoom key={r._localId} room={r} readOnly={readOnly} extras={extras} onChange={(next) => updateRoom(r._localId, next)} onRemove={interiorRooms.length > 1 ? () => removeRoom(r._localId) : null} />
                ))}
              </div>
              {!readOnly && (
                <div className="mt-3 flex items-center gap-2">
                  <input value={extraName} onChange={(e) => setExtraName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addExtra(); }}
                    placeholder="Another room / area (e.g. Passage)" className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-[#B33A35]" />
                  <button type="button" onClick={addExtra} disabled={!extraName.trim()} className="px-4 py-2.5 rounded-xl text-white text-sm font-bold disabled:opacity-40" style={{ background: RED }}>Add</button>
                </div>
              )}
            </div>
          </>
        )}

        {/* ─── STEP 2 ─── */}
        {step === 2 && (
          <>
            {/* how the paint goes on: one choice for the whole quotation */}
            {methods.length > 0 && (
              <section className="bg-white rounded-2xl border border-gray-200 p-4">
                <h2 className="text-sm font-bold text-gray-900">How will you paint?</h2>
                <p className="text-[11px] text-gray-400 mb-3">One for the whole quotation. Only the brands admin allows with it are shown below.</p>
                <div className="flex flex-wrap gap-2">
                  {methods.map((m) => {
                    const on = String(m._id) === String(methodId);
                    return (
                      <button key={m._id} type="button" disabled={readOnly} onClick={() => pickMethod(m._id)}
                        className={`px-4 py-2 rounded-full text-xs font-bold border transition ${on ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200'}`}
                        style={on ? { background: RED } : undefined}>{m.name}</button>
                    );
                  })}
                </div>
                {!methodId && <p className="mt-2 text-[11px] text-amber-600">Choose one to see the brands and the labour cost.</p>}
              </section>
            )}

            <section className="bg-white rounded-2xl border border-gray-200 p-4">
              <h2 className="text-sm font-bold text-gray-900">Paint brand &amp; tier</h2>
              <p className="text-[11px] text-gray-400 mb-3">Used for every room. The rate is the paint; the labour is shown below. Colours are of the brand you pick.</p>
              {brands.length === 0 ? <p className="text-xs text-amber-600">Admin has not added any brand rates yet.</p> : methodBrands.length === 0 ? (
                <p className="text-xs text-amber-600">No brand is set up for {chosenMethod?.name || 'this method'} yet. Pick another method, or ask admin to allow a brand for it.</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {methodBrands.map((b) => {
                      const on = String(b._id) === String(brandId);
                      return <button key={b._id} type="button" disabled={readOnly} onClick={() => pickBrand(b._id)} className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${on ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200'}`} style={on ? { background: RED } : undefined}>{b.name}</button>;
                    })}
                  </div>
                  {chosenBrand && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {chosenBrand.tiers.map((t) => {
                        const on = String(t._id) === String(tierId);
                        return (
                          <button key={t._id} type="button" disabled={readOnly} onClick={() => setTierId(String(t._id))} className={`text-left rounded-xl border p-3 transition ${on ? 'bg-[#FBEEED]' : 'bg-white border-gray-200'}`} style={on ? { borderColor: RED } : undefined}>
                            <p className="text-xs font-bold text-gray-900 flex items-center justify-between">{t.name} {on && <FiCheck style={{ color: RED }} />}</p>
                            <p className="text-[11px] font-semibold text-gray-500">₹{t.ratePerSqft} <span className="font-medium text-gray-400">/ sq ft paint</span></p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* what the vendor earns: the admin's labour rates and the running total */}
            {chosenTier && <LabourCard brand={chosenBrand} methodName={chosenMethod?.name} labourSummary={quote?.labourSummary} />}

            <div>
              <h2 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-2">Step 2 · Putty, paint &amp; colour for each wall</h2>
              {!chosenTier && needsBrand ? (
                <p className="text-xs text-gray-400 bg-white rounded-2xl border border-gray-200 px-4 py-6 text-center">Choose the brand and tier above to set each wall's finish.</p>
              ) : (
                <div className="space-y-3">
                  {measuredRooms.map((r) => <FinishRoom key={r._localId} room={r} colors={colors} putty={putty} primer={primer} extraFinishes={extraFinishes} readOnly={readOnly} onChange={(next) => updateRoom(r._localId, next)} />)}
                  <OpeningsPaint rooms={measuredRooms} paints={paints} readOnly={readOnly} onChange={updateRoom} />
                  <ExtrasSection extras={extras} picked={pickedAddOns} setPicked={setPickedAddOns} readOnly={readOnly} />

                  {/* Add exterior: the outside of the building, on its own page */}
                  <section className="bg-white rounded-2xl border border-gray-200 p-4">
                    <h3 className="text-sm font-bold text-gray-900">Exterior</h3>
                    <p className="text-[11px] text-gray-400 mt-0.5">The outside of the building — front, back and sides — with its own exterior paint.</p>
                    {!extBlock ? (
                      <button type="button" disabled={readOnly} onClick={addExterior}
                        className="mt-3 w-full rounded-xl border border-dashed py-3 text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-1.5"
                        style={{ borderColor: RED, color: RED }}>
                        <FiPlus /> Add exterior
                      </button>
                    ) : (
                      <button type="button" onClick={() => setExtOpen(true)}
                        className="mt-3 w-full flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-left active:bg-gray-50">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-bold text-gray-900">{extArea ? `${extArea} sq ft` : 'No size yet'}</span>
                          <span className="block text-[11px] text-gray-500 truncate">
                            {exteriorPaints.find((p) => String(p._id) === String(extBlock.exteriorPaintId || ''))?.name || 'Choose the exterior paint'}
                            {` · ${(extBlock.walls || []).length} side${(extBlock.walls || []).length === 1 ? '' : 's'}`}
                          </span>
                        </span>
                        <FiArrowRight className="text-gray-400 shrink-0" />
                      </button>
                    )}
                    {extBlock && extArea > 0 && !extBlock.exteriorPaintId && (
                      <p className="mt-2 text-[11px] text-amber-600">Choose the exterior paint — the exterior is not priced without it.</p>
                    )}
                  </section>
                </div>
              )}
            </div>
          </>
        )}

        {/* ─── STEP 3 ─── */}
        {step === 3 && (
          <>
            <div>
              <h2 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-2">Step 3 · Full quotation</h2>
              <div className="space-y-3">
                {measuredRooms.map((r) => {
                  const server = sentRooms.find((x) => x.name === r.name);
                  return (
                    <section key={r._localId} className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                      <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900 truncate">{r.name}</p>
                          <p className="text-[11px] text-gray-400">{roomArea(r)} sq ft · {chosenBrand?.name} {chosenTier?.name}{chosenTier ? ` @ ₹${chosenTier.ratePerSqft}` : ''}</p>
                        </div>
                        {server?.pricing?.cost > 0 && <span className="text-sm font-bold text-gray-900 shrink-0">{money(server.pricing.cost)}</span>}
                      </div>
                      <ul className="divide-y divide-gray-50">
                        {r.walls.filter(isMeasured).map((w) => {
                          const c = colors.find((x) => String(x._id) === String(w.colorId || ''));
                          return (
                            <li key={w._localId} className={`px-4 py-2.5 flex items-center gap-3 ${w.paintingRequired === false ? 'opacity-50' : ''}`}>
                              {c ? <Swatch color={c} size="w-7 h-7" /> : <span className="w-7 h-7 rounded-md bg-gray-100 shrink-0" />}
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-gray-800">{w.name} <span className="font-medium text-gray-400">· {w.width}×{w.height}{sumDeductions(w) ? ` − ${sumDeductions(w)}` : ''} = {wallNet(w)} sq ft</span></p>
                                <p className="text-[11px] text-gray-500 truncate">
                                  {w.paintingRequired === false ? 'Not painted' : [
                                    w.puttyCoats ? `Putty ${coatLabel(w.puttyCoats)}` : 'No putty',
                                    w.primerCoats ? `Primer ${coatLabel(w.primerCoats)}` : '',
                                    ...extraFinishes.filter((f) => w.extraCoats?.[f._id]).map((f) => `${f.name} ${coatLabel(w.extraCoats[f._id])}`),
                                    `paint ${coatLabel(Number(w.paintCoats) === 1 ? 1 : 2)}`,
                                    c ? `${c.name} (${c.code})` : 'no colour'
                                  ].filter(Boolean).join(' · ')}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                        {ceilingGross(r) > 0 && (
                          <li className="px-4 py-2.5 text-xs text-gray-600">Ceiling · {ceilingGross(r)} sq ft{r.ceiling.puttyCoats ? ` · putty ${coatLabel(r.ceiling.puttyCoats)}` : ''}</li>
                        )}
                      </ul>
                      {server && (server.cost || server.materialList) && (
                        <div className="border-t border-gray-100 bg-gray-50/60 p-3"><RoomSummary room={server} combineLabour /></div>
                      )}
                    </section>
                  );
                })}

                {/* the exterior block, priced with its own paint */}
                {extBlock && extArea > 0 && (() => {
                  const server = sentRooms.find((x) => x.blockType === 'EXTERIOR') || null;
                  const paint = exteriorPaints.find((p) => String(p._id) === String(extBlock.exteriorPaintId || ''));
                  return (
                    <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                      <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900 truncate">Exterior</p>
                          <p className="text-[11px] text-gray-400">{extArea} sq ft · {paint ? `${paint.name} @ ₹${paint.ratePerSqft}` : 'no paint chosen'}</p>
                        </div>
                        {server?.pricing?.cost > 0 && <span className="text-sm font-bold text-gray-900 shrink-0">{money(server.pricing.cost)}</span>}
                      </div>
                      <ul className="divide-y divide-gray-50">
                        {(extBlock.walls || []).filter(isMeasured).map((w) => (
                          <li key={w._localId} className={`px-4 py-2.5 ${w.paintingRequired === false ? 'opacity-50' : ''}`}>
                            <p className="text-xs font-bold text-gray-800">{w.name} <span className="font-medium text-gray-400">· {w.width}×{w.height}{sumDeductions(w) ? ` − ${sumDeductions(w)}` : ''} = {wallNet(w)} sq ft</span></p>
                            <p className="text-[11px] text-gray-500 truncate">
                              {w.paintingRequired === false ? 'Not painted' : [
                                w.puttyCoats ? `Putty ${coatLabel(w.puttyCoats)}` : 'No putty',
                                w.primerCoats ? `Primer ${coatLabel(w.primerCoats)}` : '',
                                `paint ${coatLabel(Number(w.paintCoats) === 1 ? 1 : 2)}`
                              ].filter(Boolean).join(' · ')}
                            </p>
                          </li>
                        ))}
                      </ul>
                      {server && (server.cost || server.materialList) && (
                        <div className="border-t border-gray-100 bg-gray-50/60 p-3"><RoomSummary room={server} combineLabour /></div>
                      )}
                    </section>
                  );
                })()}
              </div>
            </div>

            {/* job details */}
            <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
              <h2 className="text-sm font-bold text-gray-900">Job details</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 mb-1">Painter days</label>
                  <input type="number" min="0" disabled={readOnly} value={details.painterDays || ''} onChange={(e) => setDetails({ ...details, painterDays: Number(e.target.value) || 0 })} placeholder="e.g. 4" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-[#B33A35]" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 mb-1">Start date</label>
                  <input type="date" disabled={readOnly} min={new Date().toISOString().split('T')[0]} value={details.jobStartDate || ''} onChange={(e) => setDetails({ ...details, jobStartDate: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-[#B33A35]" />
                </div>
              </div>
            </section>

            {/* material list (litres of paint, kg of putty / primer ...) */}
            <MaterialList materialList={quote?.materialList} fileName={`material-list-${consultation._id}`} meta={{ customer: customerName, address }} />

            {/* price */}
            <section className="bg-white rounded-2xl border border-gray-200 p-4">
              <h2 className="text-sm font-bold text-gray-900 mb-2">Price details</h2>
              {totalArea <= 0 ? <p className="text-xs text-gray-400">Enter the wall sizes in step 1.</p> : (
                <div className="space-y-1.5 text-sm">
                  {grouped && (
                    <div className="space-y-2 pb-1">
                      <CostGroup title="Interior" rooms={interiorPriced} />
                      <CostGroup title="Exterior" rooms={exteriorPriced} />
                    </div>
                  )}
                  {otherLines.map((c, i) => (
                    <div key={i} className="flex justify-between gap-3 text-gray-600">
                      <span className="min-w-0"><span className="block truncate">{c.title}</span>{c.remarks && <span className="block text-[11px] text-gray-400">{c.remarks}</span>}</span>
                      <span className="font-semibold text-gray-900 whitespace-nowrap">{money(c.amount)}</span>
                    </div>
                  ))}
                  {Number(summary.discount) > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>−{money(summary.discount)}</span></div>}
                  <div className="flex justify-between text-gray-500 pt-1 border-t border-gray-100"><span>GST ({quote?.gst?.gstPercentage || 18}%) included</span><span>{money(summary.gst)}</span></div>
                  <div className="flex justify-between pt-2 border-t border-gray-100 font-bold text-gray-900 text-base"><span>Total</span><span>{money(summary.grandTotal)}</span></div>
                  {Number(quote?.labourSummary?.total) > 0 && (
                    <div className="flex justify-between text-emerald-700 text-xs pt-1"><span>Total labour charge (your earning)</span><span className="font-bold">{money(quote.labourSummary.total)}</span></div>
                  )}
                  {unpriced.length > 0 && !pricing && <p className="text-[11px] text-amber-600 pt-1">Pick a brand and tier to price: {unpriced.join(', ')}</p>}
                  {breakdown && Number(breakdown.others) > 0 && null}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Sticky bar: total + navigation — sits just above the vendor bottom nav */}
      <div className="fixed left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]" style={{ bottom: 'calc(54px + env(safe-area-inset-bottom, 0px))', zIndex: 70 }}>
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-gray-400 font-semibold">{pricing ? 'Calculating…' : 'Quotation total'}</p>
            <p className="text-lg font-bold text-gray-900 leading-tight">{money(summary.grandTotal)}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {step > 1 && <button type="button" onClick={goBack} className="px-4 py-3 rounded-xl border border-gray-300 text-gray-700 text-sm font-bold">Back</button>}
            {step < 3 ? (
              <button type="button" onClick={goNext} className="px-6 py-3 rounded-xl text-white text-sm font-bold flex items-center gap-2" style={{ background: RED }}>
                {step === 1 ? 'Next: finish & colour' : 'Next: review'} <FiArrowRight />
              </button>
            ) : (
              <button type="button" onClick={submit} disabled={readOnly || submitting || pricing || totalArea <= 0 || (needsBrand && !chosenTier)}
                className="px-6 py-3 rounded-xl text-white text-sm font-bold disabled:opacity-40 flex items-center gap-2" style={{ background: RED }}>
                <FiSend /> {readOnly ? 'Accepted' : submitting ? 'Sending…' : (alreadySent ? 'Update & resend' : 'Send to customer')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* "Add exterior": its own page over everything else */}
      {extOpen && extBlock && (
        <ExteriorSheet
          block={extBlock}
          paints={exteriorPaints}
          putty={putty}
          primer={primer}
          extras={extras}
          readOnly={readOnly}
          onChange={(next) => updateRoom(extBlock._localId, next)}
          onRemove={removeExterior}
          onClose={() => setExtOpen(false)}
          priced={sentRooms.find((r) => r.blockType === 'EXTERIOR') || null}
          pricing={pricing}
        />
      )}
    </div>
  );
};

export default SurveyQuoteForm;
