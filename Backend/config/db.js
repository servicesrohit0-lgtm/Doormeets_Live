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
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      // Without these, a transient network hiccup made queries hang for Mongoose/MongoDB's very
      // long defaults (server selection defaults to 30s, sockets can sit open far longer) instead
      // of failing fast — a slow request looked identical to a permanently stuck page. Bounded
      // here so a real outage surfaces as a clear timeout error within seconds, not minutes.
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 30000,
      connectTimeoutMS: 10000
    });
    await ensureProtectedAccounts();
    ok(`MongoDB connected (${conn.connection.host})`);
  } catch (error) {
    fail(`MongoDB connection failed: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;

