import api from '../../../services/api';
import { configService } from '../../../services/configService';

export const requestConsultation = async (data) => {
  const response = await api.post('/users/painting-consultations/request', data);
  return response.data;
};

export const getMyConsultations = async () => {
  const response = await api.get('/users/painting-consultations/my-requests');
  return response.data;
};

export const quoteAction = async (id, action, extras = {}) => {
  const response = await api.put(`/users/painting-consultations/${id}/quote-action`, { action, ...extras });
  return response.data;
};

export const getPaintingPublicSettings = async () => {
  // Uses centralized cached configService (10-minute TTL)
  return configService.getSettings();
};

// The property packages admin has published (Admin → Painting → Property Templates), with the
// cheapest active brand rate per sq ft, for the painting landing page.
export const getPaintingTemplates = async (categoryId) => {
  const response = await api.get('/public/painting/templates', { params: { categoryId: categoryId || undefined } });
  return response.data;
};
