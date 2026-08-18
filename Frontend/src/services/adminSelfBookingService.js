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

  getSlotAvailability: async ({ serviceId, date, lat, lng, brandName, isConsultation }) => {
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

