const Admin = require('../../models/Admin');
const { validationResult } = require('express-validator');
const { PERMISSION_KEYS } = require('../../utils/constants');
const Role = require('../../models/Role');
const { applyRoleToAdmin } = require('../../utils/adminAccess/roleService');

// roleId from the request: '' / null clears it. Returns { role } or { error }.
const resolveRole = async (roleId) => {
  if (roleId === undefined) return { role: undefined };
  if (!roleId) return { role: null };
  if (!require('mongoose').isValidObjectId(roleId)) return { error: 'Choose a valid role.' };
  const role = await Role.findById(roleId).populate('zones', 'name');
  if (!role) return { error: 'Selected role was not found.' };
  if (role.zoneScope === 'assigned' && !(role.zones || []).length) {
    return { error: `Role "${role.name}" has no zones yet. Pick its zones under Roles & Permissions first.` };
  }
  return { role };
};

const getProtectedEmails = () => {
  const base = ['admin@admin.com', 'admin@doormeets.com'];
  if (process.env.ROOT_ADMIN_EMAIL) base.push(process.env.ROOT_ADMIN_EMAIL.toLowerCase().trim());
  if (process.env.PROTECTED_ADMIN_EMAILS) {
    base.push(...process.env.PROTECTED_ADMIN_EMAILS.split(',').map(e => e.toLowerCase().trim()));
  }
  return [...new Set(base)];
};

/**
 * Get all admins (Super Admin only)
 */
const getAllAdmins = async (req, res) => {
  try {
    // Hide protected root admin accounts from admin list view
    const protectedList = getProtectedEmails();
    const query = protectedList.length > 0 ? { email: { $nin: protectedList } } : {};
    const admins = await Admin.find(query)
      .select('-password')
      .populate('cityId', 'name')
      .populate('zoneId', 'name')
      .populate('assignedZones', 'name')
      .populate('assignedCities', 'name slug')
      .populate('roleId', 'name code isActive zoneScope approvalEnabled approvalActions financialLimit walletLimitPeriod')
      .sort({ createdAt: -1 });

    // how much of the wallet limit each role admin has used, and when it fills up again
    const { budgetFor } = require('../../utils/adminAccess/walletBudget');
    const data = await Promise.all(admins.map(async (a) => {
      const o = a.toObject();
      if (a.roleId && a.role !== 'SUPER_ADMIN') o.walletLimit = await budgetFor(a._id, a.roleId).catch(() => null);
      return o;
    }));

    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    console.error('Get all admins error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch admins' });
  }
};

/**
 * Create new admin (Super Admin only)
 */
