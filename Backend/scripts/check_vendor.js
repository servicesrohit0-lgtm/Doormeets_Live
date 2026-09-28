const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const Vendor = require('../models/Vendor');
  const v = await Vendor.findOne({ phone: /8080433471/ });
  if (!v) {
    console.log('Vendor not found');
    process.exit(0);
  }
  console.log('VENDOR:');
  console.log(JSON.stringify({
    id: v._id,
    name: v.name,
    phone: v.phone,
    wallet: v.wallet,
    walletBalance: v.walletBalance,
    totalEarnings: v.totalEarnings,
    totalIncentives: v.totalIncentives,
    totalEarned: v.totalEarned
  }, null, 2));

  let Transaction;
  try {
    Transaction = require('../models/Transaction');
  } catch(e) {
    Transaction = mongoose.model('Transaction');
  }
  const txs = await Transaction.find({
    $or: [{ vendorId: v._id }, { userId: v._id }, { 'metadata.vendorId': v._id }]
  });
  console.log('TRANSACTIONS COUNT:', txs.length);
  console.log('TRANSACTIONS:');
  console.log(JSON.stringify(txs, null, 2));

  // Also check Incentive model if it exists
  try {
    const Incentive = require('../models/Incentive');
    const incs = await Incentive.find({ vendorId: v._id });
    console.log('INCENTIVES COUNT:', incs.length);
    console.log(JSON.stringify(incs, null, 2));
  } catch(e) {
    console.log('No Incentive model or error:', e.message);
  }

  process.exit(0);
}).catch(e => {
  console.error(e);
  process.exit(1);
});
