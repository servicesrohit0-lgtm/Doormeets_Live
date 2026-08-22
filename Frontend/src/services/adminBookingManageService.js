import api from './api';

/**
 * Admin booking operations — same surface as vendor bookingService,
 * routed through /api/admin/bookings with admin auth.
 */
export const getBookingById = async (bookingId) => {
  const response = await api.get(`/admin/bookings/${bookingId}/manage`);
  return response.data;
};

export const acceptBooking = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/accept`);
  return response.data;
};

export const rejectBooking = async (bookingId, reason = '') => {
  const response = await api.post(`/admin/bookings/${bookingId}/reject`, { reason });
  return response.data;
};

export const assignWorker = async (bookingId, workerId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/assign-worker`, { workerId });
  return response.data;
};

export const updateBookingStatus = async (bookingId, status, data = {}) => {
  const response = await api.put(`/admin/bookings/${bookingId}/status`, { status, ...data });
  return response.data;
};

export const requestCancel = async (bookingId, reason) => {
  const response = await api.post(`/admin/bookings/${bookingId}/request-cancel`, { reason });
  return response.data;
};

export const cancelAccepted = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/cancel-accepted`);
  return response.data;
};

export const startSelfJob = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/self/start`);
  return response.data;
};

export const vendorReached = async (bookingId, reachedPhotos) => {
  const response = await api.post(`/admin/bookings/${bookingId}/self/reached`, { reachedPhotos });
  return response.data;
};

export const verifySelfVisit = async (bookingId, otp, location) => {
  const response = await api.post(`/admin/bookings/${bookingId}/self/visit/verify`, { otp, location });
  return response.data;
};

export const completeSelfJob = async (bookingId, data) => {
  const response = await api.post(`/admin/bookings/${bookingId}/self/complete`, data);
  return response.data;
};

export const collectSelfCash = async (bookingId, otp, amount) => {
  const response = await api.post(`/admin/bookings/${bookingId}/self/payment/collect`, { otp, amount });
  return response.data;
};

export const collectAddonCash = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/self/addon-payment/collect-cash`);
  return response.data;
};

export const payWorker = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/pay-worker`);
  return response.data;
};

export const acceptReschedule = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/reschedule/accept`);
  return response.data;
};

export const rejectReschedule = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/reschedule/reject`);
  return response.data;
};

export const approveWork = async (bookingId) => {
  const response = await api.post(`/admin/bookings/${bookingId}/approve-work`);
  return response.data;
};

export const rejectWork = async (bookingId, reason) => {
  const response = await api.post(`/admin/bookings/${bookingId}/reject-work`, { reason });
  return response.data;
};

export const getVendorWorkers = async (bookingId) => {
  const response = await api.get(`/admin/bookings/${bookingId}/vendor-workers`);
  return response.data;
};

export const initiateCashCollection = async (bookingId, totalAmount, extraItems = []) => {
  const response = await api.post(`/bookings/cash/${bookingId}/initiate`, { totalAmount, extraItems });
  return response.data;
};

export const confirmCashCollection = async (bookingId, amount, otp = '', extraItems = []) => {
  const response = await api.post(`/bookings/cash/${bookingId}/confirm`, { amount, otp, extraItems });
  return response.data;
};

export const initiateOnlineCollection = async (bookingId, totalAmount, extraItems = []) => {
  const response = await api.post(`/bookings/cash/${bookingId}/initiate-online`, { totalAmount, extraItems });
  return response.data;
};
