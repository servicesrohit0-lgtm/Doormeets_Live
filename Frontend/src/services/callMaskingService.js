import api from './api';

export const callBookingParty = async (bookingId) => {
  const response = await api.post(`/call-masking/bookings/${bookingId}/call`);
  return response.data;
};
