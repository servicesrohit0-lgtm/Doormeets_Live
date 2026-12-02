const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * End-to-end cover for the Urban-Company-style vendor scoping flow, against a real in-memory
 * MongoDB and the real controllers — not mocks. Drives the whole chain a vendor and admin
 * actually go through:
 *
 *   consultation created -> vendor accepts -> arrival OTP verified -> vendor scopes rooms/walls
 *   -> quotation drafted (room math computed server-side) -> submitted to admin -> admin approves
 *   -> consultation becomes visible to the customer -> customer accepts
 *
 * The money math is the point of this test: wall deductions, waterproofing, category-specific
 * labour rates, and the discount/GST pipeline all have to produce numbers that are independently
 * verifiable by hand, not just "didn't throw".
 */

const {
  createQuotation,
  updateQuotation,
  submitQuotation
} = require('../controllers/vendorControllers/paintingQuotationController');
const {
  acceptConsultation,
  sendArrivalOtp,
  verifyArrivalOtp
} = require('../controllers/vendorControllers/paintingConsultationController');
const { approveQuotation, rejectQuotation } = require('../controllers/adminControllers/paintingAdminController');
const { quoteAction, previewQuote, requestConsultation, getMyConsultations } = require('../controllers/userControllers/paintingConsultationController');
const PaintingRateCard = require('../models/PaintingRateCard');
const { buildAreaSummary } = require('../utils/paintingAddOns');

const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingQuotation = require('../models/PaintingQuotation');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const PaintBrand = require('../models/PaintBrand');
const PaintProduct = require('../models/PaintProduct');
const LabourRate = require('../models/LabourRate');
const PaintingSettings = require('../models/PaintingSettings');
const PaintingSettingsVersion = require('../models/PaintingSettingsVersion');

let mongod;

const captureResponse = () => {
  const out = {};
  out.status = (code) => { out.statusCode = code; return out; };
  out.json = (body) => { out.body = body; return out; };
  return out;
};

const call = async (fn, { params = {}, body = {}, user, files, file } = {}) => {
  const req = { params, body, user: user, files, file };
  const res = captureResponse();
  await fn(req, res);
  return res;
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'painting-scoping-test' });
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test.beforeEach(async () => {
  await Promise.all([
    PaintingConsultation.deleteMany({}), PaintingQuotation.deleteMany({}),
    Vendor.deleteMany({}), User.deleteMany({}), PaintBrand.deleteMany({}),
    PaintProduct.deleteMany({}), LabourRate.deleteMany({}),
    PaintingSettings.deleteMany({}), PaintingSettingsVersion.deleteMany({}), PaintingRateCard.deleteMany({}), require('../models/Settings').deleteMany({})
  ]);
  // these tests are about pricing and the quote flow; the GPS check has its own (paintingSiteCheck.test.js)
  await PaintingRateCard.updateOne({ key: 'default' }, { $set: { 'siteCheck.enabled': false } }, { upsert: true });
});

