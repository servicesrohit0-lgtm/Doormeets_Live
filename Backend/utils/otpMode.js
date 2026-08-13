/**
 * Single source of truth for the fixed development OTP.
 *
 * Two conditions are required, deliberately:
 *  - NODE_ENV must not be 'production', so a misconfigured deploy cannot enable it.
 *  - USE_DEFAULT_OTP must be explicitly 'true', so it is never on by accident locally.
 *
 * Never gate this on a specific phone number. A per-number exemption is an
 * unauthenticated login for whoever owns that number.
 */
const DEFAULT_OTP = '123456';

const isDefaultOtpEnabled = () =>
  process.env.NODE_ENV !== 'production' && process.env.USE_DEFAULT_OTP === 'true';

module.exports = { DEFAULT_OTP, isDefaultOtpEnabled };
