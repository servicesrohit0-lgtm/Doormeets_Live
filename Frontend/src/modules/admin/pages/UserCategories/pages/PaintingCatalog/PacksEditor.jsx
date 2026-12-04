import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2, FiSave, FiCheck, FiLoader } from 'react-icons/fi';

/**
 * "Coverage of each pack": rows of  [size] [unit]  covers  [sq ft].  e.g. 1 L covers 300 sq ft, 500 ml covers 200 sq ft.
 * The material list of a quotation uses these to work out which packs to buy (e.g. 500 sq ft = 1 L + 500 ml = 1.5 L).
 * `defaultUnit` is L for paints and kg for putty.
 *
 * With `onSave` the editor has its own Save button: it validates the rows, calls onSave(packsForSave) (resolve true when it
 * worked) and then shows "Saved" so the admin can see it went through; any later edit shows "Unsaved changes" again.
 */
const PRESETS = {
  L: [{ size: '1', unit: 'L' }, { size: '500', unit: 'ml' }, { size: '250', unit: 'ml' }],
  kg: [{ size: '1', unit: 'kg' }, { size: '500', unit: 'g' }]
};

export const packsToForm = (packs) => (packs || []).map((p) => ({ size: String(p.size), unit: p.unit, coverageSqft: String(p.coverageSqft) }));
// only complete rows are saved
export const packsForSave = (rows) => (rows || [])
  .filter((p) => Number(p.size) > 0 && Number(p.coverageSqft) > 0)
  .map((p) => ({ size: Number(p.size), unit: p.unit, coverageSqft: Number(p.coverageSqft) }));
const incomplete = (rows) => (rows || []).some((p) => !(Number(p.size) > 0 && Number(p.coverageSqft) > 0));

const PacksEditor = ({ value = [], onChange, onSave, defaultUnit = 'L', disabled }) => {
  const rows = value || [];
  const [status, setStatus] = useState('idle'); // idle | dirty | saved
  const [saving, setSaving] = useState(false);
  // Every pack row can pick any unit — some brands sell putty/primer in a different form (e.g. paste in litres, not just kg powder).
  const ALL_UNITS = ['L', 'ml', 'kg', 'g'];
  const units = [defaultUnit, ...ALL_UNITS.filter((u) => u !== defaultUnit)];
  const change = (next) => { setStatus('dirty'); onChange(next); };
  const set = (i, patch) => change(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const presets = (PRESETS[defaultUnit] || PRESETS.L).filter((p) => !rows.some((r) => r.size === p.size && r.unit === p.unit));

  // A shop price per pack is just a calculator here — never saved — so the admin can see what ₹/sq
  // ft that works out to, across every pack size, before typing the rate itself above.
  const perSqft = rows
    .map((r) => (Number(r.price) > 0 && Number(r.coverageSqft) > 0 ? Number(r.price) / Number(r.coverageSqft) : null))
    .filter((n) => n !== null);
  const suggestLow = perSqft.length ? Math.min(...perSqft) : null;
  const suggestHigh = perSqft.length ? Math.max(...perSqft) : null;
  const round2 = (n) => Math.round(n * 100) / 100;

  const save = async () => {
    if (saving || !onSave) return;
    if (incomplete(rows)) return toast.error('Fill the size and the area for every pack, or remove the empty row.');
    setSaving(true);
    try {
      const ok = await onSave(packsForSave(rows));
      setStatus(ok === false ? 'dirty' : 'saved');
    } catch {
      setStatus('dirty');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`rounded-lg border p-3 ${status === 'saved' ? 'border-emerald-200 bg-emerald-50/40' : status === 'dirty' ? 'border-amber-200 bg-amber-50/40' : 'border-gray-200 bg-gray-50'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-gray-600">Coverage of each pack <span className="font-normal text-gray-400">(used for the material list)</span></p>
        {onSave && !disabled && (
          <div className="flex items-center gap-2">
            {status === 'saved' && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600"><FiCheck /> Saved</span>}
            {status === 'dirty' && <span className="text-[11px] font-bold text-amber-600">Unsaved changes</span>}
            <button type="button" onClick={save} disabled={saving}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60 ${status === 'saved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
              {saving ? <FiLoader className="animate-spin" /> : status === 'saved' ? <FiCheck /> : <FiSave />} {saving ? 'Saving…' : status === 'saved' ? 'Saved' : 'Save coverage'}
            </button>
          </div>
        )}
      </div>
      {rows.length === 0 && <p className="mt-1.5 text-[11px] text-gray-400">No pack added yet. e.g. 1 {defaultUnit} covers 200 sq ft.</p>}
      <div className="mt-2 space-y-1.5">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input type="number" min="0" step="any" value={r.size} disabled={disabled} onChange={(e) => set(i, { size: e.target.value })} placeholder="Size"
              className="h-8 w-20 rounded-md border border-gray-300 bg-white px-2.5 text-[13px] outline-none focus:border-blue-600" />
            <select value={r.unit} disabled={disabled} onChange={(e) => set(i, { unit: e.target.value })} className="h-8 rounded-md border border-gray-300 bg-white px-2 text-[13px] outline-none focus:border-blue-600">
              {units.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            <span className="text-xs text-gray-400">covers</span>
            <input type="number" min="0" step="any" value={r.coverageSqft} disabled={disabled} onChange={(e) => set(i, { coverageSqft: e.target.value })} placeholder="Area"
              className="h-8 w-24 rounded-md border border-gray-300 bg-white px-2.5 text-[13px] outline-none focus:border-blue-600" />
            <span className="text-xs text-gray-400">sq ft</span>
            {!disabled && (
              <>
                <span className="text-xs text-gray-300">·</span>
                <span className="text-xs text-gray-400">₹</span>
                <input type="number" min="0" step="any" value={r.price || ''} onChange={(e) => set(i, { price: e.target.value })} placeholder="Price (optional)"
                  title="What this pack costs — only used to suggest a ₹/sq ft rate below, never saved"
                  className="h-8 w-28 rounded-md border border-gray-300 bg-white px-2.5 text-[13px] outline-none focus:border-blue-600" />
                {Number(r.price) > 0 && Number(r.coverageSqft) > 0 && (
                  <span className="text-[11px] font-semibold text-emerald-700">= ₹{round2(Number(r.price) / Number(r.coverageSqft))}/sq ft</span>
                )}
              </>
            )}
            {!disabled && <button type="button" onClick={() => change(rows.filter((_, idx) => idx !== i))} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-3.5 h-3.5" /></button>}
          </div>
        ))}
      </div>
      {suggestLow !== null && (
        <p className="mt-2 text-[11px] font-semibold text-emerald-700">
          Suggested rate, from the pack prices above: {suggestLow === suggestHigh ? `₹${round2(suggestLow)}/sq ft` : `₹${round2(suggestLow)} – ₹${round2(suggestHigh)}/sq ft`}
        </p>
      )}
      {!disabled && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {presets.map((p) => (
            <button key={`${p.size}${p.unit}`} type="button" onClick={() => change([...rows, { size: p.size, unit: p.unit, coverageSqft: '' }])}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-bold text-gray-600 hover:bg-gray-50"><FiPlus className="w-3 h-3" /> {p.size} {p.unit}</button>
          ))}
          <button type="button" onClick={() => change([...rows, { size: '', unit: defaultUnit, coverageSqft: '' }])}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold text-blue-600 hover:bg-blue-50"><FiPlus className="w-3 h-3" /> Other size</button>
        </div>
      )}
    </div>
  );
};

export default PacksEditor;
