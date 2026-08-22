import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiMinus, FiPackage, FiPlus, FiShoppingBag, FiTrash2 } from 'react-icons/fi';
import { toast } from 'react-hot-toast';

import { useAdminCreateBookingDraft } from '../../../../hooks/useAdminCreateBookingDraft';
import {
  getCartTotals,
  updateCartItemQuantity,
  isValidIndianPhone,
  isValidPincode,
  isValidUserName,
  sanitizeIndianPhone,
  sanitizeUserName
} from '../../../../utils/adminCreateBookingDraft';

export default function AdminCreateSelfCart() {
  const navigate = useNavigate();
  const { draft, hydrated, patchDraft } = useAdminCreateBookingDraft();

  const cartItems = draft.cartItems || [];

  const groupedItems = useMemo(() => {
    return cartItems.reduce((acc, item, index) => {
      const key = item.categoryTitle || item.category || 'Other';
      if (!acc[key]) acc[key] = [];
      acc[key].push({ ...item, _cartIndex: index });
      return acc;
    }, {});
  }, [cartItems]);

  const { itemCount, total } = useMemo(
    () => getCartTotals(cartItems),
    [cartItems]
  );

  const handleQtyChange = (globalIndex, delta) => {
    const next = updateCartItemQuantity(cartItems, globalIndex, delta);
    patchDraft({ cartItems: next });
  };

  const handleRemove = (globalIndex) => {
    patchDraft({ cartItems: cartItems.filter((_, i) => i !== globalIndex) });
  };

  const handleDeleteCategory = (categoryName) => {
    const next = cartItems.filter(item => {
      const label = (item.categoryTitle || item.category || 'Other').toLowerCase().trim();
      return label !== categoryName.toLowerCase().trim();
    });
    patchDraft({ cartItems: next });
    toast.success(`${categoryName} items removed from cart`);
  };

  const handleAddServices = (categoryName, categoryId) => {
    navigate('/admin/bookings/create-self', {
      state: {
        openCategoryId: categoryId,
        openCategoryName: categoryName
      }
    });
  };

  // The whole cart checks out at once, exactly as it now does in the customer app: one address,
  // one slot, one payment — and the server then creates one booking per category. Navigating
  // without a `category` in state is what puts the admin checkout into that group mode.
  const handleCheckoutAll = () => {
    const phone = sanitizeIndianPhone(draft.userPhone);
    if (!isValidUserName(draft.userName)) {
      toast.error('Please enter customer name on the previous page');
      return;
    }
    if (!isValidIndianPhone(phone)) {
      toast.error('Please enter valid 10-digit user phone on the previous page');
      return;
    }
    if (!draft.addressLine1?.trim() || draft.addressLine1.trim().length < 5) {
      toast.error('Please select address on the previous page');
      return;
    }
    if (!isValidPincode(draft.pincode)) {
      toast.error('Please enter valid 6-digit pincode on the previous page');
      return;
    }
    if (!cartItems.length) {
      toast.error('Cart is empty');
      return;
    }
    navigate('/admin/bookings/create-self/checkout');
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#f8fafc' }}>
        <div className="text-sm text-gray-500 animate-pulse">Loading cart...</div>
      </div>
    );
  }

  const categoryEntries = Object.entries(groupedItems);

  return (
    <div className="min-h-screen pb-28" style={{ background: '#f8fafc' }}>
      <div className="sticky top-0 z-30 bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/admin/bookings/create-self')}
            className="p-2 rounded-full border border-gray-200 hover:bg-gray-50 cursor-pointer"
          >
            <FiArrowLeft className="w-5 h-5 text-gray-700" />
          </button>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Cart</h1>
            <p className="text-xs text-gray-500">
              Admin booking for {sanitizeUserName(draft.userName) || 'user'}{draft.userPhone ? ` · ${draft.userPhone}` : ''}
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto p-4 md:p-6">
        {!cartItems.length ? (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-12 text-center">
            <div className="mx-auto mb-3 w-14 h-14 rounded-full bg-gray-100 flex items-center justify-center">
              <FiShoppingBag className="w-6 h-6 text-gray-400" />
            </div>
            <p className="font-bold text-gray-900 mb-1">Your cart is empty</p>
            <p className="text-sm text-gray-500 mb-5">Add services from the booking page.</p>
            <button
              type="button"
              onClick={() => navigate('/admin/bookings/create-self')}
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-white cursor-pointer"
              style={{ backgroundColor: '#4f46e5' }}
            >
              Browse services
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Header summary banner */}
            <div className="flex items-center justify-between bg-indigo-50 border border-indigo-100 rounded-xl px-4 py-3 text-xs text-indigo-900">
              <div className="flex items-center gap-2">
                <FiPackage className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  <strong>{categoryEntries.length} {categoryEntries.length === 1 ? 'Category' : 'Categories'}</strong> in cart ({itemCount} {itemCount === 1 ? 'service' : 'services'} · Total ₹{total})
                </span>
              </div>
              <span className="text-[11px] text-indigo-600 font-semibold hidden sm:inline">
                Book each category separately
              </span>
            </div>

            {/* Category Cards */}
            <div className="space-y-6">
              {categoryEntries.map(([category, items]) => {
                const categoryTotal = items.reduce((sum, item) => sum + (item.price || 0), 0);
                const categoryCount = items.reduce((sum, item) => sum + (item.serviceCount || 1), 0);
                const categoryId = items[0]?.categoryId || null;
                const categoryIcon = items[0]?.categoryIcon || items[0]?.icon || null;

                return (
                  <div key={category} className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm">
                    {/* Category Header */}
                    <div className="px-4 py-3.5 flex items-center justify-between border-b border-gray-100 bg-gray-50/80">
                      <div className="flex items-center gap-3">
                        {categoryIcon ? (
                          <img src={categoryIcon} alt="" className="w-8 h-8 rounded-lg object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-xs">
                            {category.charAt(0)}
                          </div>
                        )}
                        <div>
                          <h2 className="text-sm font-bold text-gray-900">{category}</h2>
                          <p className="text-xs text-gray-500 font-medium">
                            {categoryCount} {categoryCount === 1 ? 'service' : 'services'} · ₹{categoryTotal.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>

                      {/* Delete Category Button */}
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(category)}
                        title={`Remove all ${category} services`}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <FiTrash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Services List */}
                    <div className="divide-y divide-gray-100">
                      {items.map((item) => {
                        const idx = item._cartIndex;
                        const unit = item.unitPrice || (item.price / (item.serviceCount || 1));
                        return (
                          <div key={`${item.serviceId}-${idx}`} className="px-4 py-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-gray-900 line-clamp-2">
                                  {item.card?.title || item.title}
                                </p>
                                {item.sectionTitle ? (
                                  <p className="text-[11px] text-indigo-600 font-semibold mt-0.5">{item.sectionTitle}</p>
                                ) : null}
                                {Array.isArray(item.selectedVariants) && item.selectedVariants.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 mt-1">
                                    {item.selectedVariants.map((v, vIdx) => (
                                      <span key={vIdx} className="inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100">
                                        {v.title}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <p className="text-sm font-bold text-gray-900 mt-2">
                                  {unit * (item.serviceCount || 1) > 0
                                    ? `₹${unit * (item.serviceCount || 1)}`
                                    : 'Price on visit'}
                                </p>
                              </div>
                              <div className="flex flex-col items-end gap-2 shrink-0">
                                <div className="flex items-center border border-indigo-200 rounded-lg overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => handleQtyChange(idx, -1)}
                                    className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                                  >
                                    <FiMinus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="w-8 text-center text-sm font-bold">{item.serviceCount || 1}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleQtyChange(idx, 1)}
                                    className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                                  >
                                    <FiPlus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleRemove(idx)}
                                  className="text-xs font-semibold text-red-500 hover:underline cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Category footer — no per-category Book button any more; the whole cart
                        checks out together from the sticky bar below. */}
                    <div className="px-4 py-3 bg-gray-50/50 border-t border-gray-100 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => handleAddServices(category, categoryId)}
                        className="py-2.5 px-4 rounded-xl border border-gray-300 bg-white text-xs md:text-sm font-bold text-gray-700 hover:bg-gray-50 transition-all cursor-pointer"
                      >
                        + Add Services
                      </button>
                      <p className="text-xs md:text-sm font-bold text-gray-900 shrink-0">
                        {category} total ₹{categoryTotal.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* One checkout for the whole cart — becomes one booking per category server-side. */}
      {cartItems.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 shadow-[0_-2px_12px_rgba(0,0,0,0.06)]">
          <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-gray-500 font-semibold">
                {categoryEntries.length} {categoryEntries.length === 1 ? 'category' : 'categories'} · {itemCount} {itemCount === 1 ? 'service' : 'services'}
              </p>
              <p className="text-base font-bold text-gray-900">₹{total.toLocaleString('en-IN')}</p>
            </div>
            <button
              type="button"
              onClick={handleCheckoutAll}
              className="shrink-0 py-3 px-8 rounded-xl text-sm font-bold text-white shadow-sm hover:opacity-95 transition-all cursor-pointer"
              style={{ backgroundColor: '#4f46e5' }}
            >
              Book All
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
