// A customer's own account `name` can legitimately just be their phone number — very common for
// an OTP-only signup where they never bothered to type a real name (see User.js: `name` has no
// server-side default, it's whatever the signup form submitted). That's fine everywhere it's
// only ever shown to the customer themselves or to a vendor who has already accepted the job —
// but the PRE-ACCEPT alert (push notification + in-app popup) is sent to every eligible vendor
// in the zone before any of them has committed to anything, and is deliberately never given the
// customer's real phone number for exactly this reason (see BookingAlertModal.jsx). A name that
// just happens to BE the phone number defeats that on its own, through a field nobody thought to
// treat as sensitive. Detects "looks like it's mostly a phone number" and falls back to a plain
// label instead — never blocks a genuine name that merely contains some digits (e.g. "House No 7
// Amit").
const PHONE_LIKE_NAME_RE = /(?:\+?\d[\s-]?){7,}/;

const sanitizeCustomerNameForVendor = (name) => {
  const trimmed = (name || '').trim();
  if (!trimmed) return 'Customer';
  const digitCount = (trimmed.match(/\d/g) || []).length;
  const looksLikePhone = PHONE_LIKE_NAME_RE.test(trimmed) && digitCount >= trimmed.replace(/\s/g, '').length * 0.6;
  return looksLikePhone ? 'Customer' : trimmed;
};

module.exports = { sanitizeCustomerNameForVendor };
