require('dotenv').config();
const mongoose = require('mongoose');
const { sendPushNotification } = require('./services/firebaseAdmin');
(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  require('./models/Vendor');
  const u = await require('./models/User').findOne({ phone: { $regex: '7974161582' } }).select('fcmTokens fcmTokenMobile').lean();
  const tokens = [...(u.fcmTokens || []), ...(u.fcmTokenMobile || [])];
  console.log('web tokens:', (u.fcmTokens || []).map(t => t.slice(0, 12)), 'mobile:', (u.fcmTokenMobile || []).length);
  const r = await sendPushNotification(tokens, { title: 'Doormeets test push', body: 'Sent at ' + new Date().toLocaleTimeString(), data: { type: 'test', link: '/' } });
  r.responses.forEach((x, i) => console.log(tokens[i].slice(0, 12), x.success ? 'OK' : 'FAIL ' + x.error.code));
  await mongoose.disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
