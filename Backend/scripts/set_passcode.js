const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../.env') });

const User = require('../models/User');
const Vendor = require('../models/Vendor');
const Worker = require('../models/Worker');

async function run() {
  try {
    const mongoUri = process.env.MONGODB_URI;
    console.log('Connecting to MongoDB...');
    await mongoose.connect(mongoUri);
    console.log('Connected!');

    const searchPhone = '9158251799';
    const phoneRegex = new RegExp(searchPhone);

    console.log('\n--- Searching Vendors ---');
    const vendors = await Vendor.find({
      $or: [
        { phone: phoneRegex },
        { name: /Vasudev/i },
        { businessName: /Vasu/i }
      ]
    });
    console.log(`Found ${vendors.length} vendor(s)`);
    for (const v of vendors) {
      console.log(`Vendor: ID=${v._id}, Name=${v.name}, Business=${v.businessName}, Phone=${v.phone}, HasPasscode=${v.hasPasscode}`);
      v.passcode = '1234';
      v.hasPasscode = true;
      await v.save();
      console.log(`-> Passcode 1234 set for Vendor ${v.name} (${v.phone})`);
    }

    console.log('\n--- Searching Workers ---');
    const workers = await Worker.find({
      $or: [
        { phone: phoneRegex },
        { name: /Vasudev/i }
      ]
    });
    console.log(`Found ${workers.length} worker(s)`);
    for (const w of workers) {
      console.log(`Worker: ID=${w._id}, Name=${w.name}, Phone=${w.phone}, HasPasscode=${w.hasPasscode}`);
      w.passcode = '1234';
      w.hasPasscode = true;
      await w.save();
      console.log(`-> Passcode 1234 set for Worker ${w.name} (${w.phone})`);
    }

    console.log('\n--- Searching Users ---');
    const users = await User.find({
      $or: [
        { phone: phoneRegex },
        { name: /Vasudev/i }
      ]
    });
    console.log(`Found ${users.length} user(s)`);
    for (const u of users) {
      console.log(`User: ID=${u._id}, Name=${u.name}, Phone=${u.phone}, HasPasscode=${u.hasPasscode}`);
      u.passcode = '1234';
      u.hasPasscode = true;
      await u.save();
      console.log(`-> Passcode 1234 set for User ${u.name} (${u.phone})`);
    }

    console.log('\nDone!');
  } catch (err) {
    console.error('Error:', err);
  } finally {
    await mongoose.disconnect();
    process.exit(0);
  }
}

run();
