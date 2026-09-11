import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { cartService } from '../services/cartService';

/**
 * Cart Context
 * Provides global cart state management with event-driven updates
 * No polling - cart count updates instantly on add/remove actions
 */

const CartContext = createContext(null);

export const CartProvider = ({ children }) => {
  const navigate = useNavigate();
  const [cartItems, setCartItems] = useState([]);
  const [cartCount, setCartCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);

  // Fetch cart from server (only on initial load)
  const fetchCart = useCallback(async () => {
    try {
      // Prevention: Do not fetch user cart if we are in vendor/admin/worker apps
      const path = window.location.pathname;
      if (path.startsWith('/vendor') || path.startsWith('/admin') || path.startsWith('/worker')) {
        return;
      }

      const token = localStorage.getItem('accessToken');
      if (!token) {
        setCartItems([]);
        setCartCount(0);
        setIsInitialized(true);
        return;
      }

      setIsLoading(true);
      const response = await cartService.getCart();
      if (response.success) {
        const items = response.data || [];
        setCartItems(items);
        setCartCount(items.length);
      }
    } catch (error) {
      // Silently handle auth errors
      if (error.response?.status === 401 || error.response?.status === 403) {
        setCartItems([]);
        setCartCount(0);
      }
    } finally {
      setIsLoading(false);
      setIsInitialized(true);
    }
  }, []);

  // Initialize cart on mount
  useEffect(() => {
    fetchCart();
  }, [fetchCart]);

  // Add item to cart - instant update + server sync
  const addToCart = useCallback(async (itemData) => {
    const token = localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken');
    if (!token) {
      toast.error('Please login to book services');
      navigate('/user/login', { state: { from: window.location.pathname + window.location.search } });
      return { success: false, notAuthenticated: true };
    }

    // Optimistic Update
    const tempId = `temp-${Date.now()}`;
    const tempItem = { ...itemData, _id: tempId, id: tempId };

    setCartItems(prev => [...prev, tempItem]);
    setCartCount(prev => prev + 1);

    try {
      const response = await cartService.addToCart(itemData);

      if (response.success && Array.isArray(response.data)) {
        setCartItems(response.data);
        setCartCount(response.data.length);
      } else {
        // Revert on failure (if success false but no throw)
        setCartItems(prev => prev.filter(item => item._id !== tempId));
        setCartCount(prev => Math.max(0, prev - 1));
      }
      return response;
    } catch (error) {
      // Revert on error
      setCartItems(prev => prev.filter(item => item._id !== tempId));
      setCartCount(prev => Math.max(0, prev - 1));
      throw error;
    }
  }, [navigate]);

  // Update item quantity
  const updateItem = useCallback(async (itemId, serviceCount) => {
    const token = localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken');
    if (!token) {
      toast.error('Please login to continue');
      navigate('/user/login', { state: { from: window.location.pathname + window.location.search } });
      return { success: false, notAuthenticated: true };
    }

    // Optimistic update
    setCartItems(prev =>
      prev.map(item => {
        if (item._id === itemId || item.id === itemId) {
          const unitPrice = item.unitPrice || (item.serviceCount ? item.price / item.serviceCount : item.price);
          return {
            ...item,
            serviceCount,
            price: unitPrice * serviceCount
          };
        }
        return item;
      })
    );

    try {
      const response = await cartService.updateItem(itemId, serviceCount);
      if (response.success && Array.isArray(response.data)) {
        setCartItems(response.data);
        setCartCount(response.data.length);
      } else {
        fetchCart();
      }
      return response;
    } catch (error) {
      fetchCart();
      throw error;
    }
  }, [fetchCart]);

  // Remove item from cart - instant update
  const removeItem = useCallback(async (itemId) => {
    // Optimistic update
    setCartItems(prev => prev.filter(item => item._id !== itemId && item.id !== itemId));
    setCartCount(prev => Math.max(0, prev - 1));

    try {
      const response = await cartService.removeItem(itemId);
      if (response.success && Array.isArray(response.data)) {
        setCartItems(response.data);
        setCartCount(response.data.length);
      } else {
        // Re-fetch on failure to ensure correct state
        fetchCart();
      }
      return response;
    } catch (error) {
      fetchCart();
      throw error;
    }
  }, [fetchCart]);

  // Remove all items from a category. Resolves each item's category the same way the cart page
  // groups them (categoryTitle first) — matching on `category` alone left the just-booked lines
  // sitting in the cart whenever an item's two labels differed.
  const removeCategoryItems = useCallback(async (category) => {
    const target = String(category || '').toLowerCase().trim();

    // Optimistic update
    setCartItems(prev => {
      const filtered = prev.filter(item => {
        const label = (item.categoryTitle || item.category || 'Other').toLowerCase().trim();
        return label !== target;
      });
      setCartCount(filtered.length);
      return filtered;
    });

    try {
      const response = await cartService.removeCategoryItems(category);
      if (!response.success) {
        fetchCart();
      }
      return response;
    } catch (error) {
      fetchCart();
      throw error;
    }
  }, [fetchCart]);

  // Remove every cart line belonging to one service (e.g. swapping a package selection for
  // individual items) — a single atomic backend call, so lines for the same service can't race
  // against each other the way a client-side loop of individual removeItem calls would.
  const removeServiceItems = useCallback(async (serviceId) => {
    setCartItems(prev => {
      const filtered = prev.filter(item => {
        const itemServiceId = (item.serviceId && typeof item.serviceId === 'object')
          ? (item.serviceId._id || item.serviceId.id)
          : item.serviceId;
        return String(itemServiceId) !== String(serviceId);
      });
      setCartCount(filtered.length);
      return filtered;
    });

    try {
      const response = await cartService.removeServiceItems(serviceId);
      if (response.success && Array.isArray(response.data)) {
        setCartItems(response.data);
        setCartCount(response.data.length);
      } else {
        fetchCart();
      }
      return response;
    } catch (error) {
      fetchCart();
      throw error;
    }
  }, [fetchCart]);

  // Clear entire cart
  const clearCart = useCallback(async () => {
    try {
      const response = await cartService.clearCart();
      if (response.success) {
        setCartItems([]);
        setCartCount(0);
      }
      return response;
    } catch (error) {
      throw error;
    }
  }, []);

  // Reset cart (for logout)
  const resetCart = useCallback(() => {
    setCartItems([]);
    setCartCount(0);
    setIsInitialized(false);
  }, []);

  const value = {
    cartItems,
    cartCount,
    isLoading,
    isInitialized,
    fetchCart,
    addToCart,
    updateItem,
    removeItem,
    removeCategoryItems,
    removeServiceItems,
    clearCart,
    resetCart,
  };

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
};

// Custom hook to use cart context
export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};

export default CartContext;
