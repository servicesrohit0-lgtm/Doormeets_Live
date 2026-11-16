import api, { apiCache } from './api';
import { uploadToCloudinary } from '../utils/cloudinaryUpload';

/**
 * Catalog Service
 * Handles all API calls for Categories, Brands (formerly Services), Services (Sub-services), and Home Content
 */

/**
 * Profession API calls
 */
export const professionService = {
  getAll: async () => {
    const response = await api.get('/admin/professions');
    return response.data;
  },
  getById: async (id) => {
    const response = await api.get(`/admin/professions/${id}`);
    return response.data;
  },
  create: async (data) => {
    const response = await api.post('/admin/professions', data);
    return response.data;
  },
  update: async (id, data) => {
    const response = await api.put(`/admin/professions/${id}`, data);
    return response.data;
  },
  delete: async (id) => {
    const response = await api.delete(`/admin/professions/${id}`);
    return response.data;
  }
};

/**
 * Category API calls
 */
export const categoryService = {
  // Get all categories
  getAll: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.showOnHome !== undefined) queryParams.append('showOnHome', params.showOnHome);
    if (params.isPopular !== undefined) queryParams.append('isPopular', params.isPopular);
    if (params.cityId) queryParams.append('cityId', params.cityId);
    if (params.zoneId) queryParams.append('zoneId', params.zoneId);

    const response = await api.get(`/admin/categories${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    return response.data;
  },

  // Get single category by ID
  getById: async (id) => {
    const response = await api.get(`/admin/categories/${id}`);
    return response.data;
  },

  // Create new category
  create: async (data) => {
    const response = await api.post('/admin/categories', data);
    publicCatalogService.invalidateCache();
    return response.data;
  },

  // Update category
  update: async (id, data) => {
    const response = await api.put(`/admin/categories/${id}`, data);
    publicCatalogService.invalidateCache();
    return response.data;
  },

  // Delete category
  delete: async (id) => {
    const response = await api.delete(`/admin/categories/${id}`);
    return response.data;
  },

  // Update category order
  updateOrder: async (id, homeOrder) => {
    const response = await api.patch(`/admin/categories/${id}/order`, { homeOrder });
    return response.data;
  },

  // Get interested users for category
  getInterestedUsers: async (id) => {
    const response = await api.get(`/admin/categories/${id}/interested`);
    return response.data;
  },

  // Get all interested users across all categories
  getAllInterestedUsers: async () => {
    const response = await api.get('/admin/categories/interests/all');
    return response.data;
  }
};

/**
 * SubCategory API calls
 */
export const subCategoryService = {
  getAll: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.categoryId) queryParams.append('categoryId', params.categoryId);
    const response = await api.get(`/admin/subcategories${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    return response.data;
  }
};

/**
 * Brand API calls (Formerly Service)
 */
export const brandService = {
  // Get all brands
  getAll: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.categoryId) queryParams.append('categoryId', params.categoryId);
    if (params.cityId) queryParams.append('cityId', params.cityId);

    const response = await api.get(`/admin/brands${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    return response.data;
  },

  // Get single brand by ID
  getById: async (id) => {
    const response = await api.get(`/admin/brands/${id}`);
    return response.data;
  },

  // Create new brand
  create: async (data) => {
    const response = await api.post('/admin/brands', data);
    return response.data;
  },

  // Update brand
  update: async (id, data) => {
    const response = await api.put(`/admin/brands/${id}`, data);
    return response.data;
  },

  // Delete brand
  delete: async (id) => {
    const response = await api.delete(`/admin/brands/${id}`);
    return response.data;
  },

  // Update brand page content
  updatePage: async (id, page) => {
    const response = await api.patch(`/admin/brands/${id}/page`, { page });
    return response.data;
  },

  // Upload brand image/video directly to Cloudinary
  uploadImage: async (file, folder = 'brands', onProgress) => {
    try {
      const url = await uploadToCloudinary(file, folder, onProgress);
      return {
        success: true,
        imageUrl: url,
        message: 'File uploaded successfully'
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to upload file',
        error: error.message
      };
    }
  }
};

/**
 * Service API calls (New Service Model - Child of Brand)
 */
export const serviceService = {
  // Get all services
  getAll: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.brandId) queryParams.append('brandId', params.brandId);

    const response = await api.get(`/admin/services${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    return response.data;
  },

  // Get single service by ID
  getById: async (id) => {
    const response = await api.get(`/admin/services/${id}`);
    return response.data;
  },

  // Create new service
  create: async (data) => {
    const response = await api.post('/admin/services', data);
    return response.data;
  },

  // Update service
  update: async (id, data) => {
    const response = await api.put(`/admin/services/${id}`, data);
    return response.data;
  },

  // Delete service
  delete: async (id) => {
    const response = await api.delete(`/admin/services/${id}`);
    return response.data;
  },

  // Upload service image directly to Cloudinary
  uploadImage: async (file, folder = 'services', onProgress) => {
    try {
      const url = await uploadToCloudinary(file, folder, onProgress);
      return {
        success: true,
        imageUrl: url,
        message: 'File uploaded successfully'
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to upload file',
        error: error.message
      };
    }
  }
};

