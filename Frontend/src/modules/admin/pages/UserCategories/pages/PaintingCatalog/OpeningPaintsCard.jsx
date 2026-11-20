import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2, FiSave } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';

/**
 * Paints for doors & windows (Enamel, PU, Melamine …), each priced per sq ft.
 *
 * On the quotation the vendor deducts each door / window from the wall and can pick one of these
 * paints for it: that door's / window's area × this rate is added to the quotation as its own line.
 */
const OpeningPaintsCard = () => {
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => { if (res.success) setRows((res.data?.openingPaints || []).map((a) => ({ ...a, packs: packsToForm(a.packs) }))); })
      .catch(() => toast.error('Could not load door & window paints'));
  }, []);

  const setRow = (i, patch) => setRows((list) => list.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const save = async () => {
    const list = rows.filter((a) => String(a.name || '').trim());
    if (list.some((a) => a.pricePerSqft === '' || Number(a.pricePerSqft) < 0 || Number.isNaN(Number(a.pricePerSqft)))) {
      toast.error('Enter the price per sq ft for every paint');
      return false;
    }
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({
        openingPaints: list.map((a) => ({
          ...(a._id ? { _id: a._id } : {}),
          name: a.name.trim(),
          description: a.description || '',
          pricePerSqft: Number(a.pricePerSqft),
          packs: packsForSave(a.packs),
          isActive: a.isActive !== false
        }))
      });
      if (res.success) {
        setRows((res.data?.openingPaints || []).map((a) => ({ ...a, packs: packsToForm(a.packs) })));
        toast.success('Door & window paints saved');
        return true;
      }
      toast.error(res.message || 'Could not save');
      return false;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-start justify-between gap-3 mb-1">
        <div>
          <h3 className="text-base font-bold text-gray-900">Door &amp; window paints</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            The vendor deducts doors and windows from the wall, then picks one of these paints for each. Its area × this rate is added to the quotation.
          </p>
        </div>
        <button onClick={() => setRows((list) => [...list, { name: '', description: '', pricePerSqft: '', packs: [], isActive: true }])} className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold">
          <FiPlus /> Add paint
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-gray-400">No paints yet. Click "Add paint" (for example Enamel ₹30 per sq ft).</p>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.map((a, i) => (
            <div key={a._id || i} className={`rounded-xl border p-3 space-y-2 ${a.isActive !== false ? 'border-gray-100' : 'border-gray-100 bg-gray-50 opacity-70'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <input value={a.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="Paint, e.g. Enamel"
                className="flex-1 min-w-[140px] border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500" />
              <input value={a.description || ''} onChange={(e) => setRow(i, { description: e.target.value })} placeholder="Short note (optional)"
                className="flex-1 min-w-[140px] border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500" />
              <div className="relative w-36">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
                <input type="number" min="0" step="0.5" value={a.pricePerSqft} onChange={(e) => setRow(i, { pricePerSqft: e.target.value })} placeholder="per sq ft"
                  className="w-full border border-gray-200 rounded-xl pl-7 pr-3 py-2.5 text-sm outline-none focus:border-blue-500" />
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 cursor-pointer select-none">
                <input type="checkbox" checked={a.isActive !== false} onChange={(e) => setRow(i, { isActive: e.target.checked })} className="accent-blue-600" /> Show
              </label>
              <button onClick={() => setRows((list) => list.filter((_, idx) => idx !== i))} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-4 h-4" /></button>
            </div>
            <PacksEditor value={a.packs || []} defaultUnit="L" onChange={(packs) => setRow(i, { packs })} onSave={() => save()} />
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-end mt-4">
        <button onClick={save} disabled={saving} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
          <FiSave /> {saving ? 'Saving…' : 'Save paints'}
        </button>
      </div>
    </div>
  );
};

export default OpeningPaintsCard;
