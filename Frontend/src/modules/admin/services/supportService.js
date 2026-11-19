import api from '../../../services/api';

export const supportService = {
  getDashboardStats: async (params = {}) => {
    try {
      const response = await api.get('/admin/support/dashboard-stats', { params });
      return response.data;
    } catch (error) {
      console.error('Error fetching support dashboard stats:', error);
      throw error;
    }
  },

  getAllTickets: async (params = {}) => {
    try {
      const response = await api.get('/admin/support/tickets', { params });
      return response.data;
    } catch (error) {
      console.error('Error fetching admin tickets:', error);
      throw error;
    }
  },

  getTicketDetails: async (id) => {
    try {
      const response = await api.get(`/admin/support/tickets/${id}`);
      return response.data;
    } catch (error) {
      console.error('Error fetching ticket details:', error);
      throw error;
    }
  },

  replyToTicket: async (id, data) => {
    try {
      const response = await api.post(`/admin/support/tickets/${id}/reply`, data);
      return response.data;
    } catch (error) {
      console.error('Error replying to ticket:', error);
      throw error;
    }
  },

  updateTicketStatus: async (id, status) => {
    try {
      const response = await api.put(`/admin/support/tickets/${id}/status`, { status });
      return response.data;
    } catch (error) {
      console.error('Error updating ticket status:', error);
      throw error;
    }
  },

  updateTicketPriority: async (id, priority) => {
    try {
      const response = await api.put(`/admin/support/tickets/${id}/priority`, { priority });
      return response.data;
    } catch (error) {
      console.error('Error updating ticket priority:', error);
      throw error;
    }
  },

  assignTicket: async (id, adminId) => {
    try {
      const response = await api.put(`/admin/support/tickets/${id}/assign`, { adminId });
      return response.data;
    } catch (error) {
      console.error('Error assigning ticket:', error);
      throw error;
    }
  },

  addInternalNote: async (id, note) => {
    try {
      const response = await api.post(`/admin/support/tickets/${id}/internal-notes`, { note });
      return response.data;
    } catch (error) {
      console.error('Error adding internal note:', error);
      throw error;
    }
  },

  linkBooking: async (id, { bookingId, bookingNumber }) => {
    try {
      const response = await api.put(`/admin/support/tickets/${id}/link-booking`, { bookingId, bookingNumber });
      return response.data;
    } catch (error) {
      console.error('Error linking booking:', error);
      throw error;
    }
  },

  rateTicket: async (id, { score, feedback }) => {
    try {
      const response = await api.post(`/admin/support/tickets/${id}/rate`, { score, feedback });
      return response.data;
    } catch (error) {
      console.error('Error rating ticket:', error);
      throw error;
    }
  },

  getAgents: async (params = {}) => {
    try {
      const response = await api.get('/admin/support/agents', { params });
      return response.data;
    } catch (error) {
      console.error('Error fetching support agents:', error);
      throw error;
    }
  },

  searchBookings: async (q) => {
    try {
      const response = await api.get('/admin/support/bookings/search', { params: { q } });
      return response.data;
    } catch (error) {
      console.error('Error searching bookings for ticket:', error);
      throw error;
    }
  },

  uploadAttachment: async (file, folder = 'support/tickets') => {
    try {
      const response = await api.post('/admin/support/upload', { file, folder });
      return response.data;
    } catch (error) {
      console.error('Error uploading support attachment:', error);
      throw error;
    }
  },

  /**
   * Users the admin may open a ticket for. `totalReachable` is how many the "all users" option
   * would actually reach under this admin's scope.
   */
  searchTicketRecipients: async (q = '', type = 'user') => {
    try {
      const response = await api.get('/admin/support/users/search', { params: { q, type } });
      return response.data;
    } catch (error) {
      console.error('Error searching ticket recipients:', error);
      throw error;
    }
  },

  /**
   * Open a ticket on a user's behalf.
   * @param {Object} payload - { target: 'user'|'all', userIds, subject, message, category, priority, status, attachment, relatedBookingId }
   */
  createTicket: async (payload) => {
    try {
      const response = await api.post('/admin/support/tickets', payload);
      return response.data;
    } catch (error) {
      console.error('Error creating ticket:', error);
      throw error;
    }
  }
};
