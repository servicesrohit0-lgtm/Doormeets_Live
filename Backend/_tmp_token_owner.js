require('dotenv').config();
const mongoose = require('mongoose');
(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  for (const prefix of ['e6G0fwx-Iu99Qu0_C-Oz', 'dwPGzGCi2iFfv3iT', 'fOvHDkzJiSSduIKHTn0k']) {
    const re = new RegExp('^' + prefix.replace(/[-_]/g, '\$&'));
    for (const col of ['users', 'vendors', 'workers']) {
      const docs = await db.collection(col).find({ $or: [{ fcmTokens: re }, { fcmTokenMobile: re }] }).project({ name: 1, phone: 1, businessName: 1 }).toArray();
      docs.forEach(d => console.log(prefix.slice(0, 8), '->', col, d.name || d.businessName, d.phone, d._id.toString()));
    }
  }
  // How many users have mobile tokens at all
  const withMobile = await db.collection('users').countDocuments({ 'fcmTokenMobile.0': { $exists: true } });
  const withWeb = await db.collection('users').countDocuments({ 'fcmTokens.0': { $exists: true } });
  console.log('users with mobile tokens:', withMobile, 'with web tokens:', withWeb);
  await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1); });
