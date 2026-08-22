import { apiCache } from './apiCache';

const CACHE_KEY = 'user:addresses';
const LS_KEY = 'user_saved_addresses';

/**
 * Central address cache — avoids multiple getProfile() calls across
 * Home, SelectLocation, AddressSelectionModal, and ManageAddresses.
 */
export const addressHelper = {
  /**
   * Get cached addresses instantly (from apiCache → localStorage fallback).
   * Returns [] if nothing cached.
   */
  getCached() {
    const mem = apiCache.getStale(CACHE_KEY);
    if (mem) return mem;
    try {
      const stored = localStorage.getItem(LS_KEY);
      if (stored) return JSON.parse(stored);
    } catch {}
    // Fallback: try profile cache
    const profile = apiCache.getStale('user:profile');
    if (profile?.addresses) return profile.addresses;
    try {
      const userData = localStorage.getItem('userData');
      if (userData) {
        const u = JSON.parse(userData);
        if (u.addresses) return u.addresses;
      }
    } catch {}
    return [];
  },

  /**
   * Update the cache (call after any API save or profile fetch).
   */
  set(addresses) {
    apiCache.set(CACHE_KEY, addresses, 300);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(addresses));
    } catch {}
  },

  /**
   * Get the default address (or first one).
   */
  getDefault() {
    const addrs = this.getCached();
    if (!addrs.length) return null;
    return addrs.find(a => a.isDefault) || addrs[0];
  },

  /**
   * Apply a saved address as the active location (updates all localStorage keys).
   */
  async applyAddress(addr) {
    const fullAddress = [addr.addressLine2, addr.addressLine1, addr.city, addr.state]
      .filter(Boolean).join(', ');
    localStorage.setItem('currentAddress', fullAddress);
    if (addr.lat && addr.lng) {
      localStorage.setItem('user_lat', String(addr.lat));
      localStorage.setItem('user_lng', String(addr.lng));
      try {
        const { zoneService } = await import('../services/catalogService');
        const res = await zoneService.resolveByCoordinates(addr.lat, addr.lng);
        if (res.success && res.zone?.id) {
          localStorage.setItem('user_zone_id', res.zone.id);
          localStorage.setItem('user_zone_name', res.zone.name);
          localStorage.removeItem('nearest_zone_info');
        } else {
          localStorage.removeItem('user_zone_id');
          localStorage.removeItem('user_zone_name');
          if (res.nearestZone) {
            localStorage.setItem('nearest_zone_info', JSON.stringify(res.nearestZone));
          } else {
            localStorage.removeItem('nearest_zone_info');
          }
        }
      } catch (err) {
        console.error('Zone resolve failed:', err);
      }
    }
    localStorage.removeItem('currentCity');
    localStorage.removeItem('selectedCityId');
    return fullAddress;
  },

  /**
   * Invalidate cache (after delete/edit).
   */
  invalidate() {
    apiCache.invalidate(CACHE_KEY);
    try { localStorage.removeItem(LS_KEY); } catch {}
  }
};
