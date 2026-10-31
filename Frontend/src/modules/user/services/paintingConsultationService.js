import api from '../../../services/api';

export const getMyConsultations = async () => {
  const response = await api.get('/users/painting-consultations/my-requests');
  return response.data;
};

export const quoteAction = async (id, action, extras = {}) => {
  const response = await api.put(`/users/painting-consultations/${id}/quote-action`, { action, ...extras });
  return response.data;
};

// The bill with the given add-ons ticked (nothing is saved) — used while the customer chooses.
export const previewQuote = async (id, addOnIds = []) => {
  const response = await api.post(`/users/painting-consultations/${id}/quote-preview`, { addOnIds });
  return response.data;
};
