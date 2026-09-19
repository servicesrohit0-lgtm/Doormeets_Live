import React, { useState, useEffect } from 'react';
import { FiX, FiTag, FiLoader, FiArrowRight } from 'react-icons/fi';
import { themeColors } from '../../../../../theme';
import { promoService } from '../../../../../services/promoService';

const describeDiscount = (promo) => {
  if (promo.discountType === 'percentage') {
    const cap = promo.maxDiscountAmount ? ` up to ₹${promo.maxDiscountAmount}` : '';
    return `${promo.discountValue}% off${cap}`;
  }
  return `₹${promo.discountValue} off`;
};

const describeScope = (promo) => {
  if (promo.appliesTo === 'category' && promo.categoryId?.title) return `Valid on ${promo.categoryId.title}`;
  if (promo.appliesTo === 'service' && promo.serviceId?.title) {
    // A promo limited to specific variants (e.g. just "Regular switch") says so
    const names = Array.isArray(promo.variantIds) && promo.variantIds.length > 0
      ? (promo.serviceId.variants || [])
          .filter((v) => promo.variantIds.map(String).includes(String(v._id)))
          .map((v) => v.title)
      : [];
    return names.length > 0
      ? `Valid on ${promo.serviceId.title} — ${names.join(', ')}`
      : `Valid on ${promo.serviceId.title}`;
  }
  return 'Valid on all categories';
};

/**
 * "View all" coupons/offers list — tap a code to apply it directly, no need to type it in.
 * Category/service-scoped promos are informational here only ("Valid on X"); the actual
 * targeting is already handled server-side (bookingGroupController.js's resolvePromoTargetIndex
 * for multi-category carts, validateAndCalculatePromo otherwise) — applying just hands the same
 * code to the existing handleApplyPromo flow.
 */
const CouponsListModal = ({ isOpen, onClose, onApply, applying = false, appliedCode = null, coords = null }) => {
  const [isClosing, setIsClosing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [promos, setPromos] = useState([]);
  const [error, setError] = useState('');
  // Manual entry — needed for a promo the admin marked "hidden" (never listed below) or any
  // code a customer heard about elsewhere; typing it and hitting Apply hands it straight to the
  // same onApply/handleApplyPromo flow as tapping a listed card.
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.width = '100%';
      setLoading(true);
      setError('');
      promoService.getActivePromos(coords)
        .then((res) => {
          if (res.success) setPromos(res.data || []);
          else setError(res.message || 'Failed to load offers');
        })
        .catch((err) => setError(err.message || 'Failed to load offers'))
        .finally(() => setLoading(false));
    } else {
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
      setIsClosing(false);
    }
    return () => {
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
    };
  }, [isOpen, coords?.lat, coords?.lng]);

  const handleClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      onClose();
      setIsClosing(false);
    }, 200);
  };

  const handleManualApply = () => {
    const code = manualCode.trim();
    if (!code || applying) return;
    onApply(code);
  };

  if (!isOpen && !isClosing) return null;

  return (
    <>
      <div
        className={`fixed inset-0 bg-black/50 z-50 transition-opacity ${isClosing ? 'opacity-0' : 'opacity-100'}`}
        onClick={handleClose}
      />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          className={`rounded-md w-full max-w-md shadow-2xl transition-all duration-300 ${
            isClosing ? 'scale-95 opacity-0' : 'scale-100 opacity-100'
          }`}
          style={{ backgroundColor: 'var(--card-bg)', maxHeight: '80vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sticky top-0 border-b px-5 py-4 flex items-center justify-between shrink-0" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Coupons &amp; Offers</h2>
            <button onClick={handleClose} className="p-1.5 rounded-full" style={{ color: 'var(--text-secondary)' }}>
              <FiX className="w-5 h-5" />
            </button>
          </div>

          <div className="px-5 pt-4 shrink-0">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === 'Enter') handleManualApply(); }}
                placeholder="Enter coupon code"
                disabled={applying}
                className="flex-1 min-w-0 px-3 py-2.5 rounded-md border text-sm font-bold uppercase tracking-wide disabled:opacity-50"
                style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              />
              <button
                type="button"
                onClick={handleManualApply}
                disabled={applying || !manualCode.trim()}
                className="shrink-0 px-4 py-2.5 rounded-md text-sm font-bold text-white disabled:opacity-50 transition-all active:scale-95 flex items-center gap-1.5"
                style={{ backgroundColor: themeColors.button }}
              >
                {applying ? <FiLoader className="w-4 h-4 animate-spin" /> : <FiArrowRight className="w-4 h-4" />}
                Apply
              </button>
            </div>
            <div className="flex items-center gap-2 my-4">
              <div className="h-px flex-1" style={{ backgroundColor: 'var(--border)' }} />
              <span className="text-[11px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>Or pick an offer</span>
              <div className="h-px flex-1" style={{ backgroundColor: 'var(--border)' }} />
            </div>
          </div>

          <div className="px-5 pb-4 overflow-y-auto flex-1" style={{ WebkitOverflowScrolling: 'touch' }}>
            {loading ? (
              <div className="flex items-center justify-center py-10">
                <FiLoader className="w-6 h-6 animate-spin" style={{ color: themeColors.button }} />
              </div>
            ) : error ? (
              <p className="text-sm text-center py-6" style={{ color: 'var(--text-secondary)' }}>{error}</p>
            ) : promos.length === 0 ? (
              <p className="text-sm text-center py-10" style={{ color: 'var(--text-secondary)' }}>No offers available right now.</p>
            ) : (
              <div className="space-y-3">
                {promos.map((promo) => {
                  // Case-insensitive: applied codes are always uppercased before being sent/stored
                  // (handleApplyPromo, PromoCode.code), but compare loosely so this never silently
                  // fails to recognise a match.
                  const isApplied = appliedCode && String(promo.code).toUpperCase() === String(appliedCode).toUpperCase();
                  return (
                    <div
                      key={promo._id}
                      className="border rounded-md p-3.5"
                      style={{ borderColor: isApplied ? '#10b981' : 'var(--border)' }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
                            <FiTag className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--text-primary)' }}>{promo.code}</p>
                            <p className="text-xs font-semibold mt-0.5" style={{ color: 'var(--text-secondary)' }}>{describeDiscount(promo)}</p>
                            <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{describeScope(promo)}</p>
                            {promo.minOrderValue > 0 && (
                              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Min order ₹{promo.minOrderValue}</p>
                            )}
                          </div>
                        </div>
                        {isApplied ? (
                          <span className="shrink-0 px-3.5 py-1.5 rounded-md text-xs font-bold text-green-700 bg-green-100 uppercase">
                            Applied ✓
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={applying}
                            onClick={() => onApply(promo.code)}
                            className="shrink-0 px-3.5 py-1.5 rounded-md text-xs font-bold text-white disabled:opacity-50 transition-all active:scale-95"
                            style={{ backgroundColor: themeColors.button }}
                          >
                            Apply
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default CouponsListModal;
