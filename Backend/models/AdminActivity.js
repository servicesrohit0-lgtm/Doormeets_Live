const mongoose = require('mongoose');

/**
 * Admin activity log, kept for one year. Three kinds of row:
 *  - change: a change made through the admin API (every non-GET call), written by utils/adminAccess/activityLog.js
 *  - view:   an admin panel page the admin opened (sent by the panel, see recordUiEvents)
 *  - click:  a button / tab / link the admin clicked in the panel (its visible label only, never typed values)
 */
const adminActivitySchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', index: true },
  adminName: { type: String, default: '' },
  adminEmail: { type: String, default: '' },
  isSuperAdmin: { type: Boolean, default: false },
  roleName: { type: String, default: '' },
  zoneIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }],

  kind: { type: String, enum: ['change', 'view', 'click'], default: 'change', index: true },
  method: { type: String, required: true }, // HTTP method, or VIEW / CLICK for panel events
  path: { type: String, required: true },   // API path, or the panel route for panel events
  target: { type: String, default: '' },    // click: the label of what was clicked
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
  // money actions (withdrawals, settlements, wallet adjustments, refunds): whose money, how much, and the
  // balance before / after — see utils/adminAccess/moneyLog.js
  money: {
    type: {
      title: String,
      party: String,
      amount: Number,
      details: [{ label: String, value: mongoose.Schema.Types.Mixed, money: Boolean, _id: false }]
    },
    default: undefined
  },

  ip: { type: String, default: '' },
  userAgent: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

adminActivitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60, name: 'activity_ttl' });
adminActivitySchema.index({ adminId: 1, createdAt: -1 });

module.exports = mongoose.model('AdminActivity', adminActivitySchema);
