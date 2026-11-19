import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2, FiSave } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';

/**
 * Add-ons the vendor can put on a quotation at the end (Roller, Masking, Scaffolding ...). Admin sets each price:
 * "Fixed" = price x the quantity the vendor enters; "Per sq ft" = price x the quotation painted area.
 */
const VendorAddOnsCard = () => {
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => { if (res.success) setRows((res.data?.vendorAddOns || []).map((a) => ({ ...a }))); })
      .catch(() => toast.error('Could not load the add-ons'));
  }, []);

  const setRow = (i, patch) => setRows((list) => list.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const save = async () => {
    const list = rows.filter((a) => String(a.name || '').trim());
    if (list.some((a) => a.price === '' || Number(a.price) < 0 || Number.isNaN(Number(a.price)))) return toast.error('Enter the price for every add-on');
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({
        vendorAddOns: list.map((a) => ({
          ...(a._id ? { _id: a._id } : {}),
          name: a.name.trim(), description: a.description || '', price: Number(a.price), unit: a.unit === 'PER_SQFT' ? 'PER_SQFT' : 'FIXED', isActive: a.isActive !== false
        }))
      });
      if (res.success) { setRows((res.data?.vendorAddOns || []).map((a) => ({ ...a }))); toast.success('Add-ons saved'); }
      else toast.error(res.message || 'Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-start justify-between gap-3 mb-1">
        <div>
          <h3 className="text-base font-bold text-gray-900">Vendor add-ons</h3>
          <p className="text-xs text-gray-400 mt-0.5">Shown to the vendor at the end of the quotation (Roller, Masking, Scaffolding …). What the vendor ticks is added to the quotation at the price you set here.</p>
        </div>
        <button onClick={() => setRows((l) => [...l, { name: '', description: '', price: '', unit: 'FIXED', isActive: true }])} className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"><FiPlus /> Add add-on</button>
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-gray-400">No add-ons yet. Click "Add add-on" (for example Roller ₹150, fixed).</p>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.map((a, i) => (
            <div key={a._id || i} className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 ${a.isActive !== false ? 'border-gray-100' : 'border-gray-100 bg-gray-50 opacity-70'}`}>
              <input value={a.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="Add-on, e.g. Roller"
                className="flex-1 min-w-[140px] border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500" />
              <input value={a.description || ''} onChange={(e) => setRow(i, { description: e.target.value })} placeholder="Short note (optional)"
                className="flex-1 min-w-[140px] border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500" />
              <div className="relative w-32">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
                <input type="number" min="0" step="0.5" value={a.price} onChange={(e) => setRow(i, { price: e.target.value })} placeholder="price"
                  className="w-full border border-gray-200 rounded-xl pl-7 pr-3 py-2.5 text-sm outline-none focus:border-blue-500" />
              </div>
              <select value={a.unit || 'FIXED'} onChange={(e) => setRow(i, { unit: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-blue-500 bg-white">
                <option value="FIXED">Fixed (× quantity)</option>
                <option value="PER_SQFT">Per sq ft (painted area)</option>
              </select>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 cursor-pointer select-none">
                <input type="checkbox" checked={a.isActive !== false} onChange={(e) => setRow(i, { isActive: e.target.checked })} className="accent-blue-600" /> Show
              </label>
              <button onClick={() => setRows((l) => l.filter((_, idx) => idx !== i))} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-end mt-4">
        <button onClick={save} disabled={saving} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60"><FiSave /> {saving ? 'Saving…' : 'Save add-ons'}</button>
      </div>
    </div>
  );
};

export default VendorAddOnsCard;
