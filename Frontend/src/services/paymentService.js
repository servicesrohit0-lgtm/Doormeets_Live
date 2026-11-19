import api from './api';

/**
 * Payment Service
 * Handles all API calls for Payments
 */

export const paymentService = {
  // Create Razorpay order for booking payment.
  // `bookingGroupId` settles every booking of a multi-category checkout with a single order;
  // pass a plain bookingId for an ordinary single booking.
  createOrder: async (bookingId, paymentMethod = 'online', bookingGroupId = null) => {
    const response = await api.post('/payments/create-order', bookingGroupId
      ? { bookingGroupId, paymentMethod }
      : { bookingId, paymentMethod });
    return response.data;
  },

  // Verify payment (webhook handler)
  verifyPayment: async (paymentData) => {
    const response = await api.post('/payments/verify', paymentData);
    return response.data;
  },

  // Process wallet payment
  processWalletPayment: async (bookingId) => {
    const response = await api.post('/payments/wallet', { bookingId });
    return response.data;
  },

  // Process refund
  processRefund: async (bookingId, amount = null) => {
    const response = await api.post('/payments/refund', { bookingId, amount });
    return response.data;
  },

  // Get payment history
  getPaymentHistory: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.page) queryParams.append('page', params.page);
    if (params.limit) queryParams.append('limit', params.limit);

    const response = await api.get(`/payments/history${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    return response.data;
  },

  // Confirm Pay at Home option
  confirmPayAtHome: async (bookingId, bookingGroupId = null) => {
    const response = await api.post('/payments/pay-at-home', bookingGroupId
      ? { bookingGroupId }
      : { bookingId });
    return response.data;
  },

  // Create Razorpay order for plan subscription
  createPlanOrder: async (planId) => {
    const response = await api.post('/payments/plan/create-order', { planId });
    return response.data;
  },

  // Verify plan payment
  verifyPlanPayment: async (paymentData) => {
    const response = await api.post('/payments/plan/verify', paymentData);
    return response.data;
  },

  // A pending penalty must be paid before a new booking can be made
  createPenaltyOrder: async () => {
    const response = await api.post('/payments/penalty/create-order');
    return response.data;
  },
  verifyPenaltyPayment: async (paymentData) => {
    const response = await api.post('/payments/penalty/verify', paymentData);
    return response.data;
  },

  getUpgradeDetails: async (planId) => {
    const response = await api.get(`/payments/plan/upgrade-details?planId=${planId}`);
    return response.data;
  }
};

export default paymentService;

