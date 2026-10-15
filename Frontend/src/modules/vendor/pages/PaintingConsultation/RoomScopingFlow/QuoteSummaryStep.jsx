import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { FiArrowLeft, FiArrowRight, FiEdit2, FiChevronDown, FiChevronUp } from 'react-icons/fi';

const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const CATEGORY_ROWS = [
  { key: 'interiors', label: 'Interiors' },
  { key: 'exteriors', label: 'Exteriors' },
  { key: 'others', label: 'Others (Waterproofing, etc.)' },
  { key: 'delivery', label: 'Project Delivery Charges' }
];

/**
 * Screen 4a — "Have you added everything?" review, then the priced breakdown. This is the only
 * screen that talks to the pricing engine directly: every edit here (a room's paint tier, a
 * room-scoping change made and returned to) re-POSTs the current `rooms[]` and re-renders
 * whatever the server actually computed — never a locally-guessed total, so what the vendor
 * (and later the customer) sees is always the one true number.
 */
const QuoteSummaryStep = ({
  quote,
  loading,
  rooms,
  brands = [],
  unpricedRooms = [],
  onEditRoom,
  onChangeRoomTier,
  onApplyTierToAll,
  onBack,
  onContinue
}) => {
  const [expandedRoom, setExpandedRoom] = useState(null);

  const summary = quote?.summary || { materialCost: 0, labourCost: 0, additionalCharges: 0, discount: 0, gst: 0, grandTotal: 0 };
  const categoryBreakdown = quote?.categoryBreakdown || { interiors: 0, exteriors: 0, others: 0, delivery: 0 };

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-5 pt-10 pb-6 flex items-center gap-3">
        <button onClick={onBack} className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
          <FiArrowLeft />
        </button>
        <div>
          <p className="text-orange-100 text-xs font-semibold uppercase tracking-widest">Step 4 of 4</p>
          <h1 className="text-white text-xl font-black">Quote Summary</h1>
        </div>
      </div>

      <div className="px-4 pt-5 space-y-4">
        {loading && (
          <div className="bg-white rounded-2xl border-2 border-gray-100 p-6 flex items-center justify-center gap-3 text-gray-400 text-sm font-semibold">
            <span className="w-5 h-5 border-2 border-orange-400 border-t-transparent rounded-full animate-spin" />
            Calculating live pricing…
          </div>
        )}

        {unpricedRooms.length > 0 && !loading && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-800">
            <span className="font-bold">Not priced yet:</span> {unpricedRooms.join(', ')}. Open the room below and pick a brand &amp; tier.
          </div>
        )}

        {/* Category breakdown */}
        <div className="bg-white rounded-2xl border-2 border-gray-100 p-4">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Cost Breakdown</p>
          <div className="space-y-2.5">
            {CATEGORY_ROWS.map((row) => (
              <div key={row.key} className="flex items-center justify-between text-sm">
                <span className="text-gray-500">{row.label}</span>
                <span className="font-bold text-gray-800">{money(categoryBreakdown[row.key])}</span>
              </div>
            ))}
          </div>
          <div className="border-t border-dashed border-gray-200 my-3" />
          <div className="space-y-1.5 text-xs text-gray-400">
            <div className="flex justify-between"><span>Discount</span><span className="text-emerald-600 font-semibold">-{money(summary.discount)}</span></div>
            <div className="flex justify-between"><span>GST</span><span>{money(summary.gst)}</span></div>
          </div>
          <div className="border-t border-gray-100 my-3" />
          <div className="flex items-center justify-between">
            <span className="font-black text-gray-900">Total</span>
            <span className="font-black text-2xl text-orange-600">{money(summary.grandTotal)}</span>
          </div>
        </div>

        {/* Per-room breakdown + paint tier upgrade/downgrade */}
        <div>
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2 px-1">Rooms &amp; Areas</p>
          <div className="space-y-2">
            {rooms.map((room) => {
              const isOpen = expandedRoom === room._localId;
              const roomBrand = brands.find((b) => String(b._id) === String(room.brandId));
              const roomTier = roomBrand?.tiers.find((t) => String(t._id) === String(room.tierId));
              return (
                <motion.div key={room._localId} className="bg-white rounded-2xl border-2 border-gray-100 overflow-hidden">
                  <button
                    onClick={() => setExpandedRoom(isOpen ? null : room._localId)}
                    className="w-full flex items-center gap-3 p-3.5 text-left"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-gray-900">{room.name}</p>
                      <p className="text-[11px] text-gray-400">
                        {roomTier ? `${roomBrand.name} · ${roomTier.name} · ₹${roomTier.ratePerSqft}/sqft` : 'Select a brand & tier'}
                      </p>
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); onEditRoom(room); }}
                      className="p-2 rounded-lg bg-gray-50 text-gray-500 shrink-0"
                    >
                      <FiEdit2 className="w-3.5 h-3.5" />
                    </button>
                    {isOpen ? <FiChevronUp className="text-gray-300 shrink-0" /> : <FiChevronDown className="text-gray-300 shrink-0" />}
                  </button>

                  {isOpen && (
                    <div className="px-3.5 pb-3.5 space-y-2">
                      <p className="text-[11px] font-bold text-gray-400 uppercase">Brand &amp; tier</p>
                      <div className="space-y-2">
                        {brands.map((b) => (
                          <div key={b._id}>
                            <p className="text-xs font-bold text-gray-700 mb-1">{b.name}</p>
                            <div className="grid grid-cols-2 gap-1.5">
                              {b.tiers.map((t) => {
                                const on = String(room.brandId) === String(b._id) && String(room.tierId) === String(t._id);
                                return (
                                  <button
                                    key={t._id}
                                    onClick={() => onChangeRoomTier(room._localId, b._id, t._id)}
                                    className={`text-left p-2.5 rounded-xl border-2 ${on ? 'border-orange-400 bg-orange-50' : 'border-gray-100'}`}
                                  >
                                    <p className="text-xs font-bold text-gray-800">{t.name}</p>
                                    <p className="text-[11px] font-bold text-gray-500">₹{t.ratePerSqft}<span className="font-medium text-gray-400"> / sqft</span></p>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                        {brands.length === 0 && (
                          <p className="text-[11px] text-gray-400 italic">Admin has not added any brand rates yet.</p>
                        )}
                        {roomTier && rooms.length > 1 && (
                          <button
                            onClick={() => onApplyTierToAll(room.brandId, room.tierId)}
                            className="text-[11px] font-bold text-orange-600 underline"
                          >
                            Use {roomBrand.name} · {roomTier.name} for all rooms
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 p-4">
        <button
          onClick={onContinue}
          disabled={loading}
          className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl shadow-lg shadow-orange-200 flex items-center justify-center gap-2 disabled:opacity-60"
        >
          Continue to Final Details <FiArrowRight />
        </button>
      </div>
    </div>
  );
};

export default QuoteSummaryStep;
