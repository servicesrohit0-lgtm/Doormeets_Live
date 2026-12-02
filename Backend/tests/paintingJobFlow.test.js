const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * The painting work after the quotation, end to end against a real in-memory MongoDB:
 *
 *   vendor quotes a wall with a painted door (door paint priced from the rate card)
 *   -> sends it -> edits it again before the customer decides -> customer accepts with a start date
 *   -> job opened -> admin approves the quote and sets the advance -> advance recorded
 *   -> admin broadcasts with 3 visit days -> a vendor accepts (the other can no longer)
 *   -> painter added (masked Aadhaar) -> today's work reported -> completion code -> balance in cash
 */

const { createQuotation, updateQuotation, submitQuotation } = require('../controllers/vendorControllers/paintingQuotationController');
const { acceptConsultation, sendArrivalOtp, verifyArrivalOtp } = require('../controllers/vendorControllers/paintingConsultationController');
const { approveQuotation } = require('../controllers/adminControllers/paintingAdminController');
const { quoteAction } = require('../controllers/userControllers/paintingConsultationController');
const jobs = require('../controllers/paintingJobController');
const { confirmSite } = require('../controllers/vendorControllers/paintingSiteController');
const { todayKey } = require('../services/paintingJobService');

const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingQuotation = require('../models/PaintingQuotation');
const PaintingRateCard = require('../models/PaintingRateCard');
const PaintingJob = require('../models/PaintingJob');
const PaintBrand = require('../models/PaintBrand');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const Zone = require('../models/Zone');

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, { params = {}, body = {}, user, files, file, query = {} } = {}) => { const r = res(); await fn({ params, body, user, files, file, query }, r); return r; };
const ok = (r) => assert.strictEqual(r.statusCode, 200, JSON.stringify(r.body));
const superAdmin = { _id: new mongoose.Types.ObjectId(), id: new mongoose.Types.ObjectId(), role: 'SUPER_ADMIN', name: 'Boss', zoneScopeMode: 'all' };

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'painting-job-test' });
});
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('painting work: quote with door paint -> accept with date -> advance -> broadcast -> visits -> complete', async () => {
  const zone = await Zone.create({ name: 'Indore', coordinates: { type: 'Polygon', coordinates: [[[75, 22], [76, 22], [76, 23], [75, 23], [75, 22]]] } });
  const mk = (name) => Vendor.create({ name, phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`, approvalStatus: 'approved', isActive: true, zoneId: zone._id, zoneIds: [zone._id] });
  const surveyor = await mk('Survey Vendor');
  const painterA = await mk('Painter A');
  const painterB = await mk('Painter B');
  const customer = await User.create({ name: 'Priya', phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true });

  const brand = await PaintBrand.create({ name: 'Asian Paints', code: 'ASIAN', tiers: [{ name: 'Premium', ratePerSqft: 20 }] });
  const card = await PaintingRateCard.getCard();
  card.gstPercentage = 0;
  card.openingPaints = [{ name: 'Enamel', pricePerSqft: 30, isActive: true }];
  await card.save();
  const enamel = card.openingPaints[0]._id;

  const consultation = await PaintingConsultation.create({ userId: customer._id, userPhone: customer.phone, propertyType: '2BHK', zoneId: zone._id, address: { city: 'Indore' }, status: 'PENDING' });
  await call(acceptConsultation, { params: { id: consultation._id }, user: { id: surveyor._id } });
  await call(sendArrivalOtp, { params: { id: consultation._id }, user: { id: surveyor._id } });
  const otp = (await PaintingConsultation.findById(consultation._id)).tracking.arrivalOtp;
  ok(await call(verifyArrivalOtp, { params: { id: consultation._id }, user: { id: surveyor._id }, body: { otp } }));

  // 10x10 wall with a 3x7 door painted in Enamel: wall 100-21 = 79 sqft x ₹20 = 1580; door 21 x ₹30 = 630
  const rooms = [{ name: 'Bedroom', scope: 'INTERIOR', brandId: brand._id, tierId: brand.tiers[0]._id,
    walls: [{ name: 'Wall 1', width: 10, height: 10, paintingRequired: true, deductions: { doors: [{ width: 3, height: 7, paintId: enamel }], windows: [], cupboards: [] } }] }];
  const created = await call(createQuotation, { user: { id: surveyor._id }, body: { consultationId: consultation._id, rooms, discount: { type: 'NONE', value: 0 } } });
  assert.ok([200, 201].includes(created.statusCode), JSON.stringify(created.body));
  const qid = created.body.data._id;
  let q = await PaintingQuotation.findById(qid);
  const doorLine = (q.additionalCharges || []).find((c) => /Enamel/.test(c.title));
  assert.ok(doorLine, 'the door paint is a line on the quotation');
  assert.strictEqual(doorLine.amount, 630);
  assert.strictEqual(q.rooms[0].walls[0].deductions.doors[0].paintCost, 630);
  assert.strictEqual(q.summary.grandTotal, 1580 + 630);

  // the quotation goes out only after the surveyor has confirmed the site from the spot
  ok(await call(confirmSite, { params: { id: String(consultation._id) }, user: { id: String(surveyor._id) }, body: { lat: 22.7196, lng: 75.8577, accuracy: 20 } }));
  ok(await call(submitQuotation, { params: { id: qid }, user: { id: surveyor._id } }));
  // the vendor can still change it while the customer has not decided: drop the door paint
  rooms[0].walls[0].deductions.doors[0].paintId = null;
  ok(await call(updateQuotation, { params: { id: qid }, user: { id: surveyor._id }, body: { rooms, discount: { type: 'NONE', value: 0 } } }));
  ok(await call(submitQuotation, { params: { id: qid }, user: { id: surveyor._id } }));
  q = await PaintingQuotation.findById(qid);
  assert.strictEqual(q.status, 'SENT_TO_CUSTOMER');
  assert.strictEqual(q.summary.grandTotal, 1580, 'the revised quote is what the customer sees');

  // customer must give a start date
  const noDate = await call(quoteAction, { params: { id: consultation._id }, user: { id: customer._id }, body: { action: 'ACCEPT' } });
  assert.strictEqual(noDate.statusCode, 400);
  ok(await call(quoteAction, { params: { id: consultation._id }, user: { id: customer._id }, body: { action: 'ACCEPT', expectedStartDate: '2099-01-10', note: 'Morning please' } }));
  // after acceptance the survey vendor can no longer change it
  const late = await call(updateQuotation, { params: { id: qid }, user: { id: surveyor._id }, body: { rooms } });
  assert.strictEqual(late.statusCode, 400);

  let job = await PaintingJob.findOne({ consultationId: consultation._id });
  assert.ok(job, 'a job opens when the customer accepts');
  assert.strictEqual(job.status, 'AWAITING_APPROVAL');
  assert.strictEqual(job.totalAmount, 1580);
  assert.strictEqual(job.customerNote, 'Morning please');

  const tooMuch = await call(jobs.adminSetAdvance, { params: { id: job._id }, user: superAdmin, body: { amount: 99999 } });
  assert.strictEqual(tooMuch.statusCode, 400);
  ok(await call(jobs.adminSetAdvance, { params: { id: job._id }, user: superAdmin, body: { amount: 500 } }));
  job = await PaintingJob.findById(job._id);
  assert.strictEqual(job.status, 'ADVANCE_PENDING');
  assert.strictEqual(job.balance.amount, 1080);

  // cannot assign before the advance is in
  const early = await call(jobs.adminDispatch, { params: { id: job._id }, user: superAdmin, body: { mode: 'broadcast', startDate: '2099-01-10', numberOfVisits: 3, paintersPlanned: 2 } });
  assert.strictEqual(early.statusCode, 409);
  ok(await call(jobs.adminMarkPaid, { params: { id: job._id, kind: 'advance' }, user: superAdmin, body: { method: 'cash' } }));
  // assigning needs the quotation approved
  const unapproved = await call(jobs.adminDispatch, { params: { id: job._id }, user: superAdmin, body: { mode: 'broadcast', startDate: '2099-01-10', numberOfVisits: 3, paintersPlanned: 2 } });
  assert.strictEqual(unapproved.statusCode, 409);
  ok(await call(approveQuotation, { params: { id: qid }, user: { id: superAdmin.id } }));

  // broadcast, 3 visits from a Saturday skipping Sunday: 10 (Sat), 12 (Mon), 13 (Tue)
  ok(await call(jobs.adminDispatch, { params: { id: job._id }, user: superAdmin, body: { mode: 'broadcast', startDate: '2099-01-10', numberOfVisits: 3, skipSundays: true, paintersPlanned: 2 } }));
  job = await PaintingJob.findById(job._id);
  assert.strictEqual(job.status, 'OFFERED');
  assert.deepStrictEqual(job.visits.map((v) => v.dayKey), ['2099-01-10', '2099-01-12', '2099-01-13']);
  assert.ok(job.offeredVendorIds.length >= 2);

  const seenByB = await call(jobs.vendorList, { user: { id: painterB._id } });
  assert.ok(seenByB.body.data.some((j) => String(j._id) === String(job._id)), 'zone vendors see the broadcast');
  assert.strictEqual(seenByB.body.data[0].customerPhone, '', 'no customer phone on an offer');

  ok(await call(jobs.vendorAccept, { params: { id: job._id }, user: { id: painterA._id } }));
  const lateB = await call(jobs.vendorAccept, { params: { id: job._id }, user: { id: painterB._id } });
  assert.strictEqual(lateB.statusCode, 409, 'first to accept wins');

  // the work days are in 2099: move the first one to today so it can be reported
  ok(await call(jobs.adminReschedule, { params: { id: job._id }, user: superAdmin, body: { visitDates: [todayKey(), '2099-01-12', '2099-01-13'] } }));
  job = await PaintingJob.findById(job._id);
  const today = job.visits.find((v) => v.dayKey === todayKey());

  const detail = await call(jobs.vendorGet, { params: { id: job._id }, user: { id: painterA._id } });
  assert.ok(detail.body.tasks.includes('Paint – 1st coat'));
  assert.ok(!detail.body.tasks.some((t) => /putty|primer|waterproof/i.test(t)), 'only what the quotation contains can be ticked');
  assert.deepStrictEqual(detail.body.data.workAreas.map((r) => r.room), ['Bedroom'], 'only the rooms the vendor measured are listed');
  const badRoom = await call(jobs.vendorReport, { params: { id: job._id, visitId: job.visits[0]._id }, user: { id: painterA._id }, body: { tasks: '["Paint – 1st coat"]', areas: '[{"room":"Kitchen","wall":"Wall 1"}]' }, files: [{ path: 'https://x/p.webp' }] });
  assert.ok([400, 409].includes(badRoom.statusCode));
  const outside = await call(jobs.vendorReport, { params: { id: job._id, visitId: job.visits[0]._id }, user: { id: painterA._id }, body: { tasks: '["Putty – 1st coat"]', areas: '[{"room":"Bedroom"}]' }, files: [{ path: 'https://x/p.webp' }] });
  assert.ok([400, 409].includes(outside.statusCode));
  const noPainter = await call(jobs.vendorReport, { params: { id: job._id, visitId: today._id }, user: { id: painterA._id }, body: { tasks: '["Paint – 1st coat"]', areas: '[{"room":"Bedroom","wall":"Wall 1"}]' }, files: [{ path: 'https://x/p1.webp' }] });
  assert.strictEqual(noPainter.statusCode, 409, 'painters must be added first');

  const badAadhaar = await call(jobs.vendorAddPainter, { params: { id: job._id }, user: { id: painterA._id }, body: { name: 'Raju', phone: '9876543210', aadhaarNumber: '1234' }, file: { path: 'https://x/a.webp' } });
  assert.strictEqual(badAadhaar.statusCode, 400);
  const added = await call(jobs.vendorAddPainter, { params: { id: job._id }, user: { id: painterA._id }, body: { name: 'Raju', phone: '9876543210', aadhaarNumber: '1234 5678 9012' }, file: { path: 'https://x/a.webp' } });
  ok(added);
  assert.strictEqual(added.body.data.painters[0].aadhaarMasked, 'XXXX XXXX 9012');
  assert.strictEqual(added.body.data.painters[0].aadhaarNumber, undefined, 'the vendor never gets the full Aadhaar number back');

  const future = job.visits.find((v) => v.dayKey === '2099-01-12');
  const notYet = await call(jobs.vendorReport, { params: { id: job._id, visitId: future._id }, user: { id: painterA._id }, body: { tasks: '["Primer coat"]', areas: '[{"room":"Bedroom"}]' }, files: [{ path: 'https://x/p.webp' }] });
  assert.strictEqual(notYet.statusCode, 409, 'a future day cannot be reported');

  ok(await call(jobs.vendorReport, { params: { id: job._id, visitId: today._id }, user: { id: painterA._id }, body: { tasks: '["Paint – 1st coat","Paint – 2nd coat"]', areas: '[{"room":"Bedroom","wall":"Wall 1"}]', progressPercent: 40, paintersPresent: 2, note: 'Putty done' }, files: [{ path: 'https://x/p1.webp' }] }));
  job = await PaintingJob.findById(job._id);
  assert.strictEqual(job.status, 'IN_PROGRESS');

  const adminView = await call(jobs.adminGet, { params: { id: job._id }, user: superAdmin });
  ok(adminView);
  assert.strictEqual(adminView.body.data.progress.percent, 40);
  assert.strictEqual(adminView.body.data.workAreas[0].room, 'Bedroom');

  // the job cannot be completed while visit days are still to be done
  const tooEarly = await call(jobs.vendorRequestCompletion, { params: { id: job._id }, user: { id: painterA._id } });
  assert.strictEqual(tooEarly.statusCode, 409, 'every visit must be done first');
  await PaintingJob.updateOne({ _id: job._id }, { $set: { 'visits.$[].status': 'done' } });
  ok(await call(jobs.vendorRequestCompletion, { params: { id: job._id }, user: { id: painterA._id } }));
  const mine = await call(jobs.userList, { user: { id: customer._id } });
  const code = mine.body.data[0].completion.otp;
  assert.match(code, /^\d{4}$/, 'the customer sees the completion code');
  const wrong = await call(jobs.vendorVerifyCompletion, { params: { id: job._id }, user: { id: painterA._id }, body: { otp: '0000' === code ? '1111' : '0000' } });
  assert.strictEqual(wrong.statusCode, 400);
  ok(await call(jobs.vendorVerifyCompletion, { params: { id: job._id }, user: { id: painterA._id }, body: { otp: code } }));
  ok(await call(jobs.vendorCollectCash, { params: { id: job._id }, user: { id: painterA._id } }));
  job = await PaintingJob.findById(job._id);
  assert.strictEqual(job.status, 'COMPLETED');
  assert.strictEqual(job.balance.status, 'paid');
  assert.strictEqual(job.balance.method, 'cash');
});

test('default advance %: the job opens with the advance already due, so the customer can pay at once', async () => {
  const { openJobForAcceptedQuote } = require('../services/paintingJobService');
  const card = await PaintingRateCard.getCard();
  card.advancePercent = 20;
  await card.save();
  const customer = await User.create({ name: 'Ravi', phone: `7${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true });
  const consultation = await PaintingConsultation.create({ userId: customer._id, propertyType: '1BHK', status: 'QUOTE_ACCEPTED' });
  const quotation = await PaintingQuotation.create({ consultationId: consultation._id, status: 'SUBMITTED_TO_ADMIN', summary: { grandTotal: 10000 } });
  const job = await openJobForAcceptedQuote({ consultation, quotation, expectedStartDate: new Date(), userName: 'Ravi' });
  assert.strictEqual(job.status, 'ADVANCE_PENDING');
  assert.strictEqual(job.advance.amount, 2000);
  assert.strictEqual(job.balance.amount, 8000);
  const mine = await call(jobs.userList, { user: { id: customer._id } });
  assert.strictEqual(mine.body.data[0].status, 'ADVANCE_PENDING', 'the customer sees Pay advance');
  card.advancePercent = 0;
  await card.save();
});

test('admin can assign before the advance is paid (with confirmation); the customer can still pay it', async () => {
  const zone = await Zone.create({ name: 'Gondia', coordinates: { type: 'Polygon', coordinates: [[[80, 21], [81, 21], [81, 22], [80, 22], [80, 21]]] } });
  const vendor = await Vendor.create({ name: 'V', phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`, approvalStatus: 'approved', isActive: true, zoneId: zone._id });
  const customer = await User.create({ name: 'C', phone: `6${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true });
  const consultation = await PaintingConsultation.create({ userId: customer._id, propertyType: '1BHK', zoneId: zone._id, status: 'QUOTE_ACCEPTED' });
  const quotation = await PaintingQuotation.create({ consultationId: consultation._id, status: 'ADMIN_APPROVED', summary: { grandTotal: 5000 } });
  const job = await PaintingJob.create({ consultationId: consultation._id, quotationId: quotation._id, userId: customer._id, zoneId: zone._id, totalAmount: 5000, status: 'ADVANCE_PENDING', advance: { amount: 1000, status: 'pending' }, balance: { amount: 4000, status: 'none' } });
  const body = { mode: 'assign', vendorId: vendor._id, startDate: '2099-02-01', numberOfVisits: 2, paintersPlanned: 2 };
  const noConfirm = await call(jobs.adminDispatch, { params: { id: job._id }, user: superAdmin, body });
  assert.strictEqual(noConfirm.statusCode, 409);
  ok(await call(jobs.adminDispatch, { params: { id: job._id }, user: superAdmin, body: { ...body, assignBeforeAdvance: true } }));
  const after = await PaintingJob.findById(job._id);
  assert.strictEqual(after.status, 'OFFERED');
  assert.strictEqual(after.advance.status, 'pending');
  ok(await call(jobs.adminMarkPaid, { params: { id: job._id, kind: 'advance' }, user: superAdmin, body: { method: 'cash' } }));
  assert.strictEqual((await PaintingJob.findById(job._id)).status, 'OFFERED', 'paying the advance later does not undo the offer');
});
