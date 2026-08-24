require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const coll = db.collection('bookings');

  const id = new mongoose.Types.ObjectId('6a898bf1ffe681d259741eeb');
  const doc = await coll.findOne({ _id: id });
  if (doc) {
    const size = Buffer.byteLength(JSON.stringify(doc));
    console.log('Target booking doc size (bytes):', size, '(~' + (size/1024/1024).toFixed(2) + ' MB)');
    console.log('workPhotos count:', (doc.workPhotos||[]).length);
    console.log('workPhotos sample lengths:', (doc.workPhotos||[]).slice(0,5).map(p => p?.length));
    console.log('bookedItems count:', (doc.bookedItems||[]).length);
    console.log('Top-level keys with large values:');
    for (const [k,v] of Object.entries(doc)) {
      const s = JSON.stringify(v);
      if (s && s.length > 50000) console.log(' ', k, '~', (s.length/1024).toFixed(0), 'KB');
    }
  } else {
    console.log('Doc not found via raw collection either — checking stats instead.');
  }

  // Also check overall stats for a general sense
  const stats = await coll.stats().catch(() => null);
  if (stats) {
    console.log('Collection avgObjSize:', stats.avgObjSize, 'bytes, count:', stats.count);
  }

  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
