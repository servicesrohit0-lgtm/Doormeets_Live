import api from './api';

const adminVendorService = {
  /**
   * Get all vendors with optional filters
   */
  getAllVendors: async (params = {}) => {
    const defaultParams = { limit: 1000, ...params };
    const response = await api.get('/admin/vendors', { params: defaultParams });
    return response.data;
  },

  /**
   * Create a new vendor directly by Admin
   */
  createVendor: async (data) => {
    const response = await api.post('/admin/vendors', data);
    return response.data;
  },

  /**
   * Get specific vendor details
   */
  getVendorDetails: async (id) => {
    const response = await api.get(`/admin/vendors/${id}`);
    return response.data;
  },

  /**
   * Approve vendor registration
   */
  approveVendor: async (id) => {
    const response = await api.post(`/admin/vendors/${id}/approve`);
    return response.data;
  },

  /**
   * Reject vendor registration
   */
  rejectVendor: async (id, reason) => {
    const response = await api.post(`/admin/vendors/${id}/reject`, { reason });
    return response.data;
  },

  /**
   * Suspend vendor
   */
  suspendVendor: async (id) => {
    const response = await api.post(`/admin/vendors/${id}/suspend`);
    return response.data;
  },

  /**
   * Add a disciplinary strike. This endpoint is admin-only on the server.
   */
  addStrike: async (id, reason) => {
    const response = await api.post(`/admin/vendors/${id}/strikes`, { reason });
    return response.data;
  },

  /**
   * Toggle vendor active status
   */
  toggleStatus: async (id, isActive) => {
    const response = await api.patch(`/admin/vendors/${id}/status`, { isActive });
    return response.data;
  },

  /**
   * Delete vendor
   */
  deleteVendor: async (id) => {
    const response = await api.delete(`/admin/vendors/${id}`);
    return response.data;
  },

  /**
   * Update vendor details (like categories, status)
   */
  updateVendor: async (id, data) => {
    const response = await api.put(`/admin/vendors/${id}`, data);
    return response.data;
  },

  /**
   * Get bookings for a specific vendor
   */
  getVendorBookings: async (id, params = {}) => {
    const response = await api.get(`/admin/vendors/${id}/bookings`, { params });
    return response.data;
  },

  /**
   * Get all vendor bookings (across all vendors)
   */
  getAllBookings: async (params = {}) => {
    const response = await api.get('/admin/vendors/bookings', { params });
    return response.data;
  },

  /**
   * Get vendor earnings and analytics
   */
  getVendorEarnings: async (id, params = {}) => {
    const response = await api.get(`/admin/vendors/${id}/earnings`, { params });
    return response.data;
  },

  /**
   * Get vendor payments summary
   */
  getVendorPayments: async (params = {}) => {
    const response = await api.get('/admin/vendors/payments', { params });
    return response.data;
  },

  /**
   * Get vendor report/analytics (reusing report endpoint if needed, or separate)
   */
  getVendorAnalytics: async (params = {}) => {
    const response = await api.get('/admin/reports/vendors', { params });
    return response.data;
  },

  /**
   * Get vendor incentive statistics dynamically calculated over date filters
   */
  getVendorIncentiveStats: async (params = {}) => {
    const response = await api.get('/admin/vendors/incentives/stats', { params });
    return response.data;
  },

  /**
   * Credit an incentive amount to a vendor
   */
  giveVendorIncentive: async (id, data) => {
    const response = await api.post(`/admin/vendors/${id}/incentive`, data);
    return response.data;
  },

  /**
   * Get incentive award history
   */
  getIncentiveHistory: async () => {
    const response = await api.get('/admin/vendors/incentives/history');
    return response.data;
  },

  /**
   * Adjust vendor wallet (credit / debit balance or dues)
   */
  adjustVendorWallet: async (id, data) => {
    const response = await api.post(`/admin/vendors/${id}/wallet/adjust`, data);
    return response.data;
  },

  /**
   * Freeze / unfreeze vendor wallet
   */
  toggleVendorWalletFreeze: async (id, data) => {
    const response = await api.patch(`/admin/vendors/${id}/wallet/freeze`, data);
    return response.data;
  }
};

export default adminVendorService;
