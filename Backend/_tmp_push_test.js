require('dotenv').config();
const mongoose = require('mongoose');
const admin = require('firebase-admin');
const { sendPushNotification, isFirebaseReady, getFirebaseInitError } = require('./services/firebaseAdmin');
(async () => {
  console.log('Firebase ready:', isFirebaseReady(), getFirebaseInitError() || '');
  console.log('Project:', admin.apps[0] && admin.apps[0].options.credential && admin.apps[0].options.credential.projectId);
  await mongoose.connect(process.env.MONGODB_URI);
  const User = require('./models/User');
  const users = await User.find({ phone: { $regex: '7974161582' } }).select('name phone fcmTokens fcmTokenMobile updatedAt').lean();
  console.log('Users found:', users.length);
  for (const u of users) {
    console.log(`\nUser ${u.name} ${u.phone} ${u._id}`);
    const list = [...(u.fcmTokens||[]).map(t=>['web',t]), ...(u.fcmTokenMobile||[]).map(t=>['mobile',t])];
    for (const [kind, t] of list) {
      const r = await sendPushNotification([t], { title: 'Doormeets test push', body: `Test (${kind}) sent at ${new Date().toLocaleTimeString()}`, data: { type: 'test', link: '/' } });
      const resp = r.responses && r.responses[0];
      console.log(`  [${kind}] ${t.slice(0,20)}... -> ${resp && resp.success ? 'OK ' + resp.messageId : 'FAIL ' + (resp && resp.error && resp.error.code)}`);
    }
  }
  await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1); });
