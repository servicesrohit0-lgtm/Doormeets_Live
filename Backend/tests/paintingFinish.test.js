const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildSimpleQuoteInputs } = require('../utils/paintingSimpleCalculator');
const PaintBrand = require('../models/PaintBrand');
const PaintColor = require('../models/PaintColor');

let mongod;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-finish-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('putty hath and wall colour are priced per wall from the rate card and the colour list', async () => {
  const brand = await PaintBrand.create({ name: 'Asian Paints', code: 'ASIAN', tiers: [{ name: 'Premium', ratePerSqft: 12 }] });
  const other = await PaintBrand.create({ name: 'Dulux', code: 'DULUX', tiers: [{ name: 'Premium', ratePerSqft: 14 }] });
  const sand = await PaintColor.create({ brandId: brand._id, name: 'Desert Sand', code: 'L123', hex: '#D7C4B0', ratePerSqft: 3 });
  const foreign = await PaintColor.create({ brandId: other._id, name: 'Dulux Blue', code: 'D9', ratePerSqft: 9 });
  const card = { puttySingleRate: 5, puttyDoubleRate: 9, deliveryCharge: 0, waterproofing: [], openingPaints: [] };

  const wall = (name, extra) => ({ name, width: 10, height: 10, paintingRequired: true, deductions: {}, ...extra });
  const out = await buildSimpleQuoteInputs([{
    name: 'Bedroom', scope: 'INTERIOR', brandId: brand._id, tierId: brand.tiers[0]._id,
    walls: [
      wall('Wall 1', { puttyCoats: 2, colorId: sand._id }),   // 100 sqft: putty 9 + colour 3 + paint 12
      wall('Wall 2', { puttyCoats: 1 }),                       // 100 sqft: putty 5 + paint 12
      wall('Wall 3', { colorId: foreign._id }),                // another brand's colour is ignored
      wall('Wall 4', { paintingRequired: false, puttyCoats: 2 }) // not painted: no putty either
    ]
  }], card);

  const lines = Object.fromEntries(out.additionalChargesInput.map((c) => [c.title, c.amount]));
  assert.strictEqual(lines['Putty – double hath'], 900);
  assert.strictEqual(lines['Putty – single hath'], 500);
  assert.strictEqual(lines['Colour – Desert Sand (L123)'], 300);
  assert.ok(!Object.keys(lines).some((t) => /Dulux Blue/.test(t)));
  assert.strictEqual(out.rooms[0].pricing.cost, 300 * 12, 'paint: 300 painted sqft x the tier rate');
  const w = out.rooms[0].walls;
  assert.strictEqual(w[0].puttyCost, 900); assert.strictEqual(w[0].colorCost, 300); assert.strictEqual(w[0].colorName, 'Desert Sand');
  assert.strictEqual(w[0].repairType, 'PUTTY');
  assert.strictEqual(w[2].colorName, ''); assert.strictEqual(w[3].puttyCost, 0);
  assert.strictEqual(out.categoryBreakdown.others, 900 + 500 + 300);
});

test('triple / 4+ hath putty, primer coats, seepage patches and the vendor add-ons are priced from the rate card', async () => {
  const brand = await PaintBrand.create({ name: 'Berger', code: 'BERGER', tiers: [{ name: 'Std', ratePerSqft: 10 }] });
  const rollerId = new mongoose.Types.ObjectId();
  const areaId = new mongoose.Types.ObjectId();
  const sealerId = new mongoose.Types.ObjectId();
  const card = {
    extraFinishes: [{ _id: sealerId, name: 'Sealer', singleRate: 3, doubleRate: 6, tripleRate: 9, isActive: true }],
    puttySingleRate: 5, puttyDoubleRate: 9, puttyTripleRate: 12, primerRate: 4, seepageRatePerSqft: 20, deliveryCharge: 0, waterproofing: [], openingPaints: [],
    vendorAddOns: [
      { _id: rollerId, name: 'Roller', price: 150, unit: 'FIXED', isActive: true },
      { _id: areaId, name: 'Masking', price: 2, unit: 'PER_SQFT', isActive: true },
      { _id: new mongoose.Types.ObjectId(), name: 'Hidden', price: 99, unit: 'FIXED', isActive: false }
    ]
  };
  const wall = (name, extra) => ({ name, width: 10, height: 10, paintingRequired: true, deductions: {}, ...extra });
  const out = await buildSimpleQuoteInputs([{
    name: 'Hall', scope: 'INTERIOR', brandId: brand._id, tierId: brand.tiers[0]._id,
    walls: [wall('W1', { puttyCoats: 3, primerCoats: 2, extraCoats: { [String(sealerId)]: 3 } }), wall('W2', { puttyCoats: 4 })]
  }], card, {
    seepage: [{ label: 'Bathroom wall', width: 4, height: 2.5 }, { width: 0, height: 3 }],
    addOns: [{ addOnId: String(rollerId), qty: 3 }, { addOnId: String(areaId), qty: 9 }, { addOnId: 'nope', qty: 1 }]
  });
  const lines = Object.fromEntries(out.additionalChargesInput.map((c) => [c.title, c.amount]));
  assert.strictEqual(lines['Putty – triple hath'], 1200, '3 hath = its own rate');
  assert.strictEqual(lines['Putty – 4 hath'], (12 + 5) * 100, '4 hath = 3-hath rate + the 1-hath rate');
  assert.strictEqual(lines['Primer – double hath'], 100 * 4 * 2);
  assert.strictEqual(lines['Sealer – triple hath'], 100 * 9, 'an admin-added finish is priced by hath like putty');
  assert.strictEqual(lines['Seepage treatment'], 10 * 20, '4 x 2.5 sq ft at the admin rate; the empty patch is dropped');
  assert.strictEqual(lines.Roller, 450, 'fixed add-on x quantity');
  assert.strictEqual(lines.Masking, 400, 'per-sqft add-on x the painted area (200 sq ft)');
  assert.ok(!lines.Hidden);
  assert.strictEqual(out.vendorExtras.seepage.length, 1);
  assert.strictEqual(out.vendorExtras.addOns.length, 2);
});
