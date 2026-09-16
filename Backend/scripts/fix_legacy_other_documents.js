const mongoose = require('mongoose');
require('dotenv').config();

async function fixVendors() {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const vendors = await db.collection('vendors').find({}).toArray();
  let fixedCount = 0;
  for (const v of vendors) {
    if (Array.isArray(v.otherDocuments)) {
      const arr = v.otherDocuments;
      const converted = {
        doc1: arr[0] || null,
        doc2: arr[1] || null,
        doc3: arr[2] || null,
        doc4: arr[3] || null
      };
      await db.collection('vendors').updateOne(
        { _id: v._id },
        { $set: { otherDocuments: converted } }
      );
      fixedCount++;
      console.log('Fixed vendor:', v._id, v.phone);
    }
  }
  console.log('Total fixed vendors:', fixedCount);
  await mongoose.disconnect();
}
fixVendors().catch(console.error);
