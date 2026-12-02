import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiSave, FiPercent, FiLock, FiUsers, FiAlertCircle, FiPackage, FiTrendingUp, FiMapPin } from 'react-icons/fi';
import useAdminRole from '../../hooks/useAdminRole';
import * as paintingService from '../../services/paintingService';

/**
 * Admin > Settings > Painting Settings. Painting only — nothing here touches any other booking.
 *   - Advance payment: % of the quotation total the customer pays right after confirming it.
 *   - Vendor's share: % of the LABOUR on the quotation that the vendor gets. The rest is the platform's.
 *   - Vendor advance: % of the vendor's earning given after the first day's work report.
 *   - Material money: whether the vendor gets it with the advance or with the final payout.
 *   - Location check (GPS): on / off, and how far from the site a work report may come from.
 * Taxes and commissions are NOT set here: painting uses the ones on the Commission and Financial Info pages.
 */

const text = (v) => (v === null || v === undefined ? '' : String(v));
const toForm = (data) => ({ advancePercent: text(data.advancePercent), vendorLabourPercent: text(data.vendorLabourPercent), materialRelease: data.materialRelease || 'completion', vendorAdvancePercent: text(data.vendorAdvancePercent), locationCheck: data.locationCheck !== false, locationRadiusM: text(data.locationRadiusM ?? 300) });

const RELEASE_OPTIONS = [
  ['completion', 'With the final payout', 'After the job is complete and the customer has paid everything.'],
  ['advance', 'With the advance', "As soon as admin has the customer's advance (paid in the app, or received by admin) and a vendor has accepted the job. Up to the advance amount; the rest comes with the final payout."]
];

