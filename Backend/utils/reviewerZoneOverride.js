const { AsyncLocalStorage } = require('async_hooks');
const User = require('../models/User');
const Zone = require('../models/Zone');
const Settings = require('../models/Settings');
const { verifyAccessToken } = require('./tokenService');

/**
 * App Store review mode.
 * While the admin toggle (Settings.reviewerKudwaZoneEnabled) is ON, the review account (phone
 * REVIEW_ACCOUNT_PHONE, default 7879363299) is treated as standing in the Kudwa (Gondia) zone no matter where
 * its address really is, so it sees all of that zone's categories and services. Nobody else is affected.
 *
 * The override rides on AsyncLocalStorage: the middleware below sets it for the request, and
 * zoneService.findZoneByLocation / the zone-resolve endpoint ask getForcedZone() first.
 */
const REVIEW_PHONE = process.env.REVIEW_ACCOUNT_PHONE || '7879363299';
const TTL_MS = 15000;

const als = new AsyncLocalStorage();
let enabledCache = { value: false, at: 0 };
let reviewerCache = { id: null, at: 0 };
let zoneCache = { zone: null, at: 0 };

const invalidateCache = () => {
  enabledCache = { value: false, at: 0 };
  reviewerCache = { id: null, at: 0 };
  zoneCache = { zone: null, at: 0 };
};

const isEnabled = async () => {
  if (Date.now() - enabledCache.at < TTL_MS) return enabledCache.value;
  const s = await Settings.findOne({ type: 'global' }).select('reviewerKudwaZoneEnabled').lean();
  enabledCache = { value: !!(s && s.reviewerKudwaZoneEnabled), at: Date.now() };
  return enabledCache.value;
};

const reviewerId = async () => {
  if (Date.now() - reviewerCache.at < TTL_MS * 4) return reviewerCache.id;
  const u = await User.findOne({ phone: REVIEW_PHONE }).select('_id').lean();
  reviewerCache = { id: u ? String(u._id) : null, at: Date.now() };
  return reviewerCache.id;
};

const kudwaZone = async () => {
  if (Date.now() - zoneCache.at < TTL_MS * 4) return zoneCache.zone;
  const zone = await Zone.findOne({ isActive: true, name: /^kudwa/i });
  zoneCache = { zone: zone || null, at: Date.now() };
  return zoneCache.zone;
};

const getForcedZone = () => {
  const store = als.getStore();
  return (store && store.zone) || null;
};

// Express middleware (mounted on /api). Never blocks a request: any problem just means "no override".
const reviewerZoneOverride = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return next();

    let decoded;
    try { decoded = verifyAccessToken(header.slice(7)); } catch { return next(); }
    if (!decoded || String(decoded.role).toUpperCase() !== 'USER') return next();

    const id = await reviewerId();
    if (!id || String(decoded.userId) !== id) return next();
    if (!(await isEnabled())) return next();

    const zone = await kudwaZone();
    if (!zone) return next();

    // Answers differ for this one account, so keep them out of shared caches.
    res.setHeader('Vary', 'Authorization');
    res.setHeader('Cache-Control', 'private, no-store');
    // The Kudwa zone is used for every lookup, whatever the phone's live location says. Several
    // endpoints resolve the zone from coordinates FIRST (before looking at zoneId), so the coordinates
    // (and any city filter) are dropped from the query and zoneId is always set to Kudwa.
    if (req.query) {
      ['lat', 'lng', 'latitude', 'longitude', 'lon', 'cityId'].forEach((k) => { delete req.query[k]; });
      req.query.zoneId = String(zone._id);
    }
    return als.run({ zone }, next);
  } catch (err) {
    return next();
  }
};

module.exports = { reviewerZoneOverride, getForcedZone, invalidateCache };
