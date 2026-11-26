const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { ADMIN_ROLES, PERMISSION_KEYS } = require('../utils/constants');

const permissionSchema = new mongoose.Schema({
  key: {
    type: String,
    enum: PERMISSION_KEYS,
    required: true
  },
  enabled: {
    type: Boolean,
    default: false
  }
}, { _id: false });

const adminSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a name'],
    trim: true
  },
  email: {
    type: String,
    required: [true, 'Please provide an email'],
    unique: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    required: [true, 'Please provide a password'],
    select: false
  },

  // Set when every device must be signed out (e.g. a password reset): tokens issued before this are rejected
  passwordChangedAt: {
    type: Date,
    default: null
  },

  // Roles: SUPER_ADMIN has full access, CITY_ADMIN is scoped. Custom roles like MANAGER or SUPPORT are allowed.
  // Legacy values 'super_admin' and 'admin' are treated as SUPER_ADMIN / CITY_ADMIN for backward compat
  role: {
    type: String,
    default: 'ZONE_ADMIN'
  },

  // Roles & Permissions: the admin's Role (page/action rights). When set, permissions/canEdit/canDelete/
  // zoneScopeMode below are kept in sync from it by utils/adminAccess/roleService.js.
  roleId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Role',
    default: null
  },
  // Copied from the Role: all = every zone, assigned = assignedZones, none = no zone data
  zoneScopeMode: {
    type: String,
    enum: ['all', 'assigned', 'none'],
    default: 'assigned'
  },
  // Zones this admin is assigned to (empty = Super Admin = all zones)
  assignedZones: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone'
  }],
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null
  },
  zoneName: {
    type: String,
    default: ''
  },
  // Cities this admin is assigned to (empty = Super Admin = all cities)
  assignedCities: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'City'
  }],

  // Vendors this city admin is allowed to access
  assignedVendors: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor'
  }],

  // Legacy single cityId field — kept for backward compatibility
  cityId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'City',
    default: null
  },
  cityName: {
    type: String,
    default: ''
  },

  // Granular permission keys
  permissions: [permissionSchema],

  // Hard-coded approval flags (Super Admin can delegate these)
  canApproveVendors: {
    type: Boolean,
    default: false
  },
  canApproveWorkers: {
    type: Boolean,
    default: false
  },

  // Booking Control: OFF (default) = bookings in this admin's zone auto-assign to a vendor as
  // today. ON = every booking in this admin's zone is routed to the manual-assign queue
  // ('pending_admin') for this admin to review and assign a vendor themselves. See
  // controllers/bookingControllers/userBookingController.js createBooking.
  bookingControlEnabled: {
    type: Boolean,
    default: false
  },

  // Access mode for Zone Admin: VIEW (Read-Only), EDIT (View & Edit), DELETE (View & Delete), FULL (View, Edit & Delete)
  zoneAccessMode: {
    type: String,
    enum: ['VIEW', 'EDIT', 'DELETE', 'FULL'],
    default: 'FULL'
  },
  canEdit: {
    type: Boolean,
    default: true
  },
  canDelete: {
    type: Boolean,
    default: true
  },

  // Approval Control: OFF (default) = this admin's approval-gated actions (vendor approval,
  // KYC, category/brand proposals, vendor deletion) create a CityAdminRequest for Super Admin
  // review, exactly as today. ON = those actions apply immediately, no request created. See
  // utils/approvalInterceptor.js.
  approvalControlEnabled: {
    type: Boolean,
    default: false
  },

  // Audit
  createdBySuperAdmin: {
    type: Boolean,
    default: false
  },

  profilePhoto: {
    type: String,
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  lastLogin: {
    type: Date
  },
  wallet: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

// Sync canEdit and canDelete based on zoneAccessMode before saving
adminSchema.pre('save', function (next) {
  if (this.zoneAccessMode === 'VIEW') {
    this.canEdit = false;
    this.canDelete = false;
  } else if (this.zoneAccessMode === 'EDIT') {
    this.canEdit = true;
    this.canDelete = false;
  } else if (this.zoneAccessMode === 'DELETE') {
    this.canEdit = false;
    this.canDelete = true;
  } else if (this.zoneAccessMode === 'FULL') {
    this.canEdit = true;
    this.canDelete = true;
  }
  next();
});

// Hash password before saving
adminSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Prevent deletion of protected admin accounts at Mongoose Schema level
const getProtectedAdminEmails = () => {
  const base = ['admin@doormeets.com', 'admin@admin.com'];
  if (process.env.ROOT_ADMIN_EMAIL) base.push(process.env.ROOT_ADMIN_EMAIL.toLowerCase().trim());
  if (process.env.PROTECTED_ADMIN_EMAILS) {
    base.push(...process.env.PROTECTED_ADMIN_EMAILS.split(',').map(e => e.toLowerCase().trim()));
  }
  return [...new Set(base)];
};

adminSchema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndRemove'], async function (next) {
  try {
    const filter = this.getFilter();
    if (filter) {
      const doc = await this.model.findOne(filter);
      const protectedList = getProtectedAdminEmails();
      if (doc && protectedList.includes(doc.email?.toLowerCase())) {
        return next(new Error(`Protected admin account (${doc.email}) cannot be deleted.`));
      }
    }
    next();
  } catch (err) {
    next(err);
  }
});

// Compare password method
adminSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

/**
 * Check if admin is a Super Admin (handles both legacy and new role values)
 */
adminSchema.methods.isSuperAdmin = function () {
  const r = (this.role || '').toUpperCase().replace(/\s+/g, '_');
  return r === 'SUPER_ADMIN';
};

/**
 * Check if admin has a specific permission
 */
adminSchema.methods.hasPermission = function (key) {
  if (this.isSuperAdmin()) return true; // Super Admin always has all permissions
  if (this.role === 'ZONE_ADMIN' || this.role === 'zone_admin' || this.role === 'CITY_ADMIN') {
    if (key === 'view_vendors' || key === 'view_vendors_zone') return true;
  }
  const perm = this.permissions.find(p => p.key === key);
  return perm ? perm.enabled : false;
};

/**
 * Check if admin can access a specific city
 */
adminSchema.methods.canAccessCity = function (cityId) {
  if (this.isSuperAdmin()) return true; // Super Admin can access all cities
  if (!cityId) return true; // No city filter means accessible
  const cityStr = cityId.toString();
  return this.assignedCities.some(c => c.toString() === cityStr);
};

/**
 * Check if admin can access a specific zone
 */
adminSchema.methods.canAccessZone = function (zoneId) {
  if (this.isSuperAdmin()) return true; // Super Admin can access all zones
  if (!zoneId) return true;
  const zoneStr = zoneId.toString();
  if (this.zoneId && this.zoneId.toString() === zoneStr) return true;
  return this.assignedZones && this.assignedZones.some(z => z.toString() === zoneStr);
};

module.exports = mongoose.model('Admin', adminSchema);
