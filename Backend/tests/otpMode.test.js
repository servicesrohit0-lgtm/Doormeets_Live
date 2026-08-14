const test = require('node:test');
const assert = require('node:assert');

const { DEFAULT_OTP, isDefaultOtpEnabled, isOtpBypassPhone, isGlobalOtpBypass } = require('../utils/otpMode');

const withEnv = (vars, fn) => {
  const saved = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
};

test('default OTP is enabled only outside production AND when opted in', () => {
  withEnv({ NODE_ENV: 'development', USE_DEFAULT_OTP: 'true' }, () => {
    assert.strictEqual(isDefaultOtpEnabled(), true);
  });
});

test('CRITICAL: default OTP is never enabled in production', () => {
  // Even with the flag explicitly on, production must refuse the bypass.
  withEnv({ NODE_ENV: 'production', USE_DEFAULT_OTP: 'true' }, () => {
    assert.strictEqual(isDefaultOtpEnabled(), false);
  });
});

test('default OTP is off unless explicitly opted in', () => {
  withEnv({ NODE_ENV: 'development', USE_DEFAULT_OTP: undefined }, () => {
    assert.strictEqual(isDefaultOtpEnabled(), false);
  });
  withEnv({ NODE_ENV: 'development', USE_DEFAULT_OTP: 'false' }, () => {
    assert.strictEqual(isDefaultOtpEnabled(), false);
  });
});

test('REGRESSION: no phone number gets a standing OTP exemption', () => {
  // A previous build accepted DEFAULT_OTP for phone 7879363299 in every environment.
  // isDefaultOtpEnabled takes no arguments, so no per-number carve-out is expressible.
  assert.strictEqual(isDefaultOtpEnabled.length, 0);

  withEnv({ NODE_ENV: 'production', USE_DEFAULT_OTP: 'false' }, () => {
    assert.strictEqual(isDefaultOtpEnabled(), false);
  });
});

test('generateOTP returns the fixed OTP only when the gate is open', () => {
  const { generateOTP } = require('../utils/generateOTP');

  withEnv({ NODE_ENV: 'development', USE_DEFAULT_OTP: 'true' }, () => {
    assert.strictEqual(generateOTP(), DEFAULT_OTP);
  });

  withEnv({ NODE_ENV: 'production', USE_DEFAULT_OTP: 'true' }, () => {
    const otps = new Set();
    for (let i = 0; i < 50; i++) {
      const otp = generateOTP();
      assert.match(otp, /^\d{6}$/, 'OTP must be 6 digits');
      assert.notStrictEqual(otp, DEFAULT_OTP, 'production must not emit the fixed OTP');
      otps.add(otp);
    }
    assert.ok(otps.size > 1, 'production OTPs must vary');
  });
});

// ── Scoped production bypass (OTP_TEST_PHONES) ──────────────────────────────────────────
// Restores fixed-OTP sign-in for specific demo/QA numbers without reopening the old
// platform-wide bypass, where 123456 worked for every account on the system.

test('OTP_TEST_PHONES is off by default — no bypass in production', () => {
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: undefined }, () => {
    assert.strictEqual(isOtpBypassPhone('9109599487'), false);
  });
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: '' }, () => {
    assert.strictEqual(isOtpBypassPhone('9109599487'), false);
  });
});

test('an allowlisted number bypasses, a non-listed one does not', () => {
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: '9109599487,7879363299' }, () => {
    assert.strictEqual(isOtpBypassPhone('9109599487'), true);
    assert.strictEqual(isOtpBypassPhone('7879363299'), true);
    // CRITICAL: every other account on the platform stays protected.
    assert.strictEqual(isOtpBypassPhone('9999999999'), false);
    assert.strictEqual(isOtpBypassPhone(''), false);
    assert.strictEqual(isOtpBypassPhone(undefined), false);
  });
});

test('phone comparison ignores formatting and country code', () => {
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: ' +91 91095 99487 ' }, () => {
    assert.strictEqual(isOtpBypassPhone('9109599487'), true);
    assert.strictEqual(isOtpBypassPhone('+919109599487'), true);
    assert.strictEqual(isOtpBypassPhone('091095-99487'), true);
  });
});

test("OTP_TEST_PHONES='*' accepts the fixed OTP for every number", () => {
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: '*' }, () => {
    assert.strictEqual(isGlobalOtpBypass(), true);
    for (const phone of ['9109599487', '7879363299', '9999999999', '+919000000001']) {
      assert.strictEqual(isOtpBypassPhone(phone), true, `${phone} must be accepted`);
    }
    // A blank phone is still not a valid identity.
    assert.strictEqual(isOtpBypassPhone(''), false);
  });
});

test("the wildcard is off unless '*' is explicitly present", () => {
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: '9109599487' }, () => {
    assert.strictEqual(isGlobalOtpBypass(), false);
    assert.strictEqual(isOtpBypassPhone('9999999999'), false);
  });
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: undefined }, () => {
    assert.strictEqual(isGlobalOtpBypass(), false);
  });
});

test("'*' can be combined with specific numbers and still means all", () => {
  withEnv({ NODE_ENV: 'production', OTP_TEST_PHONES: '9109599487, *' }, () => {
    assert.strictEqual(isGlobalOtpBypass(), true);
    assert.strictEqual(isOtpBypassPhone('9999999999'), true);
  });
});

test('the allowlist does not re-enable the global default OTP', () => {
  withEnv({ NODE_ENV: 'production', USE_DEFAULT_OTP: 'true', OTP_TEST_PHONES: '9109599487' }, () => {
    // Still false: unlisted numbers must go through a real OTP even with the flag set.
    assert.strictEqual(isDefaultOtpEnabled(), false);
    assert.strictEqual(isOtpBypassPhone('9999999999'), false);
  });
});
