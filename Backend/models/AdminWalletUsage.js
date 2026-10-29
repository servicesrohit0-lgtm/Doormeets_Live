const mongoose = require('mongoose');

/**
 * One wallet adjustment a role admin made on their own (inside their wallet limit).
 * The sum of these rows over the role's limit period (overall / day / month) is what the admin has
 * used of the limit. Adjustments that went through Super Admin approval are not written here.
 */
const adminWalletUsageSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role' },
  amount: { type: Number, required: true, min: 0 },
  title: String,
  method: String,
  path: String
}, { timestamps: true });

adminWalletUsageSchema.index({ adminId: 1, createdAt: -1 });

module.exports = mongoose.model('AdminWalletUsage', adminWalletUsageSchema);
