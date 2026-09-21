/**
 * Booking Service
 * Handles all booking-related API calls
 * 
 * Note: This is a structure file for backend integration.
 * Replace localStorage calls with actual API endpoints.
 */

import api from '../../../services/api';

const API_BASE_URL = '/api/vendors';

/**
 * Get all bookings
 * @param {Object} filters - Filter options (status, date range, etc.)
 * @returns {Promise<Array>} List of bookings
 */
export const getBookings = async (filters = {}) => {
  try {
    const response = await api.get('/vendors/bookings', { params: filters });
    return response.data;
  } catch (error) {
    console.error('Error fetching bookings:', error);
    throw error;
  }
};

/**
 * Get booking by ID
 * @param {string} bookingId - Booking ID
 * @returns {Promise<Object>} Booking details
 */
export const getBookingById = async (bookingId) => {
  try {
    const response = await api.get(`/vendors/bookings/${bookingId}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching booking:', error);
    throw error;
  }
};

/**
 * Accept a booking
 * @param {string} bookingId - Booking ID
 * @returns {Promise<Object>} Updated booking
 */
export const acceptBooking = async (bookingId) => {
  try {
    const response = await api.post(`/vendors/bookings/${bookingId}/accept`);
    return response.data;
  } catch (error) {
    console.error('Error accepting booking:', error);
    throw error;
  }
};

/**
 * Submit a bid for a booking
 * @param {string} bookingId - Booking ID
 * @param {number} price - Bid price
 * @param {string} note - Optional note
 */
export const submitBid = async (bookingId, price, note) => {
  try {
    const response = await api.post('/bids/submit', { bookingId, price, note });
    return response.data;
  } catch (error) {
    console.error('Error submitting bid:', error);
    throw error;
  }
};

/**
 * Reject a booking
 * @param {string} bookingId - Booking ID
 * @param {string} reason - Rejection reason
 * @returns {Promise<Object>} Updated booking
 */
export const rejectBooking = async (bookingId, reason = '') => {
  try {
    const response = await api.post(`/vendors/bookings/${bookingId}/reject`, { reason });
    return response.data;
  } catch (error) {
    console.error('Error rejecting booking:', error);
    throw error;
  }
};

/**
 * Assign worker to booking
 * @param {string} bookingId - Booking ID
 * @param {string} workerId - Worker ID (or 'SELF')
 * @returns {Promise<Object>} Updated booking
 */
export const assignWorker = async (bookingId, workerId) => {
  try {
    const response = await api.post(`/vendors/bookings/${bookingId}/assign-worker`, { workerId });
    return response.data;
  } catch (error) {
    console.error('Error assigning worker:', error);
    throw error;
  }
};

/**
 * Update booking status
 * @param {string} bookingId - Booking ID
 * @param {string} status - New status
 * @param {Object} data - Additional data (images, notes, etc.)
 * @returns {Promise<Object>} Updated booking
 */
export const updateBookingStatus = async (bookingId, status, data = {}) => {
  try {
    const response = await api.put(`/vendors/bookings/${bookingId}/status`, { status, ...data });
    return response.data;
  } catch (error) {
    console.error('Error updating booking status:', error);
    throw error;
  }
};

/**
 * Request cancellation of a booking
 * @param {string} bookingId - Booking ID
 * @param {string} reason - Reason for cancellation
 */
export const requestCancel = async (bookingId, reason) => {
  try {
    const response = await api.post(`/vendors/bookings/${bookingId}/request-cancel`, { reason });
    return response.data;
  } catch (error) {
    console.error('Error requesting cancellation:', error);
    throw error;
  }
};

/**
 * Direct cancel accepted booking (within 3m window)
 * @param {string} bookingId - Booking ID
 */
export const cancelAccepted = async (bookingId) => {
  try {
    const response = await api.post(`/vendors/bookings/${bookingId}/cancel-accepted`);
    return response.data;
  } catch (error) {
    console.error('Error cancelling accepted booking:', error);
    throw error;
  }
};

/**
 * Start Self Job (Vendor)
 */
export const startSelfJob = async (bookingId) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/start`);
  return response.data;
};

/**
 * Notify Reached (Vendor)
 */
export const vendorReached = async (bookingId, reachedPhotos) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/reached`, { reachedPhotos });
  return response.data;
};

/**
 * Verify Self Visit (Vendor)
 */
export const verifySelfVisit = async (bookingId, otp, location) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/visit/verify`, { otp, location });
  return response.data;
};

/**
 * Complete Self Job (Vendor)
 */
export const completeSelfJob = async (bookingId, data) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/complete`, data);
  return response.data;
};

/**
 * MINUTE_BASED service timer (Vendor): start after the visit is verified, end when the work stops.
 */
export const startMinuteTimer = async (bookingId) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/minute-timer/start`);
  return response.data;
};

export const endMinuteTimer = async (bookingId) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/minute-timer/end`);
  return response.data;
};

/**
 * Collect Self Cash (Vendor)
 */
export const collectSelfCash = async (bookingId, otp, amount) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/payment/collect`, { otp, amount });
  return response.data;
};

/**
 * Collect addon cash payment (Vendor)
 */
export const collectAddonCash = async (bookingId) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/self/addon-payment/collect-cash`);
  return response.data;
};

/**
 * Pay Worker (Worker Payment Settlement)
 */
export const payWorker = async (bookingId) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/pay-worker`);
  return response.data;
};

/**
 * Get pending booking alerts
 * @returns {Promise<Array>} List of pending bookings
 */
export const getPendingAlerts = async () => {
  try {
    const response = await api.get('/vendors/bookings/pending');
    return response.data;
  } catch (error) {
    console.error('Error fetching pending alerts:', error);
    throw error;
  }
};

/**
 * Get vendor ratings and reviews
 */
export const getRatings = async (params = {}) => {
  try {
    const response = await api.get('/vendors/bookings/ratings', { params });
    return response.data;
  } catch (error) {
    console.error('Error fetching ratings:', error);
    throw error;
  }
};

/**
 * Accept reschedule request
 * @param {string} bookingId - Booking ID
 */
export const acceptReschedule = async (bookingId) => {
  try {
    const response = await api.post(`/vendors/bookings/${bookingId}/reschedule/accept`);
    return response.data;
  } catch (error) {
    console.error('Error accepting reschedule:', error);
    throw error;
  }
};

/**
 * Reject reschedule request
 * @param {string} bookingId - Booking ID
 */
export const rejectReschedule = async (bookingId) => {
  try {
    const response = await api.post(`/vendors/bookings/${bookingId}/reschedule/reject`);
    return response.data;
  } catch (error) {
    console.error('Error rejecting reschedule:', error);
    throw error;
  }
};

/**
 * Approve worker work completion (Vendor)
 */
export const approveWork = async (bookingId) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/approve-work`);
  return response.data;
};

/**
 * Reject worker work completion (Vendor)
 */
export const rejectWork = async (bookingId, reason) => {
  const response = await api.post(`/vendors/bookings/${bookingId}/reject-work`, { reason });
  return response.data;
};
