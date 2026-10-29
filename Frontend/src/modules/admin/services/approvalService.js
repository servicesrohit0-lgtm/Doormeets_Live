import api from '../../../services/api';

// Maker-checker approvals (Roles & Permissions, Phase 2) — every admin
const approvalService = {
  list: async (params) => (await api.get('/admin/approvals', { params })).data,
  count: async () => (await api.get('/admin/approvals/count')).data,
  getById: async (id) => (await api.get(`/admin/approvals/${id}`)).data,
  approve: async (id, note) => (await api.post(`/admin/approvals/${id}/approve`, { note })).data,
  reject: async (id, note) => (await api.post(`/admin/approvals/${id}/reject`, { note })).data,
  cancel: async (id) => (await api.post(`/admin/approvals/${id}/cancel`)).data
};

export const activityLogService = {
  list: async (params) => (await api.get('/admin/activity-logs', { params })).data,
  exportAll: async (params) => (await api.get('/admin/activity-logs/export', { params })).data,
  admins: async () => (await api.get('/admin/activity-logs/admins')).data,
  people: async () => (await api.get('/admin/activity-logs/people')).data,
  logins: async (params) => (await api.get('/admin/activity-logs/logins', { params })).data,
  exportLogins: async (params) => (await api.get('/admin/activity-logs/logins/export', { params })).data
};

export default approvalService;
