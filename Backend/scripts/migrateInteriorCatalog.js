/**
 * One-off, safe to re-run: moves interior catalog data from the first version to the
 * library + ticking structure.
 *
 *   InteriorProduct.masterProductId           -> masterProductIds: [id]
 *   ConsultantProduct.interiorProductId (+qty) -> InteriorProduct.elements[] line, isInteriorElement
 *   first master product's categoryId          -> InteriorStorefrontConfig.consultationCategoryId
 *
 * Run: node scripts/migrateInteriorCatalog.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const InteriorMasterProduct = require('../models/InteriorMasterProduct');
const InteriorProduct = require('../models/InteriorProduct');
const ConsultantProduct = require('../models/ConsultantProduct');
const InteriorStorefrontConfig = require('../models/InteriorStorefrontConfig');

const run = async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  await mongoose.connect(uri);

  // 1. Single master product -> list
  const products = await InteriorProduct.find({ masterProductId: { $ne: null } });
  let movedMasters = 0;
  for (const p of products) {
    if (!(p.masterProductIds || []).some((id) => String(id) === String(p.masterProductId))) {
      p.masterProductIds = [...(p.masterProductIds || []), p.masterProductId];
      movedMasters += 1;
    }
    p.masterProductId = null;
    await p.save();
  }

  // 2. Elements tied to one product -> element lines on that product
  const oldElements = await ConsultantProduct.find({ interiorProductId: { $ne: null } });
  let movedElements = 0;
  for (const el of oldElements) {
    const product = await InteriorProduct.findById(el.interiorProductId);
    if (product && !product.elements.some((l) => String(l.elementId) === String(el._id))) {
      product.elements.push({
        elementId: el._id,
        quantity: el.quantity || 1,
        isOptional: !!el.isOptional,
        lineTitle: el.lineTitle || '',
        shortNote: el.shortNote || '',
        lineIcon: el.lineIcon || 'base'
      });
      await product.save();
      movedElements += 1;
    }
    el.isInteriorElement = true;
    el.interiorProductId = null;
    await el.save();
  }

  // 3. Consultation category setting
  const config = await InteriorStorefrontConfig.findOne({ key: 'default' });
  let settingSet = false;
  if (!config?.consultationCategoryId) {
    const master = await InteriorMasterProduct.findOne({ categoryId: { $ne: null } }).sort({ createdAt: 1 });
    if (master) {
      await InteriorStorefrontConfig.findOneAndUpdate(
        { key: 'default' },
        { $set: { consultationCategoryId: master.categoryId } },
        { upsert: true, setDefaultsOnInsert: true }
      );
      settingSet = true;
    }
  }

  console.log(`Products moved to masterProductIds: ${movedMasters}`);
  console.log(`Elements moved to product lines:    ${movedElements} (of ${oldElements.length})`);
  console.log(`Consultation category set:          ${settingSet ? 'yes' : 'no (already set or nothing to copy)'}`);
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