const Field = ({ icon: Icon, title, desc, value, onChange, presets, placeholder, disabled, zeroLabel = '0%', children }) => (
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
        <button key={v} type="button" disabled={disabled} onClick={() => onChange(String(v))}
          className={`h-9 px-3 rounded-lg border text-xs font-bold ${String(value) === String(v) ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
          {v === 0 ? zeroLabel : `${v}%`}
        </button>
      ))}
      <div className="relative w-28">
        <input type="number" min="0" max="100" step="any" value={value} disabled={disabled} placeholder={placeholder} aria-label={`${title} %`}
          onChange={(e) => onChange(e.target.value)}
          className="w-full border border-gray-200 rounded-lg pl-3 pr-7 py-2 text-sm font-semibold outline-none focus:border-blue-500 disabled:bg-gray-50 disabled:text-gray-500" />
        <FiPercent className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
      </div>
    </div>
    {children}
  </div>
);

const PaintingSettingsView = () => {
  const { isSuperAdmin, hasRole, can } = useAdminRole();
  const maySave = isSuperAdmin || (hasRole && can('settings', 'configure'));

  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(''); // red toasts are hidden in this app, so problems are shown on the page

  useEffect(() => {
    paintingService.getPayoutRules()
      .then((res) => {
        if (res.success) setForm(toForm(res.data));
        else setError(res.message || 'Could not load painting settings');
      })
      .catch((err) => setError(err.response?.data?.message || 'Could not load painting settings'));
  }, []);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    try {
      setSaving(true);
      setError('');
      const res = await paintingService.savePayoutRules({ ...form, locationRadiusM: Number(form.locationRadiusM) });
      if (!res.success) return setError(res.message || 'Could not save');
      setForm(toForm(res.data));
      toast.success('Painting settings saved');
    } catch (err) {
      if (!err.isPendingApproval) setError(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const locked = !maySave;
  const labourPct = Number(form?.vendorLabourPercent);

  return (
    <div className="max-w-3xl space-y-5">
      <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Painting Settings</h2>
          <p className="text-xs text-gray-500 mt-0.5">Money rules for painting jobs only. They do not change any other booking.</p>
        </div>
        <button type="button" onClick={save} disabled={saving || !form || locked}
          className="shrink-0 flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
          <FiSave /> {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>

      {error && <p role="alert" className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5"><FiAlertCircle className="mt-0.5 shrink-0" />{error}</p>}
      {locked && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">Only the Super Admin (or a role with Settings access) can change these settings.</p>}

      {!form ? (!error && <p className="text-sm text-gray-500">Loading…</p>) : (
        <>
          <Field icon={FiLock} title="Advance payment" presets={[0, 10, 20, 30, 50]} zeroLabel="Off" value={form.advancePercent} onChange={set('advancePercent')} disabled={locked} placeholder="0"
            desc="% of the quotation total the customer pays in the app as soon as they confirm it. The painting work is assigned after that. Off (0) = set the advance per job on the Painting Jobs tab." />

          <Field icon={FiUsers} title="Vendor's share of the labour cost" presets={[10, 20, 30, 50, 100]} value={form.vendorLabourPercent} onChange={set('vendorLabourPercent')} disabled={locked} placeholder="100"
            desc="The vendor gets this % of the labour cost on the quotation (set per brand and exterior paint in Catalog › Painting › Rates). The rest is the admin's share. Taxes and commission are cut as set on the Commission and Financial Info pages.">
            {form.vendorLabourPercent !== '' && labourPct >= 0 && labourPct <= 100 && (
              <p className="mt-3 text-sm text-gray-700">Of the labour cost: <b className="text-emerald-700">Vendor {labourPct}%</b> · <b className="text-blue-700">Admin {Math.round((100 - labourPct) * 100) / 100}%</b></p>
            )}
          </Field>

          <Field icon={FiTrendingUp} title="Vendor advance" presets={[0, 10, 20, 30, 50]} zeroLabel="Off" value={form.vendorAdvancePercent} onChange={set('vendorAdvancePercent')} disabled={locked} placeholder="0"
            desc="% of the vendor's earning (after tax and commission) added to their wallet when the first day's work report comes in. The rest is paid after the work is complete and the customer has paid everything. If the job is cancelled, the advance becomes the vendor's due.">
            {Number(form.vendorAdvancePercent) > 0 && (
              <p className="mt-3 text-xs text-gray-600">
                On an earning of ₹10,000: <b>₹{Math.round(100 * Math.min(100, Number(form.vendorAdvancePercent))).toLocaleString('en-IN')}</b> after the first day, <b>₹{Math.round(100 * Math.max(0, 100 - Number(form.vendorAdvancePercent))).toLocaleString('en-IN')}</b> at the end.
                It is paid only out of a customer advance that admin has received (after the material money, if that goes with the advance).
              </p>
            )}
            {Number(form.vendorAdvancePercent) > 0 && Number(form.advancePercent) === 0 && (
              <p className="mt-2 text-xs text-amber-700">The default customer advance is off, so this works only on jobs where you set an advance yourself.</p>
            )}
          </Field>

          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><FiPackage className="w-4 h-4" /></span>
              <div className="min-w-0">
                <h4 className="text-[15px] font-bold text-gray-900">Material money to the vendor</h4>
                <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">When the vendor gets the material cost of the job in their wallet, to pay the shop.</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {RELEASE_OPTIONS.map(([value, title, desc]) => (
                <label key={value} className={`flex items-start gap-2.5 rounded-lg border p-3 ${locked ? 'cursor-default' : 'cursor-pointer'} ${form.materialRelease === value ? 'border-blue-600 bg-blue-50/60' : 'border-gray-200'}`}>
                  <input type="radio" name="materialRelease" className="mt-1 accent-blue-600" checked={form.materialRelease === value} disabled={locked} onChange={() => set('materialRelease')(value)} />
                  <span><span className="block text-sm font-bold text-gray-900">{title}</span><span className="block text-xs text-gray-500 mt-0.5 leading-relaxed">{desc}</span></span>
                </label>
              ))}
            </div>
            {form.materialRelease === 'advance' && Number(form.advancePercent) === 0 && (
              <p className="mt-3 text-xs text-amber-700">The default advance is off, so this works only on jobs where you set an advance yourself.</p>
            )}
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><FiMapPin className="w-4 h-4" /></span>
                <div className="min-w-0">
                  <h4 className="text-[15px] font-bold text-gray-900">Location check (GPS)</h4>
                  <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">The survey vendor confirms the site once, at the customer&apos;s home, before sending the quotation. Every daily work report is compared with it. A report from farther away (or without a location) alerts you and holds the vendor advance until you accept it. You can see and change each location on the booking and on the painting job. No map charges.</p>
                </div>
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-bold text-gray-700">
                <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={form.locationCheck} disabled={locked} onChange={(e) => set('locationCheck')(e.target.checked)} />
                {form.locationCheck ? 'On' : 'Off'}
              </label>
            </div>
            {form.locationCheck && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-gray-600">Allowed distance</span>
                {[100, 200, 300, 500].map((m) => (
                  <button key={m} type="button" disabled={locked} onClick={() => set('locationRadiusM')(String(m))}
                    className={`h-9 px-3 rounded-lg border text-xs font-bold ${String(form.locationRadiusM) === String(m) ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>{m} m</button>
                ))}
                <div className="relative w-32">
                  <input type="number" min="50" max="5000" step="1" value={form.locationRadiusM} disabled={locked} aria-label="Allowed distance in metres" onChange={(e) => set('locationRadiusM')(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg pl-3 pr-8 py-2 text-sm font-semibold outline-none focus:border-blue-500 disabled:bg-gray-50 disabled:text-gray-500" />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">m</span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default PaintingSettingsView;
