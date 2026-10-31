const mongoose = require('mongoose');

/** Admin login attempts (successful and failed). Kept for one year. */
const adminLoginEventSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null, index: true },
  adminName: { type: String, default: '' },
  email: { type: String, default: '', index: true },
  isSuperAdmin: { type: Boolean, default: false },
  zoneIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }],
  success: { type: Boolean, default: false, index: true },
  reason: { type: String, default: '' }, // wrong password / unknown email / account inactive
  ip: { type: String, default: '' },
  userAgent: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

adminLoginEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60, name: 'login_ttl' });

module.exports = mongoose.model('AdminLoginEvent', adminLoginEventSchema);
