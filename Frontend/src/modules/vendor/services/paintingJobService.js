import api from '../../../services/api';

// Painting work after the customer accepted a quotation: offers, painters, daily work, completion.
const base = '/vendor/painting-jobs';

export const listPaintingJobs = async () => (await api.get(base)).data;
export const getPaintingJob = async (id) => (await api.get(`${base}/${id}`)).data;
export const acceptPaintingJob = async (id) => (await api.post(`${base}/${id}/accept`)).data;
export const declinePaintingJob = async (id, reason = '') => (await api.post(`${base}/${id}/decline`, { reason })).data;

/** form: FormData with name, phone, aadhaarNumber, aadhaarPhoto */
export const addPainter = async (id, form) => (await api.post(`${base}/${id}/painters`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })).data;
export const removePainter = async (id, painterId) => (await api.delete(`${base}/${id}/painters/${painterId}`)).data;

/** form: FormData with tasks (JSON), areas (JSON), progressPercent, paintersPresent, note, photos[] */
export const reportWork = async (id, visitId, form) => (await api.post(`${base}/${id}/visits/${visitId}/report`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180000 })).data;

export const requestCompletion = async (id) => (await api.post(`${base}/${id}/complete/request`)).data;
export const verifyCompletion = async (id, otp) => (await api.post(`${base}/${id}/complete/verify`, { otp })).data;
export const collectBalanceCash = async (id) => (await api.post(`${base}/${id}/balance/cash`)).data;
