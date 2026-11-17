// Creates the super admin Admin@Doormeets.com, or resets its password if it already exists.
// Run from Backend/:  node scripts/seedDoormeetsAdmin.js
const dotenv = require('dotenv');
dotenv.config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Admin = require('../models/Admin');

const EMAIL = 'admin@doormeets.com';
const PASSWORD = 'Doormeets@123';

(async () => {
  try {
    await connectDB();
    let admin = await Admin.findOne({ email: EMAIL }).select('+password');
    if (admin) {
      admin.password = PASSWORD; // the model's pre-save hook hashes it
      admin.isActive = true;
      await admin.save();
      console.log(`Existing admin ${EMAIL}: password reset.`);
    } else {
      await Admin.create({
        name: 'Super Admin', email: EMAIL, password: PASSWORD,
        role: 'SUPER_ADMIN', zoneScopeMode: 'all', isActive: true
      });
      console.log(`Created super admin ${EMAIL}.`);
    }
  } catch (e) {
    console.error('Seed failed:', e.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
})();
