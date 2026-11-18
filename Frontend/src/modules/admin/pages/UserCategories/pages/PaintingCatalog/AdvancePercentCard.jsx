import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiSave, FiPercent } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';

/**
 * Advance payment: the % of the quotation total the customer pays as soon as they confirm it.
 * Set it once here and every new job opens with "Pay advance" for the customer. 0 = set it per job
 * on the Painting Jobs tab.
 */
const AdvancePercentCard = () => {
  const [pct, setPct] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => { if (res.success) setPct(String(res.data?.advancePercent ?? 0)); })
      .catch(() => {});
  }, []);

  const save = async () => {
    const n = Number(pct);
    if (pct === '' || Number.isNaN(n) || n < 0 || n > 100) return toast.error('Enter a % between 0 and 100');
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({ advancePercent: n });
      if (res.success) { setPct(String(res.data?.advancePercent ?? n)); toast.success(n > 0 ? `Customers now pay ${n}% advance after confirming` : 'Advance is now set per job'); }
      else toast.error(res.message || 'Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const n = Number(pct) || 0;
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h3 className="text-base font-bold text-gray-900">Advance payment</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            The share of the quotation total the customer pays in the app as soon as they confirm it. The painting work is assigned after it is paid. Set 0 to decide the advance per job instead.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {[0, 10, 20, 30, 50].map((v) => (
            <button key={v} type="button" onClick={() => setPct(String(v))}
              className={`h-9 px-3 rounded-lg border text-xs font-bold ${n === v ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
              {v === 0 ? 'Off' : `${v}%`}
            </button>
          ))}
          <div className="relative w-24">
            <input type="number" min="0" max="100" value={pct} onChange={(e) => setPct(e.target.value)}
              className="w-full border border-gray-200 rounded-lg pl-3 pr-7 py-2 text-sm font-semibold outline-none focus:border-blue-500" />
            <FiPercent className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
          </div>
          <button onClick={save} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
            <FiSave /> {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      {n > 0 && <p className="mt-3 text-[11px] text-gray-500">Example: on a ₹20,000 quotation the customer pays <b>₹{Math.round(20000 * n / 100).toLocaleString('en-IN')}</b> now and ₹{Math.round(20000 - 20000 * n / 100).toLocaleString('en-IN')} after the work.</p>}
    </div>
  );
};

export default AdvancePercentCard;
