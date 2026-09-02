import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiShoppingCart, FiTrash2, FiPlus, FiMinus, FiLoader, FiBell } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { themeColors } from '../../../../theme';
import BottomNav from '../../components/layout/BottomNav';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import { useCart } from '../../../../context/CartContext';
import electricianIcon from '../../../../assets/images/icons/services/electrician.png';
import womensSalonIcon from '../../../../assets/images/icons/services/womens-salon-spa-icon.png';
import massageMenIcon from '../../../../assets/images/icons/services/massage-men-icon.png';
import cleaningIcon from '../../../../assets/images/icons/services/cleaning-icon.png';
import acApplianceRepairIcon from '../../../../assets/images/icons/services/ac-appliance-repair-icon.png';
import NotificationBell from '../../components/common/NotificationBell';

const Cart = () => {
  const navigate = useNavigate();
  const { cartItems, isLoading: loading, removeItem, removeCategoryItems, updateItem } = useCart();

  // Category icon mapping
  const getCategoryIcon = (category) => {
    const iconMap = {
      'Electrician': electricianIcon,
      'Electricity': electricianIcon,
      "Women's Salon & Spa": womensSalonIcon,
      'Salon for Women': womensSalonIcon,
      'Salon Prime': womensSalonIcon,
      'Massage for Men': massageMenIcon,
      'Cleaning': cleaningIcon,
      'Bathroom & Kitchen Cleaning': cleaningIcon,
      'Sofa & Carpet Cleaning': cleaningIcon,
      'AC Service and Repair': acApplianceRepairIcon,
      'AC & Appliance Repair': acApplianceRepairIcon,
    };
    return iconMap[category] || electricianIcon; // Default icon
  };

  // Group items by category
  const groupedItems = useMemo(() => {
    const groups = {};
    cartItems.forEach(item => {
      const category = item.category || 'Other';
      if (!groups[category]) {
        groups[category] = [];
      }
      groups[category].push(item);
    });
    return groups;
  }, [cartItems]);

  const cartCount = cartItems.length;

  const handleBack = () => {
    navigate(-1);
  };

  const handleDeleteCategory = async (category) => {
    try {
      const response = await removeCategoryItems(category);
      if (response.success) {
        toast.success('Category items removed');
      } else {
        toast.error(response.message || 'Failed to remove category items');
      }
    } catch (error) {
      toast.error('Failed to remove category items');
    }
  };

  const handleDelete = async (itemId) => {
    try {
      const response = await removeItem(itemId);
      if (response.success) {
        toast.success('Item removed from cart');
      } else {
        toast.error(response.message || 'Failed to remove item');
      }
    } catch (error) {
      toast.error('Failed to remove item');
    }
  };

  const handleQuantityChange = async (itemId, change) => {
    try {
      const item = cartItems.find(i => (i._id || i.id) === itemId);
      if (!item) return;

      const newCount = Math.max(1, (item.serviceCount || 1) + change);
      const response = await updateItem(itemId, newCount);

      if (!response.success) {
        toast.error(response.message || 'Failed to update quantity');
      }
    } catch (error) {
      toast.error('Failed to update quantity');
    }
  };

  const handleAddServices = (category) => {
    // Navigate back to home with instructions to open the category modal
    const itemsInCategory = groupedItems[category];
    const categoryId = itemsInCategory?.[0]?.categoryId;

    navigate('/user', {
      state: {
        openCategoryId: categoryId,
        openCategoryName: category
      }
    });
  };

  const handleCategoryCheckout = (category) => {
    navigate('/user/checkout', { state: { category: category } });
  };

  const handleCartClick = () => {
    // Already on cart page
  };

  // Calculate totals for all items
  const totalPrice = cartItems.reduce((sum, item) => sum + (item.price || 0), 0);
  const totalOriginalPrice = cartItems.reduce((sum, item) => {
    const unitOriginalPrice = item.originalPrice || (item.unitPrice || (item.price / (item.serviceCount || 1)));
    return sum + (unitOriginalPrice * (item.serviceCount || 1));
  }, 0);
  return (
    <div className="min-h-screen relative overflow-hidden" style={{ backgroundColor: 'var(--background)' }}>
      {/* Background Decorative Gradient Blobs */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-[#B33A35]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/3 right-0 w-80 h-80 bg-teal-500/5 rounded-full blur-3xl pointer-events-none" />
      
      {/* Background Grid Pattern */}
      <div className="absolute inset-0 opacity-[0.015] pointer-events-none select-none">
        <div className="w-full h-full"
          style={{
            backgroundImage: `radial-gradient(${themeColors?.brand?.teal || '#B33A35'} 0.8px, transparent 0.8px)`,
            backgroundSize: '32px 32px'
          }}
        />
      </div>

      <div className="relative z-10">
        {/* Header */}
        <header className="sticky top-0 z-40 backdrop-blur-xl border-b px-4 py-4 flex items-center justify-between" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleBack}
              className="w-10 h-10 rounded-xl flex items-center justify-center shadow-sm border cursor-pointer transition-colors"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
            >
              <FiArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <FiShoppingCart className="w-5 h-5" style={{ color: themeColors.button }} />
              <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>Your Cart</h1>
              {cartCount > 0 && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full border" style={{ backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)', borderColor: 'var(--border)' }}>
                  {cartCount}
                </span>
              )}
            </div>
          </div>
          <NotificationBell />
        </header>

        {/* Cart Items - Grouped by Category */}
        <main className="px-4 py-4 max-w-md md:max-w-2xl lg:max-w-4xl mx-auto" style={{ paddingBottom: cartItems.length > 0 ? '70px' : '100px' }}>
          {loading ? (
            <div className="space-y-6">
              {[1, 2].map(i => (
                <div key={i} className="rounded-2xl shadow-sm border p-4 animate-pulse" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                  {/* Category Header Skeleton */}
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-xl" style={{ backgroundColor: 'var(--border)' }}></div>
                    <div className="space-y-2">
                      <div className="h-4 w-32 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                      <div className="h-3 w-24 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                    </div>
                  </div>
                  {/* Items Skeleton */}
                  <div className="space-y-3">
                    <div className="h-10 w-full rounded" style={{ backgroundColor: 'var(--background)' }}></div>
                    <div className="h-10 w-full rounded" style={{ backgroundColor: 'var(--background)' }}></div>
                  </div>
                  {/* Buttons Skeleton */}
                  <div className="flex gap-2 mt-4">
                    <div className="flex-1 h-10 rounded-xl" style={{ backgroundColor: 'var(--border)' }}></div>
                    <div className="flex-1 h-10 rounded-xl" style={{ backgroundColor: 'var(--border)' }}></div>
                  </div>
                </div>
              ))}
            </div>
          ) : cartItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4">
              <div className="w-full max-w-md rounded-3xl p-8 border border-dashed text-center flex flex-col items-center shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                <div className="w-16 h-16 rounded-full flex items-center justify-center mb-5 border shadow-inner" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                  <FiShoppingCart className="w-8 h-8" style={{ color: 'var(--text-secondary)' }} />
                </div>
                <h3 className="text-base md:text-lg font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Your cart is empty</h3>
                <p className="text-xs md:text-sm font-medium mb-6 max-w-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>Add a service from home, category or brand page.</p>
                <button
                  type="button"
                  onClick={() => navigate('/user/home')}
                  className="px-6 py-2.5 rounded-xl text-xs md:text-sm font-bold text-white shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer"
                  style={{ backgroundColor: themeColors.button }}
                >
                  Browse services
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {Object.entries(groupedItems).map(([category, items]) => {
                const categoryTotal = items.reduce((sum, item) => sum + (item.price || 0), 0);
                const serviceCount = items.reduce((sum, item) => sum + (item.serviceCount || 1), 0);

                return (
                  <div
                    key={category}
                    className="rounded-md border overflow-hidden shadow-sm"
                    style={{
                      backgroundColor: 'var(--card-bg)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    {/* Category Header — matches Checkout style */}
                    <div
                      className="px-3 py-2 sm:px-4 sm:py-3 flex items-center gap-2 border-b"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <FiShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: 'var(--primary, #B33A35)' }} />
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
                        {serviceCount} {serviceCount === 1 ? 'item' : 'items'}
                      </span>
                    </div>

                    {/* Items List */}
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
                            className="px-2 py-3 sm:px-4 sm:py-4 flex items-center gap-2 sm:gap-3 bg-transparent border-b last:border-b-0"
                            style={{ borderColor: 'var(--border)' }}
                          >
                            {/* Thumbnail */}
                            <div
                              className="w-12 h-12 sm:w-16 sm:h-16 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center bg-gray-50 dark:bg-gray-800"
                              style={{ borderColor: 'var(--border)' }}
                            >
                              {itemImage ? (
                                <img
                                  src={itemImage.startsWith('http') ? itemImage : `${(import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '')}${itemImage.startsWith('/') ? '' : '/'}${itemImage}`}
                                  alt={parentTitle}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <FiShoppingCart className="w-5 h-5 text-gray-300" />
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
                                    onClick={() => handleQuantityChange(item._id || item.id, -1)}
                                    className="w-4 h-4 flex items-center justify-center text-[#B33A35] hover:bg-[#B33A35]/5 transition-colors font-bold cursor-pointer"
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
                                    onClick={() => handleQuantityChange(item._id || item.id, 1)}
                                    className="w-4 h-4 flex items-center justify-center text-[#B33A35] hover:bg-[#B33A35]/5 transition-colors font-bold cursor-pointer"
                                  >
                                    <FiPlus className="w-2 h-2" />
                                  </button>
                                </div>
                                {/* Price */}
                                <span
                                  className="text-xs sm:text-sm font-bold text-right"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {item.isPriceDisclosed === false ? (
                                    <span
                                      className="text-[9px] font-normal uppercase tracking-tighter px-1 py-0.5 rounded border"
                                      style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                                    >
                                      N/A
                                    </span>
                                  ) : (
                                    `₹${(item.price || 0).toLocaleString('en-IN')}`
                                  )}
                                </span>
                              </div>
                              {/* Delete */}
                              <button
                                type="button"
                                onClick={() => handleDelete(item._id || item.id)}
                                className="text-red-500 hover:text-red-600 transition-colors p-1 cursor-pointer mt-0.5"
                              >
                                <FiTrash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-2 px-3 py-3 sm:px-4 border-t" style={{ borderColor: 'var(--border)' }}>
                      <button
                        type="button"
                        onClick={() => handleAddServices(category)}
                        className="flex-1 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-all active:scale-95 cursor-pointer"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                      >
                        Add Services
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCategoryCheckout(category)}
                        className="flex-1 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white transition-all active:scale-95 shadow-md cursor-pointer"
                        style={{
                          backgroundColor: themeColors.button,
                          boxShadow: `0 2px 6px ${themeColors.button}4D`
                        }}
                      >
                        Book
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>

        <BottomNav />
      </div>
    </div>
  );
};

export default Cart;
