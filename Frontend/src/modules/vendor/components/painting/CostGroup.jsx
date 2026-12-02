import React, { useState } from 'react';
import { FiChevronDown } from 'react-icons/fi';

/**
 * "Interior" or "Exterior" total of a painting quotation. Closed it is one line with the amount; tapped
 * it shows the labour charge (ONE figure: putty, primer and paint labour together) and what the rest
 * of the amount is. `rooms` are rooms as the server priced them (room.cost).
 */
const REST = {
  paint: 'Paint', putty: 'Putty', primer: 'Primer', finishes: 'Other finishes', colour: 'Colour', openings: 'Doors & windows',
  waterproofing: 'Waterproofing', seepage: 'Seepage', crackSeal: 'Crack seal'
};
const LABOUR_KEYS = ['labourPaint', 'labourPutty', 'labourPrimer', 'labourSeepage', 'labourCrackSeal'];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const inr = (n) => `₹${r2(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const CostGroup = ({ title, rooms }) => {
  const [open, setOpen] = useState(false);
  const sum = (key) => r2((rooms || []).reduce((t, r) => t + (Number(r?.cost?.[key]) || 0), 0));
  const total = sum('total');
  if (!(total > 0)) return null;
  const labour = r2(LABOUR_KEYS.reduce((t, k) => t + sum(k), 0));
  const rest = Object.entries(REST).map(([key, label]) => [label, sum(key)]).filter(([, v]) => v > 0);

  return (
    <div className="rounded-xl border border-gray-200 overflow-hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-3 py-3 text-left bg-white active:bg-gray-50">
        <span className="min-w-0">
          <span className="block text-sm font-bold text-gray-900">{title}</span>
          <span className="block text-[11px] text-gray-400">{open ? 'Hide details' : 'Tap to see labour and other charges'}</span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          <span className="text-sm font-bold text-gray-900">{inr(total)}</span>
          <FiChevronDown className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="border-t border-gray-100 bg-gray-50/60 px-3 py-2.5 space-y-2">
          <div className="flex justify-between gap-3 text-sm font-bold text-emerald-700">
            <span>Labour charge</span><span>{inr(labour)}</span>
          </div>
          <div className="border-t border-gray-200 pt-2">
            <div className="flex justify-between gap-3 text-sm font-bold text-gray-800">
              <span>Material &amp; other charges</span><span>{inr(total - labour)}</span>
            </div>
            <ul className="mt-1 space-y-0.5">
              {rest.map(([label, value]) => (
                <li key={label} className="flex justify-between gap-3 text-xs text-gray-500"><span>{label}</span><span>{inr(value)}</span></li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};

export default CostGroup;
