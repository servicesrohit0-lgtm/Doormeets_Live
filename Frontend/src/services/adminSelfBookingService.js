import api from './api';

const toCoord = (value) => {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

export const adminSelfBookingService = {
  createSelfBookingForUser: async (payload) => {
    const response = await api.post('/admin/bookings/create-self', payload);
    return response.data;
  },

  // Multi-category admin checkout: one request -> one booking per category, sharing a
  // bookingGroupId so a single payment settles all of them. Falls back to the plain
  // single-booking response shape when the cart holds only one category.
  createSelfBookingGroupForUser: async (payload) => {
    const response = await api.post('/admin/bookings/create-self-group', payload);
    return response.data;
  },

  // Vendors the admin can hand this one booking to (zone + category eligible, approved, active).
  getEligibleVendors: async ({ serviceId, lat, lng, brandName, isConsultation }) => {
    const response = await api.get('/admin/bookings/eligible-vendors', {
      params: {
        serviceId,
        lat: toCoord(lat),
        lng: toCoord(lng),
        brandName: brandName || undefined,
        isConsultation: isConsultation ? 'true' : undefined
      }
    });
    return response.data;
  },

  getSlotAvailability: async({ serviceId, date, lat, lng, brandName, isConsultation }) => {
    const response = await api.post('/admin/bookings/slot-availability', {
      serviceId,
      date,
      lat: toCoord(lat),
      lng: toCoord(lng),
      brandName: brandName || undefined,
      isConsultation: Boolean(isConsultation)
    });
    return response.data;
  }
};

