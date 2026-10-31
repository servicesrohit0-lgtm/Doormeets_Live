import api from './api';
import { apiCache } from '../utils/apiCache';

/**
 * Booking Service
 * Handles all API calls for Bookings
 */

export const bookingService = {
  /**
   * Which slots on `date` still have a free professional for this service at this address.
   * Returns { zoneResolved, hasEligibleVendors, totalVendors, slots: [{ start, end, available, freeVendorCount }] }.
   * Used to grey out full slots before the customer commits, rather than failing at payment.
   */
  getSlotAvailability: async ({ serviceId, date, lat, lng, brandName, isConsultation }) => {
    const response = await api.post('/users/bookings/slot-availability', {
      serviceId,
      date,
      lat: typeof lat === 'number' ? lat : undefined,
      lng: typeof lng === 'number' ? lng : undefined,
      brandName: brandName || undefined,
      isConsultation: Boolean(isConsultation)
    });
    return response.data;
  },

  // Create a new booking
  create: async (bookingData) => {
    console.log('[BookingService] Creating booking with payload:', JSON.stringify(bookingData, null, 2));
    const response = await api.post('/users/bookings', bookingData);
    // Invalidate bookings cache on creation
    apiCache.clear();
    return response.data;
  },

  // Multi-category checkout: one request -> one booking per category, sharing a bookingGroupId so
  // a single payment settles all of them. The server falls back to the plain single-booking
  // response shape when the cart turns out to hold only one category.
  createGroup: async (bookingData) => {
    const response = await api.post('/users/bookings/group', bookingData);
    apiCache.clear();
    return response.data;
  },

  // Get user bookings with filters (SWR: stale data shown instantly, background refresh if expired)
  getUserBookings: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.startDate) queryParams.append('startDate', params.startDate);
    if (params.endDate) queryParams.append('endDate', params.endDate);
    if (params.page) queryParams.append('page', params.page);
    if (params.limit) queryParams.append('limit', params.limit);

    const cacheKey = `user:bookings:${queryParams.toString()}`;
    const url = `/users/bookings${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;

    // SWR: return stale data immediately if available
    const stale = apiCache.getStale(cacheKey);
    if (stale) {
      // If TTL expired, silently refresh in background and notify UI
      if (apiCache.isExpired(cacheKey)) {
        api.get(url).then(res => {
          if (res.data?.success) {
            apiCache.set(cacheKey, res.data, 15);
            window.dispatchEvent(new CustomEvent('userBookingsUpdated'));
          }
        }).catch(() => {});
      }
      return stale;
    }

    // First load — no cache at all, fetch normally
    const response = await api.get(url);
    if (response.data?.success) {
      apiCache.set(cacheKey, response.data, 15);
    }
    return response.data;
  },

  // Get unique past services (SWR)
  getPastServices: async () => {
    const cacheKey = 'user:bookings:past-services';
    const stale = apiCache.getStale(cacheKey);
    if (stale) {
      if (apiCache.isExpired(cacheKey)) {
        api.get('/users/bookings/past-services').then(res => {
          if (res.data?.success) apiCache.set(cacheKey, res.data, 30);
        }).catch(() => {});
      }
      return stale;
    }
    const response = await api.get('/users/bookings/past-services');
    if (response.data?.success) apiCache.set(cacheKey, response.data, 30);
    return response.data;
  },


  // Get booking details by ID (SWR)
  getById: async (id) => {
    const cacheKey = `user:booking:${id}`;
    const stale = apiCache.getStale(cacheKey);
    if (stale) {
      if (apiCache.isExpired(cacheKey)) {
        api.get(`/users/bookings/${id}`).then(res => {
          if (res.data?.success) apiCache.set(cacheKey, res.data, 15);
        }).catch(() => {});
      }
      return stale;
    }
    const response = await api.get(`/users/bookings/${id}`);
    if (response.data?.success) apiCache.set(cacheKey, response.data, 15);
    return response.data;
  },

  getRevisitEligibility: async (id, bookedItemId) => {
    const response = await api.get(`/users/bookings/${id}/revisit-eligibility`, {
      params: bookedItemId ? { bookedItemId } : undefined
    });
    return response.data;
  },

  getRevisitSlots: async (id, { date, bookedItemId }) => {
    try {
      const response = await api.get(`/users/bookings/${id}/revisit-slots`, {
        params: { date, ...(bookedItemId ? { bookedItemId } : {}) }
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to load revisit slots' };
    }
  },

  createRevisit: async (id, revisitData) => {
    const response = await api.post(`/users/bookings/${id}/revisit`, revisitData);
    apiCache.clear();
    return response.data;
  },

  // Cancel booking. cancelGroup: true also cancels every other still-active booking from the
  // same multi-category checkout (bookingGroupId) — see the booking-details cancel dialog.
  cancel: async (id, cancellationReason, { cancelGroup = false } = {}) => {
    const response = await api.post(`/users/bookings/${id}/cancel`, { cancellationReason, cancelGroup });
    return response.data;
  },

  // Reschedule booking
  reschedule: async (id, rescheduleData) => {
    const response = await api.put(`/users/bookings/${id}/reschedule`, rescheduleData);
    return response.data;
  },

  // IMAGE_CONSULTANT: order exactly the products the consultant confirmed after the visit
  orderRecommendedProducts: async (id, decision = {}) => {
    const response = await api.post(`/users/bookings/${id}/order-recommended-products`, decision);
    return response.data;
  },

  verifyRecommendedProductsPayment: async (id, paymentData) => {
    const response = await api.post(`/users/bookings/${id}/order-recommended-products/verify`, paymentData);
    return response.data;
  },

  // Add review and rating
  addReview: async (id, reviewData) => {
    const response = await api.post(`/users/bookings/${id}/review`, reviewData);
    return response.data;
  },

  // Get user ratings and reviews
  getRatings: async (params = {}) => {
    const response = await api.get('/users/bookings/ratings', { params });
    return response.data;
  },

  // Get bids for a booking
  getBids: async (bookingId) => {
    const response = await api.get(`/bids/${bookingId}`);
    return response.data;
  },

  // Accept a bid
  acceptBid: async (bidId) => {
    const response = await api.post(`/bids/accept/${bidId}`);
    return response.data;
  },

  // Reject a bid
  rejectBid: async (bidId) => {
    const response = await api.post(`/bids/reject/${bidId}`);
    return response.data;
  }
};

export default bookingService;

