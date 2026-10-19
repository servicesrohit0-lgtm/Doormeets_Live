const mongoose = require('mongoose');

/**
 * Admin activity log: one row per change an admin makes through the admin API (every non-GET call),
 * written by utils/adminAccess/activityLog.js. Kept for one year.
 */
const adminActivitySchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', index: true },
  adminName: { type: String, default: '' },
  adminEmail: { type: String, default: '' },
  isSuperAdmin: { type: Boolean, default: false },
  roleName: { type: String, default: '' },
  zoneIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }],

  method: { type: String, required: true },
  path: { type: String, required: true },
  pageId: { type: String, default: '' },
  pageTitle: { type: String, default: '' },
  action: { type: String, default: '' },
  summary: { type: String, default: '' },

  statusCode: { type: Number, default: 0 },
  outcome: { type: String, enum: ['done', 'failed', 'denied', 'sent_for_approval'], default: 'done', index: true },
  message: { type: String, default: '' },

  // what was sent (secrets hidden) and, for edits we can read, the values before the change
  changes: [{ field: String, before: mongoose.Schema.Types.Mixed, after: mongoose.Schema.Types.Mixed, _id: false }],
  body: { type: mongoose.Schema.Types.Mixed, default: null },
  approvalRequestId: { type: mongoose.Schema.Types.ObjectId, ref: 'ApprovalRequest', default: null },

  ip: { type: String, default: '' },
  userAgent: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

adminActivitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60, name: 'activity_ttl' });
adminActivitySchema.index({ adminId: 1, createdAt: -1 });

module.exports = mongoose.model('AdminActivity', adminActivitySchema);
