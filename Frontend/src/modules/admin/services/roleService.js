import api from '../../../services/api';

// Roles & Permissions (Super Admin only)
const roleService = {
  getCatalog: async () => (await api.get('/admin/roles/catalog')).data,
  getAll: async () => (await api.get('/admin/roles')).data,
  getById: async (id) => (await api.get(`/admin/roles/${id}`)).data,
  create: async (data) => (await api.post('/admin/roles', data)).data,
  update: async (id, data) => (await api.put(`/admin/roles/${id}`, data)).data,
  toggleStatus: async (id) => (await api.patch(`/admin/roles/${id}/status`)).data,
  duplicate: async (id) => (await api.post(`/admin/roles/${id}/duplicate`)).data,
  remove: async (id) => (await api.delete(`/admin/roles/${id}`)).data
};

export default roleService;
