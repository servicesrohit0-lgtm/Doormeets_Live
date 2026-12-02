const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * The GPS check of painting work: the survey vendor confirms the site once, a report from elsewhere
 * holds the vendor advance and alerts admin, and admin can accept it, move the site or reset it.
 */

const siteCheck = require('../utils/paintingSiteCheck');
const vendorSite = require('../controllers/vendorControllers/paintingSiteController');
const adminSite = require('../controllers/adminControllers/paintingSiteController');
const payoutRules = require('../controllers/adminControllers/paintingPayoutRulesController');
const jobs = require('../controllers/paintingJobController');
const { submitQuotation } = require('../controllers/vendorControllers/paintingQuotationController');
const userConsultations = require('../controllers/userControllers/paintingConsultationController');
const { todayKey, dateOfKey } = require('../services/paintingJobService');

const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingQuotation = require('../models/PaintingQuotation');
const PaintingRateCard = require('../models/PaintingRateCard');
const PaintingJob = require('../models/PaintingJob');
const Booking = require('../models/Booking');
const Vendor = require('../models/Vendor');
const User = require('../models/User');

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, { params = {}, body = {}, user, files, query = {} } = {}) => { const r = res(); await fn({ params, body, user, files, query }, r); return r; };
const ok = (r) => assert.ok([200, 201].includes(r.statusCode), JSON.stringify(r.body));
const admin = { _id: new mongoose.Types.ObjectId(), id: new mongoose.Types.ObjectId(), role: 'SUPER_ADMIN', name: 'Boss', zoneScopeMode: 'all' };
const phone = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

const SITE = { lat: 22.7196, lng: 75.8577 };
const NEAR = { lat: 22.7205, lng: 75.8577 };  // about 100 m
const FAR = { lat: 22.7466, lng: 75.8577 };   // about 3 km

test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-site-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('distance rules: near, far, GPS error allowance, nothing to compare', () => {
  const at = (p, accuracy = 10) => siteCheck.judge({ site: SITE, point: { ...p, accuracy }, radiusM: 300 });
  assert.strictEqual(at(NEAR).status, 'ok');
  assert.strictEqual(at(FAR).status, 'far');
  assert.ok(Math.abs(at(FAR).distanceM - 3002) < 20);
  const edge = { lat: 22.7196 + 400 / 111195, lng: 75.8577 }; // 400 m
  assert.strictEqual(at(edge, 10).status, 'far');
  assert.strictEqual(at(edge, 120).status, 'ok', 'a weak signal gets the benefit of the doubt');
  assert.strictEqual(at(FAR, 100000).status, 'far', 'but only so much of it');
  assert.strictEqual(siteCheck.judge({ site: SITE, point: null }).status, 'missing');
  assert.strictEqual(siteCheck.judge({ site: {}, point: { ...NEAR } }).status, 'no_site');
  assert.strictEqual(siteCheck.readPoint('', ''), null);
  assert.strictEqual(siteCheck.readPoint(0, 0), null);
  assert.strictEqual(siteCheck.readPoint(120, 75), null);
});

test('admin can type coordinates or paste a Google Maps link', () => {
  const want = { lat: 22.7196, lng: 75.8577, accuracy: null };
  [
    '22.7196, 75.8577',
    '22.7196 75.8577',
    '(22.7196, 75.8577)',
    'https://www.google.com/maps?q=22.7196,75.8577',
    'https://www.google.com/maps/search/?api=1&query=22.7196%2C75.8577',
    'https://www.google.com/maps/@22.7196,75.8577,17z',
    'https://www.google.com/maps/place/Home/@22.70,75.80,15z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d22.7196!4d75.8577'
  ].forEach((text) => assert.deepStrictEqual(siteCheck.parseLocationText(text), want, text));
  ['', 'Indore', 'https://maps.app.goo.gl/abc123', '500, 900'].forEach((text) => assert.strictEqual(siteCheck.parseLocationText(text), null, text));
});

