import api from "../../../../../../services/api";

// Admin API of the interior catalog (Backend: routes/admin-routes/interiorCatalog.routes.js).
const BASE = "/admin/interior-catalog";
const data = (p) => p.then((r) => r.data);

export const catalogApi = {
  getPageDesign: () => data(api.get(`${BASE}/page-design`)),
  savePageDesign: (body) => data(api.put(`${BASE}/page-design`, body)),
  getSettings: () => data(api.get(`${BASE}/settings`)),
  saveSettings: (body) => data(api.put(`${BASE}/settings`, body)),

  getMasters: () => data(api.get(`${BASE}/master-products`)),
  createMaster: (body) => data(api.post(`${BASE}/master-products`, body)),
  updateMaster: (id, body) => data(api.put(`${BASE}/master-products/${id}`, body)),
  deleteMaster: (id) => data(api.delete(`${BASE}/master-products/${id}`)),
  setMasterProducts: (id, productIds) => data(api.put(`${BASE}/master-products/${id}/products`, { productIds })),

  getProducts: (params = {}) => data(api.get(`${BASE}/products`, { params })),
  getProduct: (id) => data(api.get(`${BASE}/products/${id}`)),
  createProduct: (body) => data(api.post(`${BASE}/products`, body)),
  updateProduct: (id, body) => data(api.put(`${BASE}/products/${id}`, body)),
  deleteProduct: (id) => data(api.delete(`${BASE}/products/${id}`)),
  setProductElements: (id, lines) => data(api.put(`${BASE}/products/${id}/elements`, { lines })),
  getProductFilters: () => data(api.get(`${BASE}/product-filters`)),
  createProductFilter: (name) => data(api.post(`${BASE}/product-filters`, { name })),
  deleteProductFilter: (id) => data(api.delete(`${BASE}/product-filters/${id}`)),
  setProductFilterProducts: (id, productIds) => data(api.put(`${BASE}/product-filters/${id}/products`, { productIds })),

  getElements: (params = {}) => data(api.get(`${BASE}/elements`, { params })),
  createElement: (body) => data(api.post(`${BASE}/elements`, body)),
  updateElement: (id, body) => data(api.put(`${BASE}/elements/${id}`, body)),
  deleteElement: (id) => data(api.delete(`${BASE}/elements/${id}`))
};

export const apiError = (e, fallback = "Something went wrong") => e?.response?.data?.message || fallback;
