import api from '../../../services/api';

/**
 * Coverage heatmap — vendor supply vs booking demand on a shared grid.
 */
const heatmapService = {
  /**
   * @param {Object} params - startDate, endDate, days, cellKm, category, zoneId, includeUnapproved
   */
  getOverview: async (params = {}) => {
    const response = await api.get('/admin/heatmap/overview', { params });
    return response.data;
  }
};

export default heatmapService;
