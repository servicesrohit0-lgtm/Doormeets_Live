const mongoose = require('mongoose');

/**
 * The story of one person on the support list: when they were called, and what was changed each time.
 *
 * The old and new values are written out in plain words at the moment of the change, not as ids. A tag
 * that is deleted later, or a service that is renamed, must not quietly rewrite what the log says
 * happened at the time.
 */
const crmActivitySchema = new mongoose.Schema({
  // exactly one of these says who the line is about: a user, or a vendor
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null, index: true },
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  adminName: { type: String, default: '' },
  // created = added to the list, call = support rang them, updated = details changed, imported = Excel
  kind: { type: String, enum: ['created', 'updated', 'call', 'imported'], required: true, index: true },
  // the moment of the call itself, which support may backdate; createdAt is when it was written down
  calledAt: { type: Date, default: null },
  changes: [{
    _id: false,
    field: String,   // 'crm.note'
    label: String,   // 'Note'
    from: String,    // in words, '' when there was nothing
    to: String
  }]
}, { timestamps: true });

crmActivitySchema.pre('validate', function requireOneSubject(next) {
  if (!this.userId && !this.vendorId) return next(new Error('A history line needs a user or a vendor.'));
  return next();
});

crmActivitySchema.index({ userId: 1, createdAt: -1 });
crmActivitySchema.index({ vendorId: 1, createdAt: -1 });
// the history is for working with, not for keeping forever: two years is plenty
crmActivitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 365 * 24 * 3600 });

module.exports = mongoose.model('CrmActivity', crmActivitySchema);
