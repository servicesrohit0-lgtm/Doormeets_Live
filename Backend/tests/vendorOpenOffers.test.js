const test = require('node:test');
const assert = require('node:assert');

/**
 * getVendorBookings query composition.
 *
 * The bug: the query matched only `vendorId: <me>`, but a booking being broadcast to vendors
 * sits at status 'searching'/'requested' with vendorId: null — it is offered via
 * notifiedVendors and only gains a vendorId when someone taps Accept. So open offers never
 * came back from this endpoint.
 *
 * That broke the vendor app's polling safety net. GlobalBookingAlert polls this endpoint every
 * 5s to recover requests whose socket event was missed (page load, reconnect, backgrounded
 * tab); its client-side filter already allows unassigned rows (`!b.vendorId`), but the server
 * never returned any. The request pop-up therefore only worked when the socket event landed
 * live, and PENDING ALERTS sat at 0 for a vendor who had been offered a job.
 */
const AWAITING_PAYMENT = 'awaiting_payment';
const SEARCHING = 'searching';
const REQUESTED = 'requested';

const buildQuery = ({ vendorId, status, isWorker = false }) => {
  let query;
  if (isWorker) {
    query = { workerId: vendorId };
  } else {
    query = { vendorId, status: { $ne: AWAITING_PAYMENT } };
  }

  if (status && status !== 'all') {
    if (status === 'completed') query.status = { $in: ['completed', 'paid'] };
    else query.status = status;
  }

  const includeOpenOffers = !status || status === 'all';
  if (includeOpenOffers && !isWorker) {
    query = {
      $or: [
        query,
        { vendorId: null, status: { $in: [SEARCHING, REQUESTED] }, notifiedVendors: vendorId }
      ]
    };
  }
  return query;
};

/** Minimal Mongo-style matcher for the operators this query uses. */
const matches = (doc, q) => Object.entries(q).every(([key, cond]) => {
  if (key === '$or') return cond.some(sub => matches(doc, sub));
  if (cond && typeof cond === 'object' && cond.$in) return cond.$in.includes(doc[key]);
  if (cond && typeof cond === 'object' && cond.$ne !== undefined) return doc[key] !== cond.$ne;
  if (cond === null) return doc[key] === null || doc[key] === undefined;
  if (Array.isArray(doc[key])) return doc[key].includes(cond);
  return doc[key] === cond;
});

const ME = 'vendorMe';
const OTHER = 'vendorOther';

const openOffer = (notified = [ME]) => ({
  _id: 'open1', vendorId: null, status: SEARCHING, notifiedVendors: notified
});
const myJob = (status = 'accepted') => ({ _id: 'mine', vendorId: ME, status, notifiedVendors: [] });

test('THE BUG: an open broadcast offer to me is now returned', () => {
  const q = buildQuery({ vendorId: ME });
  assert.ok(matches(openOffer(), q), 'a searching booking offered to me must be visible');
});

test('REGRESSION: the old vendorId-only query would have missed it', () => {
  const oldQuery = { vendorId: ME, status: { $ne: AWAITING_PAYMENT } };
  assert.strictEqual(matches(openOffer(), oldQuery), false);
});

test('an offer broadcast to someone else is not visible to me', () => {
  const q = buildQuery({ vendorId: ME });
  assert.strictEqual(matches(openOffer([OTHER]), q), false);
});

test('my own assigned bookings are still returned', () => {
  const q = buildQuery({ vendorId: ME });
  assert.ok(matches(myJob('accepted'), q));
  assert.ok(matches(myJob('completed'), q));
});

test('awaiting_payment is still excluded from my own bookings', () => {
  const q = buildQuery({ vendorId: ME });
  assert.strictEqual(matches(myJob(AWAITING_PAYMENT), q), false);
});

test('a requested (admin-assigned) booking is visible either way', () => {
  const q = buildQuery({ vendorId: ME });
  // Admin assignment sets vendorId, so it matches the first branch.
  assert.ok(matches({ _id: 'a', vendorId: ME, status: REQUESTED, notifiedVendors: [ME] }, q));
  // A broadcast request with no vendorId matches the open-offer branch.
  assert.ok(matches({ _id: 'b', vendorId: null, status: REQUESTED, notifiedVendors: [ME] }, q));
});

test('filtered tabs keep their old behaviour and exclude open offers', () => {
  const completedTab = buildQuery({ vendorId: ME, status: 'completed' });
  assert.strictEqual(matches(openOffer(), completedTab), false, 'no open offers on the completed tab');
  assert.ok(matches(myJob('completed'), completedTab));

  const inProgress = buildQuery({ vendorId: ME, status: 'in_progress' });
  assert.strictEqual(matches(openOffer(), inProgress), false);
});

test('workers never see vendor broadcast offers', () => {
  const q = buildQuery({ vendorId: ME, isWorker: true });
  assert.strictEqual(matches(openOffer(), q), false);
  assert.ok(matches({ _id: 'w', workerId: ME }, q));
});
