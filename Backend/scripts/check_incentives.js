const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const Vendor = require('../models/Vendor');
  const vs = await Vendor.find({ 'wallet.incentives': { $gt: 0 } }).select('name phone wallet');
  console.log('VENDORS WITH INCENTIVES COUNT:', vs.length);
  for (const v of vs) {
    console.log(`Vendor: ${v.name} (${v.phone}), credits=${v.wallet?.credits}, incentives=${v.wallet?.incentives}, earnings=${v.wallet?.earnings}`);
  }
  process.exit(0);
}).catch(e => {
  console.error(e);
  process.exit(1);
});
