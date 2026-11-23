const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/** Partner registration: city + zones, work, documents, submit, and the zones handed over on approval. */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';
let mongod;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'partner-reg-test' });
});
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const Vendor = require('../models/Vendor');
const City = require('../models/City');
const Zone = require('../models/Zone');
const Profession = require('../models/Profession');
require('../models/SubscriptionPlan'); // populated by the registration-status endpoint
const auth = require('../controllers/vendorControllers/vendorAuthController');
const reg = require('../controllers/vendorControllers/vendorRegistrationController');
const pub = require('../controllers/publicControllers/partnerRegistrationController');
const { generateVerificationToken } = require('../utils/tokenService');

const poly = { type: 'Polygon', coordinates: [[[75, 22], [76, 22], [76, 23], [75, 23], [75, 22]]] };
const call = async (fn, req) => {
  let out = { status: 200, body: null };
  const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  await fn(req, res);
  return out;
};
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

const world = async () => {
  const z1 = await Zone.create({ name: `Z1-${Math.random()}`, coordinates: poly });
  const z2 = await Zone.create({ name: `Z2-${Math.random()}`, coordinates: poly });
  const off = await Zone.create({ name: `Off-${Math.random()}`, coordinates: poly, isActive: false });
  const city = await City.create({ name: `Indore-${Math.random()}`, registrationZoneIds: [z1._id, z2._id, off._id] });
  const empty = await City.create({ name: `Nowhere-${Math.random()}` });
  const prof = await Profession.create({ name: `Plumber-${Math.random()}` });
  return { z1, z2, off, city, empty, prof };
};

test('the public page lists only active cities that have active zones to pick', async () => {
  const w = await world();
  const { body } = await call(pub.getPartnerRegistration, {});
  const c = body.cities.find((x) => x._id.toString() === w.city._id.toString());
  assert.ok(c, 'city with zones is open');
  assert.deepStrictEqual(c.zones.map((z) => z.name).sort(), [w.z1.name, w.z2.name].sort(), 'inactive zone is not offered');
  assert.ok(!body.cities.find((x) => x._id.toString() === w.empty._id.toString()), 'a city with no zones is not open');
  assert.ok(body.consent.text.length > 10, 'default declaration is there');
  assert.deepStrictEqual(body.experienceOptions.map((o) => o.value), ['lt1', '1-2', '3-4', '5+']);
});

test('register keeps the city and requested zones, rejects a zone the city does not offer', async () => {
  const w = await world();
  const phone = ph();
  const bad = await call(auth.register, { body: { name: 'Ravi', phone, verificationToken: generateVerificationToken(phone), cityId: w.city._id, zoneIds: [new mongoose.Types.ObjectId()] } });
  assert.strictEqual(bad.status, 400);
  const offZone = await call(auth.register, { body: { name: 'Ravi', phone, verificationToken: generateVerificationToken(phone), cityId: w.city._id, zoneIds: [w.off._id] } });
  assert.strictEqual(offZone.status, 400, 'an inactive zone is refused');
  const badGst = await call(auth.register, { body: { name: 'Ravi', phone, verificationToken: generateVerificationToken(phone), gstin: '123' } });
  assert.strictEqual(badGst.status, 400);

  const ok = await call(auth.register, { body: { name: 'Ravi', phone, businessName: 'Ravi Works', gstin: '23AAAAA0000A1Z5', verificationToken: generateVerificationToken(phone), cityId: w.city._id, zoneIds: [w.z1._id] } });
  assert.strictEqual(ok.status, 201, JSON.stringify(ok.body));
  const v = await Vendor.findOne({ phone });
  assert.strictEqual(String(v.registrationCityId), String(w.city._id));
  assert.deepStrictEqual(v.requestedZoneIds.map(String), [String(w.z1._id)]);
  assert.strictEqual(v.zoneIds.length, 0, 'zones are not given before approval');
  assert.strictEqual(v.gstin, '23AAAAA0000A1Z5');
  assert.strictEqual(v.vendorType, 'unregistered', 'a GST number alone does not change the tax bracket');
});