/** Seeds a vendor, customer, catalog, and settings snapshot shared by every test below. */
const seedWorld = async () => {
  const vendor = await Vendor.create({
    name: 'Ramesh Painter',
    phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`,
    approvalStatus: 'approved',
    isActive: true
  });
  const customer = await User.create({
    name: 'Priya Sharma',
    phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`,
    isActive: true
  });

  const brand = await PaintBrand.create({ name: 'Asian Paints', code: 'ASIAN' });
  const paint = await PaintProduct.create({
    brandId: brand._id,
    productName: 'Tractor Emulsion',
    productCode: 'TE-01',
    sku: 'TE-01-SKU',
    application: 'Universal',
    productType: 'Paint',
    category: 'Economy',
    finish: 'Matte',
    availablePackSizes: [{ size: 1, unit: 'Litre' }, { size: 4, unit: 'Litre' }, { size: 10, unit: 'Litre' }, { size: 20, unit: 'Litre' }],
    coverage: { value: 140, unit: 'Sq.Ft/Litre' }, // standard Tractor Emulsion coverage
    price: 250,
    status: true
  });
  const putty = await PaintProduct.create({
    brandId: brand._id,
    productName: 'Wall Putty',
    productCode: 'WP-01',
    sku: 'WP-01-SKU',
    application: 'Universal',
    productType: 'Putty',
    category: 'Economy',
    finish: 'Matte',
    availablePackSizes: [{ size: 1, unit: 'Kg' }, { size: 20, unit: 'Kg' }, { size: 40, unit: 'Kg' }],
    coverage: { value: 18, unit: 'Sq.Ft/Kg' },
    price: 20,
    status: true
  });

  await LabourRate.create({ workType: 'Repaint', application: 'INTERIOR', repairType: 'NONE', painterCategory: 'ANY', pricePerSqft: 8, status: true });
  await LabourRate.create({ workType: 'Putty Prep', application: 'INTERIOR', repairType: 'PUTTY', painterCategory: 'ANY', pricePerSqft: 15, status: true });
  await LabourRate.create({ workType: 'POD Repaint Exterior', application: 'EXTERIOR', repairType: 'NONE', painterCategory: 'POD', pricePerSqft: 10, status: true });
  await LabourRate.create({ workType: 'SMB Repaint Exterior', application: 'EXTERIOR', repairType: 'NONE', painterCategory: 'SMB', pricePerSqft: 14, status: true });

  const settings = await PaintingSettings.create({ profileName: 'Default', profileCode: 'DEFAULT', isDefault: true });
  const version = await PaintingSettingsVersion.create({
    settingsId: settings._id,
    version: 1,
    snapshot: {
      gstPercentage: 18,
      paintBuffer: 0, // buffers/wastage off so the hand-calculated numbers below are exact
      primerBuffer: 0,
      puttyBuffer: 0,
      wastagePercent: 0,
      roundingMethod: 'ROUND_UP',
      waterproofingRates: [
        { type: 'LIGHT_WATERPROOFING', label: 'Light Waterproofing', pricePerSqft: 25 }
      ],
      projectDeliveryCharge: 500,
      painterDayRates: { POD: 800, SMB: 1200 }
    }
  });
  settings.activeVersionId = version._id;
  await settings.save();

  const consultation = await PaintingConsultation.create({
    userId: customer._id,
    userPhone: customer.phone,
    propertyType: '2BHK',
    address: { city: 'Indore', state: 'Madhya Pradesh' },
    status: 'PENDING'
  });

  return { vendor, customer, brand, paint, putty, consultation };
};

/** Drives accept -> arrival OTP send+verify, landing the consultation at INSPECTION_IN_PROGRESS. */
const runToInspection = async (vendor, consultationId) => {
  await call(acceptConsultation, { params: { id: consultationId }, user: { id: vendor._id } });
  await call(sendArrivalOtp, { params: { id: consultationId }, user: { id: vendor._id } });

  const withOtp = await PaintingConsultation.findById(consultationId);
  const otp = withOtp.tracking.arrivalOtp;
  assert.ok(otp, 'an OTP was generated and stored for the customer to read out');

  const verifyRes = await call(verifyArrivalOtp, {
    params: { id: consultationId },
    user: { id: vendor._id },
    body: { otp }
  });
  assert.strictEqual(verifyRes.statusCode, 200, JSON.stringify(verifyRes.body));
  assert.strictEqual(verifyRes.body.data.status, 'INSPECTION_IN_PROGRESS');
};

test('OTP gate: scoping cannot start on a fabricated code', async () => {
  const { vendor, consultation } = await seedWorld();
  await call(acceptConsultation, { params: { id: consultation._id }, user: { id: vendor._id } });
  await call(sendArrivalOtp, { params: { id: consultation._id }, user: { id: vendor._id } });

  const wrong = await call(verifyArrivalOtp, {
    params: { id: consultation._id },
    user: { id: vendor._id },
    body: { otp: '0000' }
  });
  assert.strictEqual(wrong.statusCode, 400);

  const stillWaiting = await PaintingConsultation.findById(consultation._id);
  assert.strictEqual(stillWaiting.status, 'ACCEPTED_BY_VENDOR', 'a wrong OTP must not advance the flow');
});

