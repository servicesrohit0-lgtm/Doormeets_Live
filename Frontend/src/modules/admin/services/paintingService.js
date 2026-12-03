import api from '../../../services/api';

// ==========================================
// PAINT BRANDS
// ==========================================
export const getBrands = async (params = {}) => {
  const response = await api.get('/admin/painting/brands', { params });
  return response.data;
};

export const getBrandById = async (id) => {
  const response = await api.get(`/admin/painting/brands/${id}`);
  return response.data;
};

export const createBrand = async (data) => {
  const response = await api.post('/admin/painting/brands', data);
  return response.data;
};

export const updateBrand = async (id, data) => {
  const response = await api.put(`/admin/painting/brands/${id}`, data);
  return response.data;
};

// What one pack of a brand tier covers (material list). Saves only that, nothing else on the brand.
export const updateTierCoverage = async (brandId, tierId, packs) => {
  const response = await api.put(`/admin/painting/brands/${brandId}/tiers/${tierId}/coverage`, { packs });
  return response.data;
};

export const updateBrandStatus = async (id, status) => {
  const response = await api.patch(`/admin/painting/brands/${id}/status`, { status });
  return response.data;
};

export const reorderBrands = async (ids) => {
  const response = await api.put('/admin/painting/brands/reorder', { ids });
  return response.data;
};

export const deleteBrand = async (id) => {
  const response = await api.delete(`/admin/painting/brands/${id}`);
  return response.data;
};

// ==========================================
// PAINT PRODUCTS
// ==========================================
export const getRateCard = async () => {
  const response = await api.get('/admin/painting/rate-card');
  return response.data;
};

export const updateRateCard = async (data) => {
  const response = await api.put('/admin/painting/rate-card', data);
  return response.data;
};

// Admin > Settings > Painting Settings: advance % and the vendor's % of the labour
export const getPayoutRules = async () => {
  const response = await api.get('/admin/painting/payout-rules');
  return response.data;
};

export const savePayoutRules = async (data) => {
  const response = await api.put('/admin/painting/payout-rules', data);
  return response.data;
};

export const getProducts = async (params = {}) => {
  const response = await api.get('/admin/painting/products', { params });
  return response.data;
};

export const getProductById = async (id) => {
  const response = await api.get(`/admin/painting/products/${id}`);
  return response.data;
};

export const createProduct = async (data) => {
  const response = await api.post('/admin/painting/products', data);
  return response.data;
};

export const updateProduct = async (id, data) => {
  const response = await api.put(`/admin/painting/products/${id}`, data);
  return response.data;
};

export const updateProductStatus = async (id, status) => {
  const response = await api.patch(`/admin/painting/products/${id}/status`, { status });
  return response.data;
};

export const updateProductFeature = async (id, isFeatured) => {
  const response = await api.patch(`/admin/painting/products/${id}/feature`, { isFeatured });
  return response.data;
};

export const updateProductRecommend = async (id, isRecommended) => {
  const response = await api.patch(`/admin/painting/products/${id}/recommend`, { isRecommended });
  return response.data;
};

export const updateProductVendorVisibility = async (id, visibleToVendor) => {
  const response = await api.patch(`/admin/painting/products/${id}/vendor-visibility`, { visibleToVendor });
  return response.data;
};

export const reorderProducts = async (ids) => {
  const response = await api.put('/admin/painting/products/reorder', { ids });
  return response.data;
};

export const deleteProduct = async (id) => {
  const response = await api.delete(`/admin/painting/products/${id}`);
  return response.data;
};

// ==========================================
// LABOUR RATES
// ==========================================
export const getLabourRates = async () => {
  const response = await api.get('/admin/painting/labour-rates');
  return response.data;
};

export const createLabourRate = async (data) => {
  const response = await api.post('/admin/painting/labour-rates', data);
  return response.data;
};

export const updateLabourRate = async (id, data) => {
  const response = await api.put(`/admin/painting/labour-rates/${id}`, data);
  return response.data;
};

export const deleteLabourRate = async (id) => {
  const response = await api.delete(`/admin/painting/labour-rates/${id}`);
  return response.data;
};

// ==========================================
// PAINTING QUOTATIONS
// ==========================================
export const getQuotations = async (params = {}) => {
  const response = await api.get('/admin/painting/quotations', { params });
  return response.data;
};

export const getQuotationById = async (id) => {
  const response = await api.get(`/admin/painting/quotations/${id}`);
  return response.data;
};

export const createQuotation = async (data) => {
  const response = await api.post('/admin/painting/quotations', data);
  return response.data;
};

export const updateQuotation = async (id, data, dryRun = false) => {
  const response = await api.put(`/admin/painting/quotations/${id}`, data, {
    params: dryRun ? { dryRun: true } : {}
  });
  return response.data;
};

export const startReview = async (id) => {
  const response = await api.post(`/admin/painting/quotations/${id}/start-review`);
  return response.data;
};

