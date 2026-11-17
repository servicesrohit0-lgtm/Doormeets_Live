/**
 * IVR Call Test Script — Run from Backend folder:
 *   node scratch_test_ivr.js
 *
 * Yeh script real BulkSMSPlans API call karega aur exact payload + response print karega.
 * Agent aur Customer numbers neeche UPDATE karo apne test numbers se.
 */

require('dotenv').config();
const axios = require('axios');

// ─── TEST NUMBERS — YAHAN APNE NUMBERS DALO ───────────────────────────────────
const AGENT_NUMBER    = 'AGENT_KA_NUMBER_YAHAN';   // IVR agent ka phone (pehle ring hona chahiye)
const CUSTOMER_NUMBER = 'CUSTOMER_KA_NUMBER_YAHAN'; // Customer ka phone (baad mein connect hoga)
// ──────────────────────────────────────────────────────────────────────────────

const API_URL = process.env.BULKSMSPLANS_CLICK_TO_CALL_URL || 'https://web.bulksmsplans.com/bsp/api/ivr/makeACall';

const cleanPhone = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0'))  return digits.slice(1);
  return digits;
};

async function testCall(dialValue, label) {
  const payload = {
    api_id: process.env.BULKSMSPLANS_API_ID,
    api_password: process.env.BULKSMSPLANS_API_PASSWORD,
    ivr_number: cleanPhone(process.env.BULKSMSPLANS_IVR_NUMBER),
    dial: dialValue,
    agent_number: cleanPhone(AGENT_NUMBER),
    receiver_number: cleanPhone(CUSTOMER_NUMBER),
    ai_connect: false
  };

  const loggable = { ...payload, api_password: '***' };

  console.log('\n' + '='.repeat(60));
  console.log(`TEST: ${label}  (dial="${dialValue}")`);
  console.log('='.repeat(60));
  console.log('PAYLOAD BEING SENT:');
  console.log(JSON.stringify(loggable, null, 2));

  try {
    const res = await axios.post(API_URL, payload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 15000
    });
    console.log('\nPROVIDER RESPONSE:');
    console.log(JSON.stringify(res.data, null, 2));
    console.log('\n✅ Call initiated. CHECK YOUR PHONES — which one rang first?');
  } catch (err) {
    console.log('\nERROR:');
    console.log('Status:', err.response?.status);
    console.log('Response:', JSON.stringify(err.response?.data, null, 2));
    console.log('Message:', err.message);
  }
}

async function main() {
  console.log('\n📋 ENV CHECK:');
  console.log('  BULKSMSPLANS_API_ID      =', process.env.BULKSMSPLANS_API_ID ? '✅ set' : '❌ MISSING');
  console.log('  BULKSMSPLANS_API_PASSWORD =', process.env.BULKSMSPLANS_API_PASSWORD ? '✅ set' : '❌ MISSING');
  console.log('  BULKSMSPLANS_IVR_NUMBER  =', process.env.BULKSMSPLANS_IVR_NUMBER || '❌ MISSING');

  if (!process.env.BULKSMSPLANS_API_ID || !process.env.BULKSMSPLANS_API_PASSWORD) {
    console.error('\n❌ .env mein BULKSMSPLANS_API_ID aur BULKSMSPLANS_API_PASSWORD set karo!');
    process.exit(1);
  }

  if (AGENT_NUMBER.includes('YAHAN') || CUSTOMER_NUMBER.includes('YAHAN')) {
    console.error('\n❌ Script ke upar AGENT_NUMBER aur CUSTOMER_NUMBER update karo pehle!');
    process.exit(1);
  }

  console.log('\n  agent_number    (rings 1st?) =', cleanPhone(AGENT_NUMBER));
  console.log('  receiver_number (rings 2nd?) =', cleanPhone(CUSTOMER_NUMBER));
  console.log('  ivr_number (bridge)          =', cleanPhone(process.env.BULKSMSPLANS_IVR_NUMBER));

  // Test with dial: "Agent" — agar agent pehle ring ho to yeh sahi hai
  await testCall('Agent', 'dial=Agent → Agent should ring FIRST');

  // Agar "Agent" se customer pehle ring ho, comment above and uncomment below:
  // await testCall('Customer', 'dial=Customer → Customer should ring FIRST (try if Agent failed)');
}

main();
