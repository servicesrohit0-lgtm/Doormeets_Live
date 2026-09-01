import api from '../../../services/api';
import { apiCache } from '../../../utils/apiCache';

/**
 * Notification Service
 * Handles all notification-related API calls with instant caching
 */

const BASE_URL = '/notifications';

// This service is shared by the vendor and worker apps (same Notifications page component), but
// every call here was hardcoded to the vendor-scoped endpoint. A worker's token isn't a vendor,
// so /notifications/vendor either 403'd or simply returned nothing for them — the notification
// bell's badge count was fixed separately to call /notifications/worker with the worker's own
// token, but this list page still always queried the wrong endpoint, showing "No notifications"
// even when the badge correctly showed unread ones.
const isWorkerAccount = () => localStorage.getItem('role') === 'worker' || window.location.pathname.startsWith('/worker');
const roleSegment = () => (isWorkerAccount() ? 'worker' : 'vendor');
const cachePrefix = () => (isWorkerAccount() ? 'worker' : 'vendor');
const cachedNotifsKey = () => (isWorkerAccount() ? 'worker_cached_notifications' : 'vendor_cached_notifications');

/**
 * Get all notifications
 * @param {Object} filters - Filter options (type, read status, etc.)
 * @returns {Promise<Array>} List of notifications
 */
export const getNotifications = async (filters = {}) => {
  const cacheKey = `${cachePrefix()}:notifications:${JSON.stringify(filters)}`;
  try {
    const params = new URLSearchParams();
    if (filters.isRead !== undefined) params.append('isRead', filters.isRead);
    if (filters.page) params.append('page', filters.page);
    if (filters.limit) params.append('limit', filters.limit);

    const response = await api.get(`${BASE_URL}/${roleSegment()}?${params.toString()}`);

    if (response.data.success) {
      const items = (response.data.data || []).map(n => ({
        ...n,
        id: n._id || n.id,
        read: n.isRead,
        time: n.createdAt ? new Date(n.createdAt).toLocaleString() : ''
      }));
      apiCache.set(cacheKey, items, 60);
      try {
        localStorage.setItem(cachedNotifsKey(), JSON.stringify(items));
      } catch {}
      return items;
    }
    return [];
  } catch (error) {
    console.error('Error fetching notifications:', error);
    const stale = apiCache.getStale(cacheKey);
    if (stale && Array.isArray(stale) && stale.length > 0) return stale;
    try {
      const local = localStorage.getItem(cachedNotifsKey());
      if (local) return JSON.parse(local);
    } catch {}
    return [];
  }
};

/**
 * Mark notification as read
 * @param {string} notificationId - Notification ID
 * @returns {Promise<Object>} Updated notification
 */
export const markAsRead = async (notificationId) => {
  try {
    const response = await api.put(`${BASE_URL}/${notificationId}/read`);
    apiCache.invalidatePrefix(`${cachePrefix()}:notifications`);
    if (response.data.success) {
      const n = response.data.data;
      return {
        ...n,
        id: n._id || n.id,
        read: n.isRead,
        time: n.createdAt ? new Date(n.createdAt).toLocaleString() : ''
      };
    }
    return null;
  } catch (error) {
    console.error('Error marking notification as read:', error);
    throw error;
  }
};

/**
 * Mark all notifications as read
 * @returns {Promise<boolean>} Success status
 */
export const markAllAsRead = async () => {
  try {
    const response = await api.put(`${BASE_URL}/read-all`);
    apiCache.invalidatePrefix(`${cachePrefix()}:notifications`);
    return response.data.success;
  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    throw error;
  }
};

/**
 * Delete notification
 * @param {string} notificationId - Notification ID
 * @returns {Promise<boolean>} Success status
 */
export const deleteNotification = async (notificationId) => {
  try {
    const response = await api.delete(`${BASE_URL}/${notificationId}`);
    apiCache.invalidatePrefix(`${cachePrefix()}:notifications`);
    return response.data.success;
  } catch (error) {
    console.error('Error deleting notification:', error);
    throw error;
  }
};

/**
 * Delete all notifications
 * @returns {Promise<boolean>} Success status
 */
export const deleteAllNotifications = async () => {
  try {
    const response = await api.delete(`${BASE_URL}/delete-all`);
    apiCache.invalidatePrefix(`${cachePrefix()}:notifications`);
    try {
      localStorage.removeItem(cachedNotifsKey());
    } catch {}
    return response.data.success;
  } catch (error) {
    console.error('Error deleting all notifications:', error);
    throw error;
  }
};

/**
 * Get unread notification count
 * @returns {Promise<number>} Unread count
 */
export const getUnreadCount = async () => {
  try {
    const response = await api.get(`${BASE_URL}/${roleSegment()}?isRead=false&limit=1`);
    if (response.data.success) {
      return response.data.unreadCount;
    }
    return 0;
  } catch (error) {
    console.error('Error fetching unread count:', error);
    return 0;
  }
};

