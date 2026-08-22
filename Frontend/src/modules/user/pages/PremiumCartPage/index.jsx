import React, { useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiMapPin, FiPackage, FiStar, FiMinus, FiPlus, FiShoppingBag, FiArrowLeft, FiCalendar } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { useCart } from '../../../../context/CartContext';
import { useCity } from '../../../../context/CityContext';
import { useTheme } from '../../../../context/ThemeContext';
import api from '../../../../services/api';
import CategoryBillBreakdownModal from '../Checkout/components/CategoryBillBreakdownModal';

/* ── helper: compute visit dates from workflow steps ─────────── */
const computeVisitDates = (workflow) => {
  if (!workflow?.steps?.length) return [];
  const today = new Date();
  let cumulativeDays = 0;

  return workflow.steps
    .sort((a, b) => (a.sequence || 0) - (b.sequence || 0))
    .map((step, idx) => {
      cumulativeDays += step.daysAfterPreviousVisit || 0;
      const visitDate = new Date(today);
      visitDate.setDate(today.getDate() + cumulativeDays);
      return {
        sequence: idx + 1,
        title: step.title,
        date: visitDate,
        daysOffset: cumulativeDays,
        isToday: cumulativeDays === 0
      };
    });
};

const formatDate = (date) => {
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};
/* ─────────────────────────────────────────────────────────────── */

