import api from './api';

export const promoService = {
  // `coords` ({ lat, lng }) lets the server resolve the delivery zone exactly the way booking
  // creation does, so a zone-scoped promo previews the same result it will get at checkout.
  //
  // `serviceIds` (every service actually in the cart) is what a `service`-scoped promo is
  // matched against server-side — passing only the first item's id let a promo targeting the
  // 2nd+ different service in the cart be wrongly rejected. `serviceId` (singular) is kept for
  // any other caller and as the server's legacy fallback.
  applyPromo: async (code, serviceId, basePrice, quantity, coords, serviceIds) => {
    try {
      const response = await api.post('/public/promos/apply', {
        code,
        serviceId,
        serviceIds,
        basePrice,
        quantity,
        lat: typeof coords?.lat === 'number' ? coords.lat : undefined,
        lng: typeof coords?.lng === 'number' ? coords.lng : undefined
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to apply promo code' };
    }
  },
  getActivePromos: async () => {
    try {
      const response = await api.get('/public/promos');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch active promo codes' };
    }
  }
};

export default promoService;
