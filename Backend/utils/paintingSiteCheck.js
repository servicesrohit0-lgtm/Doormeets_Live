const { calculateDistance } = require('../services/locationService');

/**
 * The GPS check of painting work. Free: the point comes from the phone and the distance is worked out
 * here, no map API is called.
 *
 *   1. The survey vendor confirms the site once, standing there (PaintingConsultation.siteLocation).
 *      Only admin can change it after that.
 *   2. Every daily work report carries the phone's location; it is compared with the site.
 *   3. A report from somewhere else (or without a location) alerts admin and holds the vendor advance
 *      until admin says the location is fine.
 */

const DEFAULT_RADIUS_M = 300;
const MAX_CONFIRM_ACCURACY_M = 500; // a weaker fix than this cannot become the site location
const MAX_ALLOWANCE_M = 150;        // how much of a report's GPS error is given the benefit of the doubt

const rulesOf = (card) => ({
  enabled: card?.siteCheck?.enabled !== false,
  radiusM: Number(card?.siteCheck?.radiusM) || DEFAULT_RADIUS_M
});

const num = (v) => (v === null || v === undefined || String(v).trim() === '' ? NaN : Number(v));

/** { lat, lng, accuracy } from request values, or null when they are not a real point. */
const readPoint = (lat, lng, accuracy) => {
  const a = num(lat);
  const b = num(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) return null;
  const acc = num(accuracy);
  return { lat: a, lng: b, accuracy: Number.isFinite(acc) && acc >= 0 ? Math.round(acc) : null };
};

const hasPoint = (p) => !!p && readPoint(p.lat, p.lng) !== null;

const metresBetween = (a, b) => Math.round(calculateDistance(a, b) * 1000);

/**
 * How a report's location compares with the site:
 * 'ok' | 'far' | 'missing' (the report had no location) | 'no_site' (nothing to compare with yet).
 */
const judge = ({ site, point, radiusM = DEFAULT_RADIUS_M }) => {
  if (!point) return { status: hasPoint(site) ? 'missing' : 'no_site', distanceM: null };
  if (!hasPoint(site)) return { status: 'no_site', distanceM: null };
  const distanceM = metresBetween(site, point);
  const allowance = Math.min(Number(point.accuracy) || 0, MAX_ALLOWANCE_M);
  return { status: distanceM - allowance > radiusM ? 'far' : 'ok', distanceM };
};

/** A report admin still has to look at. */
const isFlagged = (geo) => !!geo && ['far', 'missing'].includes(geo.status) && !geo.clearedAt;
const flaggedVisits = (job) => (job?.visits || []).filter((v) => v.status === 'done' && isFlagged(v.report?.geo));

/** Judge the reports admin has not decided on again (after the site location changed). */
const rejudgeJob = (job, site, radiusM) => {
  let changed = 0;
  (job.visits || []).forEach((v) => {
    const geo = v.report?.geo;
    if (v.status !== 'done' || !geo?.status || geo.clearedAt || geo.lat === null || geo.lat === undefined) return;
    const next = judge({ site, point: readPoint(geo.lat, geo.lng, geo.accuracy), radiusM });
    if (next.status !== geo.status || next.distanceM !== geo.distanceM) {
      v.report.geo.status = next.status;
      v.report.geo.distanceM = next.distanceM;
      changed += 1;
    }
  });
  return changed;
};

/** Admin typing a location: "22.71, 75.87", or a Google Maps link that carries the coordinates. */
const parseLocationText = (text) => {
  const s = decodeURIComponent(String(text || '').trim().replace(/\+/g, ' '));
  const found = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)          // the pinned place in a maps link
    || s.match(/[?&](?:q|query|ll|destination)=\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
    || s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)                    // the map centre in a maps link
    || s.match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
  return found ? readPoint(found[1], found[2]) : null;
};

module.exports = {
  DEFAULT_RADIUS_M, MAX_CONFIRM_ACCURACY_M, rulesOf, readPoint, hasPoint, metresBetween, judge, isFlagged, flaggedVisits, rejudgeJob, parseLocationText
};
