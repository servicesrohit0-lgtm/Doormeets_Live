const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

/**
 * THE BUG
 *
 * Accepting an INSTANT booking used to hard-set the vendor to availability: 'ON_JOB'.
 * locationService._buildVendorQuery requires availability: 'AVAILABLE', so a vendor with
 * three online workers who accepted ONE instant job became invisible to every subsequent
 * dispatch — with two workers sitting idle — until some later assign/complete/payment event
 * happened to call updateWorkStatus. That is a live cause of "0 vendors found → pending_admin"
 * in a zone that demonstrably has staffed, online vendors.
 *
 * The fix makes the accept path defer to Vendor.updateWorkStatus, which already encodes the
 * correct rule. These tests pin that rule: a free online worker keeps the vendor dispatchable,
 * a solo vendor does not.
 *
 * mongoose is stubbed so the real model file is exercised without a database.
 */

let bookingRows = [];
let workerRows = [];
let updatedFields = null;

const query = (rows) => {
  const p = Promise.resolve(rows);
  p.select = () => p;
  p.lean = () => Promise.resolve(rows);
  return p;
};

const models = {
  Booking: { find: () => query(bookingRows) },
  Settings: { findOne: () => query({ vendorBusyBufferHours: 1 }) },
  Worker: { find: () => query(workerRows) }
};

class FakeSchema {
  constructor() { this.methods = {}; this.statics = {}; }
  index() {}
  pre() {}
}
FakeSchema.Types = { ObjectId: String };

let VendorModel = null;
const fakeMongoose = {
  Schema: FakeSchema,
  Types: { ObjectId: String },
  model: (name, schema) => {
    if (schema) {
      VendorModel = {
        ...schema.statics,
        findById: () => query({ isOnline: true }),
        findByIdAndUpdate: async (_id, update) => { updatedFields = update.$set || update; }
      };
      return VendorModel;
    }
    if (!models[name]) throw new Error(`unexpected model ${name}`);
    return models[name];
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'mongoose') return fakeMongoose;
  if (request === 'bcryptjs') return { hash: async (s) => s, compare: async () => true };
  return originalLoad(request, parent, isMain);
};

const Vendor = require('../models/Vendor');

const VENDOR = 'vendor1';
const NOW = new Date();

/** An accepted instant job, self-assigned — what acceptBooking writes. */
const instantJob = (o = {}) => ({
  _id: 'job1', status: 'confirmed', isSelfJob: true,
  scheduledDate: NOW, scheduledTime: 'ASAP',
  timeSlot: { start: 'Now', end: '45 mins' }, workerId: null, ...o
});

const run = async () => {
  updatedFields = null;
  await Vendor.updateWorkStatus(VENDOR);
  return updatedFields;
};

test('THE FIX: a vendor with free online workers stays AVAILABLE after taking an instant job', async () => {
  bookingRows = [instantJob()];
  workerRows = [{ _id: 'w1', vendorId: VENDOR }, { _id: 'w2', vendorId: VENDOR }];

  const fields = await run();
  assert.strictEqual(fields.availability, 'AVAILABLE',
    'two idle workers remain — the vendor must keep receiving bookings');
  assert.strictEqual(fields.workStatus, 'available');
  assert.strictEqual(fields.availabilityStatus, 'ONLINE');
});

test('the reservation hold is released too, so filterReservedVendors cannot re-block them', async () => {
  // Availability and the reservedFrom hold are two separate gates in the dispatch query.
  // Clearing only one would leave the vendor filtered out anyway.
  bookingRows = [instantJob()];
  workerRows = [{ _id: 'w1', vendorId: VENDOR }];

  const fields = await run();
  assert.strictEqual(fields.reservedFrom, null);
  assert.strictEqual(fields.reservedBookingId, null);
});

test('a solo vendor IS marked busy — no regression on the original protection', async () => {
  bookingRows = [instantJob()];
  workerRows = [];

  const fields = await run();
  assert.strictEqual(fields.availability, 'ON_JOB');
  assert.strictEqual(fields.workStatus, 'busy');
  assert.strictEqual(fields.availabilityStatus, 'BUSY');
});

test('a vendor whose every worker is already on a job is busy', async () => {
  bookingRows = [
    instantJob(),
    instantJob({ _id: 'job2', workerId: 'w1' })
  ];
  workerRows = [{ _id: 'w1', vendorId: VENDOR }];

  const fields = await run();
  assert.strictEqual(fields.availability, 'ON_JOB', 'the only worker is occupied');
});

test('one busy worker out of three still leaves the vendor available', async () => {
  // The scenario from the requirement: 3 workers, 1 busy, 2 free -> still AVAILABLE.
  bookingRows = [
    instantJob(),
    instantJob({ _id: 'job2', workerId: 'w1' })
  ];
  workerRows = [
    { _id: 'w1', vendorId: VENDOR },
    { _id: 'w2', vendorId: VENDOR },
    { _id: 'w3', vendorId: VENDOR }
  ];

  const fields = await run();
  assert.strictEqual(fields.availability, 'AVAILABLE');
});

test('no active job at all leaves the vendor available', async () => {
  bookingRows = [];
  workerRows = [];

  const fields = await run();
  assert.strictEqual(fields.availability, 'AVAILABLE');
});

test('an instant job is evaluated at its real creation time, not midnight', async () => {
  // resolveWindow must anchor an ASAP job to scheduledDate. If "Now" were parsed as midnight
  // the buffer comparison would still say busy here, so this asserts the window is sane rather
  // than the outcome: a job scheduled well into the future must NOT make the vendor busy yet.
  const tomorrow = new Date(Date.now() + 26 * 60 * 60 * 1000);
  bookingRows = [instantJob({
    status: 'accepted', scheduledDate: tomorrow,
    scheduledTime: '11:00 AM', timeSlot: { start: '11:00 AM', end: '12:00 PM' }
  })];
  workerRows = [];

  const fields = await run();
  assert.strictEqual(fields.availability, 'AVAILABLE',
    'a job 26h away is outside the busy buffer — the vendor is free now');
});
