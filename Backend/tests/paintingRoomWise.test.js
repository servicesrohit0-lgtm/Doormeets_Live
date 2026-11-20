const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildSimpleQuoteInputs } = require('../utils/paintingSimpleCalculator');
const PaintBrand = require('../models/PaintBrand');

/**
 * Finish per ROOM or per WALL, seepage + crack seal on the wall, and what each room costs / needs.
 */
let mongod;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-roomwise-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const card = {
  puttySingleRate: 5, puttyDoubleRate: 9, puttyTripleRate: 12, puttyPacks: [{ size: 1, unit: 'kg', coverageSqft: 20 }],
  primerRate: 4, seepageRatePerSqft: 10, crackSealPrice: 200, crackSealCoverageSqft: 50,
  deliveryCharge: 0, waterproofing: [], openingPaints: []
};
const wall = (name, extra) => ({ name, width: 10, height: 10, paintingRequired: true, paintCoats: 1, deductions: {}, ...extra });

test('room-wise: one finish for the whole room; wall-wise: each wall its own', async () => {
  const brand = await PaintBrand.create({ name: 'Brand A', code: 'BRA', tiers: [{ name: 'Std', ratePerSqft: 10, packs: [{ size: 1, unit: 'L', coverageSqft: 100 }] }] });
  const t = { brandId: brand._id, tierId: brand.tiers[0]._id, scope: 'INTERIOR' };
  const out = await buildSimpleQuoteInputs([
    // room 1: ROOM mode, 2 coats of putty for every wall (the walls' own values are ignored)
    { name: 'Hall', ...t, finishMode: 'ROOM', finish: { puttyCoats: 2, primerCoats: 0, paintCoats: 1 }, walls: [wall('W1', { puttyCoats: 0 }), wall('W2', { puttyCoats: 3 })], ceiling: { included: true, length: 10, width: 10, paintingRequired: true } },
    // room 2: WALL mode: wall 1 has 1 coat, wall 2 has none, wall 3 has 3 coats
    { name: 'Bedroom', ...t, finishMode: 'WALL', walls: [wall('W1', { puttyCoats: 1 }), wall('W2', { puttyCoats: 0 }), wall('W3', { puttyCoats: 3 })] }
  ], card);
  const [hall, bed] = out.rooms;
  assert.strictEqual(hall.finishMode, 'ROOM');
  assert.deepStrictEqual([...hall.walls.map((w) => w.puttyCoats), hall.ceiling.puttyCoats], [2, 2, 2], 'every wall and the ceiling follow the room');
  assert.strictEqual(hall.cost.putty, 3 * 100 * 9, '300 sq ft x 2 coats at 9');
  assert.deepStrictEqual(bed.walls.map((w) => w.puttyCoats), [1, 0, 3], 'wall-wise keeps each wall');
  assert.strictEqual(bed.cost.putty, 100 * 5 + 100 * 12);
  assert.strictEqual(bed.finishMode, 'WALL');
  const lines = Object.fromEntries(out.additionalChargesInput.map((c) => [c.title, c.amount]));
  assert.strictEqual(lines['Putty – 2 coats'], 2700);
  assert.strictEqual(lines['Putty – 1 coat'], 500);
  assert.strictEqual(lines['Putty – 3 coats'], 1200);
});

test('room-wise cost and material: each room reports what it costs and needs', async () => {
  const brand = await PaintBrand.create({ name: 'Brand B', code: 'BRB', tiers: [{ name: 'Lux', ratePerSqft: 20, packs: [{ size: 1, unit: 'L', coverageSqft: 100 }, { size: 500, unit: 'ml', coverageSqft: 50 }] }] });
  const t = { brandId: brand._id, tierId: brand.tiers[0]._id, scope: 'INTERIOR' };
  const out = await buildSimpleQuoteInputs([
    { name: 'Hall', ...t, walls: [wall('W1', { puttyCoats: 2 })] },
    { name: 'Kids', ...t, walls: [wall('W1', {}), wall('W2', {})] }
  ], card);
  const [hall, kids] = out.rooms;
  assert.strictEqual(hall.cost.paint, 100 * 20);
  assert.strictEqual(hall.cost.putty, 900);
  assert.strictEqual(hall.cost.total, 2900);
  assert.strictEqual(kids.cost.paint, 200 * 20);
  assert.strictEqual(kids.cost.putty, 0);
  assert.strictEqual(kids.cost.total, 4000);
  const mat = (room, g) => room.materialList.rows.find((r) => r.group === g);
  assert.strictEqual(mat(hall, 'paint').areaSqft, 100); assert.strictEqual(mat(hall, 'paint').quantity, 1);
  assert.strictEqual(mat(hall, 'putty').areaSqft, 200, '100 sq ft x 2 coats'); assert.strictEqual(mat(hall, 'putty').quantity, 10, '200 sq ft at 20 sq ft per kg');
  assert.strictEqual(mat(kids, 'paint').areaSqft, 200); assert.strictEqual(mat(kids, 'paint').quantity, 2);
  assert.strictEqual(mat(kids, 'putty'), undefined, 'a room without putty needs none');
  // the whole-quotation list is the sum of the rooms
  assert.strictEqual(out.materialList.rows.find((r) => r.group === 'paint').areaSqft, 300);
});

test('seepage on a wall: its size at the admin rate, plus the crack-seal area at price / coverage, in the bill and the room', async () => {
  const brand = await PaintBrand.create({ name: 'Brand C', code: 'BRC', tiers: [{ name: 'Std', ratePerSqft: 10 }] });
  const t = { brandId: brand._id, tierId: brand.tiers[0]._id, scope: 'INTERIOR' };
  const out = await buildSimpleQuoteInputs([
    { name: 'Bathroom', ...t, walls: [
      wall('W1', { seepage: { enabled: true, width: 4, height: 2.5, crackSealArea: 25 } }), // 10 sq ft patch, 25 sq ft of crack seal
      wall('W2', { seepage: { enabled: false, width: 99, height: 99, crackSealArea: 99 } }), // not ticked: ignored
      wall('W3', {})
    ] }
  ], card);
  const lines = Object.fromEntries(out.additionalChargesInput.map((c) => [c.title, c.amount]));
  assert.strictEqual(lines['Seepage treatment'], 10 * 10, '10 sq ft at ₹10');
  assert.strictEqual(lines['Crack seal'], 25 * (200 / 50), '₹200 per 50 sq ft = ₹4 per sq ft');
  const w1 = out.rooms[0].walls[0];
  assert.strictEqual(w1.seepage.cost, 100); assert.strictEqual(w1.seepage.crackSealCost, 100); assert.strictEqual(w1.seepage.area, 10);
  assert.strictEqual(out.rooms[0].walls[1].seepage, undefined);
  assert.strictEqual(out.rooms[0].cost.seepage, 100); assert.strictEqual(out.rooms[0].cost.crackSeal, 100);
  const seal = out.rooms[0].materialList.rows.find((r) => r.group === 'crackseal');
  assert.ok(seal && seal.unit === 'pack' && seal.quantity === 1, '25 sq ft of crack seal = 1 pack of 50 sq ft');
});
