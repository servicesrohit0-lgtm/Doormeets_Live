require('dotenv').config();
const mongoose = require('mongoose');
const admin = require('firebase-admin');
require('./services/firebaseAdmin');
(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const u = await require('./models/User').findOne({ phone: { $regex: '7974161582' } }).select('fcmTokens fcmTokenMobile').lean();
  const token = (u.fcmTokens || [])[0];
  const r = await admin.messaging().send({
    token,
    notification: { title: 'Doormeets test B', body: `Browser-rendered push at ${new Date().toLocaleTimeString()}` },
    webpush: { headers: { Urgency: 'high' }, fcmOptions: { link: 'https://doormeets.com/' } },
    data: { type: 'test' }
  });
  console.log('Sent B:', r);
  await mongoose.disconnect();
})().catch(e => { console.error(e.code, e.message); process.exit(1); });
