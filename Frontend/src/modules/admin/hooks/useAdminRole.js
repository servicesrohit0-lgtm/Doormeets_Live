import { useState, useEffect, useMemo } from 'react';

/**
 * useAdminRole Hook
 * 
 * Returns role info and permission helpers for the logged-in admin.
 * Reads from sessionStorage or localStorage.
 * 
 * Usage:
 *   const { isSuperAdmin, hasPermission, canAccessCity } = useAdminRole();
 */
const useAdminRole = () => {
  const [admin, setAdmin] = useState(() => {
    try {
      const storedData = sessionStorage.getItem('adminData') || localStorage.getItem('adminData');
      if (storedData) {
        return JSON.parse(storedData);
      }
    } catch (e) {
      console.error('Failed to parse admin data in useAdminRole:', e);
    }
    return null;
  });

  useEffect(() => {
    if (admin && admin.role) {
      // Refresh profile to get latest permissions
      import('../../../services/authService').then(({ adminAuthService }) => {
        adminAuthService.getProfile().then((res) => {
          if (res.success && res.data) {
            setAdmin(res.data);
            try {
              if (localStorage.getItem('adminData')) {
                const prev = JSON.parse(localStorage.getItem('adminData') || '{}');
                localStorage.setItem('adminData', JSON.stringify({ ...prev, ...res.data }));
              }
              if (sessionStorage.getItem('adminData')) {
                const prev = JSON.parse(sessionStorage.getItem('adminData') || '{}');
                sessionStorage.setItem('adminData', JSON.stringify({ ...prev, ...res.data }));
              }
            } catch (e) {
              console.error('Failed to sync storage in useAdminRole:', e);
            }
          }
        }).catch(err => console.error('Failed to refresh admin profile:', err));
      }).catch(err => console.error('Failed to import authService:', err));
    }
  }, []);

  const role = admin?.role || '';

  const isSuperAdmin = useMemo(() => {
    const r = (role || '').toUpperCase().replace(/\s+/g, '_');
    return r === 'SUPER_ADMIN' || r === 'SYSTEM_ADMIN' || role === 'SUPER_ADMIN' || role === 'super_admin' || role === 'System admin';
  }, [role]);

  const isZoneAdmin = useMemo(() => {
    return role === 'ZONE_ADMIN' || role === 'zone_admin' || (!isSuperAdmin && role !== '');
  }, [role, isSuperAdmin]);

  const isCityAdmin = useMemo(() => {
    return role === 'CITY_ADMIN' || role === 'admin' || isZoneAdmin;
  }, [role, isZoneAdmin]);

  /**
   * Check if admin has a specific permission key
   * Super Admin always returns true.
   */
  const hasPermission = useMemo(() => (permKey) => {
    if (isSuperAdmin) return true;
    if (!admin?.permissions) return false;
    const perm = admin.permissions.find(p => p.key === permKey);
    return perm ? perm.enabled : false;
  }, [isSuperAdmin, admin]);

  /**
   * Check if admin can access a specific city (by ID)
   * Super Admin always returns true.
   */
  const canAccessCity = useMemo(() => (cityId) => {
    if (isSuperAdmin) return true;
    if (!cityId) return true;
    if (!admin?.assignedCities) return false;
    return admin.assignedCities.some(c => {
      const id = typeof c === 'object' ? c._id : c;
      return id?.toString() === cityId?.toString();
    });
  }, [isSuperAdmin, admin]);

  const assignedCities = admin?.assignedCities || [];
  const permissions = admin?.permissions || [];
  const canApproveVendors = isSuperAdmin || admin?.canApproveVendors || false;
  const canApproveWorkers = isSuperAdmin || admin?.canApproveWorkers || false;

  const zoneId = admin?.zoneId || null;
  const zoneName = admin?.zoneName || '';
  const assignedZones = useMemo(() => admin?.assignedZones || [], [admin]);
  // Booking/Approval Control toggles are meaningless for Super Admin (who isn't zone-scoped
  // in the first place) — expose the raw stored value either way, callers that care about
  // "is this admin's own booking flow gated" should also check isZoneAdmin.
  const bookingControlEnabled = admin?.bookingControlEnabled || false;
  const approvalControlEnabled = admin?.approvalControlEnabled || false;

  const zoneAccessMode = useMemo(() => {
    if (isSuperAdmin) return 'FULL';
    if (admin?.zoneAccessMode) return admin.zoneAccessMode;
    if (admin?.canEdit === false && admin?.canDelete === false) return 'VIEW';
    if (admin?.canEdit === true && admin?.canDelete === false) return 'EDIT';
    if (admin?.canEdit === false && admin?.canDelete === true) return 'DELETE';
    if (admin?.canEdit === true && admin?.canDelete === true) return 'FULL';
    return 'VIEW';
  }, [admin, isSuperAdmin]);

  const canEdit = useMemo(() => {
    if (isSuperAdmin) return true;
    if (zoneAccessMode === 'VIEW' || zoneAccessMode === 'DELETE') return false;
    if (zoneAccessMode === 'EDIT' || zoneAccessMode === 'FULL') return true;
    return false;
  }, [isSuperAdmin, zoneAccessMode]);

  const canDelete = useMemo(() => {
    if (isSuperAdmin) return true;
    if (zoneAccessMode === 'VIEW' || zoneAccessMode === 'EDIT') return false;
    if (zoneAccessMode === 'DELETE' || zoneAccessMode === 'FULL') return true;
    return false;
  }, [isSuperAdmin, zoneAccessMode]);

  /**
   * Check if admin can access a specific zone (by ID). Super Admin always returns true.
   */
  const canAccessZone = useMemo(() => (zoneIdToCheck) => {
    if (isSuperAdmin) return true;
    if (!zoneIdToCheck) return true;
    const targetId = zoneIdToCheck?.toString();
    if (zoneId && zoneId.toString() === targetId) return true;
    return assignedZones.some(z => {
      const id = typeof z === 'object' ? z._id : z;
      return id?.toString() === targetId;
    });
  }, [isSuperAdmin, zoneId, assignedZones]);

  return {
    admin,
    role,
    isSuperAdmin,
    isCityAdmin,
    isZoneAdmin,
    hasPermission,
    canAccessCity,
    canAccessZone,
    assignedCities,
    permissions,
    canApproveVendors,
    canApproveWorkers,
    zoneId,
    zoneName,
    assignedZones,
    bookingControlEnabled,
    approvalControlEnabled,
    zoneAccessMode,
    canEdit,
    canDelete
  };
};

export { useAdminRole };
export default useAdminRole;

