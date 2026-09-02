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
    }).catch(() => { });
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
    navigate('/user/checkout', { state: { category: null } });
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
              Looks like you haven't added anything yet — let's find something for you.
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
                        {items.length} {items.length === 1 ? 'service' : 'services'}
                      </span>
                    </div>
                    <div className="flex flex-col">
                      {items.map((item) => {
                        const title = item.card?.title || item.title || '';
                        const parts = title.split(' - ');
                        const parentTitle = parts[0] || 'Service';
                        const variantTitle = parts.slice(1).join(' - ') || 'Standard Option';
                        const itemImage = item.icon || item.image || '';

                        return (
                          <div
                            key={item._id || item.id}
                            className="px-2 py-3 sm:px-4 sm:py-4 flex items-center gap-2 sm:gap-3 border-b last:border-b-0"
                            style={{ borderColor: 'var(--border)' }}
                          >
                            {/* Thumbnail */}
                            <div
                              className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center"
                              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--background)' }}
                            >
                              {itemImage ? (
                                <img
                                  src={itemImage.startsWith('http') ? itemImage : `${(import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '')}${itemImage.startsWith('/') ? '' : '/'}${itemImage}`}
                                  alt={parentTitle}
                                  className="w-full h-full object-cover"
                                  onError={(e) => { e.target.style.display = 'none'; }}
                                />
                              ) : (
                                <FiShoppingBag className="w-5 h-5" style={{ color: 'var(--text-muted)' }} />
                              )}
                            </div>

                            {/* Title & Variant */}
                            <div className="flex-1 min-w-0 pr-1">
                              <h4
                                className="text-xs sm:text-sm font-bold leading-tight"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {parentTitle}
                              </h4>
                              <p
                                className="text-[10px] sm:text-xs font-semibold mt-1 flex items-start gap-1 leading-tight break-words"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <span className="text-red-500 shrink-0 mt-0.5">•</span>
                                <span className="break-words">{variantTitle}</span>
                              </p>
                            </div>

                            {/* Right Controls */}
                            <div className="flex items-start gap-1 sm:gap-1.5 shrink-0 ml-auto">
                              {/* Quantity + Price stacked */}
                              <div className="flex flex-col items-end gap-1.5">
                                {/* Quantity Stepper */}
                                <div
                                  className="flex items-center rounded-md border border-[#B33A35] overflow-hidden"
                                  style={{ backgroundColor: 'var(--card-bg)' }}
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
                                    className="w-4 h-4 flex items-center justify-center text-[#B33A35] hover:bg-[#B33A35]/5 transition-colors cursor-pointer"
                                  >
                                    <FiMinus className="w-2 h-2" />
                                  </button>
                                  <span
                                    className="w-4 text-center text-[9px] font-bold"
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    {item.serviceCount || 1}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => updateItem(item._id || item.id, (item.serviceCount || 1) + 1)}
                                    className="w-4 h-4 flex items-center justify-center text-[#B33A35] hover:bg-[#B33A35]/5 transition-colors cursor-pointer"
                                  >
                                    <FiPlus className="w-2 h-2" />
                                  </button>
                                </div>
                                {/* Price */}
                                <span
                                  className="text-xs sm:text-sm font-bold text-right"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  ₹{(item.unitPrice || (item.price / (item.serviceCount || 1))) * (item.serviceCount || 1)}
                                </span>
                              </div>
                              {/* Delete */}
                              <button
                                type="button"
                                onClick={() => removeItem(item._id || item.id)}
                                className="text-red-500 hover:text-red-600 transition-colors p-1 cursor-pointer mt-0.5"
                              >
                                <FiTrash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Subtotal */}
                    <button
                      type="button"
                      onClick={() => setActiveCategoryBreakdown({ categoryTitle: category, subtotal: categoryTotals[category]?.amount || 0, minCartCharge: categoryMinCartCharge[category] || 0 })}
                      className="w-full px-3 py-2.5 sm:px-4 sm:py-3 border-t flex items-center justify-between gap-3 transition-colors cursor-pointer"
                      style={{
                        borderColor: 'var(--border)',
                        backgroundColor: 'var(--background)'
                      }}
                    >
                      <p className="text-xs font-semibold capitalize" style={{ color: 'var(--text-secondary)' }}>
                        {category.toLowerCase()} subtotal
                      </p>
                      <p className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                        ₹{(categoryFinalTotal[category] || 0).toLocaleString('en-IN')}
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
                  {/* Only worth its own line when it actually differs from what's shown below —
                      a discount, or a min-cart charge on top of it. With neither (the common
                      case: one category, one item, no charge), this was just the exact same
                      number repeated three times over (here, the per-category row, and Cart
                      total) instead of adding information. */}
                  {(savings > 0 || Object.values(categoryMinCartCharge).some((c) => c > 0)) && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                        Price ({itemCount} {itemCount === 1 ? 'item' : 'items'})
                      </span>
                      <span className="text-xs sm:text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        ₹{originalTotal}
                      </span>
                    </div>
                  )}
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
