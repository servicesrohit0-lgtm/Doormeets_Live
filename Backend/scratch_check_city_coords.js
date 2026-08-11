const fs = require('fs');
const mongoose = require('mongoose');
const envContent = fs.readFileSync('.env', 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const parts = line.split('=');
  if (parts.length >= 2) env[parts[0].trim()] = parts.slice(1).join('=').trim().replace(/^['"\r]|['"\r]$/g, '');
});
async function run() {
  await mongoose.connect(env.MONGODB_URI);
  const City = require('./models/City');
  const indore = await City.findOne({ name: 'Indore' }).lean();
  console.log('Indore city doc:', JSON.stringify(indore, null, 2));

  const { findZoneByLocation } = require('./services/zoneService');
  if (indore && indore.lat && indore.lng) {
    const matched = await findZoneByLocation(indore.lat, indore.lng);
    console.log(`Indore city's stored coords (${indore.lat}, ${indore.lng}) -> resolves to zone:`, matched ? matched.name : 'NONE');
  } else if (indore && indore.location) {
    console.log('location field:', indore.location);
  }
  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
