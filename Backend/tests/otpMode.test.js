const test = require('node:test');
const assert = require('node:assert');

const { DEFAULT_OTP, isDefaultOtpEnabled } = require('../utils/otpMode');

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