export const approveQuotation = async (id, data = {}) => {
  const response = await api.post(`/admin/painting/quotations/${id}/approve`, data);
  return response.data;
};

export const rejectQuotation = async (id, rejectionReason, data = {}) => {
  const response = await api.post(`/admin/painting/quotations/${id}/reject`, { rejectionReason, ...data });
  return response.data;
};

export const requestRevision = async (id, revisionReason, data = {}) => {
  const response = await api.post(`/admin/painting/quotations/${id}/request-revision`, { revisionReason, ...data });
  return response.data;
};

export const getQuotationHistory = async (id) => {
  const response = await api.get(`/admin/painting/quotations/${id}/history`);
  return response.data;
};

export const deleteQuotation = async (id) => {
  const response = await api.delete(`/admin/painting/quotations/${id}`);
  return response.data;
};

// CONSULTATION OVERVIEW
export const getConsultationOverview = async () => {
  const response = await api.get('/admin/painting/consultation-overview');
  return response.data;
};

// ==========================================
// PAINTING JOBS (the work after the customer accepted a quotation)
// ==========================================
export const getPaintingJobs = async (params = {}) => (await api.get('/admin/painting/jobs', { params })).data;
export const getPaintingJob = async (id) => (await api.get(`/admin/painting/jobs/${id}`)).data;
export const getPaintingJobVendors = async (id) => (await api.get(`/admin/painting/jobs/${id}/vendors`)).data;
export const setPaintingJobAdvance = async (id, amount) => (await api.put(`/admin/painting/jobs/${id}/advance`, { amount })).data;
export const markPaintingJobPaid = async (id, kind, payload) => (await api.post(`/admin/painting/jobs/${id}/payments/${kind}/mark-paid`, payload)).data;
export const dispatchPaintingJob = async (id, payload) => (await api.post(`/admin/painting/jobs/${id}/dispatch`, payload)).data;
export const withdrawPaintingJob = async (id) => (await api.post(`/admin/painting/jobs/${id}/withdraw`)).data;
export const reschedulePaintingJob = async (id, payload) => (await api.put(`/admin/painting/jobs/${id}/schedule`, payload)).data;
// GPS check: the site location of a survey, and accepting work reports sent from elsewhere
export const getPaintingSite = async (consultationId) => (await api.get(`/admin/painting/site/${consultationId}`)).data;
export const savePaintingSite = async (consultationId, body) => (await api.put(`/admin/painting/site/${consultationId}`, body)).data;
export const acceptPaintingLocations = async (jobId) => (await api.post(`/admin/painting/jobs/${jobId}/location-ok`)).data;
export const getPaintingJobForBooking = async (bookingId) => (await api.get(`/admin/painting/jobs/for-booking/${bookingId}`)).data;

// ==========================================
// PAINT COLOURS (per brand: name, code, swatch / image, extra ₹/sq ft)
// ==========================================
export const getPaintColors = async (params = {}) => (await api.get('/admin/painting/colors', { params })).data;
export const createPaintColor = async (data) => (await api.post('/admin/painting/colors', data)).data;
export const updatePaintColor = async (id, data) => (await api.put(`/admin/painting/colors/${id}`, data)).data;
export const deletePaintColor = async (id) => (await api.delete(`/admin/painting/colors/${id}`)).data;

// Excel / CSV bulk upload — reads the sheet without saving anything (mode 'preview'), or saves it (mode 'commit').
export const importPaintColors = async (file, mode = 'preview') => {
  const form = new FormData();
  form.append('file', file);
  const res = await api.post('/admin/painting/colors/import', form, { params: { mode }, timeout: 120000 });
  return res.data;
};

export const downloadPaintColorTemplate = async () => {
  const res = await api.get('/admin/painting/colors/template', { responseType: 'blob' });
  const match = /filename="?([^"]+)"?/.exec(res.headers['content-disposition'] || '');
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = match?.[1] || 'doormeets-paint-colors-template.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// ==========================================
// APPLICATION METHODS (Roller / Spray ...) — the main category of a painting quotation
// ==========================================
export const getApplicationMethods = async () => (await api.get('/admin/painting/application-methods')).data;
export const createApplicationMethod = async (data) => (await api.post('/admin/painting/application-methods', data)).data;
export const updateApplicationMethod = async (id, data) => (await api.put(`/admin/painting/application-methods/${id}`, data)).data;
export const deleteApplicationMethod = async (id) => (await api.delete(`/admin/painting/application-methods/${id}`)).data;

// ==========================================
// EXTERIOR PAINTS (own paint ₹/sq ft and labour ₹/sq ft)
// ==========================================
export const getExteriorPaints = async () => (await api.get('/admin/painting/exterior-paints')).data;
export const createExteriorPaint = async (data) => (await api.post('/admin/painting/exterior-paints', data)).data;
export const updateExteriorPaint = async (id, data) => (await api.put(`/admin/painting/exterior-paints/${id}`, data)).data;
export const deleteExteriorPaint = async (id) => (await api.delete(`/admin/painting/exterior-paints/${id}`)).data;
