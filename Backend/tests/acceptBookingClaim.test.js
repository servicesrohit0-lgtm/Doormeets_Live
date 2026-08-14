const test = require('node:test');
const assert = require('node:assert');

/**
 * The atomic claim in vendorBookingController.acceptBooking.
 *
 * This is the compare-and-swap that decides who wins when several vendors tap Accept at once.
 * The bug it regressed on: the filter required `vendorId: null`, but an admin manual assignment
 * sets booking.vendorId to the chosen vendor BEFORE they respond — so an admin-assigned job
 * never matched, and the vendor was told it had "already been accepted by another vendor" when
 * nobody had accepted it.
 *
 * Mirrors the shipped filter, then evaluates it against in-memory booking documents.
 */
const ALLOWED = ['requested', 'searching', 'pending_admin'];

const buildClaimFilter = (bookingId, vendorId) => ({
  _id: bookingId,
  status: { $in: ALLOWED },
  $or: [{ vendorId: null }, { vendorId }]
});

/** Minimal Mongo-style matcher covering the operators this filter uses. */
const matches = (doc, filter) => Object.entries(filter).every(([key, cond]) => {
  if (key === '$or') return cond.some((sub) => matches(doc, sub));
  if (cond && typeof cond === 'object' && cond.$in) return cond.$in.includes(doc[key]);
  if (cond === null) return doc[key] === null || doc[key] === undefined;
  return String(doc[key]) === String(cond);
});

/** Simulates findOneAndUpdate: claims the booking in place, or returns null. */
const tryClaim = (booking, vendorId, statusToSet = 'accepted') => {
  if (!matches(booking, buildClaimFilter(booking._id, vendorId))) return null;
  const before = { ...booking };
  booking.vendorId = vendorId;
  booking.status = statusToSet;
  return before;
};

const VENDOR_A = 'vendorA';
const VENDOR_B = 'vendorB';

const openBooking = () => ({ _id: 'bk1', vendorId: null, status: 'searching' });
const adminAssigned = (vendorId) => ({ _id: 'bk1', vendorId, status: 'requested', assignedByAdmin: true });

test('THE BUG: an admin-assigned vendor can now accept their own job', () => {
  const booking = adminAssigned(VENDOR_A);
  const claim = tryClaim(booking, VENDOR_A);

  assert.ok(claim, 'admin-assigned booking must be claimable by the assigned vendor');
  assert.strictEqual(booking.status, 'accepted');
  assert.strictEqual(booking.vendorId, VENDOR_A);
});

test('REGRESSION: the old vendorId:null-only filter would have rejected it', () => {
  // Proves the reported symptom came from the filter, not from a real competing acceptance.
  const booking = adminAssigned(VENDOR_A);
  const oldFilter = { _id: booking._id, vendorId: null, status: { $in: ALLOWED } };
  assert.strictEqual(matches(booking, oldFilter), false);
});

test('a vendor still cannot steal a job assigned to someone else', () => {
  const booking = adminAssigned(VENDOR_A);
  assert.strictEqual(tryClaim(booking, VENDOR_B), null);
  assert.strictEqual(booking.vendorId, VENDOR_A, 'assignment must be untouched');
  assert.strictEqual(booking.status, 'requested');
});

test('an open broadcast booking is claimable by any vendor', () => {
  const booking = openBooking();
  assert.ok(tryClaim(booking, VENDOR_B));
  assert.strictEqual(booking.vendorId, VENDOR_B);
});

test('CRITICAL: only the first of two racing vendors wins', () => {
  const booking = openBooking();
  const first = tryClaim(booking, VENDOR_A);
  const second = tryClaim(booking, VENDOR_B);

  assert.ok(first, 'first vendor claims it');
  assert.strictEqual(second, null, 'second vendor must be rejected');
  assert.strictEqual(booking.vendorId, VENDOR_A);
});

test('CRITICAL: a double-tap by the same vendor claims only once', () => {
  // Guards against charging the acceptance fee twice — the status leaves allowedStatuses on
  // the first claim, so the second attempt cannot match.
  const booking = adminAssigned(VENDOR_A);
  const first = tryClaim(booking, VENDOR_A);
  const second = tryClaim(booking, VENDOR_A);

  assert.ok(first);
  assert.strictEqual(second, null, 'second tap must not re-claim');
});

test('a booking already past the accept stage is not claimable', () => {
  for (const status of ['accepted', 'in_progress', 'completed', 'cancelled']) {
    const booking = { _id: 'bk1', vendorId: null, status };
    assert.strictEqual(tryClaim(booking, VENDOR_A), null, `${status} must not be claimable`);
  }
});

test('every admin-assignable status can be accepted', () => {
  for (const status of ALLOWED) {
    const booking = { _id: 'bk1', vendorId: VENDOR_A, status };
    assert.ok(tryClaim(booking, VENDOR_A), `${status} must be claimable when pre-assigned`);
  }
});
