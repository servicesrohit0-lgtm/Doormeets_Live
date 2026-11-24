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
  assert.deepStrictEqual(body.experienceOptions.map((o) => o.value), ['lt1', '1-2', '3-4', '5-7', '7-9', '10-15']);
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

test('a number that belongs to a deleted account is refused up front, never sent to Login', async () => {
  const phone = ph();
  await Vendor.create({ name: 'Gone', phone, isDeleted: true, deletedAt: new Date(), isActive: false });
  const otp = await call(auth.sendRegisterOTP, { body: { phone } });
  assert.strictEqual(otp.status, 409);
  assert.strictEqual(otp.body.code, 'ACCOUNT_DELETED');
  const r = await call(auth.register, { body: { name: 'Again', phone, verificationToken: generateVerificationToken(phone) } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.code, 'ACCOUNT_DELETED');
  assert.ok(!r.body.isPhoneConflict, 'must not send the partner to the Login page');
});

test('registerPartner creates the account only when everything is valid, in one request', async () => {
  const w = await world();
  const phone = ph();
  const base = () => ({
    verificationToken: generateVerificationToken(phone),
    name: 'Nitin Verma', businessName: 'Nitin Works', referralCode: '', gstin: '',
    cityId: w.city._id, zoneIds: [w.z1._id],
    professionIds: [w.prof._id], workType: 'individual', experienceRange: '3-4', workDescription: 'Pipes',
    address: { fullAddress: 'Vijay Nagar, Indore', addressLine1: '12', landmark: 'Temple', city: 'Indore', state: 'MP', pincode: '452010', lat: 22.7, lng: 75.8 },
    profilePhoto: 'https://x/p.jpg', idProofType: 'aadhar', aadharName: 'Nitin Verma', aadharNumber: '234567890123',
    aadharFront: 'https://x/a1.jpg', aadharBack: 'https://x/a2.jpg',
    panNumber: 'abcde1234f', panDoc: 'https://x/pan.jpg', bank: {}, consent: true
  });
  const post = (body) => call(reg.registerPartner, { body });

  // a bad page is reported with its page number and creates nothing
  let r = await post({ ...base(), panNumber: 'bad' });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.page, 6);
  r = await post({ ...base(), consent: false });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.page, 7);
  r = await post({ ...base(), zoneIds: [w.empty._id] });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.page, 2);
  r = await post({ ...base(), verificationToken: 'nope' });
  assert.strictEqual(r.body.code, 'VERIFICATION_EXPIRED');
  assert.strictEqual(await Vendor.countDocuments({ phone }), 0, 'nothing is created while anything is wrong');

  r = await post(base());
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  assert.ok(r.body.accessToken && r.body.refreshToken);
  const v = await Vendor.findOne({ phone });
  assert.strictEqual(v.name, 'Nitin Verma');
  assert.strictEqual(v.pan.number, 'ABCDE1234F');
  assert.strictEqual(v.workType, 'individual');
  assert.strictEqual(v.experienceRange, '3-4');
  assert.deepStrictEqual(v.requestedZoneIds.map(String), [String(w.z1._id)]);
  assert.strictEqual(v.zoneIds.length, 0, 'zones are given on approval');
  assert.ok(v.registration.completedAt, 'registration is complete the moment the account exists');
  assert.strictEqual(v.policeVerification.method, 'admin');
  assert.strictEqual(v.approvalStatus, 'pending');
  assert.strictEqual(v.address.lat, 22.7);
  assert.strictEqual(v.vendorType, 'unregistered');

  // the same number again (a double tap, or a second try) is refused, the first account stays as it is
  r = await post({ ...base(), name: 'Someone Else' });
  assert.strictEqual(r.status, 409); assert.strictEqual(r.body.code, 'ALREADY_REGISTERED');
  assert.strictEqual(await Vendor.countDocuments({ phone }), 1);
  assert.strictEqual((await Vendor.findOne({ phone })).name, 'Nitin Verma');
});

