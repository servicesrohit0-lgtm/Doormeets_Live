const mongoose = require('mongoose');

/**
 * Admin Role — a set of page/action permissions plus the zones its admins work on.
 * Every admin with this role gets the role's zones (copied onto Admin.assignedZones). See utils/adminAccess/.
 */
const permissionSchema = new mongoose.Schema({
  page: { type: String, required: true },
  actions: [{ type: String }]
}, { _id: false });

const historySchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
  byName: { type: String, default: '' },
  change: { type: String, default: '' }
}, { _id: false });

const roleSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 40, unique: true },
  description: { type: String, default: '', maxlength: 500 },
  type: { type: String, default: 'Internal Staff', maxlength: 60 },
  isActive: { type: Boolean, default: true },
  // all = every zone, assigned = only the zones listed in `zones`, none = no zone data
  zoneScope: { type: String, enum: ['all', 'assigned', 'none'], default: 'assigned' },
  zones: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }],
  // Approval Control: ON = vendor/KYC/category/brand approvals by these admins apply at once;
  // OFF (default) = they go to the Super Admin as a proposal (utils/approvalInterceptor.js)
  approvalControlEnabled: { type: Boolean, default: false },
  preset: { type: String, default: 'custom' },
  isTemplate: { type: Boolean, default: false },
  permissions: [permissionSchema],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
  history: [historySchema]
}, { timestamps: true });

module.exports = mongoose.model('Role', roleSchema);
