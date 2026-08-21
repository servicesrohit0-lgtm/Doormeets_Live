import api from './api';

/**
 * Admin catalog lookups using the same public APIs as the user app,
 * but with explicit lat/lng/zoneId — never reads user localStorage.
 */
const toCoord = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

const appendLocation = (queryParams, { lat, lng, zoneId, cityId } = {}) => {
  if (zoneId) queryParams.append('zoneId', zoneId);
  if (cityId) queryParams.append('cityId', cityId);
  const latN = toCoord(lat);
  const lngN = toCoord(lng);
  if (latN != null && lngN != null) {
    queryParams.append('lat', latN);
    queryParams.append('lng', lngN);
  }
};

export const adminCatalogService = {
  resolveZone: async (lat, lng) => {
    const response = await api.get(`/public/zones/resolve?lat=${lat}&lng=${lng}`);
    return response.data;
  },

  getCategories: async ({ lat, lng, zoneId, cityId } = {}) => {
    const queryParams = new URLSearchParams();
    appendLocation(queryParams, { lat, lng, zoneId, cityId });
    const response = await api.get(`/public/categories?${queryParams.toString()}`);
    return response.data;
  },

  getSubCategories: async ({ categoryId }) => {
    const response = await api.get(`/public/subcategories?categoryId=${categoryId}`);
    return response.data;
  },

  getBrands: async ({ categoryId, subCategoryId, lat, lng, zoneId, cityId } = {}) => {
    const queryParams = new URLSearchParams();
    if (categoryId) queryParams.append('categoryId', categoryId);
    if (subCategoryId) queryParams.append('subCategoryId', subCategoryId);
    appendLocation(queryParams, { lat, lng, zoneId, cityId });
    const response = await api.get(`/public/brands?${queryParams.toString()}`);
    return response.data;
  },

  getServices: async ({ categoryId, subCategoryId, brandId, lat, lng, zoneId, cityId } = {}) => {
    const queryParams = new URLSearchParams();
    if (categoryId) queryParams.append('categoryId', categoryId);
    if (subCategoryId) queryParams.append('subCategoryId', subCategoryId);
    if (brandId) queryParams.append('brandId', brandId);
    appendLocation(queryParams, { lat, lng, zoneId, cityId });
    const response = await api.get(`/public/services?${queryParams.toString()}`);
    return response.data;
  },

  getServiceDynamicDetails: async (serviceId, { cityId, lat, lng, zoneId } = {}) => {
    const queryParams = new URLSearchParams();
    appendLocation(queryParams, { lat, lng, zoneId, cityId });
    const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';
    const response = await api.get(`/public/services/${serviceId}/dynamic-details${qs}`);
    return response.data;
  },

  getBookingHierarchy: async ({ zoneId } = {}) => {
    const qs = zoneId ? `?zoneId=${zoneId}` : '';
    const response = await api.get(`/public/booking-hierarchy${qs}`);
    return response.data;
  }
};

export default adminCatalogService;