const createAdmin = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const errorMsg = errors.array().map(e => `${e.path || e.param}: ${e.msg}`).join(', ');
      return res.status(400).json({
        success: false,
        message: `Validation failed: ${errorMsg}`,
        errors: errors.array()
      });
    }

    const {
      name, email, password, role,
      cityId, cityName,
      zoneId, zoneName, assignedZones,
      assignedCities, permissions,
      canApproveVendors, canApproveWorkers,
      assignedVendors,
      bookingControlEnabled, approvalControlEnabled,
      zoneAccessMode, canEdit, canDelete, roleId
    } = req.body;

    const picked = await resolveRole(roleId);
    if (picked.error) return res.status(400).json({ success: false, message: picked.error });

    // Check if admin already exists
    const existingAdmin = await Admin.findOne({ email });
    if (existingAdmin) {
      return res.status(400).json({
        success: false,
        message: 'Admin with this email already exists'
      });
    }

    // Normalize role string or keep custom role
    let normalizedRole = role && typeof role === 'string' && role.trim() ? role.trim() : 'ZONE_ADMIN';

    // Derive zoneAccessMode, canEdit, and canDelete
    const mode = zoneAccessMode || 'FULL';
    let editAllowed = canEdit !== undefined ? canEdit : (mode === 'EDIT' || mode === 'FULL');
    let deleteAllowed = canDelete !== undefined ? canDelete : (mode === 'DELETE' || mode === 'FULL');
    if (mode === 'VIEW') {
      editAllowed = false;
      deleteAllowed = false;
    } else if (mode === 'EDIT') {
      editAllowed = true;
      deleteAllowed = false;
    } else if (mode === 'DELETE') {
      editAllowed = false;
      deleteAllowed = true;
    }

    // Build permissions array from provided string or object keys
    const permissionsArray = (permissions || [])
      .map(p => {
        const key = typeof p === 'string' ? p : p?.key;
        return key ? { key, enabled: true } : null;
      })
      .filter(Boolean);

    // Create new admin
    const admin = new Admin({
      name,
      email,
      password,
      role: normalizedRole,
      cityId: cityId || null,
      cityName: cityName || '',
      zoneId: zoneId || null,
      zoneName: zoneName || '',
      assignedZones: assignedZones || (zoneId ? [zoneId] : []),
      assignedCities: assignedCities || [],
      permissions: permissionsArray,
      canApproveVendors: canApproveVendors || false,
      canApproveWorkers: canApproveWorkers || false,
      assignedVendors: assignedVendors || [],
      bookingControlEnabled: bookingControlEnabled || false,
      approvalControlEnabled: approvalControlEnabled || false,
      zoneAccessMode: mode,
      canEdit: editAllowed,
      canDelete: deleteAllowed,
      createdBySuperAdmin: true
    });
    // A Role (Roles & Permissions) replaces the per-admin permission list and access mode.
    if (picked.role && String(normalizedRole).toUpperCase() !== 'SUPER_ADMIN') applyRoleToAdmin(admin, picked.role);
    await admin.save();

    await admin.populate(['assignedCities', 'assignedZones', 'zoneId', { path: 'roleId', select: 'name code isActive zoneScope' }]);

    res.status(201).json({
      success: true,
      message: 'Admin created successfully',
      data: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        zoneId: admin.zoneId,
        zoneName: admin.zoneName,
        assignedZones: admin.assignedZones,
        assignedCities: admin.assignedCities,
        permissions: admin.permissions,
        canApproveVendors: admin.canApproveVendors,
        canApproveWorkers: admin.canApproveWorkers,
        assignedVendors: admin.assignedVendors,
        bookingControlEnabled: admin.bookingControlEnabled,
        approvalControlEnabled: admin.approvalControlEnabled,
        zoneAccessMode: admin.zoneAccessMode,
        canEdit: admin.canEdit,
        canDelete: admin.canDelete,
        roleId: admin.roleId
      }
    });
  } catch (error) {
    console.error('Create admin error:', error);
    res.status(500).json({ success: false, message: 'Failed to create admin' });
  }
};

/**
 * Delete admin (Super Admin only)
 * Note: Primary super admin (admin@admin.com) cannot be deleted
 */
const deleteAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    // Prevent self-deletion
    if (id === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete your own account'
      });
    }

    const admin = await Admin.findById(id);
    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin not found'
      });
    }

    // Protect primary super admin and protected admins
    const protectedEmails = getProtectedEmails();
    if (protectedEmails.includes(admin.email?.toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete protected admin account'
      });
    }

    await Admin.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: 'Admin deleted successfully'
    });
  } catch (error) {
    console.error('Delete admin error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete admin' });
  }
};

/**
 * Update admin role (Super Admin only)
 */
const updateAdminRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    const validRoles = ['SUPER_ADMIN', 'CITY_ADMIN', 'ZONE_ADMIN', 'super_admin', 'admin', 'zone_admin'];
    if (!validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role'
      });
    }

    // Prevent self-demotion
    if (id === req.user.id && role === 'CITY_ADMIN') {
      return res.status(400).json({
        success: false,
        message: 'Cannot change your own role'
      });
    }

    const admin = await Admin.findByIdAndUpdate(
      id,
      { role },
      { new: true }
    ).select('-password');

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin not found'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Admin role updated successfully',
      data: admin
    });
  } catch (error) {
    console.error('Update admin role error:', error);
    res.status(500).json({ success: false, message: 'Failed to update admin role' });
  }
};

