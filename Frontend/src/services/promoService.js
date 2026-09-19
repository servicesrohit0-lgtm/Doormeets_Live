import api from './api';

export const promoService = {
  // `coords` ({ lat, lng }) lets the server resolve the delivery zone exactly the way booking
  // creation does, so a zone-scoped promo previews the same result it will get at checkout.
  //
  // `serviceIds` (every service actually in the cart) is what a `service`-scoped promo is
  // matched against server-side — passing only the first item's id let a promo targeting the
  // 2nd+ different service in the cart be wrongly rejected. `serviceId` (singular) is kept for
  // any other caller and as the server's legacy fallback.
  //
  // `categoryGroups` (only sent by a multi-category checkout — one booking per category) is an
  // array of `{ categoryTitle, basePrice, serviceIds, quantity }`, one entry per category. When
  // present, the server tries the promo against each category's OWN amount (never the combined
  // cart total) and returns which one it matched — this is what makes the discount preview equal
  // exactly what the real per-category booking will charge.
  //
  // `lineVariants` ([{ serviceId, variantId }] — every variant in the cart) lets the server check
  // a promo that's limited to specific variants of a service.
  applyPromo: async (code, serviceId, basePrice, quantity, coords, serviceIds, categoryGroups, lineVariants) => {
    try {
      const response = await api.post('/public/promos/apply', {
        code,
        serviceId,
        serviceIds,
        lineVariants,
        basePrice,
        quantity,
        lat: typeof coords?.lat === 'number' ? coords.lat : undefined,
        lng: typeof coords?.lng === 'number' ? coords.lng : undefined,
        categoryGroups
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to apply promo code' };
    }
  },
  // coords ({lat, lng}) lets the server list only the promos valid in the customer's zone.
  getActivePromos: async (coords) => {
    try {
      const params = {};
      if (coords && Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng))) {
        params.lat = coords.lat;
        params.lng = coords.lng;
      }
      const response = await api.get('/public/promos', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch active promo codes' };
    }
  }
};

export default promoService;
