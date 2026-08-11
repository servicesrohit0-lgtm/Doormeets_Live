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
  const Zone = require('./models/Zone');
  const Category = require('./models/Category');

  const cities = await City.find({}).select('name isActive').lean();
  console.log('All cities:', cities.map(c => `${c.name} (${c._id}) active=${c.isActive}`).join('\n  '));

  const zones = await Zone.find({}).select('name coordinates').lean();
  console.log('\nZone polygons (first coord pair each):');
  zones.forEach(z => console.log(`  ${z.name}: ${JSON.stringify(z.coordinates?.coordinates?.[0]?.[0])}`));

  const cats = await Category.find({ title: { $in: ['test category', 'test Category Box'] } }).lean();
  cats.forEach(c => {
    console.log(`\n--- "${c.title}" ---`);
    console.log('zoneIds:', c.zoneIds);
    console.log('isGroupCategory:', c.isGroupCategory);
    console.log('mappedCategories:', c.mappedCategories);
  });

  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
