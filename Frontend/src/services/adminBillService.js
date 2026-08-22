import api from './api';

const adminBillService = {
  createOrUpdateBill: async (bookingId, billData) => {
    const response = await api.post(`/admin/bookings/${bookingId}/bill`, billData);
    return response.data;
  },

  getBill: async (bookingId) => {
    const response = await api.get(`/admin/bookings/${bookingId}/bill`);
    return response.data;
  },

  getServiceCatalog: async () => {
    const response = await api.get('/admin/bookings/catalog/services');
    return response.data;
  },

  getPartsCatalog: async () => {
    const response = await api.get('/admin/bookings/catalog/parts');
    return response.data;
  }
};

export default adminBillService;
