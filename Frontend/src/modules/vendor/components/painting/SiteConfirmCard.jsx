import React from 'react';
import { FiCheckCircle, FiLoader, FiMapPin } from 'react-icons/fi';

/** The survey vendor confirms the site once, standing there. `site` is what the server says about it. */
const SiteConfirmCard = ({ site, address, busy, error, onConfirm }) => {
  if (!site?.enabled) return null;

  if (site.confirmed) {
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
        <FiCheckCircle className="h-4 w-4 shrink-0" /> Site location confirmed
      </p>
    );
  }
  if (!site.canConfirm) {
    return site.required
      ? <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">The site location is not set. Ask admin to set it.</p>
      : null;
  }
  return (
    <section className="rounded-2xl border border-[#B33A35]/40 bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FBEEED] text-[#B33A35]"><FiMapPin className="h-5 w-5" /></span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-gray-900">Confirm the site address</h2>
          <p className="text-[11px] text-gray-500">Do this once, standing at the customer&apos;s home.{site.required ? ' The quotation can be sent after this.' : ''}</p>
        </div>
      </div>
      {address && <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-700">{address}</p>}
      {error && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}
      <button type="button" onClick={onConfirm} disabled={busy} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#B33A35] py-3 text-sm font-bold text-white disabled:opacity-60">
        {busy ? <><FiLoader className="animate-spin" /> Getting your location…</> : 'I am here — confirm location'}
      </button>
    </section>
  );
};

export default SiteConfirmCard;
