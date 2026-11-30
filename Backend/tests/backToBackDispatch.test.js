const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');

/**
 * A vendor working a 3-4 job must still receive the 4-5 booking.
 *
 * Three gates used to stop it: the slot check treated touching windows as overlapping, the
 * reservedFrom hold rejected everything after the accepted job's start, and dispatch required
 * availability AVAILABLE while the vendor was ON_JOB.
 *
 * The real findNearbyVendors runs here; only the database and zone lookup are stubbed.
 */

const DAY = '2026-12-01';
const HOUR = 60 * 60 * 1000;

let vendorRows = [];
let bookingRows = [];

const chain = (rows) => ({ select: () => chain(rows), lean: () => Promise.resolve(rows) });

const matchesAvailability = (vendor, condition) => (condition.$in
  ? condition.$in.includes(vendor.availability)
  : vendor.availability === condition);

const stub = (path, exports) => {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

stub('../models/Vendor', {
  find: (query) => {
    assert.ok(!('bookingType' in query), 'bookingType must not leak into the vendor query');
    return chain(vendorRows.filter((v) => matchesAvailability(v, query.availability)));
  },
  countDocuments: async () => 0
});
stub('../models/Settings', {});
stub('../services/zoneService', { findZoneByLocation: async () => ({ _id: 'zone1', name: 'Zone' }) });
stub('../services/redisService', {});

const models = {
  Worker: { find: () => chain([]) },
  Booking: {
    find: (query) => chain(bookingRows.filter((b) => (query.status.$in
      ? query.status.$in.includes(b.status)
      : b.status === query.status)))
  },
  BookingVisit: { find: () => chain([]) },
  VendorOfflineRequest: { find: () => chain([]) },
  Settings: { findOne: () => chain({ vendorBusyBufferHours: 1 }) }
};
mongoose.model = (name) => models[name];

const { findNearbyVendors } = require('../services/locationService');
const { isScheduledSlotBooking } = require('../services/slotAvailabilityService');

const VENDOR_ID = '64b000000000000000000001';

/** A solo vendor on site for the 3-4 job: ON_JOB, with the reservation hold from accepting it. */
const onSite = (status = 'in_progress') => {
  vendorRows = [{ _id: VENDOR_ID, availability: 'ON_JOB', reservedFrom: new Date(`${DAY}T14:00:00`) }];
  bookingRows = [{
    vendorId: VENDOR_ID, status, workerId: null,
    scheduledDate: new Date(`${DAY}T00:00:00`), timeSlot: { start: '15:00', end: '16:00' }
  }];
};

const offeredTo = async (start, end, { day = DAY, bookingType = 'scheduled' } = {}) => {
  const vendors = await findNearbyVendors({ lat: 1, lng: 1 }, 10, {
    bookingType,
    scheduledDate: new Date(`${day}T00:00:00`),
    scheduledTime: start,
    timeSlot: { start, end }
  });
  return vendors.length;
};

for (const status of ['accepted', 'journey_started', 'visited', 'in_progress']) {
  test(`3-4 job in '${status}': the 4-5 booking reaches the vendor`, async () => {
    onSite(status);
    assert.strictEqual(await offeredTo('16:00', '17:00'), 1);
  });

  test(`3-4 job in '${status}': an overlapping booking does not`, async () => {
    onSite(status);
    assert.strictEqual(await offeredTo('15:00', '16:00'), 0);
    assert.strictEqual(await offeredTo('15:30', '16:30'), 0);
  });
}

test('a later day is not blocked by today\'s job', async () => {
  onSite();
  bookingRows = [];
  assert.strictEqual(await offeredTo('15:00', '16:00', { day: '2026-12-02' }), 1);
});

test('the admin buffer still locks the hour before a held job', async () => {
  onSite('accepted');
  assert.strictEqual(await offeredTo('14:00', '15:00'), 0);
  assert.strictEqual(await offeredTo('13:00', '14:00'), 1);
});

test('an offline vendor receives nothing', async () => {
  onSite();
  vendorRows[0].availability = 'OFFLINE';
  assert.strictEqual(await offeredTo('16:00', '17:00'), 0);
});

test('an instant booking still skips a vendor who is on a job', async () => {
  onSite();
  assert.strictEqual(await offeredTo('Now', '2 hours', { bookingType: 'instant' }), 0);
});

test('an instant booking still respects the reservation hold', async () => {
  onSite();
  vendorRows[0] = { _id: VENDOR_ID, availability: 'AVAILABLE', reservedFrom: new Date(Date.now() - HOUR) };
  bookingRows = [];
  const vendors = await findNearbyVendors({ lat: 1, lng: 1 }, 10, {
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP',
    timeSlot: { start: 'Now', end: '2 hours' }
  });
  assert.strictEqual(vendors.length, 0);
});

test('only a booking with a real clock slot counts as scheduled', () => {
  const scheduledDate = new Date(`${DAY}T00:00:00`);
  assert.strictEqual(isScheduledSlotBooking({ scheduledDate, timeSlot: { start: '4:00 PM' } }), true);
  assert.strictEqual(isScheduledSlotBooking({ scheduledDate, scheduledTime: '16:00' }), true);
  assert.strictEqual(isScheduledSlotBooking({ bookingType: 'instant', scheduledDate, scheduledTime: '16:00' }), false);
  assert.strictEqual(isScheduledSlotBooking({ scheduledDate, timeSlot: { start: 'Now' }, scheduledTime: 'ASAP' }), false);
  assert.strictEqual(isScheduledSlotBooking({ timeSlot: { start: '16:00' } }), false);
});
