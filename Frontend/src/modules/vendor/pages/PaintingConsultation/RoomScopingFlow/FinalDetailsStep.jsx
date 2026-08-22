import React, { useEffect, useRef, useState } from 'react';
import { FiArrowLeft, FiCheckCircle, FiRefreshCw } from 'react-icons/fi';
import { PAINTER_CATEGORY_OPTIONS } from './constants';

const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Screen 4b — "Other Details": man-days, start date, painter category, discount, then Generate
 * Quote. This is the last stop before `submitQuotation` hands the whole thing to admin review.
 *
 * Discount and painter category both change the price (category resolves a different labour
 * rate), so `grandTotal` would otherwise stay stuck at whatever it was on the summary screen
 * until the vendor hits Generate. Debounced re-pricing keeps the number on screen honest without
 * firing a request on every keystroke.
 */
const FinalDetailsStep = ({ details, onChange, grandTotal, pricing, onRecalculate, submitting, onBack, onGenerate }) => {
  const set = (patch) => onChange({ ...details, ...patch });
  const debounceRef = useRef(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setDirty(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      onRecalculate(details).finally(() => setDirty(false));
    }, 500);
    return () => clearTimeout(debounceRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [details.painterCategory, details.discountType, details.discountValue]);

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-5 pt-10 pb-6 flex items-center gap-3">
        <button onClick={onBack} className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
          <FiArrowLeft />
        </button>
        <div>
          <p className="text-orange-100 text-xs font-semibold uppercase tracking-widest">Final Step</p>
          <h1 className="text-white text-xl font-black">Other Details</h1>
        </div>
      </div>

      <div className="px-4 pt-5 space-y-4">
        <div className="bg-white rounded-2xl border-2 border-gray-100 p-4 space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
              No. of Painter Days
            </label>
            <input
              type="number" min="0" value={details.painterDays || ''}
              onChange={(e) => set({ painterDays: Number(e.target.value) || 0 })}
              placeholder="e.g. 4"
              className="w-full border-2 border-gray-200 rounded-xl px-3 py-3 text-sm font-bold focus:outline-none focus:border-orange-400"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
              Job Start Date
            </label>
            <input
              type="date" value={details.jobStartDate || ''}
              onChange={(e) => set({ jobStartDate: e.target.value })}
              min={new Date().toISOString().split('T')[0]}
              className="w-full border-2 border-gray-200 rounded-xl px-3 py-3 text-sm font-bold focus:outline-none focus:border-orange-400"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
              Painter Category
            </label>
            <div className="flex gap-2">
              {PAINTER_CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => set({ painterCategory: opt.value })}
                  className={`flex-1 p-3 rounded-xl border-2 text-left transition-all ${
                    details.painterCategory === opt.value ? 'border-orange-400 bg-orange-50' : 'border-gray-200'
                  }`}
                >
                  <p className="font-bold text-sm text-gray-800">{opt.label}</p>
                  <p className="text-[10px] text-gray-400 leading-tight mt-0.5">{opt.hint}</p>
                </button>
              ))}
            </div>
            <p className="text-[10px] text-gray-400 mt-1.5">
              Affects which labour rate applies — see rates admin has configured for POD vs SMB.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
              Discount
            </label>
            <div className="flex gap-2">
              <select
                value={details.discountType}
                onChange={(e) => set({ discountType: e.target.value })}
                className="border-2 border-gray-200 rounded-xl px-3 py-3 text-sm font-bold text-gray-700"
              >
                <option value="NONE">No discount</option>
                <option value="PERCENTAGE">% Percentage</option>
                <option value="FLAT">₹ Flat amount</option>
              </select>
              {details.discountType !== 'NONE' && (
                <input
                  type="number" min="0" value={details.discountValue || ''}
                  onChange={(e) => set({ discountValue: Number(e.target.value) || 0 })}
                  placeholder={details.discountType === 'PERCENTAGE' ? '%' : '₹'}
                  className="flex-1 border-2 border-gray-200 rounded-xl px-3 py-3 text-sm font-bold"
                />
              )}
            </div>
          </div>
        </div>

        <div className="bg-orange-50 border-2 border-orange-200 rounded-2xl p-4 flex items-center justify-between">
          <span className="font-bold text-orange-800 text-sm">Final Quote Total</span>
          <span className="font-black text-2xl text-orange-700 flex items-center gap-2">
            {(pricing || dirty) && <FiRefreshCw className="animate-spin text-orange-400 text-base" />}
            {money(grandTotal)}
          </span>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 p-4">
        <button
          onClick={onGenerate}
          disabled={submitting}
          className="w-full py-4 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold rounded-xl shadow-lg shadow-green-200 flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {submitting ? (
            <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <><FiCheckCircle /> Generate Quote</>
          )}
        </button>
      </div>
    </div>
  );
};

export default FinalDetailsStep;
