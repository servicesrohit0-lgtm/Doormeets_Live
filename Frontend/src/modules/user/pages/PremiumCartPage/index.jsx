import React, { useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiMapPin, FiPackage, FiStar, FiMinus, FiPlus, FiShoppingBag, FiArrowLeft, FiCalendar, FiTrash2 } from 'react-icons/fi';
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

  // Category-wise minimum-cart service charge preview — same rule as Checkout (no top-up to the
  // minimum, just the actual subtotal plus a flat fee), run per category since each is booked
  // independently. item.categoryId is the same populated category doc Checkout.jsx already reads
  // minCartAmount/minCartServiceCharge off of.
  const categoryMinCartCharge = useMemo(() => {
    const result = {};
    Object.entries(groupedItems).forEach(([category, items]) => {
      const catDoc = items[0]?.categoryId;
      const minCartAmount = (catDoc && typeof catDoc === 'object') ? Number(catDoc.minCartAmount) || 0 : 0;
      const minCartServiceCharge = (catDoc && typeof catDoc === 'object') ? Number(catDoc.minCartServiceCharge) || 0 : 0;
      const subtotal = categoryTotals[category]?.amount || 0;
      const applies = minCartAmount > 0 && subtotal < minCartAmount;
      result[category] = applies ? minCartServiceCharge : 0;
    });
    return result;
  }, [groupedItems, categoryTotals]);

  // What each category (and the cart as a whole) actually costs, INCLUDING the minimum-cart
  // service charge — categoryTotals[x].amount stays the raw item subtotal (used for the
  // breakdown modal's own "Item total" line), this is what every visible total/price/Book button
  // on this page must show instead, since the charge is real money the customer will pay.
  const categoryFinalTotal = useMemo(() => {
    const result = {};
    Object.keys(groupedItems).forEach((category) => {
      result[category] = (categoryTotals[category]?.amount || 0) + (categoryMinCartCharge[category] || 0);
    });
    return result;
  }, [groupedItems, categoryTotals, categoryMinCartCharge]);

  const grandTotal = useMemo(
    () => Object.values(categoryFinalTotal).reduce((sum, v) => sum + v, 0),
    [categoryFinalTotal]
  );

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
        <div className="max-w-[1360px] mx-auto px-3 py-2.5 sm:px-4 sm:py-4 md:px-8 lg:px-12 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-md flex items-center justify-center shadow-sm border border-border-color cursor-pointer transition-colors shrink-0"
            style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
          >
            <FiArrowLeft className="w-5 h-5 text-dark-text" />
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
            className="rounded-md border border-dashed p-8 sm:p-12 text-center"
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
                  className="rounded-md border overflow-hidden shadow-sm"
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
                      style={{ color: 'var(--text-primary)' }}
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

                  <div className="divide-y" style={{ borderColor: 'var(--divider)' }}>
                    {(() => {
                      const groupedByService = [];
                      const serviceMap = {};

                      items.forEach((item) => {
                        const title = item.card?.title || item.title || '';
                        const parts = title.split(' - ');
                        const parentTitle = parts[0] || 'Other';
                        const variantTitle = parts.slice(1).join(' - ') || null;

                        if (!serviceMap[parentTitle]) {
                          serviceMap[parentTitle] = {
                            parentTitle,
                            variants: []
                          };
                          groupedByService.push(serviceMap[parentTitle]);
                        }
                        serviceMap[parentTitle].variants.push({
                          ...item,
                          variantTitle
                        });
                      });

                      return groupedByService.map((serviceGroup, sIdx) => {
                        const serviceImage = serviceGroup.variants[0]?.icon || serviceGroup.variants[0]?.card?.imageUrl || '';
                        // A plain direct booking with no distinct variant has nothing to visually list
                        // under the service name — the dashed indent guide only makes sense once there's
                        // an actual line to connect it to (and existed even for a single "Standard Option"
                        // placeholder row before), so skip it rather than leaving a bare gap.
                        const hasVariants = serviceGroup.variants.some(v => v.variantTitle);
                        return (
                        <div key={sIdx} className="px-3 py-2 sm:px-4 sm:py-3.5 space-y-2">
                          <div className="flex items-center gap-2">
                            <div
                              className="w-8 h-8 sm:w-9 sm:h-9 rounded-md border overflow-hidden shrink-0 flex items-center justify-center"
                              style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
                            >
                              {serviceImage ? (
                                <img src={serviceImage} alt={serviceGroup.parentTitle} className="w-full h-full object-cover" />
                              ) : (
                                <FiPackage className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                              )}
                            </div>
                            <p
                              className="text-xs sm:text-sm font-medium leading-none"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {serviceGroup.parentTitle}
                            </p>
                          </div>

                          <div
                            className={`space-y-1.5 ${hasVariants ? 'pl-2 sm:pl-3 border-l border-dashed' : ''}`}
                            style={hasVariants ? { borderColor: 'var(--border)' } : undefined}
                          >
                            {serviceGroup.variants.map((item, idx) => (
                              <div key={item._id || item.id} className="py-1">
                                <div className="flex items-center justify-between gap-3">
                                  <div className="flex-1 min-w-0 flex items-center gap-2">
                                    {item.variantTitle && (() => {
                                      // The variant's OWN image (Service.variants[].iconUrl, carried onto
                                      // the cart line's selectedVariants) — falls back to the service's
                                      // shared icon only when this particular variant has none of its own,
                                      // so this row doesn't just repeat the service thumbnail above it.
                                      const variantImage = item.selectedVariants?.[0]?.iconUrl || item.icon || item.card?.imageUrl || '';
                                      return (
                                        <div
                                          className="w-6 h-6 rounded border overflow-hidden shrink-0 flex items-center justify-center"
                                          style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
                                        >
                                          {variantImage ? (
                                            <img
                                              src={variantImage}
                                              alt={item.variantTitle}
                                              className="w-full h-full object-cover"
                                            />
                                          ) : (
                                            <FiPackage className="w-3 h-3" style={{ color: 'var(--text-muted)' }} />
                                          )}
                                        </div>
                                      );
                                    })()}
                                    {/* A direct booking with no distinct variant/option chosen has nothing
                                        real to show here beyond the service name already in the header
                                        above — "Standard Option" was a fabricated label with no meaning. */}
                                    {item.variantTitle && (
                                      <p
                                        className="text-xs font-semibold leading-snug truncate"
                                        style={{ color: 'var(--text-secondary)' }}
                                      >
                                        • {item.variantTitle}
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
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
                                        className="w-5 h-5 flex items-center justify-center transition-all active:scale-90"
                                        style={{ color: 'var(--primary)' }}
                                      >
                                        <FiMinus className="w-2.5 h-2.5" />
                                      </button>
                                      <span
                                        className="w-5 text-center text-xs font-bold"
                                        style={{ color: 'var(--text-primary)' }}
                                      >
                                        {item.serviceCount || 1}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateItem(item._id || item.id, (item.serviceCount || 1) + 1)
                                        }
                                        className="w-5 h-5 flex items-center justify-center transition-all active:scale-90"
                                        style={{ color: 'var(--primary)' }}
                                      >
                                        <FiPlus className="w-2.5 h-2.5" />
                                      </button>
                                    </div>

                                    <span
                                      className="text-xs font-bold w-12 text-right"
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      ₹{(item.unitPrice || (item.price / (item.serviceCount || 1))) * (item.serviceCount || 1)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => removeItem(item._id || item.id)}
                                      className="text-red-500 hover:text-red-600 transition-colors p-1 cursor-pointer"
                                    >
                                      <FiTrash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {Array.isArray(item.selectedVariants) && item.selectedVariants.length > 0 && (
                                  <div className="mt-1 space-y-0.5 pl-3">
                                    {item.selectedVariants
                                      .filter(v => v.title?.toLowerCase().trim() !== item.variantTitle?.toLowerCase().trim())
                                      .map((v, vi) => (
                                        <div key={vi} className="flex items-center gap-1.5 text-[11px] sm:text-xs" style={{ color: 'var(--text-muted)' }}>
                                          <span className="w-1 h-1 rounded-full shrink-0" style={{ backgroundColor: 'var(--primary)' }} />
                                          <span className="truncate">{v.title || 'Selected option'}</span>
                                          {Number(v.quantity) > 1 && <span className="font-semibold shrink-0">×{v.quantity}</span>}
                                        </div>
                                      ))}
                                  </div>
                                )}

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
                                      className="mt-1 p-1.5 rounded-md border space-y-0.5 pl-3"
                                      style={{
                                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F9FAFB',
                                        borderColor: isDark ? '#232733' : '#F1F5F9'
                                      }}
                                    >
                                      {filteredFields.map((field, fIdx) => (
                                        <p 
                                          key={fIdx} 
                                          className="text-[10px] leading-tight"
                                          style={{ color: isDark ? '#CBD5E1' : '#6B7280' }}
                                        >
                                          <span className="font-semibold" style={{ color: isDark ? '#F8FAFC' : '#374151' }}>{field.label}:</span> {field.value}
                                        </p>
                                      ))}
                                    </div>
                                  );
                                })()}

                                {item.serviceType === 'multi_visit' && item.workflow?.steps?.length > 0 && (() => {
                                  const visits = computeVisitDates(item.workflow);
                                  if (!visits.length) return null;
                                  return (
                                    <div
                                      className="mt-1.5 p-2 rounded-md border pl-3"
                                      style={{
                                        backgroundColor: isDark ? 'rgba(99,102,241,0.06)' : '#F0F4FF',
                                        borderColor: isDark ? 'rgba(99,102,241,0.15)' : '#DBEAFE'
                                      }}
                                    >
                                      <div className="flex items-center gap-1.5 mb-1.5">
                                        <FiCalendar className="w-3 h-3" style={{ color: isDark ? '#818CF8' : '#6366F1' }} />
                                        <span
                                          className="text-[10px] font-bold uppercase tracking-wider"
                                          style={{ color: isDark ? '#818CF8' : '#6366F1' }}
                                        >
                                          Visit Schedule
                                        </span>
                                      </div>
                                      <div className="relative">
                                        {visits.map((visit, vIdx) => (
                                          <div key={vIdx} className="flex items-start gap-2 relative" style={{ paddingBottom: vIdx < visits.length - 1 ? '8px' : '0' }}>
                                            {vIdx < visits.length - 1 && (
                                              <div
                                                className="absolute"
                                                style={{
                                                  left: '4px',
                                                  top: '12px',
                                                  bottom: 0,
                                                  width: '1px',
                                                  backgroundColor: isDark ? '#312E81' : '#E0E7FF'
                                                }}
                                              />
                                            )}
                                            <div
                                              className="w-2.5 h-2.5 rounded-full mt-1 shrink-0 flex items-center justify-center"
                                              style={{
                                                backgroundColor: visit.isToday
                                                  ? (isDark ? '#34D399' : '#10B981')
                                                  : (isDark ? '#818CF8' : '#6366F1'),
                                                boxShadow: visit.isToday
                                                  ? (isDark ? '0 0 8px rgba(52,211,153,0.4)' : '0 0 6px rgba(16,185,129,0.3)')
                                                  : 'none'
                                              }}
                                            />
                                            <div>
                                              <div className="flex items-center gap-1.5">
                                                <span
                                                  className="text-[10px] font-bold"
                                                  style={{ color: isDark ? '#CBD5E1' : '#334155' }}
                                                >
                                                  Visit {visit.sequence}
                                                </span>
                                                {visit.isToday && (
                                                  <span
                                                    className="text-[8px] font-bold uppercase px-1.5 py-0.5 rounded-full"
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
                                                    className="text-[8px] font-semibold px-1.5 py-0.5 rounded-full"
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
                                                className="text-[9px] mt-0.5 leading-tight"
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
                            ))}
                          </div>
                        </div>
                        );
                      });
                    })()}
                  </div>

                  {/* This card's own subtotal. There is no per-card Book button any more — the
                      whole cart checks out together from the summary panel. Tap to see the
                      Item Total / Other Taxes breakdown. */}
                  <button
                    type="button"
                    onClick={() => setActiveCategoryBreakdown({ categoryTitle: category, subtotal: categoryTotals[category]?.amount || 0, minCartCharge: categoryMinCartCharge[category] || 0 })}
                    className="w-full px-3 py-2.5 sm:px-4 sm:py-3 border-t flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <p className="text-[10px] sm:text-[11px] underline decoration-dotted underline-offset-4" style={{ color: 'var(--text-muted)' }}>
                      {category} total
                    </p>
                    <p className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                      ₹{categoryFinalTotal[category] || 0}
                    </p>
                  </button>
                </div>
              ))}
            </div>
            </div>

            {/* RIGHT: Payment summary + Continue (sidebar on desktop, bottom on mobile) */}
            <div className="lg:sticky lg:top-24">
            <div
              className="rounded-md border p-3 sm:p-4 mb-3 sm:mb-6 shadow-sm"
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
                      onClick={() => setActiveCategoryBreakdown({ categoryTitle: name, subtotal: categoryTotals[name]?.amount || 0, minCartCharge: categoryMinCartCharge[name] || 0 })}
                      className="w-full flex items-center justify-between"
                    >
                      <span className="text-xs sm:text-sm truncate pr-2 underline decoration-dotted underline-offset-4" style={{ color: 'var(--text-secondary)' }}>
                        {name}
                      </span>
                      <span className="text-xs sm:text-sm font-semibold shrink-0" style={{ color: 'var(--text-primary)' }}>
                        ₹{categoryFinalTotal[name] || 0}
                      </span>
                    </button>
                  ))}
                </div>

                {Object.values(categoryMinCartCharge).some((c) => c > 0) && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                      Minimum Cart Charge
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-amber-600">
                      +₹{Object.values(categoryMinCartCharge).reduce((sum, c) => sum + c, 0)}
                    </span>
                  </div>
                )}

                <div
                  className="border-t pt-2 sm:pt-2.5 flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <span className="text-xs sm:text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Cart total
                  </span>
                  <span className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                    ₹{grandTotal}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCheckoutAll}
              className="w-full mb-3 px-4 py-2 rounded-md text-xs font-semibold text-white transition-all active:scale-[0.98] hover:opacity-90 shadow-md"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Book All · ₹{grandTotal}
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
        minCartCharge={activeCategoryBreakdown?.minCartCharge || 0}
        gstPercentage={gstPercentage}
        commissionPercentage={commissionPercentage}
      />
    </div>
  );
};

export default PremiumCartPage;