/**
 * Update admin permissions (Super Admin only)
 * PUT /api/admin/admins/:id/permissions
 */
  const updateAdminPermissions = async (req, res) => {
    try {
      const { id } = req.params;
      const { permissions, assignedCities, canApproveVendors, canApproveWorkers, assignedVendors, bookingControlEnabled, approvalControlEnabled, zoneAccessMode, canEdit, canDelete } = req.body;

    const admin = await Admin.findById(id);
    if (!admin) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }
    if (admin.roleId && (permissions !== undefined || zoneAccessMode !== undefined || canEdit !== undefined || canDelete !== undefined)) {
      return res.status(400).json({ success: false, message: 'This admin has a Role. Change the Role instead of individual permissions.' });
    }

    if (permissions !== undefined) {
      // permissions is an array of { key, enabled } OR just string keys with enabled:true
      admin.permissions = permissions.map(p => {
        if (typeof p === 'string') return { key: p, enabled: true };
        return { key: p.key, enabled: p.enabled !== false };
      }).filter(p => PERMISSION_KEYS.includes(p.key));
    }

    if (assignedCities !== undefined) {
      admin.assignedCities = assignedCities;
    }

    if (canApproveVendors !== undefined) {
      admin.canApproveVendors = canApproveVendors;
    }

    if (canApproveWorkers !== undefined) {
      admin.canApproveWorkers = canApproveWorkers;
    }

    if (assignedVendors !== undefined) {
      admin.assignedVendors = assignedVendors;
    }

    if (bookingControlEnabled !== undefined) {
      admin.bookingControlEnabled = bookingControlEnabled;
    }

    if (approvalControlEnabled !== undefined) {
      admin.approvalControlEnabled = approvalControlEnabled;
    }

    if (zoneAccessMode !== undefined) {
      admin.zoneAccessMode = zoneAccessMode;
      if (zoneAccessMode === 'VIEW') {
        admin.canEdit = false;
        admin.canDelete = false;
      } else if (zoneAccessMode === 'EDIT') {
        admin.canEdit = true;
        admin.canDelete = false;
      } else if (zoneAccessMode === 'DELETE') {
        admin.canEdit = false;
        admin.canDelete = true;
      } else if (zoneAccessMode === 'FULL') {
        admin.canEdit = true;
        admin.canDelete = true;
      }
    } else {
      if (canEdit !== undefined) admin.canEdit = canEdit;
      if (canDelete !== undefined) admin.canDelete = canDelete;
    }

    await admin.save();
    await admin.populate('assignedCities', 'name slug');

    res.status(200).json({
      success: true,
      message: 'Permissions updated successfully',
      data: {
        id: admin._id,
        name: admin.name,
        role: admin.role,
        permissions: admin.permissions,
        assignedCities: admin.assignedCities,
        canApproveVendors: admin.canApproveVendors,
        canApproveWorkers: admin.canApproveWorkers,
        assignedVendors: admin.assignedVendors,
        bookingControlEnabled: admin.bookingControlEnabled,
        approvalControlEnabled: admin.approvalControlEnabled,
        zoneAccessMode: admin.zoneAccessMode,
        canEdit: admin.canEdit,
        canDelete: admin.canDelete
      }
    });
  } catch (error) {
    console.error('Update permissions error:', error);
    res.status(500).json({ success: false, message: 'Failed to update permissions' });
  }
};

