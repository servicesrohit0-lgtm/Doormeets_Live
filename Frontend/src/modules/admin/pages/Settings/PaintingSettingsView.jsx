import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiSave, FiPercent, FiLock, FiInfo } from 'react-icons/fi';
import * as paintingService from '../../services/paintingService';

/**
 * Admin > Settings > Painting Settings. Painting only — nothing here touches any other booking.
 *   - Advance payment: % of the quotation total the customer pays right after confirming it.
 * The vendor's payout is NOT a % any more: it is the labour priced on the quotation (set per brand
 * and per exterior paint in Catalog > Painting > Rates), so there is nothing to set for it here.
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
  const [gst, setGst] = useState(18);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => {
        if (!res.success) return;
        setAdvance(String(res.data?.advancePercent ?? 0));
        setGst(Number(res.data?.gstPercentage) || 18);
      })
      .catch(() => toast.error('Could not load painting settings'))
      .finally(() => setLoaded(true));
  }, []);

  const save = async () => {
    const a = Number(advance);
    if (advance === '' || Number.isNaN(a) || a < 0 || a > 100) return toast.error('Advance must be between 0 and 100');
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({ advancePercent: a });
      if (res.success) toast.success('Painting settings saved');
      else toast.error(res.message || 'Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  // live example on a ₹20,000 job whose quotation priced ₹8,000 of labour — the same maths the
  // server does (paintingJobService.settlementOf)
  const ex = useMemo(() => {
    const total = 20000;
    const labour = 8000;
    const vendorTax = r2(labour - (labour * 100) / 105); // vendor SGST+CGST (5% default, by vendor type)
    const platformShare = r2(total - labour);
    const platformGst = r2(platformShare - (platformShare * 100) / (100 + gst));
    return { total, labour, vendorTax, vendorNet: r2(labour - vendorTax), platformShare, platformGst, platformNet: r2(platformShare - platformGst), advance: Math.round((total * (Number(advance) || 0)) / 100) };
  }, [advance, gst]);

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

      <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-5">
        <p className="text-sm font-bold text-blue-900 flex items-center gap-1.5"><FiInfo className="w-4 h-4" /> How the vendor is paid</p>
        <p className="mt-1 text-xs text-blue-900/80">
          The vendor earns the <b>labour</b> priced on the quotation — putty, primer, the paint itself (Roller / Spray) and any
          exterior paint, each area × coats × the rate you set in <b>Catalog › Painting › Rates</b>. There is no payout % to set.
          The paint and the rest of the material are the platform's share.
        </p>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-white border border-emerald-100 p-3 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Vendor · labour on the quote</p>
            <p className="flex justify-between text-gray-600"><span>Labour</span><b className="tabular-nums text-gray-900">{inr(ex.labour)}</b></p>
            <p className="flex justify-between text-gray-600"><span>− SGST + CGST (5%)</span><span className="tabular-nums">− {inr(ex.vendorTax)}</span></p>
            <p className="flex justify-between font-bold text-emerald-700 border-t border-gray-100 pt-1"><span>Vendor gets</span><span className="tabular-nums">{inr(ex.vendorNet)}</span></p>
          </div>
          <div className="rounded-lg bg-white border border-blue-100 p-3 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Platform · paint &amp; material</p>
            <p className="flex justify-between text-gray-600"><span>Platform share</span><b className="tabular-nums text-gray-900">{inr(ex.platformShare)}</b></p>
            <p className="flex justify-between text-gray-600"><span>− GST ({gst}%)</span><span className="tabular-nums">− {inr(ex.platformGst)}</span></p>
            <p className="flex justify-between font-bold text-blue-700 border-t border-gray-100 pt-1"><span>Platform gets</span><span className="tabular-nums">{inr(ex.platformNet)}</span></p>
          </div>
          <p className="sm:col-span-2 text-[11px] text-blue-900/80">
            Example: a ₹20,000 job whose quotation priced ₹8,000 of labour.{Number(advance) > 0 ? ` The customer pays ${inr(ex.advance)} as advance and ${inr(ex.total - ex.advance)} after the work.` : ''} The
            vendor tax shown uses the default 5% — the real rate follows each vendor's registration type in System settings.
          </p>
        </div>
      </div>
    </div>
  );
};

export default PaintingSettingsView;
