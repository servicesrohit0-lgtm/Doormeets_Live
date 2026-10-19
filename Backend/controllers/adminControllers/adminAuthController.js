const Admin = require('../../models/Admin');
const { accessForAdmin } = require('../../utils/adminAccess/roleService');
const { recordLogin } = require('../../utils/adminAccess/activityLog');
const { generateTokenPair } = require('../../utils/tokenService');
const { USER_ROLES } = require('../../utils/constants');
const { validationResult } = require('express-validator');

/**
 * Login admin with email and password
 */
const login = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { email, password } = req.body;

    // Find admin with password
    const admin = await Admin.findOne({ email }).select('+password');
    if (!admin) {
      recordLogin(req, { email, success: false, reason: 'Unknown email' });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      });
    }

    // Check if admin is active
    if (!admin.isActive) {
      recordLogin(req, { admin, email, success: false, reason: 'Account inactive' });
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Please contact support.'
      });
    }

    // Verify password
    const isPasswordValid = await admin.comparePassword(password);
    if (!isPasswordValid) {
      recordLogin(req, { admin, email, success: false, reason: 'Wrong password' });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      });
    }

    // Update last login
    admin.lastLogin = new Date();
    await admin.save();
    recordLogin(req, { admin, email, success: true });

    // Generate JWT tokens
    const tokens = generateTokenPair({
      userId: admin._id,
      role: USER_ROLES.ADMIN // Force Uppercase ADMIN role from constants
    });

    const isSuper = admin.role === 'SUPER_ADMIN' || admin.role === 'super_admin';
    const accessMode = isSuper ? 'FULL' : (admin.zoneAccessMode || 'VIEW');
    const computedCanEdit = isSuper ? true : (accessMode === 'EDIT' || accessMode === 'FULL');
    const computedCanDelete = isSuper ? true : (accessMode === 'DELETE' || accessMode === 'FULL');

    res.status(200).json({
      success: true,
      message: 'Login successful',
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        zoneId: admin.zoneId || null,
        zoneName: admin.zoneName || '',
        assignedZones: admin.assignedZones || [],
        assignedCities: admin.assignedCities || [],
        permissions: admin.permissions || [],
        canApproveVendors: admin.canApproveVendors || false,
        canApproveWorkers: admin.canApproveWorkers || false,
        assignedVendors: admin.assignedVendors || [],
        bookingControlEnabled: admin.bookingControlEnabled || false,
        approvalControlEnabled: admin.approvalControlEnabled || false,
        zoneAccessMode: accessMode,
        canEdit: computedCanEdit,
        canDelete: computedCanDelete,
        roleId: admin.roleId || null,
        zoneScopeMode: admin.zoneScopeMode || 'assigned',
        // Roles & Permissions: page -> allowed actions (null for Super Admin / admins without a role)
        access: await accessForAdmin(admin)
      },
      ...tokens
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({
      success: false,
      message: 'Login failed. Please try again.'
    });
  }
};

/**
 * Logout admin
 */
const logout = async (req, res) => {
  try {
    res.status(200).json({
      success: true,
      message: 'Logged out successfully'
    });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({
      success: false,
      message: 'Logout failed'
    });
  }
};

const updateProfile = async (req, res) => {
  try {
    const adminId = req.user.id;
    const { email, currentPassword, newPassword } = req.body;

    const admin = await Admin.findById(adminId).select('+password');
    if (!admin) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }

    // Verify current password
    if (currentPassword) {
      const isMatch = await admin.comparePassword(currentPassword);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: 'Incorrect current password' });
      }
    } else if (newPassword) {
      // If setting new password, current password is required
      return res.status(400).json({ success: false, message: 'Current password is required to set new password' });
    }

    // Update fields
    if (email) admin.email = email;
    if (newPassword) admin.password = newPassword;

    await admin.save();

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role
      }
    });

  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
};

const getProfile = async (req, res) => {
  try {
    const admin = await Admin.findById(req.user.id)
      .populate('cityId', 'name')
      .populate('zoneId', 'name')
      .populate('assignedZones', 'name');
    if (!admin) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }
    const isSuper = admin.role === 'SUPER_ADMIN' || admin.role === 'super_admin';
    const accessMode = isSuper ? 'FULL' : (admin.zoneAccessMode || 'VIEW');
    const computedCanEdit = isSuper ? true : (accessMode === 'EDIT' || accessMode === 'FULL');
    const computedCanDelete = isSuper ? true : (accessMode === 'DELETE' || accessMode === 'FULL');

    res.status(200).json({
      success: true,
      data: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        zoneId: admin.zoneId || null,
        zoneName: admin.zoneName || '',
        assignedZones: admin.assignedZones || [],
        assignedCities: admin.assignedCities || [],
        permissions: admin.permissions || [],
        canApproveVendors: admin.canApproveVendors || false,
        canApproveWorkers: admin.canApproveWorkers || false,
        assignedVendors: admin.assignedVendors || [],
        bookingControlEnabled: admin.bookingControlEnabled || false,
        approvalControlEnabled: admin.approvalControlEnabled || false,
        zoneAccessMode: accessMode,
        canEdit: computedCanEdit,
        canDelete: computedCanDelete,
        roleId: admin.roleId || null,
        zoneScopeMode: admin.zoneScopeMode || 'assigned',
        // Roles & Permissions: page -> allowed actions (null for Super Admin / admins without a role)
        access: await accessForAdmin(admin)
      }
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch profile' });
  }
};

module.exports = {
  login,
  logout,
  updateProfile,
  getProfile
};