module.exports = {
  getAllAdmins,
  createAdmin,
  deleteAdmin,
  updateAdminRole,
  updateAdminPermissions,

  /**
   * Update admin details (Super Admin only)
   */
  updateAdmin: async (req, res) => {
    try {
      const { id } = req.params;
      const { name, email, password, role, cityId, cityName, zoneId, zoneName, assignedZones, assignedCities, canApproveVendors, canApproveWorkers, assignedVendors, bookingControlEnabled, approvalControlEnabled, zoneAccessMode, canEdit, canDelete, roleId } = req.body;

      const picked = await resolveRole(roleId);
      if (picked.error) return res.status(400).json({ success: false, message: picked.error });

      // Find admin
      let admin = await Admin.findById(id);
      if (!admin) {
        return res.status(404).json({ success: false, message: 'Admin not found' });
      }

      // Check email uniqueness if changed
      if (email && email !== admin.email) {
        const existing = await Admin.findOne({ email });
        if (existing) {
          return res.status(400).json({ success: false, message: 'Email already in use' });
        }
      }

      // Update fields
      if (name) admin.name = name;
      if (email) admin.email = email;
      if (password) admin.password = password; // Pre-save hook will hash it
      if (cityId !== undefined) admin.cityId = cityId || null;
      if (cityName !== undefined) admin.cityName = cityName || '';
      if (zoneId !== undefined) admin.zoneId = zoneId || null;
      if (zoneName !== undefined) admin.zoneName = zoneName || '';
      if (assignedZones !== undefined) admin.assignedZones = assignedZones;
      if (assignedCities !== undefined) admin.assignedCities = assignedCities;
      if (canApproveVendors !== undefined) admin.canApproveVendors = canApproveVendors;
      if (canApproveWorkers !== undefined) admin.canApproveWorkers = canApproveWorkers;
      if (assignedVendors !== undefined) admin.assignedVendors = assignedVendors;
      if (bookingControlEnabled !== undefined) admin.bookingControlEnabled = bookingControlEnabled;
      if (approvalControlEnabled !== undefined) admin.approvalControlEnabled = approvalControlEnabled;

      if (zoneAccessMode !== undefined) {
        admin.zoneAccessMode = zoneAccessMode;
        if (zoneAccessMode === 'VIEW') {
          admin.canEdit = false;
          admin.canDelete = false;
        } else if (zoneAccessMode === 'EDIT') {
          admin.canEdit = true;
          admin.canDelete = false;
        } else if (zoneAccessMode === 'DELETE') {
          admin.canEdit = false;
          admin.canDelete = true;
        } else if (zoneAccessMode === 'FULL') {
          admin.canEdit = true;
          admin.canDelete = true;
        }
      } else {
        if (canEdit !== undefined) admin.canEdit = canEdit;
        if (canDelete !== undefined) admin.canDelete = canDelete;
      }

      if (req.body.permissions !== undefined) {
        admin.permissions = req.body.permissions.map(p => {
          if (typeof p === 'string') return { key: p, enabled: true };
          return { key: p.key, enabled: p.enabled !== false };
        }).filter(p => PERMISSION_KEYS.includes(p.key));
      }

      if (role && typeof role === 'string' && role.trim()) {
        if (id === req.user.id && (role === 'CITY_ADMIN' || role === 'ZONE_ADMIN')) {
          return res.status(400).json({ success: false, message: 'Cannot demote yourself' });
        }
        admin.role = role.trim();
      }

      // Roles & Permissions: a chosen role wins over the fields above; clearing it leaves the admin
      // on the older per-admin permissions. A Super Admin never carries a role.
      if (String(admin.role).toUpperCase() === 'SUPER_ADMIN') {
        admin.roleId = null;
        admin.zoneScopeMode = 'assigned';
      } else if (picked.role) {
        applyRoleToAdmin(admin, picked.role);
      } else if (picked.role === null && admin.roleId) {
        admin.roleId = null;
        admin.zoneScopeMode = 'assigned';
      } else if (admin.roleId) {
        const current = await Role.findById(admin.roleId).populate('zones', 'name');
        if (current) applyRoleToAdmin(admin, current);
      }

      await admin.save();
      await admin.populate('assignedCities', 'name slug');
      await admin.populate('roleId', 'name code isActive zoneScope');

      res.status(200).json({
        success: true,
        message: 'Admin updated successfully',
        data: {
          id: admin._id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          zoneId: admin.zoneId,
          zoneName: admin.zoneName,
          assignedZones: admin.assignedZones,
          assignedCities: admin.assignedCities,
          permissions: admin.permissions,
          canApproveVendors: admin.canApproveVendors,
          canApproveWorkers: admin.canApproveWorkers,
          assignedVendors: admin.assignedVendors,
          bookingControlEnabled: admin.bookingControlEnabled,
          approvalControlEnabled: admin.approvalControlEnabled,
          zoneAccessMode: admin.zoneAccessMode,
          canEdit: admin.canEdit,
          canDelete: admin.canDelete,
          isActive: admin.isActive,
          roleId: admin.roleId
        }
      });
    } catch (error) {
      console.error('Update admin error:', error);
      res.status(500).json({ success: false, message: 'Failed to update admin' });
    }
  },

  /**
   * Toggle admin status (Block/Unblock)
   */
  toggleAdminStatus: async (req, res) => {
    try {
      const { id } = req.params;
      const currentAdminId = req.user?.id || req.user?._id;

      if (id.toString() === currentAdminId?.toString()) {
        return res.status(400).json({ success: false, message: 'Cannot deactivate yourself' });
      }

      const admin = await Admin.findById(id);
      if (!admin) {
        return res.status(404).json({ success: false, message: 'Admin not found' });
      }

      const protectedEmails = getProtectedEmails();
      if (protectedEmails.includes(admin.email?.toLowerCase())) {
        return res.status(400).json({ success: false, message: 'Cannot deactivate protected admin account' });
      }

      admin.isActive = !admin.isActive;
      await admin.save();

      res.status(200).json({
        success: true,
        message: `Admin ${admin.isActive ? 'activated' : 'deactivated'} successfully`,
        data: admin
      });
    } catch (error) {
      console.error('Toggle status error:', error);
      res.status(500).json({ success: false, message: 'Failed to update status' });
    }
  }
};
