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
  const Zone = require('./models/Zone');
  const { findZoneByLocation } = require('./services/zoneService');

  const dewasZone = await Zone.findOne({ name: 'dewas' }).lean();
  console.log('Full "dewas" zone polygon coordinates:');
  console.log(JSON.stringify(dewasZone.coordinates.coordinates, null, 2));

  // Well-known real-world reference points
  const points = {
    'Real Indore city center (Rajwada)': { lat: 22.7196, lng: 75.8577 },
    'Real Dewas town center': { lat: 22.9676, lng: 76.0534 },
  };

  for (const [label, p] of Object.entries(points)) {
    const matched = await findZoneByLocation(p.lat, p.lng);
    console.log(`${label} (${p.lat}, ${p.lng}) -> resolves to zone: ${matched ? matched.name : 'NONE (outside all zones)'}`);
  }

  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