const setup = async ({ advancePercent = 30, pin = SITE } = {}) => {
  const card = await PaintingRateCard.getCard();
  card.set('payoutRules.vendorAdvancePercent', advancePercent);
  card.set('siteCheck.enabled', true);
  card.set('siteCheck.radiusM', 300);
  await card.save();
  const vendor = await Vendor.create({ name: 'Painter', phone: phone(), approvalStatus: 'approved', isActive: true });
  const customer = await User.create({ name: 'Cust', phone: phone(), isActive: true });
  const bookingId = new mongoose.Types.ObjectId();
  await Booking.collection.insertOne({ _id: bookingId, userId: customer._id, bookingNumber: `BK-${bookingId}`, address: { addressLine1: 'Home', ...(pin || {}) } });
  const consultation = await PaintingConsultation.create({ userId: customer._id, propertyType: '1BHK', status: 'INSPECTION_IN_PROGRESS', vendorId: vendor._id, bookingId });
  return { vendor, customer, consultation };
};

const asVendor = (vendor) => ({ id: String(vendor._id) });

test('the vendor confirms the site once; the first send needs it; the customer never sees it', async () => {
  const { vendor, customer, consultation } = await setup();
  const params = { id: String(consultation._id) };
  const quotation = await PaintingQuotation.create({ consultationId: consultation._id, customerId: customer._id, vendorId: vendor._id, status: 'DRAFT', summary: { grandTotal: 1000 } });

  const before = await call(vendorSite.getSite, { params, user: asVendor(vendor) });
  assert.strictEqual(before.body.data.required, true);
  const blocked = await call(submitQuotation, { params: { id: String(quotation._id) }, user: asVendor(vendor) });
  assert.strictEqual(blocked.statusCode, 400);
  assert.strictEqual(blocked.body.code, 'SITE_NOT_CONFIRMED');

  const stranger = await call(vendorSite.confirmSite, { params, user: { id: String(new mongoose.Types.ObjectId()) }, body: { ...SITE, accuracy: 10 } });
  assert.strictEqual(stranger.statusCode, 404);
  const noPoint = await call(vendorSite.confirmSite, { params, user: asVendor(vendor), body: {} });
  assert.strictEqual(noPoint.statusCode, 400);
  const weak = await call(vendorSite.confirmSite, { params, user: asVendor(vendor), body: { ...SITE, accuracy: 2000 } });
  assert.strictEqual(weak.statusCode, 400);
  ok(await call(vendorSite.confirmSite, { params, user: asVendor(vendor), body: { ...SITE, accuracy: 15 } }));
  const again = await call(vendorSite.confirmSite, { params, user: asVendor(vendor), body: { ...FAR, accuracy: 15 } });
  assert.strictEqual(again.statusCode, 409, 'only admin can change it');
  assert.strictEqual((await PaintingConsultation.findById(consultation._id)).siteLocation.lat, SITE.lat);

  ok(await call(submitQuotation, { params: { id: String(quotation._id) }, user: asVendor(vendor) }));
  const mine = await call(userConsultations.getMyConsultations, { user: { id: String(customer._id) } });
  assert.strictEqual(mine.body.data[0].siteLocation, undefined);
});

test('a quotation already with the customer, or the check switched off, is never blocked', async () => {
  const { vendor, customer, consultation } = await setup();
  const shared = await PaintingQuotation.create({ consultationId: consultation._id, customerId: customer._id, vendorId: vendor._id, status: 'DRAFT', customerSharedAt: new Date(), summary: { grandTotal: 1000 } });
  const view = await call(vendorSite.getSite, { params: { id: String(consultation._id) }, user: asVendor(vendor) });
  assert.strictEqual(view.body.data.required, false);
  ok(await call(submitQuotation, { params: { id: String(shared._id) }, user: asVendor(vendor) }));

  const second = await setup();
  ok(await call(payoutRules.savePayoutRules, { user: admin, body: { locationCheck: false } }));
  const draft = await PaintingQuotation.create({ consultationId: second.consultation._id, customerId: second.customer._id, vendorId: second.vendor._id, status: 'DRAFT', summary: { grandTotal: 1000 } });
  ok(await call(submitQuotation, { params: { id: String(draft._id) }, user: asVendor(second.vendor) }));
});

