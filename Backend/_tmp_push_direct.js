require('dotenv').config();
const { sendPushNotification } = require('./services/firebaseAdmin');
const token = process.argv[2];
sendPushNotification([token], { title: 'Doormeets direct test', body: 'Sent straight to this Chrome at ' + new Date().toLocaleTimeString(), data: { type: 'booking_accepted', link: '/' } })
  .then(r => { const x = r.responses[0]; console.log(x.success ? 'OK ' + x.messageId : 'FAIL ' + x.error.code + ' ' + x.error.message); process.exit(0); });
