require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const coll = db.collection('bookings');
  const id = new mongoose.Types.ObjectId('6a898bf1ffe681d259741eeb');

  console.log('Trying projection WITHOUT workPhotos/bookedItems...');
  const t0 = Date.now();
  const slim = await coll.findOne({ _id: id }, { projection: { workPhotos: 0, bookedItems: 0, dynamicFields: 0 } });
  console.log('Slim findOne took', Date.now() - t0, 'ms, found:', !!slim);
  if (slim) {
    console.log('Slim doc size:', Buffer.byteLength(JSON.stringify(slim)), 'bytes');
  }

  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
