const mongoose = require('mongoose');

/**
 * Maker-checker request (Roles & Permissions, Phase 2).
 * An admin's action that needs approval is saved here instead of running. When an approver approves
 * it, the exact same API call is replayed for the maker (see utils/adminAccess/approvalService.js).
 */
const historySchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  byName: { type: String, default: '' },
  action: { type: String, default: '' }, // requested | escalated | approved | rejected | cancelled | failed
  note: { type: String, default: '' }
}, { _id: false });

const approvalRequestSchema = new mongoose.Schema({
  type: { type: String, required: true, index: true }, // refunds | payouts | wallet | rates | delete
  title: { type: String, required: true },
  amount: { type: Number, default: null },
  details: { type: mongoose.Schema.Types.Mixed, default: {} }, // what will change, for the approver to read

  // the API call to replay on approval
  method: { type: String, required: true },
  path: { type: String, required: true },
  body: { type: mongoose.Schema.Types.Mixed, default: {} },
  bodyHash: { type: String, index: true },

  zoneIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }],

  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
  requestedByName: { type: String, default: '' },
  requesterRoleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', default: null },
  requesterRoleName: { type: String, default: '' },
  // who may approve now: admins of this role (zone permitting); null = Super Admin only
  approverRoleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', default: null, index: true },
  approverRoleName: { type: String, default: '' },

  status: { type: String, enum: ['pending', 'processing', 'approved', 'rejected', 'cancelled', 'failed'], default: 'pending', index: true },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  decidedByName: { type: String, default: '' },
  decidedAt: { type: Date, default: null },
  decisionNote: { type: String, default: '' },
  result: { statusCode: Number, message: String },
  history: [historySchema]
}, { timestamps: true });

approvalRequestSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('ApprovalRequest', approvalRequestSchema);