const PremiumCartPage = () => {
  const navigate = useNavigate();
  const { currentCity } = useCity();
  const { isDark } = useTheme();
  const { cartItems, removeItem, updateItem, cartCount } = useCart();

  // Est Govt taxes / platform fee breakdown popup — same admin-set global defaults and same
  // modal component the Checkout page uses (CategoryBillBreakdownModal). Booking type (instant
  // vs scheduled) isn't chosen yet on this page, so the popup here never shows an Instant line.
  const [gstPercentage, setGstPercentage] = useState(18);
  const [commissionPercentage, setCommissionPercentage] = useState(20);
  const [activeCategoryBreakdown, setActiveCategoryBreakdown] = useState(null);

  useEffect(() => {
    api.get('/public/config').then((res) => {
      const settings = res.data?.settings || res.data?.data?.settings;
      if (settings?.serviceGstPercentage) setGstPercentage(settings.serviceGstPercentage);
      if (settings?.commissionPercentage) setCommissionPercentage(settings.commissionPercentage);
    }).catch(() => {});
  }, []);

  const groupedItems = useMemo(() => {
    return cartItems.reduce((acc, item) => {
      const key = item.categoryTitle || item.category || 'Other';
      if (!acc[key]) acc[key] = [];
      acc[key].push(item);
      return acc;
    }, {});
  }, [cartItems]);

  const lineTotal = (item) =>
    (item.unitPrice || (item.price / (item.serviceCount || 1))) * (item.serviceCount || 1);

  // Each category is booked on its own, so every card shows the amount that card alone will
  // charge — a single combined total would misrepresent what any one "Book" press costs.
  const categoryTotals = useMemo(() => {
    const totals = {};
    Object.entries(groupedItems).forEach(([category, items]) => {
      totals[category] = {
        amount: items.reduce((sum, item) => sum + lineTotal(item), 0),
        count: items.reduce((sum, item) => sum + (item.serviceCount || 1), 0)
      };
    });
    return totals;
  }, [groupedItems]);

  const categoryNames = Object.keys(groupedItems);

  const itemCount = cartItems.reduce((sum, item) => sum + (item.serviceCount || 1), 0);

  const total = useMemo(() =>
    cartItems.reduce((sum, item) => {
      const unit = item.unitPrice || (item.price / (item.serviceCount || 1));
      return sum + (unit * (item.serviceCount || 1));
    }, 0),
    [cartItems]
  );

  const originalTotal = useMemo(() =>
    cartItems.reduce((sum, item) => {
      const unit = item.originalPrice || item.unitPrice || (item.price / (item.serviceCount || 1));
      return sum + (unit * (item.serviceCount || 1));
    }, 0),
    [cartItems]
  );

  const savings = Math.max(0, originalTotal - total);

  // One category still = one booking — a single job has to be fulfillable by a single vendor, and
  // no vendor covers every category. What is shared is the CHECKOUT: address, slot and payment are
  // entered once for the whole cart, and the server then creates one booking per category (see
  // bookingGroupController). Navigating without a `category` in state is what puts the checkout
  // into that group mode; passing one keeps the original single-category flow.
  const handleCheckoutAll = () => {
    if (!cartItems.length) {
      toast.error('Your cart is empty');
      return;
    }
    navigate('/user/checkout');
  };

  return (
    <div
      className="min-h-screen pb-28 sm:pb-40"
      style={{ backgroundColor: 'var(--background)' }}
    >
      {/* Header */}
      <div
        className="sticky top-0 z-30 border-b"
        style={{
          backgroundColor: 'var(--background)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="max-w-[1360px] mx-auto px-3 py-2.5 sm:px-4 sm:py-4 md:px-8 lg:px-12 flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="p-1.5 sm:p-2 rounded-full transition-all active:scale-95 border cursor-pointer"
            style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
          >
            <FiArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" style={{ color: 'var(--text-primary)' }} />
          </button>
          <h1 className="text-lg sm:text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            My cart
          </h1>
        </div>
      </div>

      <div className="max-w-[1360px] mx-auto px-3 pt-3 pb-4 sm:px-4 sm:pt-4 sm:pb-6 md:px-8 lg:px-12">


        {/* Empty cart */}
        {!cartItems.length ? (
          <div
            className="rounded-2xl border border-dashed p-8 sm:p-12 text-center"
            style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
          >
            <div
              className="mx-auto mb-3 w-12 h-12 sm:w-16 sm:h-16 rounded-full flex items-center justify-center border shadow-inner"
              style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
            >
              <FiShoppingBag className="w-5 h-5 sm:w-7 sm:h-7" style={{ color: 'var(--text-muted)' }} />
            </div>
            <p className="text-sm sm:text-base font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
              Your cart is empty
            </p>
            <p className="text-xs sm:text-sm font-medium mb-4 sm:mb-5" style={{ color: 'var(--text-secondary)' }}>
              Add a service from home, category or brand page.
            </p>
            <button
              type="button"
              onClick={() => navigate('/user/home')}
              className="px-5 py-2.5 sm:px-6 sm:py-3 rounded-xl text-xs sm:text-sm font-bold text-white transition-all active:scale-95 hover:opacity-90 shadow-md cursor-pointer"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Browse services
            </button>
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-[1fr_360px] lg:gap-8 lg:items-start">
            {/* LEFT: Cart items */}
            <div>
            {/* Cart items grouped by category */}
            <div className="space-y-3 sm:space-y-4 mb-4 sm:mb-6">
              {Object.entries(groupedItems).map(([category, items]) => (
                <div
                  key={category}
                  className="rounded-2xl border overflow-hidden shadow-sm"
                  style={{
                    backgroundColor: 'var(--card-bg)',
                    borderColor: 'var(--border)',
                  }}
                >
                  {/* Category header */}
                  <div
                    className="px-3 py-2 sm:px-4 sm:py-3 flex items-center gap-2 border-b"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <FiPackage className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: 'var(--primary)' }} />
                    <p
                      className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {category}
                    </p>
                    <span
                      className="ml-auto text-[9px] sm:text-[10px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {categoryTotals[category]?.count || 0}{' '}
                      {(categoryTotals[category]?.count || 0) === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  {/* Items */}
                  <div className="divide-y" style={{ borderColor: 'var(--divider)' }}>
                    {items.map((item, idx) => (
                      <div key={item._id || item.id} className="px-3 py-2.5 sm:px-4 sm:py-4">
                        <div className="flex items-start justify-between gap-2.5 sm:gap-3">
                          {/* Left: info */}
                          <div className="flex-1 min-w-0">
                            <p
                              className="text-xs sm:text-sm font-semibold leading-snug line-clamp-2"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {item.card?.title || item.title}
                            </p>

                            {/* card.title for a customized selection is just "... - Customized
                                Items" — it never names which specific option (e.g. "Double
                                Battery") was actually picked. selectedVariants does. */}
                            {Array.isArray(item.selectedVariants) && item.selectedVariants.length > 0 && (
                              <div className="mt-1 space-y-0.5">
                                {item.selectedVariants.map((v, vi) => (
                                  <div key={vi} className="flex items-center gap-1.5 text-[11px] sm:text-xs" style={{ color: 'var(--text-muted)' }}>
                                    <span className="w-1 h-1 rounded-full shrink-0" style={{ backgroundColor: 'var(--primary)' }} />
                                    <span className="truncate">{v.title || 'Selected option'}</span>
                                    {Number(v.quantity) > 1 && <span className="font-semibold shrink-0">×{v.quantity}</span>}
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Rating */}
                            {/* Real admin-set rating/review count only — no fabricated placeholder */}
                            {(item.rating || item.reviews) && (
                              <div className="flex items-center gap-1 mt-0.5 sm:mt-1">
                                {item.rating && (
                                  <>
                                    <FiStar
                                      className="w-2.5 h-2.5 sm:w-3 sm:h-3"
                                      style={{ color: '#F59E0B', fill: '#F59E0B' }}
                                    />
                                    <span
                                      className="text-[11px] sm:text-xs font-semibold"
                                      style={{ color: '#F59E0B' }}
                                    >
                                      {item.rating}
                                    </span>
                                  </>
                                )}
                                {item.reviews && (
                                  <span className="text-[11px] sm:text-xs" style={{ color: 'var(--text-muted)' }}>
                                    ({item.reviews} reviews)
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Selected Add-Ons / Dynamic Fields */}
                            {Array.isArray(item.dynamicFields) && item.dynamicFields.length > 0 && (() => {
                              const rendered = new Set();
                              const filteredFields = item.dynamicFields.filter(field => {
                                if (!field.value || String(field.value).includes('Skipped') || String(field.value).includes("I don't need this")) return false;
                                const key = `${field.label}:${field.value}`;
                                if (rendered.has(key)) return false;
                                rendered.add(key);
                                return true;
                              });
                              if (filteredFields.length === 0) return null;
                              return (
                                <div 
                                  className="mt-1.5 p-1.5 sm:mt-2 sm:p-2 rounded-md border space-y-0.5 sm:space-y-1"
                                  style={{
                                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F9FAFB',
                                    borderColor: isDark ? '#232733' : '#F1F5F9'
                                  }}
                                >
                                  {filteredFields.map((field, fIdx) => (
                                    <p 
                                      key={fIdx} 
                                      className="text-[10px] sm:text-[11px] leading-tight"
                                      style={{ color: isDark ? '#CBD5E1' : '#6B7280' }}
                                    >
                                      <span className="font-semibold" style={{ color: isDark ? '#F8FAFC' : '#374151' }}>{field.label}:</span> {field.value}
                                    </p>
                                  ))}
                                </div>
                              );
                            })()}

                            {/* Price */}
                            <div className="flex items-baseline gap-1.5 mt-1.5 sm:mt-2">
                              <span
                                className="text-xs sm:text-sm font-bold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                ₹{(item.unitPrice || (item.price / (item.serviceCount || 1))) * (item.serviceCount || 1)}
                              </span>
                              {(item.originalPrice && Number(item.originalPrice) > Number(item.unitPrice || (item.price / (item.serviceCount || 1)))) && (
                                <span
                                  className="text-[11px] sm:text-xs line-through"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  ₹{item.originalPrice * (item.serviceCount || 1)}
                                </span>
                              )}
                            </div>

                            {/* Visit Schedule Timeline for multi_visit */}
                            {item.serviceType === 'multi_visit' && item.workflow?.steps?.length > 0 && (() => {
                              const visits = computeVisitDates(item.workflow);
                              if (!visits.length) return null;
                              return (
                                <div
                                  className="mt-2.5 p-2 sm:mt-3 sm:p-3 rounded-md border"
                                  style={{
                                    backgroundColor: isDark ? 'rgba(99,102,241,0.06)' : '#F0F4FF',
                                    borderColor: isDark ? 'rgba(99,102,241,0.15)' : '#DBEAFE'
                                  }}
                                >
                                  <div className="flex items-center gap-1.5 mb-2 sm:mb-2.5">
                                    <FiCalendar className="w-3 h-3 sm:w-3.5 sm:h-3.5" style={{ color: isDark ? '#818CF8' : '#6366F1' }} />
                                    <span
                                      className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider"
                                      style={{ color: isDark ? '#818CF8' : '#6366F1' }}
                                    >
                                      Visit Schedule
                                    </span>
                                  </div>
                                  <div className="relative">
                                    {visits.map((visit, vIdx) => (
                                      <div key={vIdx} className="flex items-start gap-2 sm:gap-2.5 relative" style={{ paddingBottom: vIdx < visits.length - 1 ? '10px' : '0' }}>
                                        {/* Timeline line */}
                                        {vIdx < visits.length - 1 && (
                                          <div
                                            className="absolute"
                                            style={{
                                              left: '7px',
                                              top: '14px',
                                              bottom: '0',
                                              width: '2px',
                                              backgroundColor: isDark ? 'rgba(99,102,241,0.2)' : '#C7D2FE',
                                              borderRadius: '1px'
                                            }}
                                          />
                                        )}
                                        {/* Timeline dot */}
                                        <div
                                          className="shrink-0 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full flex items-center justify-center mt-0.5"
                                          style={{
                                            backgroundColor: visit.isToday
                                              ? (isDark ? '#34D399' : '#10B981')
                                              : (isDark ? '#818CF8' : '#6366F1'),
                                            boxShadow: visit.isToday
                                              ? '0 0 0 3px rgba(16,185,129,0.15)'
                                              : '0 0 0 3px rgba(99,102,241,0.1)'
                                          }}
                                        >
                                          <div className="w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full bg-white" />
                                        </div>
                                        {/* Visit info */}
                                        <div className="flex-1 min-w-0">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span
                                              className="text-[10px] sm:text-[11px] font-bold"
                                              style={{ color: isDark ? '#F1F5F9' : '#1E293B' }}
                                            >
                                              Visit {visit.sequence}
                                            </span>
                                            {visit.isToday && (
                                              <span
                                                className="text-[8px] sm:text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full"
                                                style={{
                                                  backgroundColor: isDark ? 'rgba(52,211,153,0.15)' : '#D1FAE5',
                                                  color: isDark ? '#34D399' : '#059669'
                                                }}
                                              >
                                                Today
                                              </span>
                                            )}
                                            {!visit.isToday && (
                                              <span
                                                className="text-[8px] sm:text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                                                style={{
                                                  backgroundColor: isDark ? 'rgba(129,140,248,0.12)' : '#EEF2FF',
                                                  color: isDark ? '#A5B4FC' : '#6366F1'
                                                }}
                                              >
                                                +{visit.daysOffset} days
                                              </span>
                                            )}
                                          </div>
                                          <p
                                            className="text-[9px] sm:text-[10px] mt-0.5 leading-tight"
                                            style={{ color: isDark ? '#94A3B8' : '#64748B' }}
                                          >
                                            {visit.title} — <span className="font-semibold" style={{ color: isDark ? '#CBD5E1' : '#334155' }}>{formatDate(visit.date)}</span>
                                          </p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>

                          {/* Right: qty + remove */}
                          <div className="flex flex-col items-end gap-1.5 sm:gap-2 shrink-0">
                            {/* Quantity control */}
                            <div
                              className="flex items-center rounded-md border overflow-hidden"
                              style={{
                                borderColor: 'var(--primary)',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if ((item.serviceCount || 1) <= 1) {
                                    removeItem(item._id || item.id);
                                  } else {
                                    updateItem(item._id || item.id, (item.serviceCount || 1) - 1);
                                  }
                                }}
                                className="w-6 h-6 sm:w-8 sm:h-8 flex items-center justify-center transition-all active:scale-90"
                                style={{ color: 'var(--primary)' }}
                              >
                                <FiMinus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                              </button>
                              <span
                                className="w-6 sm:w-8 text-center text-xs sm:text-sm font-bold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {item.serviceCount || 1}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateItem(item._id || item.id, (item.serviceCount || 1) + 1)
                                }
                                className="w-6 h-6 sm:w-8 sm:h-8 flex items-center justify-center transition-all active:scale-90"
                                style={{ color: 'var(--primary)' }}
                              >
                                <FiPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                              </button>
                            </div>

                            {/* Remove */}
                            <button
                              type="button"
                              onClick={() => removeItem(item._id || item.id)}
                              className="text-[11px] sm:text-xs font-semibold transition-all"
                              style={{ color: 'var(--primary)' }}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* This card's own subtotal. There is no per-card Book button any more — the
                      whole cart checks out together from the summary panel. Tap to see the
                      Item Total / Other Taxes breakdown. */}
                  <button
                    type="button"
                    onClick={() => setActiveCategoryBreakdown({ categoryTitle: category, subtotal: categoryTotals[category]?.amount || 0 })}
                    className="w-full px-3 py-2.5 sm:px-4 sm:py-3 border-t flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <p className="text-[10px] sm:text-[11px] underline decoration-dotted underline-offset-4" style={{ color: 'var(--text-muted)' }}>
                      {category} total
                    </p>
                    <p className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                      ₹{categoryTotals[category]?.amount || 0}
                    </p>
                  </button>
                </div>
              ))}
            </div>
            </div>

            {/* RIGHT: Payment summary + Continue (sidebar on desktop, bottom on mobile) */}
            <div className="lg:sticky lg:top-24">
            <div
              className="rounded-2xl border p-3 sm:p-4 mb-3 sm:mb-6 shadow-sm"
              style={{
                backgroundColor: 'var(--card-bg)',
                borderColor: 'var(--border)',
              }}
            >
              <h2 className="text-sm sm:text-base font-bold mb-2 sm:mb-3" style={{ color: 'var(--text-primary)' }}>
                Cart summary
              </h2>
              <div className="space-y-2 sm:space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Price ({itemCount} {itemCount === 1 ? 'item' : 'items'})
                  </span>
                  <span className="text-xs sm:text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    ₹{originalTotal}
                  </span>
                </div>
                {savings > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                      Discount
                    </span>
                    <span className="text-xs sm:text-sm font-medium text-green-600">
                      -₹{savings}
                    </span>
                  </div>
                )}

                <div className="border-t pt-2 sm:pt-2.5 space-y-1.5" style={{ borderColor: 'var(--border)' }}>
                  <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    {categoryNames.length === 1
                      ? 'Books as 1 booking'
                      : `One payment · ${categoryNames.length} separate bookings`}
                  </p>
                  {categoryNames.map((name) => (
                    <button
                      type="button"
                      key={name}
                      onClick={() => setActiveCategoryBreakdown({ categoryTitle: name, subtotal: categoryTotals[name]?.amount || 0 })}
                      className="w-full flex items-center justify-between"
                    >
                      <span className="text-xs sm:text-sm truncate pr-2 underline decoration-dotted underline-offset-4" style={{ color: 'var(--text-secondary)' }}>
                        {name}
                      </span>
                      <span className="text-xs sm:text-sm font-semibold shrink-0" style={{ color: 'var(--text-primary)' }}>
                        ₹{categoryTotals[name]?.amount || 0}
                      </span>
                    </button>
                  ))}
                </div>

                <div
                  className="border-t pt-2 sm:pt-2.5 flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <span className="text-xs sm:text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Cart total
                  </span>
                  <span className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                    ₹{total}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCheckoutAll}
              className="w-full mb-3 px-4 py-3 sm:py-3.5 rounded-xl text-sm sm:text-base font-bold text-white transition-all active:scale-[0.98] hover:opacity-90 shadow-md"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Book All · ₹{total}
            </button>

            {categoryNames.length > 1 && (
              <div
                className="rounded-xl border p-3 text-[11px] sm:text-xs leading-relaxed"
                style={{
                  backgroundColor: isDark ? 'rgba(99,102,241,0.06)' : '#F0F4FF',
                  borderColor: isDark ? 'rgba(99,102,241,0.15)' : '#DBEAFE',
                  color: 'var(--text-secondary)'
                }}
              >
                Book everything in one go and pay once. Each category is still handled by its own
                specialist, so it becomes {categoryNames.length} separate bookings you can track —
                and cancel — individually.
              </div>
            )}
            </div>
          </div>
        )}
      </div>

      <CategoryBillBreakdownModal
        isOpen={!!activeCategoryBreakdown}
        onClose={() => setActiveCategoryBreakdown(null)}
        categoryTitle={activeCategoryBreakdown?.categoryTitle || ''}
        subtotal={activeCategoryBreakdown?.subtotal || 0}
        instantFee={0}
        gstPercentage={gstPercentage}
        commissionPercentage={commissionPercentage}
      />
    </div>
  );
};

export default PremiumCartPage;