test('admin switches the check on or off and sets the distance', async () => {
  await setup();
  const saved = await call(payoutRules.savePayoutRules, { user: admin, body: { locationCheck: true, locationRadiusM: 500 } });
  ok(saved);
  assert.strictEqual(saved.body.data.locationRadiusM, 500);
  assert.strictEqual(saved.body.data.vendorAdvancePercent, 30, 'other settings stay');
  for (const body of [{ locationRadiusM: 10 }, { locationRadiusM: 9000 }, { locationRadiusM: 300.5 }, { locationCheck: 'yes' }]) {
    assert.strictEqual((await call(payoutRules.savePayoutRules, { user: admin, body })).statusCode, 400, JSON.stringify(body));
  }
});

const runningJob = async ({ site = SITE, days = 2 } = {}) => {
  const base = await setup();
  const { vendor, customer, consultation } = base;
  if (site) await PaintingConsultation.updateOne({ _id: consultation._id }, { $set: { siteLocation: { ...site, confirmedAt: new Date(), confirmedBy: 'vendor', vendorId: vendor._id } } });
  const quotation = await PaintingQuotation.create({
    consultationId: consultation._id, status: 'ADMIN_APPROVED', summary: { grandTotal: 10000 }, labourSummary: { total: 10000 },
    rooms: [{ name: 'Bedroom', sqft: 100, walls: [{ name: 'Wall 1', width: 10, height: 10, netArea: 100, paintingRequired: true, paintCoats: 2 }] }]
  });
  const visits = Array.from({ length: days }, (_, i) => {
    const key = i === 0 ? todayKey() : `2020-01-0${i}`;
    return { date: dateOfKey(key), dayKey: key, status: 'scheduled' };
  });
  const job = await PaintingJob.create({
    consultationId: consultation._id, quotationId: quotation._id, userId: customer._id, vendorId: vendor._id, totalAmount: 10000, labourAmount: 10000,
    status: 'SCHEDULED', visits, painters: [{ name: 'Raju', phone: '9876543210', aadhaarNumber: '123456789012' }],
    advance: { amount: 5000, status: 'paid', method: 'online' }, balance: { amount: 5000, status: 'none' }
  });
  return { ...base, job };
};

const report = (job, vendor, point, visit = 0) => call(jobs.vendorReport, {
  params: { id: String(job._id), visitId: String(job.visits[visit]._id) },
  user: asVendor(vendor),
  body: {
    tasks: '["Paint – 1st coat"]', areas: '[{"room":"Bedroom","wall":"Wall 1"}]', progressPercent: 40,
    ...(point ? { geoLat: String(point.lat), geoLng: String(point.lng), geoAccuracy: '20' } : {})
  },
  files: [{ path: 'https://x/p.webp' }]
});
const advanceOf = async (job) => (await PaintingJob.findById(job._id)).vendorAdvance?.amount || 0;

test('a report from the site releases the advance, and editing it later from home changes nothing', async () => {
  const { vendor, job } = await runningJob();
  const first = await report(job, vendor, NEAR);
  ok(first);
  assert.strictEqual(first.body.locationFlag, false);
  assert.ok(await advanceOf(job) > 0);
  const edit = await report(job, vendor, FAR);
  assert.strictEqual(edit.body.locationFlag, false);
  assert.strictEqual((await PaintingJob.findById(job._id)).visits[0].report.geo.status, 'ok');
});

