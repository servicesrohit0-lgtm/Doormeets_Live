import api from './api';

export const adminBookingService = {
  // Get all bookings with filters and search
  getAllBookings: async (params) => {
    try {
      const response = await api.get('/admin/bookings', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to fetch bookings' };
    }
  },

  // Booking Management overview: today/month counts, this-vs-last-month weekly chart, and the
  // "needs action" queue (no vendor yet, awaiting vendor accept, pending cancellation requests).
  getManagementOverview: async () => {
    try {
      const response = await api.get('/admin/bookings/management/overview');
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to load the booking management overview' };
    }
  },

  // Get booking details by ID
  getBookingById: async (id) => {
    try {
      const response = await api.get(`/admin/bookings/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to fetch booking details' };
    }
  },

  reviewVendorQrPayment: async (id, action, reason = '') => {
    const response = await api.post(`/admin/bookings/${id}/vendor-qr-payment/review`, { action, reason });
    return response.data;
  },

  // Get booking analytics
  getAnalytics: async (filters = {}) => {
    try {
      const response = await api.get('/admin/bookings/analytics', { params: filters });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to fetch analytics' };
    }
  },

  // Cancel booking
  cancelBooking: async (id, reason) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/cancel`, { cancellationReason: reason });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to cancel booking' };
    }
  },

  // Slot grid for the admin reschedule dialog (current slot flagged, vendor-busy slots flagged)
  getRescheduleSlots: async (id, date) => {
    try {
      const response = await api.get(`/admin/bookings/${id}/reschedule-slots`, { params: { date } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to load slots' };
    }
  },

  // Admin changes a booking's date/time directly (customer + vendor are notified)
  rescheduleBooking: async (id, payload) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/reschedule`, payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to reschedule booking' };
    }
  },

  // Broadcast a pending_admin booking to every eligible vendor in its zone
  broadcastToZone: async (id, extra = {}) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/broadcast`, extra);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to broadcast booking' };
    }
  },

  // Assign vendor to booking
  assignVendor: async (id, vendorId, extra = {}) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/assign`, { vendorId, ...extra });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to assign vendor' };
    }
  },

  updatePaintingWorkPlan: async (id, data) => {
    try {
      const response = await api.put(`/admin/bookings/${id}/painting-work-plan`, data);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to save painting work plan' };
    }
  },

  getRevisitEligibility: async (id, bookedItemId) => {
    try {
      const response = await api.get(`/admin/bookings/${id}/revisit-eligibility`, {
        params: bookedItemId ? { bookedItemId } : undefined
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to check revisit eligibility' };
    }
  },

  getRevisitSlots: async (id, { date, bookedItemId, vendorId }) => {
    try {
      const response = await api.get(`/admin/bookings/${id}/revisit-slots`, {
        params: { date, ...(bookedItemId ? { bookedItemId } : {}), ...(vendorId ? { vendorId } : {}) }
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to load revisit slots' };
    }
  },

  createRevisit: async (id, data) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/revisit`, data);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to create revisit' };
    }
  },

  assignRevisitVendor: async (id, data) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/revisit/assign`, data);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to assign revisit vendor' };
    }
  },

  // Approve cancellation request
  approveCancelBooking: async (id) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/approve-cancel`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to approve cancellation request' };
    }
  },

  // Reject cancellation request
  rejectCancelBooking: async (id) => {
    try {
      const response = await api.post(`/admin/bookings/${id}/reject-cancel`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { message: 'Failed to reject cancellation request' };
    }
  }
};
