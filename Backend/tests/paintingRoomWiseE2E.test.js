const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingRateCard = require('../models/PaintingRateCard');
const PaintingQuotation = require('../models/PaintingQuotation');
const PaintBrand = require('../models/PaintBrand');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const { createQuotation, updateQuotation, getExtras } = require('../controllers/vendorControllers/paintingQuotationController');
const adminPainting = require('../controllers/adminControllers/paintingController');
const { getMyConsultations } = require('../controllers/userControllers/paintingConsultationController');

/**
 * End to end: admin sets seepage + crack seal -> the vendor sees the rates -> prices a quotation with one room finished
 * room-wise and one wall-wise, with seepage ticked on a wall -> everything is saved on the quotation and its rooms.
 */
let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-room-e2e' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('room-wise + wall-wise finish, seepage and crack seal: saved on the quotation, refreshed on edit', async () => {
  const vendor = await Vendor.create({ name: 'Painter', phone: ph(), approvalStatus: 'approved', isActive: true });
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const consultation = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, status: 'INSPECTION_IN_PROGRESS', propertyType: '2BHK', address: { fullAddress: 'x', city: 'Indore' } });
  const brand = await PaintBrand.create({ name: 'E2E Paints', code: 'E2EP', tiers: [{ name: 'Lux', ratePerSqft: 20, packs: [{ size: 1, unit: 'L', coverageSqft: 300 }, { size: 500, unit: 'ml', coverageSqft: 200 }] }] });

  // admin: seepage and crack seal (₹200 per 50 sq ft), putty rates and coverage
  const set = res();
  await adminPainting.updateRateCard({ body: { seepageRatePerSqft: 10, crackSealPrice: 200, crackSealCoverageSqft: 50, puttySingleRate: 5, puttyDoubleRate: 9, puttyTripleRate: 12, puttyPacks: [{ size: 1, unit: 'kg', coverageSqft: 20 }] }, user: {} }, set);
  assert.strictEqual(set.body.success, true, JSON.stringify(set.body));
  assert.strictEqual(set.body.data.crackSealCoverageSqft, 50);

  // vendor: sees the rates he needs on the wall
  const ex = res();
  await getExtras({ user: { id: vendor._id } }, ex);
  assert.strictEqual(ex.body.data.seepageRatePerSqft, 10);
  assert.deepStrictEqual(ex.body.data.crackSeal, { price: 200, coverageSqft: 50 });

  const t = { scope: 'INTERIOR', brandId: String(brand._id), tierId: String(brand.tiers[0]._id) };
  const wall = (name, extra) => ({ name, width: 25, height: 20, paintingRequired: true, deductions: {}, ...extra });
  const rooms = [
    { name: 'Hall', ...t, finishMode: 'ROOM', finish: { puttyCoats: 2, paintCoats: 1 }, walls: [wall('W1', { paintCoats: 1 })] },                          // 500 sq ft
    { name: 'Bathroom', ...t, finishMode: 'WALL', walls: [wall('W1', { width: 10, height: 10, paintCoats: 1, puttyCoats: 1, seepage: { enabled: true, width: 4, height: 2.5, crackSealArea: 25 } })] }
  ];
  const created = res();
  await createQuotation({ user: { id: vendor._id }, body: { consultationId: String(consultation._id), rooms, discount: { type: 'NONE', value: 0 } } }, created);
  assert.ok([200, 201].includes(created.statusCode), JSON.stringify(created.body));
  const q = await PaintingQuotation.findOne({ consultationId: consultation._id });
  const [hall, bath] = q.rooms;

  assert.strictEqual(hall.finishMode, 'ROOM');
  assert.strictEqual(hall.walls[0].puttyCoats, 2, 'the wall follows the room setting');
  assert.strictEqual(hall.cost.putty, 500 * 9);
  assert.strictEqual(hall.cost.paint, 500 * 20);
  const hallPaint = hall.materialList.rows.find((r) => r.group === 'paint');
  assert.strictEqual(hallPaint.quantity, 1.5, '500 sq ft: one 1 L tin + one 500 ml tin');
  assert.strictEqual(hall.materialList.rows.find((r) => r.group === 'putty').quantity, 50, '1000 sq ft of putty coats at 20 sq ft per kg');

  assert.strictEqual(bath.finishMode, 'WALL');
  assert.strictEqual(bath.walls[0].seepage.cost, 100); assert.strictEqual(bath.walls[0].seepage.crackSealCost, 100);
  assert.strictEqual(bath.cost.seepage, 100); assert.strictEqual(bath.cost.crackSeal, 100);
  assert.strictEqual(bath.cost.total, 100 * 20 + 100 * 5 + 100 + 100);
  const titles = q.additionalCharges.map((c) => c.title);
  assert.ok(titles.includes('Seepage treatment') && titles.includes('Crack seal') && titles.includes('Putty – 2 coats'), titles.join(' | '));
  const total = q.additionalCharges.reduce((s, c) => s + c.amount, 0);
  assert.strictEqual(total, hall.cost.total + bath.cost.total, 'the bill is the sum of the rooms');

  // the customer gets the quotation and its rooms, never the material needed for them
  const mine = res();
  await getMyConsultations({ user: { id: user._id } }, mine);
  const customerCopy = JSON.parse(JSON.stringify(mine.body.data[0].quotationId));
  assert.strictEqual(customerCopy.rooms.length, 2);
  assert.strictEqual(customerCopy.rooms[0].cost.paint, 500 * 20);
  for (const key of ['materialList', 'materials', 'products', 'versions', 'labourSummary']) assert.ok(!(key in customerCopy), `${key} must not reach the customer`);
  assert.ok(customerCopy.rooms.every((r) => !('materialList' in r)), 'no per-room material list either');
  assert.ok((await PaintingQuotation.findById(q._id)).materialList.rows.length, 'the painter and admin still have it');

  // edit: switch the hall to wall-wise and drop the seepage
  rooms[0].finishMode = 'WALL'; rooms[0].walls[0].puttyCoats = 0;
  rooms[1].walls[0].seepage.enabled = false;
  const edited = res();
  await updateQuotation({ user: { id: vendor._id }, params: { id: String(q._id) }, body: { rooms, discount: { type: 'NONE', value: 0 } } }, edited);
  assert.ok([200, 201].includes(edited.statusCode), JSON.stringify(edited.body));
  const q2 = await PaintingQuotation.findById(q._id);
  assert.strictEqual(q2.rooms[0].finishMode, 'WALL');
  assert.strictEqual(q2.rooms[0].cost.putty, 0);
  assert.strictEqual(q2.rooms[1].cost.seepage, 0);
  assert.ok(!q2.additionalCharges.some((c) => c.title === 'Seepage treatment' || c.title === 'Crack seal'), 'unticked seepage is not billed');
});
