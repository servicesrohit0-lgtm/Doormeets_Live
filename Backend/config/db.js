const mongoose = require('mongoose');
const dns = require('dns');

// Force DNS resolution to use public DNS servers (prevents querySrv ETIMEOUT issues)
dns.setServers(['8.8.8.8', '1.1.1.1']);

const { ensureProtectedAccounts } = require('../utils/ensureProtectedAccounts');
const { ok, fail } = require('../utils/statusLog');

/**
 * Connect to MongoDB
 */
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI);
    await ensureProtectedAccounts();
    ok(`MongoDB connected (${conn.connection.host})`);
  } catch (error) {
    fail(`MongoDB connection failed: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;

