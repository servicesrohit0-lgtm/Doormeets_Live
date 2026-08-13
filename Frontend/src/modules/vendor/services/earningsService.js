/**
 * Earnings Service
 * Handles all earnings-related API calls
 */

import api from '../../../services/api';

/**
 * Get earnings overview
 * @param {Object} filters - Filter options (date range, etc.)
 * @returns {Promise<Object>} Earnings overview
 */
export const getEarningsOverview = async (filters = {}) => {
  try {
    const response = await api.get('/vendors/earnings/analytics', { params: filters });
    return response.data;
  } catch (error) {
    console.error('Error fetching earnings overview:', error);
    throw error;
  }
};

// getEarningsHistory, getEarningsByServiceType, getEarningsByWorker and
// getPayoutBreakdown were removed: they had no callers anywhere in the app and
// returned hardcoded empty/zero values behind a "TODO: replace with actual API call".
// Reimplement them against real endpoints if those breakdowns are needed.
