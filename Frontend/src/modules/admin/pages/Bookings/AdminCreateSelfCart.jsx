import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiMinus, FiPackage, FiPlus, FiShoppingBag } from 'react-icons/fi';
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

  const { itemCount, total, originalTotal, savings } = useMemo(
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

  const handleContinue = () => {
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
      toast.error('Your cart is empty');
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

  return (
    <div className="min-h-screen pb-28" style={{ background: '#f8fafc' }}>
      <div className="sticky top-0 z-30 bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/admin/bookings/create-self')}
            className="p-2 rounded-full border border-gray-200 hover:bg-gray-50"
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
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-white"
              style={{ backgroundColor: '#4f46e5' }}
            >
              Browse services
            </button>
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-[1fr_320px] lg:gap-6 lg:items-start">
            <div className="space-y-4">
              {Object.entries(groupedItems).map(([category, items]) => (
                <div key={category} className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm">
                  <div className="px-4 py-3 flex items-center gap-2 border-b border-gray-100 bg-gray-50">
                    <FiPackage className="w-4 h-4 text-indigo-600" />
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">{category}</p>
                  </div>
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
                                <p className="text-[11px] text-gray-500 mt-1">
                                  {item.selectedVariants.map(v => v.title).join(', ')}
                                </p>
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
                                  className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50"
                                >
                                  <FiMinus className="w-3.5 h-3.5" />
                                </button>
                                <span className="w-8 text-center text-sm font-bold">{item.serviceCount || 1}</span>
                                <button
                                  type="button"
                                  onClick={() => handleQtyChange(idx, 1)}
                                  className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50"
                                >
                                  <FiPlus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemove(idx)}
                                className="text-xs font-semibold text-indigo-600"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 lg:mt-0 lg:sticky lg:top-24">
              <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                <h2 className="text-base font-bold text-gray-900 mb-3">Payment summary</h2>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Price ({itemCount} {itemCount === 1 ? 'item' : 'items'})</span>
                    <span>₹{originalTotal}</span>
                  </div>
                  {savings > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span>Discount</span>
                      <span>-₹{savings}</span>
                    </div>
                  )}
                  <div className="border-t border-gray-100 pt-2 flex justify-between font-bold text-gray-900">
                    <span>Total amount</span>
                    <span>{total > 0 ? `₹${total}` : 'Price on visit'}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleContinue}
                  className="mt-4 w-full py-3 rounded-xl font-bold text-white"
                  style={{ backgroundColor: '#4f46e5' }}
                >
                  Continue to Checkout
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
