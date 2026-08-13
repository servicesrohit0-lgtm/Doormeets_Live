const test = require('node:test');
const assert = require('node:assert');

const { checkAccountStatus } = require('../middleware/authMiddleware');
const { USER_ROLES } = require('../utils/constants');

const req = (overrides = {}) => ({ baseUrl: '/api/vendors/bookings', path: '/', ...overrides });
const ok = (user, role = USER_ROLES.USER, decoded = {}, r = req()) =>
  checkAccountStatus(user, role, decoded, r);

test('a healthy account passes', () => {
  assert.strictEqual(ok({ _id: '1', isDeleted: false }), null);
});

test('a null user is not rejected here (handled by the not-found branch)', () => {
  assert.strictEqual(ok(null), null);
});

test('deleted accounts are rejected with 401', () => {
  const result = ok({ _id: '1', isDeleted: true });
  assert.ok(result, 'expected a rejection');
  assert.strictEqual(result.status, 401);
  assert.match(result.body.message, /deleted/i);
});

test('frozen accounts are rejected with 403 and a reason', () => {
  const result = ok({ _id: '1', isFrozen: true, freezeReason: 'Fraud review' });
  assert.strictEqual(result.status, 403);
  assert.strictEqual(result.body.code, 'ACCOUNT_FROZEN');
  assert.match(result.body.message, /Fraud review/);
});

test('CRITICAL: admins are subject to the deleted and frozen gates', () => {
  // The admin branch previously performed no status checks at all, so a revoked
  // admin kept full panel access until their JWT expired.
  const deleted = ok({ _id: '1', isDeleted: true }, USER_ROLES.ADMIN);
  assert.strictEqual(deleted.status, 401);

  const frozen = ok({ _id: '1', isFrozen: true }, 'super_admin');
  assert.strictEqual(frozen.status, 403);
});

test('unapproved vendors are blocked from ordinary endpoints', () => {
  const result = checkAccountStatus(
    { _id: '1', approvalStatus: 'pending' },
    USER_ROLES.VENDOR,
    {},
    req({ baseUrl: '/api/vendors/bookings', path: '/list' })
  );
  assert.strictEqual(result.status, 403);
  assert.strictEqual(result.body.code, 'ACCOUNT_PENDING');
});

test('unapproved vendors may still reach onboarding endpoints', () => {
  for (const p of ['/verification', '/training', '/profile', '/subscription', '/auth']) {
    const result = checkAccountStatus(
      { _id: '1', approvalStatus: 'pending' },
      USER_ROLES.VENDOR,
      {},
      req({ baseUrl: `/api/vendors${p}`, path: '/' })
    );
    assert.strictEqual(result, null, `${p} should remain reachable`);
  }
});

test('approved vendors are not blocked', () => {
  const result = checkAccountStatus(
    { _id: '1', approvalStatus: 'approved' },
    USER_ROLES.VENDOR,
    {},
    req()
  );
  assert.strictEqual(result, null);
});

test('single-device logout rejects a superseded session in production', () => {
  const saved = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const result = ok(
      { _id: '1', loginSessionId: 'session-2' },
      USER_ROLES.USER,
      { loginSessionId: 'session-1' }
    );
    assert.strictEqual(result.status, 401);
    assert.match(result.body.message, /another device/i);

    // Matching session IDs still pass.
    const same = ok(
      { _id: '1', loginSessionId: 'session-1' },
      USER_ROLES.USER,
      { loginSessionId: 'session-1' }
    );
    assert.strictEqual(same, null);
  } finally {
    process.env.NODE_ENV = saved;
  }
});