test('a report from elsewhere holds the advance until admin accepts it; location stays private', async () => {
  const { vendor, customer, job, consultation } = await runningJob();
  const saved = await report(job, vendor, FAR);
  ok(saved);
  assert.strictEqual(saved.body.locationFlag, true);
  assert.match(saved.body.message, /did not match/);
  assert.strictEqual(await advanceOf(job), 0, 'held');
  let fresh = await PaintingJob.findById(job._id);
  assert.strictEqual(fresh.visits[0].report.geo.status, 'far');
  assert.ok(fresh.visits[0].report.geo.distanceM > 2900);

  // a second day from the site does not lift the hold on the first
  ok(await report(job, vendor, NEAR, 1));
  assert.strictEqual(await advanceOf(job), 0);

  const detail = await call(jobs.vendorGet, { params: { id: String(job._id) }, user: asVendor(vendor) });
  assert.strictEqual(detail.body.data.advanceHeld, true);
  const seen = detail.body.data.visits.find((v) => v.dayKey === todayKey()).report;
  assert.strictEqual(seen.geo, undefined);
  assert.strictEqual(seen.locationFlag, true);
  const forUser = await call(jobs.userList, { user: { id: String(customer._id) } });
  forUser.body.data.find((j) => String(j._id) === String(job._id)).visits.forEach((v) => {
    assert.strictEqual(v.report?.geo, undefined);
    assert.strictEqual(v.report?.locationFlag, undefined);
  });

  const view = await call(adminSite.getSite, { params: { consultationId: String(consultation._id) }, user: admin });
  assert.strictEqual(view.body.data.job.flagged, 1);
  assert.strictEqual(view.body.data.job.reports.length, 2);
  ok(await call(adminSite.approveReports, { params: { id: String(job._id) }, user: admin }));
  assert.ok(await advanceOf(job) > 0, 'released');
  assert.strictEqual((await call(adminSite.approveReports, { params: { id: String(job._id) }, user: admin })).statusCode, 409);

  // editing the accepted day does not hold it again
  const edit = await report(job, vendor, FAR);
  assert.strictEqual(edit.body.locationFlag, false);
  fresh = await PaintingJob.findById(job._id);
  assert.ok(fresh.visits.find((v) => v.dayKey === todayKey()).report.geo.clearedAt);
});

test('no location is held too; sending the report again from the site fixes it', async () => {
  const { vendor, job } = await runningJob();
  const without = await report(job, vendor, null);
  assert.strictEqual(without.body.locationFlag, true);
  assert.strictEqual(await advanceOf(job), 0);
  const retry = await report(job, vendor, NEAR);
  assert.strictEqual(retry.body.locationFlag, false);
  assert.ok(await advanceOf(job) > 0);
});

test('a wrong site location: admin sets the right one and the reports are checked again', async () => {
  const { vendor, job, consultation } = await runningJob({ site: FAR });
  await report(job, vendor, NEAR);
  assert.strictEqual(await advanceOf(job), 0);
  const params = { consultationId: String(consultation._id) };
  assert.strictEqual((await call(adminSite.saveSite, { params, user: admin, body: { location: 'near the temple' } })).statusCode, 400);
  const saved = await call(adminSite.saveSite, { params, user: admin, body: { location: `${SITE.lat}, ${SITE.lng}` } });
  ok(saved);
  assert.strictEqual(saved.body.data.site.confirmedBy, 'admin');
  assert.strictEqual(saved.body.data.job.flagged, 0);
  assert.ok(await advanceOf(job) > 0);

  const reset = await call(adminSite.saveSite, { params, user: admin, body: { reset: true } });
  ok(reset);
  assert.strictEqual(reset.body.data.site, null);
});

test('jobs without a confirmed site, or with the check off, are never held', async () => {
  const old = await runningJob({ site: null });
  const first = await report(old.job, old.vendor, null);
  assert.strictEqual(first.body.locationFlag, false);
  assert.ok(await advanceOf(old.job) > 0);

  const { vendor, job } = await runningJob();
  const card = await PaintingRateCard.getCard();
  card.set('siteCheck.enabled', false);
  await card.save();
  const off = await report(job, vendor, FAR);
  assert.strictEqual(off.body.locationFlag, false);
  assert.ok(await advanceOf(job) > 0);
  assert.strictEqual((await PaintingJob.findById(job._id)).visits[0].report.geo.lat, null, 'no location is kept when the check is off');
});
