const test = require('node:test');
const assert = require('node:assert');

const {
  isVendorFreeForWindow, parseSlotTime
} = require('../services/slotAvailabilityService');
const { generateSlots, parseTimeStringToMinutes } = require('../utils/slotUtils');

const DAY = '2026-08-14';
const HOUR = 60 * 60 * 1000;

/** Build the in-memory day snapshot loadDayContext would produce. */
const ctx = ({ vendors, busyBufferHours = 1 }) => {
  const workersByVendor = new Map();
  const bookingsByVendor = new Map();
  for (const [id, v] of Object.entries(vendors)) {
    workersByVendor.set(id, v.workers || []);
    bookingsByVendor.set(id, (v.bookings || []).map((b) => ({
      scheduledDate: DAY,
      workerId: b.workerId || null,
      timeSlot: { start: b.start, end: b.end }
    })));
  }
  return { workersByVendor, bookingsByVendor, busyBufferMs: busyBufferHours * HOUR };
};

const free = (vendorId, context, start, end) =>
  isVendorFreeForWindow(vendorId, context, parseSlotTime(DAY, start), parseSlotTime(DAY, end));

test('a vendor with no bookings is free', () => {
  const c = ctx({ vendors: { v1: {} } });
  assert.strictEqual(free('v1', c, '11:00', '12:00'), true);
});

test('THE SCENARIO: both vendors booked at 11:00 leaves the slot unavailable', () => {
  // Two solo vendors (no workers), each already on a job at 11:00.
  const c = ctx({
    vendors: {
      v1: { bookings: [{ start: '11:00', end: '12:00' }] },
      v2: { bookings: [{ start: '11:00', end: '12:00' }] }
    },
    busyBufferHours: 0
  });

  assert.strictEqual(free('v1', c, '11:00', '12:00'), false);
  assert.strictEqual(free('v2', c, '11:00', '12:00'), false);

  const anyFree = ['v1', 'v2'].some((v) => free(v, c, '11:00', '12:00'));
  assert.strictEqual(anyFree, false, 'the 11:00 slot must be reported unavailable');

  // ...but a later slot is still bookable, which is what the customer gets offered.
  const laterFree = ['v1', 'v2'].some((v) => free(v, c, '14:00', '15:00'));
  assert.strictEqual(laterFree, true, 'an unaffected slot must stay available');
});

test('one vendor busy and one free keeps the slot available', () => {
  const c = ctx({
    vendors: {
      v1: { bookings: [{ start: '11:00', end: '12:00' }] },
      v2: {}
    },
    busyBufferHours: 0
  });
  assert.strictEqual(['v1', 'v2'].some((v) => free(v, c, '11:00', '12:00')), true);
});

test('an online worker gives the vendor a second concurrent identity', () => {
  const c = ctx({
    vendors: { v1: { workers: ['w1'], bookings: [{ start: '11:00', end: '12:00' }] } },
    busyBufferHours: 0
  });
  // Owner is consumed by the existing job; the worker is still free.
  assert.strictEqual(free('v1', c, '11:00', '12:00'), true);

  // Two overlapping jobs consume both identities.
  const c2 = ctx({
    vendors: {
      v1: {
        workers: ['w1'],
        bookings: [{ start: '11:00', end: '12:00' }, { start: '11:00', end: '12:00' }]
      }
    },
    busyBufferHours: 0
  });
  assert.strictEqual(free('v1', c2, '11:00', '12:00'), false);
});

test("a job pinned to one worker never blocks the owner or another worker", () => {
  const c = ctx({
    vendors: { v1: { workers: ['w1', 'w2'], bookings: [{ start: '11:00', end: '12:00', workerId: 'w1' }] } },
    busyBufferHours: 0
  });
  assert.strictEqual(free('v1', c, '11:00', '12:00'), true);
});

test('non-overlapping bookings do not block the slot', () => {
  const c = ctx({
    vendors: { v1: { bookings: [{ start: '09:00', end: '10:00' }] } },
    busyBufferHours: 0
  });
  assert.strictEqual(free('v1', c, '11:00', '12:00'), true);
});

test('the admin busy-buffer widens an existing booking backwards', () => {
  // A 12:00 job with a 1h lock window also occupies the vendor from 11:00.
  const c = ctx({
    vendors: { v1: { bookings: [{ start: '12:00', end: '13:00' }] } },
    busyBufferHours: 1
  });
  assert.strictEqual(free('v1', c, '11:00', '12:00'), false);

  // With the buffer off, the same 11:00 slot is bookable.
  const noBuffer = ctx({
    vendors: { v1: { bookings: [{ start: '12:00', end: '13:00' }] } },
    busyBufferHours: 0
  });
  assert.strictEqual(free('v1', noBuffer, '11:00', '11:59'), true);
});

test('server slot generation matches the checkout window settings', () => {
  const slots = generateSlots('09:00 AM', '09:00 PM', 60);
  assert.strictEqual(slots[0].start, '09:00');
  assert.strictEqual(slots[0].end, '10:00');
  assert.strictEqual(slots[0].display, '9:00 AM');
  assert.strictEqual(slots[slots.length - 1].start, '21:00');

  // 30-minute gap yields twice as many slots.
  assert.strictEqual(generateSlots('09:00 AM', '11:00 AM', 30).length, 5);
});

test('12-hour parsing handles noon and midnight correctly', () => {
  assert.strictEqual(parseTimeStringToMinutes('12:00 AM'), 0);
  assert.strictEqual(parseTimeStringToMinutes('12:00 PM'), 720);
  assert.strictEqual(parseTimeStringToMinutes('11:00 AM'), 660);
  assert.strictEqual(parseTimeStringToMinutes('11:00 PM'), 1380);
  assert.strictEqual(parseSlotTime(DAY, '11:00 AM').getHours(), 11);
  assert.strictEqual(parseSlotTime(DAY, '11:00 PM').getHours(), 23);
});
