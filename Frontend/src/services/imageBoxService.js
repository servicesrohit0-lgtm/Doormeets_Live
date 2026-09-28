import API from './api';

// Admin CRUD for home-screen image boxes (image + assigned category + zones).
export const adminImageBoxService = {
  getAll: async (params = {}) => {
    const qs = params.zoneId ? `?zoneId=${encodeURIComponent(params.zoneId)}` : '';
    const response = await API.get(`/admin/image-boxes${qs}`);
    return response.data;
  },
  // Only image-based categories can be assigned to an image box.
  getCategories: async () => {
    const response = await API.get('/admin/image-boxes/categories');
    return response.data;
  },
  create: async (data) => {
    const response = await API.post('/admin/image-boxes', data);
    return response.data;
  },
  update: async (id, data) => {
    const response = await API.put(`/admin/image-boxes/${id}`, data);
    return response.data;
  },
  remove: async (id) => {
    const response = await API.delete(`/admin/image-boxes/${id}`);
    return response.data;
  }
};

// User home: active image boxes for the resolved zone (same inputs the banners use).
export const userImageBoxService = {
  getActive: async () => {
    const zoneId = localStorage.getItem('user_zone_id');
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');
    const qp = new URLSearchParams();
    if (zoneId) qp.append('zoneId', zoneId);
    if (lat && lng) {
      qp.append('lat', lat);
      qp.append('lng', lng);
    }
    const qs = qp.toString() ? `?${qp.toString()}` : '';
    const response = await API.get(`/public/image-boxes/active${qs}`);
    return response.data;
  }
};// Admin CRUD for Interior Storefront Hero Banners
export const adminInteriorBannerService = {
  getAll: async (params = {}) => {
    const qs = params.zoneId ? `?zoneId=${encodeURIComponent(params.zoneId)}` : '';
    const response = await API.get(`/admin/interior-banners${qs}`);
    return response.data;
  },
  create: async (data) => {
    const response = await API.post('/admin/interior-banners', data);
    return response.data;
  },
  update: async (id, data) => {
    const response = await API.put(`/admin/interior-banners/${id}`, data);
    return response.data;
  },
  remove: async (id) => {
    const response = await API.delete(`/admin/interior-banners/${id}`);
    return response.data;
  }
};