test('the login phone check says "waiting for approval" only for a partner who has sent everything', async () => {
  const waiting = await Vendor.create({ name: 'Waiting', phone: ph(), 'registration.completedAt': new Date(), approvalStatus: 'pending' });
  const half = await Vendor.create({ name: 'Half', phone: ph(), approvalStatus: 'pending' });
  const approved = await Vendor.create({ name: 'Done', phone: ph(), 'registration.completedAt': new Date(), approvalStatus: 'approved' });
  const rejected = await Vendor.create({ name: 'No', phone: ph(), 'registration.completedAt': new Date(), approvalStatus: 'rejected' });
  const ask = async (v) => (await call(auth.checkStatus, { body: { phone: v.phone } })).body;

  let r = await ask(waiting);
  assert.strictEqual(r.awaitingApproval, true, 'goes straight to the "under review" page, no OTP');
  assert.strictEqual(r.approvalStatus, 'pending');
  assert.strictEqual((await ask(half)).awaitingApproval, false, 'an unfinished registration logs in with an OTP and carries on');
  r = await ask(approved);
  assert.strictEqual(r.awaitingApproval, false, 'approved: OTP login');
  assert.strictEqual(r.approvalStatus, 'approved');
  assert.strictEqual((await ask(rejected)).awaitingApproval, false, 'rejected: OTP login, to send the corrections');
  const keys = Object.keys(await ask(waiting)).sort();
  assert.deepStrictEqual(keys, ['approvalStatus', 'awaitingApproval', 'exists', 'hasPasscode', 'pvMethod', 'success'], 'nothing else about the account is given out');
});

test('admin sees who stopped on which registration page, and a finished one drops off the list', async () => {
  const adminCtl = require('../controllers/adminControllers/adminPartnerRegistrationController');
  const Progress = require('../models/PartnerRegistrationProgress');
  const w = await world();
  const phone = ph();
  const token = generateVerificationToken(phone);
  const report = (body) => call(pub.reportProgress, { body: { verificationToken: token, ...body } });
  const list = async (query = {}) => (await call(adminCtl.listIncomplete, { query })).body;

  // nobody can write for a number they have not verified
  let r = await call(pub.reportProgress, { body: { verificationToken: 'nope', step: 3 } });
  assert.strictEqual(r.status, 400);
  r = await report({ step: 9 });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(await Progress.countDocuments({ phone }), 0);

  // goes through pages 1, 2, 5, then back to 3 and leaves
  await report({ step: 1 });
  await report({ step: 2, cityId: w.city._id });
  await report({ step: 5, name: 'Mohan Lal' });
  await report({ step: 3 });
  const row = await Progress.findOne({ phone });
  assert.strictEqual(row.currentStep, 3, 'stopped on page 3');
  assert.strictEqual(row.furthestStep, 5, 'but had reached page 5');
  assert.strictEqual(row.name, 'Mohan Lal');

  let l = await list();
  const mine = l.data.find((x) => x.phone === phone);
  assert.ok(mine, 'listed');
  assert.strictEqual(mine.currentLabel, 'Basic details');
  assert.strictEqual(mine.furthestLabel, 'Address');
  assert.strictEqual(mine.city, w.city.name);
  assert.ok(l.byStep.find((s) => s.step === 3).count >= 1);
  assert.ok((await list({ step: 3 })).data.some((x) => x.phone === phone));
  assert.ok(!(await list({ step: 6 })).data.some((x) => x.phone === phone), 'step filter works');
  assert.ok((await list({ q: 'mohan' })).data.some((x) => x.phone === phone), 'search by name');
  assert.ok((await list({ q: phone.slice(2, 8) })).data.some((x) => x.phone === phone), 'search by number');

  // the final submit closes the row: no longer "stuck"
  const body = {
    verificationToken: token, name: 'Mohan Lal', businessName: '', referralCode: '', gstin: '',
    cityId: w.city._id, zoneIds: [w.z1._id], professionIds: [w.prof._id], workType: 'individual', experienceRange: '1-2', workDescription: '',
    address: { fullAddress: 'Indore', lat: 22.7, lng: 75.8, city: 'Indore', state: 'MP', pincode: '452001' },
    profilePhoto: 'https://x/p.jpg', idProofType: 'aadhar', aadharName: 'Mohan Lal', aadharNumber: '234567890123',
    aadharFront: 'https://x/a1.jpg', aadharBack: 'https://x/a2.jpg', panNumber: 'ABCDE1234F', panDoc: 'https://x/pan.jpg', bank: {}, consent: true
  };
  r = await call(reg.registerPartner, { body });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  await new Promise((res) => setTimeout(res, 300)); // the row is closed in the background
  const done = await Progress.findOne({ phone });
  assert.ok(done.completedAt && done.vendorId);
  assert.ok(!(await list()).data.some((x) => x.phone === phone), 'finished: not listed');

  // a number that already has a partner account is never listed as stuck either
  const other = ph();
  await Vendor.create({ name: 'Old', phone: other });
  await Progress.create({ phone: other, currentStep: 4, furthestStep: 4 });
  assert.ok(!(await list()).data.some((x) => x.phone === other));
});