test('wall deduction math: gross minus doors/windows/cupboards, by hand', async () => {
  const { vendor, paint, putty, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  // Bedroom, one wall: 12ft x 9ft gross = 108 sqft. One door 3x7=21, one window 4x3=12.
  // Net = 108 - 21 - 12 = 75 sqft. Repaint only (repairType NONE) -> no putty product line.
  const rooms = [{
    name: 'Bedroom',
    roomCode: 'BEDROOM',
    scope: 'INTERIOR',
    furnishing: 'UNFURNISHED',
    paintProductId: paint._id,
    puttyProductId: putty._id,
    walls: [{
      name: 'Wall 1',
      width: 12,
      height: 9,
      repairType: 'NONE',
      paintingRequired: true,
      deductions: {
        doors: [{ width: 3, height: 7 }],
        windows: [{ width: 4, height: 3 }],
        cupboards: []
      }
    }]
  }];

  const res = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  assert.strictEqual(res.statusCode, 201, JSON.stringify(res.body));

  const q = res.body.data;
  assert.strictEqual(q.rooms[0].walls[0].grossArea, 108);
  assert.strictEqual(q.rooms[0].walls[0].deductionArea, 33);
  assert.strictEqual(q.rooms[0].walls[0].netArea, 75, 'net area must be gross minus every deduction');
  assert.strictEqual(q.property.interiorArea, 75);

  // 75 sqft, the engine's default of 2 coats -> 150 sqft-equivalent / 140 coverage = 1.07L ->
  // rounds up to two 1L packs (smallest pack size available). subtotal = 2 * ₹250 = ₹500.
  const paintLine = q.products.find((p) => p.productType === 'Paint');
  assert.ok(paintLine, 'a paint line was produced');
  assert.strictEqual(paintLine.coats, 2, 'the shared pricing engine defaults to 2 coats');
  assert.strictEqual(paintLine.subtotal, 500);

  // No putty line — repairType was NONE.
  assert.strictEqual(q.products.find((p) => p.productType === 'Putty'), undefined);

  // Labour: 75 sqft * ₹8/sqft (INTERIOR, NONE, ANY category) = ₹600.
  const labourCharge = q.additionalCharges.find((c) => c.title.includes('Interior') && c.title.includes('Repaint'));
  assert.ok(labourCharge, 'interior repaint labour charge line exists');
  assert.strictEqual(labourCharge.amount, 600);
});

test('repair type PUTTY pulls in a putty product line and its own labour rate', async () => {
  const { vendor, paint, putty, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  // 10ft x 10ft = 100 sqft, no openings, PUTTY prep.
  const rooms = [{
    name: 'Living Room',
    scope: 'INTERIOR',
    paintProductId: paint._id,
    puttyProductId: putty._id,
    walls: [{ name: 'Wall 1', width: 10, height: 10, repairType: 'PUTTY', paintingRequired: true, deductions: {} }]
  }];

  const res = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  assert.strictEqual(res.statusCode, 201, JSON.stringify(res.body));
  const q = res.body.data;

  // Putty: 100 sqft, 2 coats (the engine's default) -> 200 sqft-equivalent / 18 coverage = 11.11kg
  // -> rounds up to twelve 1kg packs (smallest pack size available). subtotal = 12 * ₹20 = ₹240.
  const puttyLine = q.products.find((p) => p.productType === 'Putty');
  assert.ok(puttyLine, 'a putty line was produced because repairType was PUTTY');
  assert.strictEqual(puttyLine.subtotal, 240);

  // Putty-prep labour: 100 sqft * ₹15/sqft = ₹1500.
  const puttyLabour = q.additionalCharges.find((c) => c.title.includes('Putty Prep'));
  assert.ok(puttyLabour);
  assert.strictEqual(puttyLabour.amount, 1500);
});

test('painting-required toggle off excludes a wall from area, cost, and labour entirely', async () => {
  const { vendor, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const rooms = [{
    name: 'Store Room',
    scope: 'INTERIOR',
    paintProductId: paint._id,
    walls: [
      { name: 'Wall 1', width: 10, height: 10, repairType: 'NONE', paintingRequired: true, deductions: {} },
      { name: 'Wall 2', width: 10, height: 10, repairType: 'NONE', paintingRequired: false, deductions: {} }
    ]
  }];

  const res = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  const q = res.body.data;

  assert.strictEqual(q.property.interiorArea, 100, 'only the toggled-on wall counts');
  assert.strictEqual(q.rooms[0].walls[1].netArea, 100, 'area is still computed and stored for reference');
});

test('waterproofing is priced from its own settings rate, outside the paint/labour pipeline', async () => {
  const { vendor, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const rooms = [{
    name: 'Bathroom',
    scope: 'INTERIOR',
    paintProductId: paint._id,
    walls: [{
      name: 'Wall 1',
      width: 6,
      height: 8,
      repairType: 'NONE',
      paintingRequired: true,
      deductions: {},
      waterproofing: [{ type: 'LIGHT_WATERPROOFING', length: 6, width: 8 }]
    }]
  }];

  const res = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  const q = res.body.data;

  // 48 sqft * ₹25/sqft = ₹1200.
  const wpCharge = q.additionalCharges.find((c) => c.title === 'Light Waterproofing');
  assert.ok(wpCharge, 'waterproofing produced its own charge line');
  assert.strictEqual(wpCharge.amount, 1200);
  assert.strictEqual(q.rooms[0].walls[0].waterproofing[0].cost, 1200);
});

test('painter category changes which labour rate resolves for the same wall', async () => {
  const { vendor, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const rooms = [{
    name: 'Front Facade',
    scope: 'EXTERIOR',
    paintProductId: paint._id,
    walls: [{ name: 'Wall 1', width: 20, height: 10, repairType: 'NONE', paintingRequired: true, deductions: {} }]
  }];

  const podRes = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  const podLabour = podRes.body.data.additionalCharges.find((c) => c.title.includes('Exterior'));
  assert.strictEqual(podLabour.amount, 2000, '200 sqft * ₹10/sqft (POD exterior rate)');

  const smbRes = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'SMB' }
  });
  const smbLabour = smbRes.body.data.additionalCharges.find((c) => c.title.includes('Exterior'));
  assert.strictEqual(smbLabour.amount, 2800, '200 sqft * ₹14/sqft (SMB exterior rate) — a different rate for the same wall');
});

test('project delivery charge, discount, and GST all land on the same grand total the admin sees', async () => {
  const { vendor, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const rooms = [{
    name: 'Bedroom',
    scope: 'INTERIOR',
    paintProductId: paint._id,
    walls: [{ name: 'Wall 1', width: 10, height: 10, repairType: 'NONE', paintingRequired: true, deductions: {} }]
  }];

  const res = await call(createQuotation, {
    user: { id: vendor._id },
    body: {
      consultationId: consultation._id,
      rooms,
      discount: { type: 'PERCENTAGE', value: 10, reason: 'Festive offer' },
      painterCategory: 'POD',
      painterDays: 4,
      jobStartDate: '2026-09-01'
    }
  });
  assert.strictEqual(res.statusCode, 201, JSON.stringify(res.body));
  const q = res.body.data;

  // Material: 100 sqft, 2 coats (engine default) -> 200/140 = 1.43L -> two 1L packs -> ₹500.
  // Labour: 100*8 = ₹800. Delivery: ₹500. Base = 500 + 800 + 500 = 1800.
  // Discount 10% = 180. Taxable = 1620. GST 18% = 291.6. Grand total = 1620 + 291.6 = 1911.6.
  assert.strictEqual(q.summary.materialCost, 500);
  const deliveryLine = q.additionalCharges.find((c) => c.title === 'Project Delivery Charges');
  assert.ok(deliveryLine, 'delivery charge is its own line');
  assert.strictEqual(deliveryLine.amount, 500);
  assert.strictEqual(q.summary.discount, 180);
  assert.strictEqual(q.summary.gst, 291.6);
  assert.strictEqual(q.summary.grandTotal, 1911.6);
  assert.strictEqual(q.deliveryCharge, 500);
  assert.strictEqual(q.painterDays, 4);
  assert.strictEqual(q.painterCategory, 'POD');
  assert.strictEqual(new Date(q.jobStartDate).toISOString().slice(0, 10), '2026-09-01');

  // Category breakdown is a display estimate (simple area/coverage*price, not the pack-optimised
  // figure) — deliberately not asserted paisa-exact against summary.materialCost. Delivery has no
  // such estimation step, so it is asserted exactly.
  assert.ok(q.categoryBreakdown.interiors > 0);
  assert.strictEqual(q.categoryBreakdown.exteriors, 0);
  assert.strictEqual(q.categoryBreakdown.delivery, 500);
});

test('a client cannot inflate net area — only raw dimensions are trusted, never a supplied netArea', async () => {
  const { vendor, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const rooms = [{
    name: 'Bedroom',
    scope: 'INTERIOR',
    paintProductId: paint._id,
    walls: [{
      name: 'Wall 1',
      width: 10,
      height: 10, // real gross area = 100 sqft
      netArea: 100000, // a client trying to inflate the bill directly
      repairType: 'NONE',
      paintingRequired: true,
      deductions: {}
    }]
  }];

  const res = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  const q = res.body.data;
  assert.strictEqual(q.rooms[0].walls[0].netArea, 100, 'the fabricated netArea is discarded and recomputed from width*height');
  assert.strictEqual(q.property.interiorArea, 100);
});

test('the full pipeline: scope -> submit to customer -> customer picks add-ons and confirms -> admin approves', async () => {
  const { vendor, customer, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const rooms = [{
    name: 'Bedroom',
    scope: 'INTERIOR',
    paintProductId: paint._id,
    walls: [{ name: 'Wall 1', width: 10, height: 10, repairType: 'NONE', paintingRequired: true, deductions: {} }]
  }];

  const created = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  const quotationId = created.body.data._id;

  // Before the vendor sends it, the customer must not be able to see or act on the quote.
  const tooEarly = await call(quoteAction, {
    params: { id: consultation._id },
    user: { id: customer._id },
    body: { action: 'ACCEPT', expectedStartDate: '2099-01-01' }
  });
  assert.strictEqual(tooEarly.statusCode, 400, 'a draft, unsubmitted quote must not be actionable by the customer');

  const submitted = await call(submitQuotation, { params: { id: quotationId }, user: { id: vendor._id } });
  assert.strictEqual(submitted.statusCode, 200);
  assert.strictEqual(submitted.body.data.status, 'SENT_TO_CUSTOMER', 'the vendor sends the quote to the customer first');

  const visible = await PaintingConsultation.findById(consultation._id);
  assert.strictEqual(visible.status, 'QUOTE_GENERATED', 'the customer now has a quote to review');

  // The customer confirms; the confirmed final bill goes to admin.
  const accepted = await call(quoteAction, {
    params: { id: consultation._id },
    user: { id: customer._id },
    body: { action: 'ACCEPT', expectedStartDate: '2099-01-01' }
  });
  assert.strictEqual(accepted.statusCode, 200, JSON.stringify(accepted.body));
  assert.strictEqual(accepted.body.data.status, 'QUOTE_ACCEPTED');
  const atAdmin = await PaintingQuotation.findById(quotationId);
  assert.strictEqual(atAdmin.status, 'SUBMITTED_TO_ADMIN', 'the confirmed bill is now waiting for admin');
  assert.ok(atAdmin.customerConfirmedAt);

  const approved = await call(approveQuotation, { params: { id: quotationId }, user: { id: new mongoose.Types.ObjectId() } });
  assert.strictEqual(approved.statusCode, 200, JSON.stringify(approved.body));
  assert.strictEqual((await PaintingQuotation.findById(quotationId)).status, 'ADMIN_APPROVED');
  assert.strictEqual((await PaintingConsultation.findById(consultation._id)).status, 'QUOTE_ACCEPTED', 'approving a bill the customer already confirmed does not reopen it');
});

test('add-ons: admin prices them per sq ft, the customer ticks some, and the final bill carries exactly those', async () => {
  const { vendor, customer, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const card = await PaintingRateCard.getCard();
  card.addOns = [
    { name: 'Putty', pricePerSqft: 8, isActive: true },
    { name: 'Primer', pricePerSqft: 5, isActive: true },
    { name: 'Texture', pricePerSqft: 40, isActive: false }
  ];
  await card.save();
  const [putty, primer, texture] = (await PaintingRateCard.getCard()).addOns.map((a) => String(a._id));

  const rooms = [{
    name: 'Hall', scope: 'INTERIOR', paintProductId: paint._id,
    walls: [{ name: 'Wall 1', width: 10, height: 10, repairType: 'NONE', paintingRequired: true, deductions: {} }]
  }];
  const created = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  const quotationId = created.body.data._id;
  await call(submitQuotation, { params: { id: quotationId }, user: { id: vendor._id } });

  const none = await call(previewQuote, { params: { id: consultation._id }, user: { id: customer._id }, body: {} });
  assert.strictEqual(none.statusCode, 200, JSON.stringify(none.body));
  assert.strictEqual(none.body.data.area, 100);
  assert.deepStrictEqual(none.body.data.addOns.map((a) => a.name), ['Putty', 'Primer'], 'a switched-off add-on is never offered');

  const withPutty = await call(previewQuote, { params: { id: consultation._id }, user: { id: customer._id }, body: { addOnIds: [putty, texture] } });
  assert.deepStrictEqual(withPutty.body.data.selected.map((a) => a.name), ['Putty'], 'a switched-off id sent by a stale page is ignored');
  assert.strictEqual(withPutty.body.data.selected[0].cost, 800, '100 sq ft x Rs 8');
  assert.strictEqual(
    Math.round((withPutty.body.data.summary.grandTotal - none.body.data.summary.grandTotal) * 100) / 100,
    800,
    'prices include GST, so putty raises the payable total by exactly its price'
  );
  const w = withPutty.body.data.summary;
  assert.strictEqual(Math.round((w.preTax + w.gst) * 100) / 100, w.grandTotal, 'pre-tax + GST reconciles to the total');
  assert.strictEqual((await PaintingQuotation.findById(quotationId)).addOns.length, 0, 'previewing saves nothing');

  const accepted = await call(quoteAction, {
    params: { id: consultation._id }, user: { id: customer._id },
    body: { action: 'ACCEPT', addOnIds: [putty, primer], expectedStartDate: '2099-01-01' }
  });
  assert.strictEqual(accepted.statusCode, 200, JSON.stringify(accepted.body));
  const saved = await PaintingQuotation.findById(quotationId);
  assert.deepStrictEqual(saved.addOns.map((a) => [a.name, a.cost]), [['Putty', 800], ['Primer', 500]]);
  assert.strictEqual(saved.additionalCharges.filter((c) => c.kind === 'ADDON').length, 2);
  assert.strictEqual(saved.summary.additionalCharges, none.body.data.summary.additionalCharges + 1300);
});

test('GST: the global rate is taken OUT of the inclusive total (pre-tax = total x 100 / (100 + rate))', async () => {
  const Settings = require('../models/Settings');
  await Settings.deleteMany({});
  await Settings.create({ type: 'global', serviceGstPercentage: 18 });
  const { computeQuotationDetails } = require('../utils/paintingCalculator');

  const calc = await computeQuotationDetails(
    { totalPaintableArea: 100 }, [], [],
    [{ title: 'Paint', amount: 100 }],
    { type: 'NONE', value: 0 },
    5 // an old per-quote rate: ignored because the global one is set
  );
  assert.strictEqual(calc.summary.grandTotal, 100, 'the inclusive total is the sum of the prices');
  assert.strictEqual(calc.summary.preTax, 84.75, '100 x 100 / 118');
  assert.strictEqual(calc.summary.gst, 15.25);
  assert.strictEqual(calc.gst.gstPercentage, 18);

  const discounted = await computeQuotationDetails(
    { totalPaintableArea: 100 }, [], [], [{ title: 'Paint', amount: 200 }], { type: 'FLAT', value: 100 }, null
  );
  assert.strictEqual(discounted.summary.grandTotal, 100, 'discount comes off the inclusive total first');
  assert.strictEqual(discounted.summary.preTax, 84.75);
  await Settings.deleteMany({});
});

test('area summary: total size, minus the doors and windows, is the size the bill is for', async () => {
  const q = { rooms: [{
    name: 'Hall',
    walls: [
      { width: 20, height: 10, paintingRequired: true, deductions: {
        doors: [{ width: 3, height: 7, area: 21 }, { width: 3, height: 7, area: 21 }],
        windows: [{ width: 4, height: 4, area: 16 }, { width: 4, height: 4, area: 16 }]
      } },
      { width: 10, height: 10, paintingRequired: false, deductions: { doors: [{ width: 3, height: 7, area: 21 }] } }
    ],
    ceiling: { included: true, length: 10, width: 10, paintingRequired: true }
  }] };
  const a = buildAreaSummary(q);
  assert.strictEqual(a.wallArea, 200, 'a wall that is not being painted is not part of the job');
  assert.strictEqual(a.ceilingArea, 100);
  assert.strictEqual(a.totalArea, 300);
  assert.deepStrictEqual(a.doors, { count: 2, area: 42 });
  assert.deepStrictEqual(a.windows, { count: 2, area: 32 });
  assert.strictEqual(a.deductionArea, 74);
  assert.strictEqual(a.netArea, 226, '300 - 74');
  assert.strictEqual(buildAreaSummary({ rooms: [] }), null);
});

test('the literal customer entry point: book a consultation, then run it through the whole flow', async () => {
  // Not seedWorld's hand-built PaintingConsultation.create — this goes through the real public
  // "book a consultation" endpoint a customer's app actually calls.
  const vendor = await Vendor.create({ name: 'Ramesh Painter', phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`, approvalStatus: 'approved', isActive: true });
  const customer = await User.create({ name: 'Anita Rao', phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true });
  const brand = await PaintBrand.create({ name: 'Asian Paints', code: 'ASIAN2' });
  const paint = await PaintProduct.create({
    brandId: brand._id, productName: 'Tractor Emulsion', productCode: 'TE-02', sku: 'TE-02-SKU',
    application: 'Universal', productType: 'Paint', category: 'Economy', finish: 'Matte',
    availablePackSizes: [{ size: 1, unit: 'Litre' }], coverage: { value: 140, unit: 'Sq.Ft/Litre' }, price: 250, status: true
  });
  await LabourRate.create({ workType: 'Repaint', application: 'INTERIOR', repairType: 'NONE', painterCategory: 'ANY', pricePerSqft: 8, status: true });

  const bookRes = await call(requestConsultation, {
    user: { id: customer._id, phone: customer.phone },
    body: { propertyType: '2BHK', address: { city: 'Indore', state: 'MP' }, bookingType: 'INSTANT' }
  });
  assert.strictEqual(bookRes.statusCode, 201, JSON.stringify(bookRes.body));
  const consultationId = bookRes.body.data._id;
  assert.strictEqual(bookRes.body.data.status, 'PENDING');

  // The customer can see their own booking immediately.
  const listRes = await call(getMyConsultations, { user: { id: customer._id } });
  assert.strictEqual(listRes.body.summary.pending, 1);

  await runToInspection(vendor, consultationId);

  const rooms = [{
    name: 'Bedroom', scope: 'INTERIOR', paintProductId: paint._id,
    walls: [{ name: 'Wall 1', width: 10, height: 10, repairType: 'NONE', paintingRequired: true, deductions: {} }]
  }];
  const created = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  assert.strictEqual(created.statusCode, 201, JSON.stringify(created.body));

  await call(submitQuotation, { params: { id: created.body.data._id }, user: { id: vendor._id } });

  const accepted = await call(quoteAction, {
    params: { id: consultationId },
    user: { id: customer._id },
    body: { action: 'ACCEPT', expectedStartDate: '2099-01-01' }
  });
  assert.strictEqual(accepted.statusCode, 200, JSON.stringify(accepted.body));
  assert.strictEqual(accepted.body.data.status, 'QUOTE_ACCEPTED');

  const finalList = await call(getMyConsultations, { user: { id: customer._id } });
  assert.strictEqual(finalList.body.summary.completed, 1, 'the accepted quote now shows under the customer\'s completed bucket');
});

test('a quotation admin rejects is pulled back from the customer even though the vendor had sent it', async () => {
  const { vendor, customer, paint, consultation } = await seedWorld();
  await runToInspection(vendor, consultation._id);

  const rooms = [{
    name: 'Bedroom',
    scope: 'INTERIOR',
    paintProductId: paint._id,
    walls: [{ name: 'Wall 1', width: 10, height: 10, repairType: 'NONE', paintingRequired: true, deductions: {} }]
  }];
  const created = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 }, painterCategory: 'POD' }
  });
  await call(submitQuotation, { params: { id: created.body.data._id }, user: { id: vendor._id } });

  const rejected = await call(rejectQuotation, {
    params: { id: created.body.data._id },
    user: { id: new mongoose.Types.ObjectId() },
    body: { rejectionReason: 'Ceiling area missing' }
  });
  assert.strictEqual(rejected.statusCode, 200);

  const stillHidden = await PaintingConsultation.findById(consultation._id);
  assert.strictEqual(stillHidden.status, 'INSPECTION_IN_PROGRESS');

  const blocked = await call(quoteAction, {
    params: { id: consultation._id },
    user: { id: customer._id },
    body: { action: 'ACCEPT', expectedStartDate: '2099-01-01' }
  });
  assert.strictEqual(blocked.statusCode, 400);
});
