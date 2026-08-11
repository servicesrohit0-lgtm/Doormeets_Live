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
  const Category = require('./models/Category');
  const Zone = require('./models/Zone');

  const zones = await Zone.find({}).select('name isActive').lean();
  console.log('All zones:', zones.map(z => `${z.name} (${z._id}) active=${z.isActive}`).join('\n  '));

  const dewas = zones.find(z => /dewas/i.test(z.name));
  const indore = zones.find(z => /indore/i.test(z.name));
  console.log('\nDewas zone:', dewas);
  console.log('Indore zone:', indore);

  // Most recently created categories
  const recentCats = await Category.find({}).select('title slug zoneIds cityIds status createdAt isGroupCategory mappedCategories').sort({ createdAt: -1 }).limit(10).lean();
  console.log('\nRecent categories:');
  recentCats.forEach(c => {
    console.log(`- "${c.title}" (${c._id}) status=${c.status} zoneIds=${JSON.stringify((c.zoneIds||[]).map(String))} cityIds=${JSON.stringify((c.cityIds||[]).map(String))} isGroupCategory=${c.isGroupCategory} createdAt=${c.createdAt}`);
  });

  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