/**
 * Vendor Catalog API calls
 */
export const vendorCatalogService = {
  // Services
  getAllServices: async () => {
    const response = await api.get('/admin/vendor-services');
    return response.data;
  },
  createService: async (data) => {
    const response = await api.post('/admin/vendor-services', data);
    return response.data;
  },
  updateService: async (id, data) => {
    const response = await api.put(`/admin/vendor-services/${id}`, data);
    return response.data;
  },
  deleteService: async (id) => {
    const response = await api.delete(`/admin/vendor-services/${id}`);
    return response.data;
  },

  // Parts
  getAllParts: async () => {
    const response = await api.get('/admin/vendor-parts');
    return response.data;
  },
  createPart: async (data) => {
    const response = await api.post('/admin/vendor-parts', data);
    return response.data;
  },
  updatePart: async (id, data) => {
    const response = await api.put(`/admin/vendor-parts/${id}`, data);
    return response.data;
  },
  deletePart: async (id) => {
    const response = await api.delete(`/admin/vendor-parts/${id}`);
    return response.data;
  },
  getAddonsForService: async (serviceId) => {
    const response = await api.get(`/admin/vendor-catalog/addons-for-service/${serviceId}`);
    return response.data;
  }
};

/**
 * Home Content API calls
 */
export const homeContentService = {
  // Get home content
  get: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.cityId) queryParams.append('cityId', params.cityId);
    if (params.zoneId) queryParams.append('zoneId', params.zoneId);

    const response = await api.get(`/admin/home-content${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    return response.data;
  },

  // Update home content
  update: async (data, params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.cityId) queryParams.append('cityId', params.cityId);
    if (params.zoneId) queryParams.append('zoneId', params.zoneId);

    const response = await api.put(`/admin/home-content${queryParams.toString() ? `?${queryParams.toString()}` : ''}`, data);
    return response.data;
  },

  // Get available brands/categories for featured sections dropdown
  getAvailableItems: async (type = 'brand') => {
    const response = await api.get(`/admin/home-content/available-items?type=${type}`);
    return response.data;
  }
};

/**
 * Public Catalog Service (for user app - no authentication required)
 * Now with caching for faster data retrieval
 */
// Zone of the customer, the same inputs the other public calls use (zoneId, else coordinates).
const interiorZoneParams = () => {
  const params = {};
  const zoneId = localStorage.getItem('user_zone_id');
  const lat = localStorage.getItem('user_lat');
  const lng = localStorage.getItem('user_lng');
  if (zoneId) params.zoneId = zoneId;
  if (lat && lng) { params.lat = lat; params.lng = lng; }
  return params;
};

export const publicCatalogService = {
  invalidateCache: () => {
    apiCache.invalidatePrefix('public:');
  },
  // Get all active categories (cached for 30 seconds)
  getCategories: async (zoneId) => {
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');

    const queryParams = new URLSearchParams();
    if (zoneId) queryParams.append('zoneId', zoneId);
    if (lat && lng) {
      queryParams.append('lat', lat);
      queryParams.append('lng', lng);
    }

    const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
    const cacheKey = `public:categories:${zoneId || 'default'}:${lat || '0'}:${lng || '0'}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const response = await api.get(`/public/categories${queryString}`);
    if (response.data.success) {
      apiCache.set(cacheKey, response.data, 30);
    }
    return response.data;
  },

  getSubCategories: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.categoryId) queryParams.append('categoryId', params.categoryId);
    
    // Check cache
    const cacheKey = `public_subcats_${queryParams.toString()}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const response = await api.get(`/public/subcategories${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    apiCache.set(cacheKey, response.data);
    return response.data;
  },

  // Get all active brands (formerly services)
  getBrands: async (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.categoryId) queryParams.append('categoryId', params.categoryId);
    if (params.subCategoryId) queryParams.append('subCategoryId', params.subCategoryId);
    if (params.categorySlug) queryParams.append('categorySlug', params.categorySlug);
    if (params.search) queryParams.append('search', params.search);
    if (params.cityId) queryParams.append('cityId', params.cityId);

    // Zone: prefer an explicit param, otherwise fall back to the zone the user already
    // resolved into (same convention as getHomeData/getServices) — without this, callers
    // that only pass categoryId (e.g. CategoryPage) never send the zone at all.
    const zoneId = params.zoneId || localStorage.getItem('user_zone_id');
    if (zoneId) queryParams.append('zoneId', zoneId);

    // Add user location if available for proximity-based filtering
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');
    if (lat && lng) {
      queryParams.append('lat', lat);
      queryParams.append('lng', lng);
    }

    const cacheKey = `public:brands:${queryParams.toString()}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const response = await api.get(`/public/brands${queryParams.toString() ? `?${queryParams.toString()}` : ''}`);
    if (response.data.success) {
      apiCache.set(cacheKey, response.data, 30); // Reduced to 30 seconds
    }
    return response.data;
  },

  // Alias for backward compatibility if needed, but preferable to use getBrands
  getServices: async (params = {}) => {
    // New Service model endpoint
    const queryParams = new URLSearchParams();
    if (params.brandId) queryParams.append('brandId', params.brandId);
    if (params.brandSlug) queryParams.append('brandSlug', params.brandSlug);
    if (params.categoryId) queryParams.append('categoryId', params.categoryId);
    if (params.subCategoryId) queryParams.append('subCategoryId', params.subCategoryId);
    if (params.cityId) queryParams.append('cityId', params.cityId);
    if (params.search) queryParams.append('search', params.search);

    // Zone: prefer an explicit param, otherwise fall back to the zone the user already
    // resolved into. This is what actually drives price resolution in getPublicServices —
    // without it, resolvedZoneId stays null, no PricingConfig row can match, and every
    // price on the category page silently shows as 0/hidden even though a zone-specific
    // price is configured. CategoryPage's fetchServices() never passed zoneId explicitly,
    // so it was relying entirely on lat/lng being present, which isn't guaranteed.
    const zoneId = params.zoneId || localStorage.getItem('user_zone_id');
    if (zoneId) queryParams.append('zoneId', zoneId);

    // Add user location if available for proximity-based filtering
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');
    if (lat && lng) {
      queryParams.append('lat', lat);
      queryParams.append('lng', lng);
    }

    const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
    const cacheKey = `public:services:${queryString}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const response = await api.get(`/public/services${queryString}`);
    if (response.data?.success) {
      apiCache.set(cacheKey, response.data, 30);
    }
    return response.data;
  },

  // Get brand by slug (cached for 1 minute)
  getBrandBySlug: async (slug, cityId) => {
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');
    
    const queryParams = new URLSearchParams();
    if (cityId) queryParams.append('cityId', cityId);
    if (lat && lng) {
      queryParams.append('lat', lat);
      queryParams.append('lng', lng);
    }

    const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
    const cacheKey = `public:brand:${slug}:${cityId || 'default'}:${lat || '0'}:${lng || '0'}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const response = await api.get(`/public/brands/slug/${slug}${queryString}`);
    if (response.data.success) {
      apiCache.set(cacheKey, response.data, 60); // Enable cache for 60 seconds to prevent navigation refetches
    }
    return response.data;
  },

  // Get home content (cached for 60 seconds)
  getHomeContent: async (cityId, zoneId) => {
    const userZoneId = zoneId || localStorage.getItem('user_zone_id');
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');

    const queryParams = new URLSearchParams();
    if (cityId) queryParams.append('cityId', cityId);
    if (userZoneId) queryParams.append('zoneId', userZoneId);
    if (lat && lng) {
      queryParams.append('lat', lat);
      queryParams.append('lng', lng);
    }

    const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
    const cacheKey = `public:homeContent:${userZoneId || cityId || 'default'}:${lat || '0'}:${lng || '0'}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const response = await api.get(`/public/home-content${queryString}`);
    if (response.data.success) {
      apiCache.set(cacheKey, response.data, 60);
    }
    return response.data;
  },

  // Get consolidated home data (cached for 2 minutes)
  getHomeData: async (cityId) => {
    const zoneId = localStorage.getItem('user_zone_id');
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');

    const queryParams = new URLSearchParams();
    if (zoneId) queryParams.append('zoneId', zoneId);
    if (cityId) queryParams.append('cityId', cityId);
    if (lat && lng) {
      queryParams.append('lat', lat);
      queryParams.append('lng', lng);
    }

    const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
    const cacheKey = `public:homeData:${zoneId || cityId || 'default'}:${lat || '0'}:${lng || '0'}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const response = await api.get(`/public/home-data${queryString}`);
    if (response.data.success) {
      apiCache.set(cacheKey, response.data, 120); // Enable cache for 120 seconds to prevent navigation refetches
    }
    return response.data;
  },

  // Register interest in a category
  registerInterest: async (categoryId) => {
    // Send along whatever zone the Home page already resolved for this user (see 'user_zone_id'/
    // 'user_zone_name' set there from GPS or their default address) so admin can see WHICH area a
    // coming-soon service is actually being asked for, not just who asked.
    let zoneId = null;
    let city = null;
    let lat = null;
    let lng = null;
    try {
      zoneId = localStorage.getItem('user_zone_id') || null;
      city = localStorage.getItem('user_zone_name') || null;
      // Device coordinates the app already resolved — lets admin see where the request came from.
      lat = localStorage.getItem('user_lat') || null;
      lng = localStorage.getItem('user_lng') || null;
    } catch (e) { /* best-effort only */ }
    const response = await api.post(`/public/categories/${categoryId}/interested`, { zoneId, city, lat, lng });
    return response.data;
  },

  // Get interior storefront data
  getInteriorStorefront: async (zoneId) => {
    const userZoneId = zoneId || localStorage.getItem('user_zone_id');
    const queryParams = new URLSearchParams();
    if (userZoneId) queryParams.append('zoneId', userZoneId);
    const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
    const response = await api.get(`/public/interior-storefront${queryString}`);
    return response.data;
  },

  // Interior catalog: Master Product -> Product -> Element
  getInteriorMasterProducts: async () => {
    const response = await api.get('/public/interior/master-products', { params: interiorZoneParams() });
    return response.data;
  },
  getInteriorMasterProduct: async (slug) => {
    const response = await api.get(`/public/interior/master-products/${encodeURIComponent(slug)}`, { params: interiorZoneParams() });
    return response.data;
  },
  getInteriorProduct: async (id) => {
    const response = await api.get(`/public/interior/products/${id}`, { params: interiorZoneParams() });
    return response.data;
  },
  getInteriorElement: async (id, productId) => {
    const response = await api.get(`/public/interior/elements/${id}`, { params: { ...interiorZoneParams(), ...(productId ? { product: productId } : {}) } });
    return response.data;
  },

  // Invalidate all public caches (useful after admin updates)
  invalidateCache: () => {
    apiCache.invalidatePrefix('public:');
  }
};

/**
 * Category Template API calls
 */
export const zoneService = {
  getAll: async () => {
    const response = await api.get('/admin/zones');
    return response.data;
  },
  resolveByCoordinates: async (lat, lng, city = '') => {
    const params = [];
    if (lat !== undefined && lat !== null && lng !== undefined && lng !== null) {
      params.push(`lat=${lat}&lng=${lng}`);
    }
    if (city) {
      params.push(`city=${encodeURIComponent(city)}`);
    }
    const response = await api.get(`/public/zones/resolve?${params.join('&')}`);
    return response.data;
  },
  resolveByCity: async (cityName) => {
    if (!cityName) return { success: false };
    const response = await api.get(`/public/zones/resolve?city=${encodeURIComponent(cityName)}`);
    return response.data;
  }
};

export const categoryTemplateService = {
  getAll: async () => {
    const response = await api.get('/admin/category-templates');
    return response.data;
  },
  update: async (id, data) => {
    const response = await api.put(`/admin/category-templates/${id}`, data);
    return response.data;
  }
};

