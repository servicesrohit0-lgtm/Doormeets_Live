require('dotenv').config();
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const modelsDir = path.join(__dirname, 'models');
fs.readdirSync(modelsDir).forEach(f => {
  const full = path.join(modelsDir, f);
  if (f.endsWith('.js') && fs.statSync(full).isFile()) require(full);
});
const Vendor = mongoose.model('Vendor');
const Transaction = mongoose.model('Transaction');
const Settlement = mongoose.model('Settlement');

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const vendors = await Vendor.find({}).select('name businessName wallet').lean();
  console.log('Total vendors:', vendors.length);

  const cashByVendor = await Transaction.aggregate([
    { $match: { type: 'cash_collection', status: 'completed', vendorId: { $ne: null } } },
    { $group: { _id: '$vendorId', total: { $sum: '$amount' } } }
  ]);
  const cashMap = new Map(cashByVendor.map(r => [String(r._id), r.total]));

  const settledByVendor = await Settlement.aggregate([
    { $match: { status: 'approved', vendorId: { $ne: null } } },
    { $group: { _id: '$vendorId', total: { $sum: '$amount' } } }
  ]);
  const settledMap = new Map(settledByVendor.map(r => [String(r._id), r.total]));

  const DO_COMMIT = process.argv[2] === '--commit';
  const mismatches = [];

  for (const v of vendors) {
    const vid = String(v._id);
    const trueCashCollected = round2(cashMap.get(vid) || 0);
    const trueSettled = round2(settledMap.get(vid) || 0);
    const trueDues = round2(Math.max(0, trueCashCollected - trueSettled));

    const storedDues = round2(v.wallet?.dues || 0);
    const storedCashCollected = round2(v.wallet?.totalCashCollected || 0);

    if (trueDues !== storedDues || trueCashCollected !== storedCashCollected) {
      mismatches.push({
        vendorId: vid,
        name: v.businessName || v.name,
        storedDues, trueDues,
        storedCashCollected, trueCashCollected,
        trueSettled
      });
    }
  }

  console.log(`\n=== ${mismatches.length} vendor(s) with dues/totalCashCollected drift ===`);
  mismatches.forEach(m => {
    console.log(`\n${m.name} (${m.vendorId})`);
    console.log(`  dues: stored=${m.storedDues} -> true=${m.trueDues}`);
    console.log(`  totalCashCollected: stored=${m.storedCashCollected} -> true=${m.trueCashCollected} (settled=${m.trueSettled})`);
  });

  if (DO_COMMIT && mismatches.length > 0) {
    console.log('\n=== Committing fixes ===');
    for (const m of mismatches) {
      await Vendor.updateOne(
        { _id: m.vendorId },
        { $set: { 'wallet.dues': m.trueDues, 'wallet.totalCashCollected': m.trueCashCollected } }
      );
      console.log(`Fixed ${m.name}`);
    }
  } else if (!DO_COMMIT) {
    console.log('\n(dry run only — pass --commit to apply fixes)');
  }

  await mongoose.disconnect();
})();
