import API from './api';

// Admin: manage the privacy policy page vendors see right after registration.
const vendorPrivacyPolicyService = {
  get: async () => {
    const response = await API.get('/admin/vendor-privacy-policy');
    return response.data;
  },
  save: async (data) => {
    const response = await API.put('/admin/vendor-privacy-policy', data);
    return response.data;
  }
};

export default vendorPrivacyPolicyService;
