// Usage: node scripts/resetAdminPassword.js <email> <newPassword>
// Sets the admin's password and signs the admin out of every device (older tokens are rejected).
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Admin = require('../models/Admin');

dotenv.config();

(async () => {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) { console.error('Usage: node scripts/resetAdminPassword.js <email> <newPassword>'); process.exit(1); }
  try {
    await connectDB();
    const admin = await Admin.findOne({ email: email.toLowerCase().trim() }).select('+password');
    if (!admin) { console.error('Admin not found:', email); process.exitCode = 1; return; }
    admin.password = password; // hashed by the model's pre-save hook
    admin.passwordChangedAt = new Date();
    await admin.save();
    const check = await Admin.findById(admin._id).select('+password');
    console.log('Password updated for', admin.email, '| verified:', await check.comparePassword(password), '| all devices signed out');
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
})();
