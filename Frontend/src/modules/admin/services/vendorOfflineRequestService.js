import api from '../../../services/api';

const vendorOfflineRequestService = {
  getAllRequests: async (params = {}) => {
    const res = await api.get('/admin/vendor-offline-requests', { params });
    return res.data;
  },

  getPendingCount: async () => {
    const res = await api.get('/admin/vendor-offline-requests/count');
    return res.data;
  },

  updateRequest: async (id, { action, adminNote }) => {
    const res = await api.patch(`/admin/vendor-offline-requests/${id}`, { action, adminNote });
    return res.data;
  }
};

export default vendorOfflineRequestService;
