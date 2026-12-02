import api from '../../../services/api';

export const getAvailableConsultations = async () => {
  const response = await api.get('/vendors/painting-consultations/available');
  return response.data;
};

export const acceptConsultation = async (id) => {
  const response = await api.put(`/vendors/painting-consultations/${id}/accept`);
  return response.data;
};

export const generateQuote = async (id, data) => {
  const response = await api.post(`/vendors/painting-consultations/${id}/generate-quote`, data);
  return response.data;
};

export const declineConsultation = async (id) => {
  const response = await api.put(`/vendors/painting-consultations/${id}/decline`);
  return response.data;
};

export const getPaintingRates = async () => {
  const response = await api.get('/public/config');
  return response.data?.settings?.paintingRates || null;
};

// --- New Quotation Builder endpoints ---

export const getQuotationByConsultationId = async (consultationId) => {
  const response = await api.get(`/vendor/painting/quotations/${consultationId}`);
  return response.data;
};

export const saveQuotationDraft = async (data) => {
  const response = await api.post('/vendor/painting/quotations', data);
  return response.data;
};

export const updateQuotationDraft = async (id, data) => {
  const response = await api.put(`/vendor/painting/quotations/${id}`, data);
  return response.data;
};

export const submitQuotationToAdmin = async (id) => {
  const response = await api.post(`/vendor/painting/quotations/${id}/submit`);
  return response.data;
};

export const getPaintingProducts = async () => {
  const response = await api.get('/vendor/painting/products');
  return response.data;
};

// Active brands with their tiers (₹/sqft) — what a vendor picks from for each room.
export const getPaintingBrands = async () => {
  const response = await api.get('/vendor/painting/brands');
  return response.data;
};

export const getLabourRatesForVendor = async () => {
  const response = await api.get('/vendor/painting/labour-rates');
  return response.data;
};

export const getTemplatesForVendor = async () => {
  const response = await api.get('/vendor/painting/templates');
  return response.data;
};

// The admin template for this consultation's property type, already expanded into the areas to measure.
export const getTemplateForConsultation = async (consultationId) => {
  const response = await api.get(`/vendor/painting/template/${consultationId}`);
  return response.data;
};

// Seepage rate + the add-ons admin lets the vendor put on a quotation (Roller, Masking ...).
export const getPaintingExtras = async () => {
  const response = await api.get('/vendor/painting/extras');
  return response.data;
};

// Paints admin priced for doors / windows (Enamel, PU …) — picked per deducted door / window.
export const getOpeningPaints = async () => {
  const response = await api.get('/vendor/painting/opening-paints');
  return response.data;
};

export const getSettingsForVendor = async () => {
  const response = await api.get('/vendor/painting/settings');
  return response.data;
};

// ─── Tracking Flow ──────────────────────────────────────────────────────────

export const markEnRoute = async (id) => {
  const response = await api.put(`/vendors/painting-consultations/${id}/en-route`);
  return response.data;
};

export const sendArrivalOtp = async (id) => {
  const response = await api.post(`/vendors/painting-consultations/${id}/arrival-otp/send`);
  return response.data;
};

export const verifyArrivalOtp = async (id, { otp, geoLat, geoLng, photoFile }) => {
  const formData = new FormData();
  formData.append('otp', otp);
  if (geoLat) formData.append('geoLat', geoLat);
  if (geoLng) formData.append('geoLng', geoLng);
  if (photoFile) formData.append('arrivalPhoto', photoFile);
  const response = await api.post(`/vendors/painting-consultations/${id}/arrival-otp/verify`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return response.data;
};

export const sendCompletionOtp = async (id) => {
  const response = await api.post(`/vendors/painting-consultations/${id}/completion-otp/send`);
  return response.data;
};

export const verifyCompletionOtp = async (id, { otp, photoFiles }) => {
  const formData = new FormData();
  formData.append('otp', otp);
  if (photoFiles && photoFiles.length > 0) {
    photoFiles.forEach(file => formData.append('inspectionPhotos', file));
  }
  const response = await api.post(`/vendors/painting-consultations/${id}/completion-otp/verify`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return response.data;
};

// The site address, confirmed once from the spot (GPS check of painting work)
export const getSiteStatus = async (id) => (await api.get(`/vendors/painting-consultations/${id}/site`)).data;
export const confirmSite = async (id, point) => (await api.put(`/vendors/painting-consultations/${id}/site`, point)).data;

// One photo of a wall (step 1). Resolves with { success, url }.
export const uploadWallPhoto = async (file) => {
  const formData = new FormData();
  formData.append('photo', file);
  const response = await api.post('/vendor/painting/wall-photo', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  return response.data;
};

// Colours admin added for a brand (swatch / image, code, extra ₹/sq ft) + the putty rates, for step 2.
export const getPaintColors = async (brandId) => {
  const response = await api.get('/vendor/painting/colors', { params: brandId ? { brandId } : {} });
  return response.data;
};
