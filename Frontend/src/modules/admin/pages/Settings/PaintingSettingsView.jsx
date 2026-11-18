import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiSave, FiPercent, FiLock, FiUsers, FiInfo } from 'react-icons/fi';
import * as paintingService from '../../services/paintingService';

/**
 * Admin > Settings > Painting Settings. Painting only — nothing here touches any other booking.
 *   - Advance payment: % of the quotation total the customer pays right after confirming it.
 *   - Vendor profit: % of the job total that is the vendor's share. Their SGST / CGST come out of it;
 *     the rest is the platform's, and the platform's GST comes out of that.
 */

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const Field = ({ icon: Icon, title, desc, value, onChange, presets, placeholder, suffix = '%' }) => (
  <div className="rounded-xl border border-gray-200 bg-white p-5">
    <div className="flex items-start gap-3">
      <span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><Icon className="w-4 h-4" /></span>
      <div className="min-w-0">
        <h4 className="text-[15px] font-bold text-gray-900">{title}</h4>
        <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{desc}</p>
      </div>
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {presets.map((v) => (
        <button key={v} type="button" onClick={() => onChange(String(v))}
          className={`h-9 px-3 rounded-lg border text-xs font-bold ${String(value) === String(v) ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
          {v === 0 ? 'Off' : `${v}${suffix}`}
        </button>
      ))}
      <div className="relative w-28">
        <input type="number" min="0" max="100" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
          className="w-full border border-gray-200 rounded-lg pl-3 pr-7 py-2 text-sm font-semibold outline-none focus:border-blue-500" />
        <FiPercent className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
      </div>
    </div>
  </div>
);

const PaintingSettingsView = () => {
  const [advance, setAdvance] = useState('');
  const [vendorPct, setVendorPct] = useState('');
  const [gst, setGst] = useState(18);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => {
        if (!res.success) return;
        setAdvance(String(res.data?.advancePercent ?? 0));
        setVendorPct(res.data?.vendorProfitPercent === null || res.data?.vendorProfitPercent === undefined ? '' : String(res.data.vendorProfitPercent));
        setGst(Number(res.data?.gstPercentage) || 18);
      })
      .catch(() => toast.error('Could not load painting settings'))
      .finally(() => setLoaded(true));
  }, []);

  const save = async () => {
    const a = Number(advance);
    if (advance === '' || Number.isNaN(a) || a < 0 || a > 100) return toast.error('Advance must be between 0 and 100');
    const v = vendorPct === '' ? null : Number(vendorPct);
    if (v !== null && (Number.isNaN(v) || v < 0 || v > 100)) return toast.error('Vendor profit must be between 0 and 100');
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({ advancePercent: a, vendorProfitPercent: v });
      if (res.success) toast.success('Painting settings saved');
      else toast.error(res.message || 'Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  // live example on a ₹20,000 job, same maths as the server (paintingJobService.settlementOf)
  const ex = useMemo(() => {
    if (vendorPct === '') return null;
    const total = 20000;
    const v = Math.min(100, Math.max(0, Number(vendorPct) || 0));
    const vendorShare = r2((total * v) / 100);
    const vendorTax = r2(vendorShare - (vendorShare * 100) / 105); // vendor SGST+CGST (5% default, by vendor type)
    const platformShare = r2(total - vendorShare);
    const platformGst = r2(platformShare - (platformShare * 100) / (100 + gst));
    return { total, vendorShare, vendorTax, vendorNet: r2(vendorShare - vendorTax), platformShare, platformGst, platformNet: r2(platformShare - platformGst), advance: Math.round((total * (Number(advance) || 0)) / 100) };
  }, [vendorPct, advance, gst]);

  return (
    <div className="max-w-3xl space-y-5">
      <div className="bg-white rounded-xl border border-gray-200 p-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Painting Settings</h2>
          <p className="text-xs text-gray-500 mt-0.5">Money rules for painting jobs only. They do not change any other booking.</p>
        </div>
        <button type="button" onClick={save} disabled={saving || !loaded}
          className="shrink-0 flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
          <FiSave /> {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>

      <Field icon={FiLock} title="Advance payment" presets={[0, 10, 20, 30, 50]} value={advance} onChange={setAdvance} placeholder="0"
        desc="% of the quotation total the customer pays in the app as soon as they confirm it. The painting work is assigned after that. Off (0) = set the advance per job on the Painting Jobs tab." />

      <Field icon={FiUsers} title="Vendor profit" presets={[10, 15, 20, 25, 30]} value={vendorPct} onChange={setVendorPct} placeholder="Not set"
        desc="% of the job total that is the vendor's share. The vendor's SGST / CGST (by their registration type) are taken out of this share, and that is what they are paid. The rest of the total is the platform's share, and the platform's GST is taken out of that." />

      <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-5">
        <p className="text-sm font-bold text-blue-900 flex items-center gap-1.5"><FiInfo className="w-4 h-4" /> Example on a ₹20,000 job</p>
        {ex ? (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-white border border-emerald-100 p-3 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Vendor · {vendorPct}%</p>
              <p className="flex justify-between text-gray-600"><span>Vendor share</span><b className="tabular-nums text-gray-900">{inr(ex.vendorShare)}</b></p>
              <p className="flex justify-between text-gray-600"><span>− SGST + CGST (5%)</span><span className="tabular-nums">− {inr(ex.vendorTax)}</span></p>
              <p className="flex justify-between font-bold text-emerald-700 border-t border-gray-100 pt-1"><span>Vendor gets</span><span className="tabular-nums">{inr(ex.vendorNet)}</span></p>
            </div>
            <div className="rounded-lg bg-white border border-blue-100 p-3 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Platform · {r2(100 - (Number(vendorPct) || 0))}%</p>
              <p className="flex justify-between text-gray-600"><span>Platform share</span><b className="tabular-nums text-gray-900">{inr(ex.platformShare)}</b></p>
              <p className="flex justify-between text-gray-600"><span>− GST ({gst}%)</span><span className="tabular-nums">− {inr(ex.platformGst)}</span></p>
              <p className="flex justify-between font-bold text-blue-700 border-t border-gray-100 pt-1"><span>Platform gets</span><span className="tabular-nums">{inr(ex.platformNet)}</span></p>
            </div>
            {Number(advance) > 0 && <p className="sm:col-span-2 text-xs text-blue-900">Customer pays <b>{inr(ex.advance)}</b> as advance and {inr(ex.total - ex.advance)} after the work. The vendor's tax shown uses the default 5% — the real rate follows each vendor's registration type in System settings.</p>}
          </div>
        ) : (
          <p className="mt-2 text-xs text-blue-900/80">Enter the vendor profit % to see the split. While it is empty, the vendor's share is 100% minus the global commission.</p>
        )}
      </div>
    </div>
  );
};

export default PaintingSettingsView;
