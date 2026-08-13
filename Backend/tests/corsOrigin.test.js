const test = require('node:test');
const assert = require('node:assert');

const { isOriginAllowed } = require('../utils/corsOrigin');

const ALLOWED = [
  'http://localhost:5173',
  'https://www.civilconnect.in',
  'https://civilconnect.vercel.app'
];

test('exact allowlisted origins are permitted', () => {
  for (const origin of ALLOWED) {
    assert.strictEqual(isOriginAllowed(origin, ALLOWED), true, origin);
  }
});

test('requests with no Origin header are permitted (curl, native apps)', () => {
  assert.strictEqual(isOriginAllowed(undefined, ALLOWED), true);
  assert.strictEqual(isOriginAllowed('', ALLOWED), true);
});

test('unknown origins are rejected', () => {
  assert.strictEqual(isOriginAllowed('https://attacker.com', ALLOWED), false);
  assert.strictEqual(isOriginAllowed('http://localhost:9999', ALLOWED), false);
});

test('preview suffix is allowed only when previews are enabled', () => {
  const origin = 'https://feature-branch.vercel.app';
  assert.strictEqual(isOriginAllowed(origin, ALLOWED, { allowPreviews: true }), true);
  assert.strictEqual(isOriginAllowed(origin, ALLOWED, { allowPreviews: false }), false);
  // Default is previews-off.
  assert.strictEqual(isOriginAllowed(origin, ALLOWED), false);
});

test('REGRESSION: a hostile host merely containing .vercel.app is rejected', () => {
  // The original check was origin.includes('.vercel.app'), which these all satisfy.
  const hostile = [
    'https://x.vercel.app.attacker.com',
    'https://evil.vercel.app.co',
    'http://vercel.app.attacker.net',
    'https://attacker.com/?q=.vercel.app'
  ];

  for (const origin of hostile) {
    assert.strictEqual(
      isOriginAllowed(origin, ALLOWED, { allowPreviews: true }),
      false,
      `must reject ${origin}`
    );
  }
});

test('malformed origins do not throw and are rejected', () => {
  assert.strictEqual(isOriginAllowed('not a url', ALLOWED, { allowPreviews: true }), false);
  assert.strictEqual(isOriginAllowed('://broken', ALLOWED, { allowPreviews: true }), false);
});
