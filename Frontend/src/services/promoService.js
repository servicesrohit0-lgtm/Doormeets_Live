import api from './api';

export const promoService = {
  // `coords` ({ lat, lng }) lets the server resolve the delivery zone exactly the way booking
  // creation does, so a zone-scoped promo previews the same result it will get at checkout.
  applyPromo: async (code, serviceId, basePrice, quantity, coords) => {
    try {
      const response = await api.post('/public/promos/apply', {
        code,
        serviceId,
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
