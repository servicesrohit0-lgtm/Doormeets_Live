import api from '../../../services/api';

const offlineRequestService = {
  /** Single call: list + summary + today */
  getAll: async () => {
    const response = await api.get('/vendors/offline-requests');
    return response.data;
  },

  submit: async (payload) => {
    const response = await api.post('/vendors/offline-requests', payload);
    return response.data;
  },

  /** Multi-select "Specific hours" submission — one or more individually-picked slots for one date */
  submitBatch: async (payload) => {
    const response = await api.post('/vendors/offline-requests/batch', payload);
    return response.data;
  },

  cancelPending: async (id) => {
    const response = await api.delete(`/vendors/offline-requests/${id}`);
    return response.data;
  },

  goOnline: async () => {
    const response = await api.put('/vendors/status', { isOnline: true });
    return response.data;
  }
};

export default offlineRequestService;
