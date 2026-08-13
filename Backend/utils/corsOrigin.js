/**
 * CORS origin matching.
 *
 * Kept separate from server.js so it can be unit tested. The important property:
 * preview-domain matching is a hostname SUFFIX test, never a substring test.
 * `origin.includes('.vercel.app')` also matches https://x.vercel.app.attacker.com,
 * which with credentials:true hands an attacker authenticated cross-origin reads.
 */

const PREVIEW_SUFFIX = '.vercel.app';

const isPreviewOrigin = (origin, { allowPreviews }) => {
  if (!allowPreviews) return false;
  try {
    return new URL(origin).hostname.endsWith(PREVIEW_SUFFIX);
  } catch {
    return false; // not a parseable origin
  }
};

/**
 * @param {string|undefined} origin - the request Origin header
 * @param {string[]} allowedOrigins - exact-match allowlist
 * @param {object} [opts]
 * @param {boolean} [opts.allowPreviews] - permit *.vercel.app (non-production only)
 * @returns {boolean}
 */
const isOriginAllowed = (origin, allowedOrigins = [], opts = {}) => {
  // Requests with no Origin (curl, native mobile apps, same-origin navigations).
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  return isPreviewOrigin(origin, { allowPreviews: Boolean(opts.allowPreviews) });
};

module.exports = { isOriginAllowed, isPreviewOrigin, PREVIEW_SUFFIX };