test('work, ID proof, bank and submit; the last page refuses an unfinished application', async () => {
  const w = await world();
  const phone = ph();
  await call(auth.register, { body: { name: 'Sita', phone, verificationToken: generateVerificationToken(phone), cityId: w.city._id, zoneIds: [w.z1._id, w.z2._id] } });
  const v = await Vendor.findOne({ phone });
  const as = (body = {}) => ({ user: { id: v._id.toString() }, body });

  let r = await call(reg.submit, as({ consent: true }));
  assert.strictEqual(r.status, 400);
  assert.ok(r.body.pending.includes('Profession') && r.body.pending.includes('Address') && r.body.pending.includes('Documents'));

  r = await call(reg.saveWork, as({ professionIds: [w.prof._id], workType: 'sometimes', experienceRange: '1-2' }));
  assert.strictEqual(r.status, 400, 'work type must be team or individual');
  r = await call(reg.saveWork, as({ professionIds: [w.prof._id], workType: 'team', experienceRange: '9', workDescription: 'x' }));
  assert.strictEqual(r.status, 400, 'experience must be one of the choices');
  r = await call(reg.saveWork, as({ professionIds: [w.prof._id], workType: 'team', experienceRange: '3-4', workDescription: 'Pipes and taps' }));
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));

  // the profile endpoint (used by the address / documents pages) is not under test; set what it would store
  await Vendor.updateOne({ _id: v._id }, { $set: { 'address.fullAddress': 'Vijay Nagar, Indore', 'address.lat': 22.7, 'address.lng': 75.8, profilePhoto: 'https://x/p.jpg', 'pan.number': 'ABCDE1234F', 'pan.document': 'https://x/pan.jpg' } });

  r = await call(reg.submit, as({ consent: true }));
  assert.strictEqual(r.status, 400, 'no ID proof yet');
  assert.deepStrictEqual(r.body.pending, ['Documents']);

  r = await call(reg.saveExtras, as({ idProofType: 'voter', voterNumber: 'bad', voterDocument: 'https://x/v.jpg' }));
  assert.strictEqual(r.status, 400, 'voter number format is checked');
  r = await call(reg.saveExtras, as({ idProofType: 'voter', voterNumber: 'abc1234567', voterDocument: 'https://x/v.jpg', bankDetails: { accountHolderName: 'Sita', accountNumber: '123', ifsc: 'SBIN0001234' } }));
  assert.strictEqual(r.status, 400, 'a half-filled bank account is refused');
  r = await call(reg.saveExtras, as({ idProofType: 'voter', voterNumber: 'abc1234567', voterDocument: 'https://x/v.jpg', bankDetails: { accountHolderName: '', accountNumber: '', ifsc: '', bankName: '', upiId: '' } }));
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual((await Vendor.findById(v._id)).voterId.number, 'ABC1234567');

  r = await call(reg.submit, as({ consent: false }));
  assert.strictEqual(r.status, 400, 'the declaration must be ticked');

  r = await call(reg.submit, as({ consent: true }));
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const done = await Vendor.findById(v._id);
  assert.ok(done.registration.completedAt && done.registration.consentAcceptedAt);
  assert.strictEqual(done.registration.consentVersion, 1);
  assert.strictEqual(done.policeVerification.method, 'admin', 'no police paper: the team arranges it');
  assert.strictEqual(done.approvalStatus, 'pending');

  const p = await call(reg.getProgress, as());
  assert.strictEqual(p.body.steps.submitted, true);
  assert.strictEqual(p.body.documentsSubmitted, true);
  const st = await call(auth.getRegistrationStatus, { params: { vendorId: v._id.toString() } });
  assert.strictEqual(st.body.vendor.documentsSubmitted, true, 'the "under review" screen is allowed now');
});

test('a partner who has not finished the registration is not "submitted"', async () => {
  const phone = ph();
  const v = await Vendor.create({ name: 'Half', phone });
  const st = await call(auth.getRegistrationStatus, { params: { vendorId: v._id.toString() } });
  assert.strictEqual(st.body.vendor.documentsSubmitted, false);
});

test('city and zone choice can be changed until approval, and only to what the city offers', async () => {
  const w = await world();
  const v = await Vendor.create({ name: 'Moti', phone: ph() });
  const as = (body) => ({ user: { id: v._id.toString() }, body });
  let r = await call(reg.saveCity, as({ cityId: w.city._id, zoneIds: [w.z2._id] }));
  assert.strictEqual(r.status, 200);
  r = await call(reg.saveCity, as({ cityId: w.empty._id, zoneIds: [w.z2._id] }));
  assert.strictEqual(r.status, 400);
  await Vendor.updateOne({ _id: v._id }, { approvalStatus: 'approved' });
  r = await call(reg.saveCity, as({ cityId: w.city._id, zoneIds: [w.z1._id] }));
  assert.strictEqual(r.status, 403, 'an approved partner needs support to change this');
});

test('approval hands the requested zones over, but never overrides zones admin assigned', async () => {
  const adminCtl = require('../controllers/adminControllers/adminVendorController');
  const w = await world();
  const mk = async (extra) => Vendor.create({ name: 'Ap', phone: ph(), requestedZoneIds: [w.z1._id, w.z2._id], 'policeVerification.status': 'approved', ...extra });
  const admin = { user: { id: new mongoose.Types.ObjectId().toString(), role: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'] } };

  const a = await mk({});
  const r = await call(adminCtl.approveVendor, { ...admin, params: { id: a._id.toString() }, body: {} });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const after = await Vendor.findById(a._id);
  assert.strictEqual(after.approvalStatus, 'approved');
  assert.deepStrictEqual(after.zoneIds.map(String).sort(), [String(w.z1._id), String(w.z2._id)].sort());

  const b = await mk({ zoneIds: [w.z2._id], zoneId: w.z2._id });
  await call(adminCtl.approveVendor, { ...admin, params: { id: b._id.toString() }, body: {} });
  const kept = await Vendor.findById(b._id);
  assert.deepStrictEqual(kept.zoneIds.map(String), [String(w.z2._id)], 'zones set by admin are kept');
});
