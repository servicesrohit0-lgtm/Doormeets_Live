import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiSave } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';

/** Putty rates (₹ per sq ft of the wall it is put on): single hath and double hath. Used in the vendor's step 2. */
const PuttyRatesCard = () => {
  const [single, setSingle] = useState('');
  const [double, setDouble] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    paintingService.getRateCard().then((r) => { if (r.success) { setSingle(String(r.data?.puttySingleRate ?? 0)); setDouble(String(r.data?.puttyDoubleRate ?? 0)); } }).catch(() => {});
  }, []);

  const save = async () => {
    const a = Number(single); const b = Number(double);
    if ([a, b].some((n) => Number.isNaN(n) || n < 0)) return toast.error('Enter the rate for both (0 or more)');
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({ puttySingleRate: a, puttyDoubleRate: b });
      if (res.success) toast.success('Putty rates saved'); else toast.error(res.message || 'Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const F = ({ label, value, onChange }) => (
    <label className="block">
      <span className="block text-[11px] font-bold text-gray-500 mb-1">{label}</span>
      <div className="relative w-44"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
        <input type="number" min="0" step="0.5" value={value} onChange={(e) => onChange(e.target.value)} className="w-full border border-gray-200 rounded-xl pl-7 pr-12 py-2.5 text-sm outline-none focus:border-blue-500" />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-gray-400">/ sq ft</span></div>
    </label>
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <h3 className="text-base font-bold text-gray-900">Putty rates</h3>
      <p className="text-xs text-gray-400 mt-0.5">In the vendor's step 2, each wall gets no putty, a single hath or a double hath. Wall area × this rate is added to the quotation as its own line.</p>
      <div className="flex flex-wrap items-end gap-4 mt-4">
        <F label="Single hath (1 coat)" value={single} onChange={setSingle} />
        <F label="Double hath (2 coats)" value={double} onChange={setDouble} />
        <button onClick={save} disabled={saving} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60"><FiSave /> {saving ? 'Saving…' : 'Save putty rates'}</button>
      </div>
    </div>
  );
};

export default PuttyRatesCard;
