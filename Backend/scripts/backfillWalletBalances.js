const mongoose = require('mongoose');
require('dotenv').config();
const Transaction = require('../models/Transaction');
const User = require('../models/User');

async function backfillAllUsers() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    const users = await User.find({}).select('_id wallet name phone');
    console.log(`Checking ${users.length} users...`);

    let totalUpdated = 0;

    for (const u of users) {
      const txns = await Transaction.find({ userId: u._id }).sort({ createdAt: 1 });
      if (!txns.length) continue;

      let currentBal = 0;
      for (const t of txns) {
        const isLoyalty = t.metadata?.type === 'loyalty_points' || 
          (typeof t.description === 'string' && t.description.toLowerCase().includes('loyalty points'));
        let change = 0;

        if (!isLoyalty) {
          if (t.type === 'credit' && (t.paymentMethod === 'wallet' || t.paymentMethod === 'system' || t.paymentMethod === 'razorpay')) {
            change = t.amount;
          } else if (t.type === 'refund') {
            change = t.amount;
          } else if (t.type === 'debit' && t.paymentMethod === 'wallet') {
            change = -t.amount;
          } else if (t.type === 'payment' && t.paymentMethod === 'wallet') {
            change = -t.amount;
          }
        }

        currentBal = parseFloat((currentBal + change).toFixed(2));
        const effectiveBal = (t.balanceAfter && t.balanceAfter > 0) ? t.balanceAfter : currentBal;

        if (t.balanceAfter !== effectiveBal) {
          await Transaction.updateOne({ _id: t._id }, { $set: { balanceAfter: effectiveBal } });
          totalUpdated++;
        }
      }
    }

    console.log(`Successfully backfilled ${totalUpdated} transaction records.`);

    // Verify user 7879363299
    const targetUser = await User.findOne({ phone: '7879363299' });
    if (targetUser) {
      console.log(`\nVerified User: ${targetUser.name} (${targetUser.phone}), Current Balance: ₹${targetUser.wallet?.balance}`);
      const recent = await Transaction.find({ userId: targetUser._id }).sort({ createdAt: -1 }).limit(10);
      console.log('Recent 10 transactions after backfill:');
      recent.forEach(r => {
        console.log(`  [${r.createdAt.toISOString().slice(0, 10)}] ${r.type.padEnd(17)} Amount: ₹${r.amount} -> Bal: ₹${r.balanceAfter} | ${r.description.slice(0, 45)}`);
      });
    }

    await mongoose.disconnect();
    console.log('Done.');
  } catch (err) {
    console.error('Backfill error:', err);
    process.exit(1);
  }
}

backfillAllUsers();
