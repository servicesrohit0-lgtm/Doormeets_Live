const PromoCode = require('../models/PromoCode');
const Service = require('../models/Service');
const { BOOKING_STATUS } = require('./constants');

/**
 * Typed error for promo validation failures — carries a user-facing `message` and keeps the
 * HTTP status decision with the caller (400 for all of these today).
 */
class PromoValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PromoValidationError';
  }
}

/**
 * Every service id actually in the cart/booking, deduped to plain strings. Falls back to a
 * single `serviceId` for older callers that only ever had one line to hand.
 */
const normalizeServiceIds = (serviceId, serviceIds) => Array.from(new Set(
  (Array.isArray(serviceIds) && serviceIds.length > 0 ? serviceIds : (serviceId ? [serviceId] : []))
    .filter(Boolean)
    .map(String)
));

/**
 * THE FIX: does a `service`-scoped promo match ANY line in the cart, not just the first one
 * checked. A cart can hold several different services from the same category (e.g. "Ceiling Fan
 * Repair" + "Switchboard Repair" under Electrician) — matching only the first line meant a promo
 * scoped to the 2nd+ service was rejected even when that exact service was genuinely being
 * booked. Pulled out as its own function so it can be unit tested without a database.
 */
const matchesServiceScope = (allServiceIds, promoServiceId) =>
  allServiceIds.length > 0 && allServiceIds.some((id) => id === String(promoServiceId));

/**
 * Is this user allowed to redeem a 'specific'-audience promo. 'all' (the default) always passes.
 * Pulled out as its own function so it can be unit tested without a database.
 */
const isUserAllowedForPromo = (promo, userId) => {
  if (promo.userScope !== 'specific') return true;
  if (!userId) return false;
  return (promo.allowedUserIds || []).some((id) => String(id) === String(userId));
};

/**
 * Single source of truth for "is this promo code valid, and what's the discount?" — used by
 * both the checkout preview endpoint (applyPromo) and the real booking-creation path
 * (createBooking). Previously this logic only existed in applyPromo, a stateless preview that
 * was never called again at booking time — the server just trusted whatever discount number the
 * client sent. Extracting it here means both call sites can never drift out of sync, and
 * createBooking can now re-derive the authoritative discount itself instead of trusting the client.
 *
 * @param {Object} params
 * @param {string} params.code
 * @param {number} params.basePrice - server-computed base price, never a client-supplied number
 * @param {string} [params.serviceId] - single service id (legacy/back-compat; use serviceIds when
 *   the caller has more than one line, e.g. a cart with several different services)
 * @param {string[]} [params.serviceIds] - every service id in the cart/booking. A `service`-scoped
 *   promo matches if ANY of these equals promo.serviceId — checking only one line (typically the
 *   first) meant a promo targeting the 2nd+ service in the cart was wrongly rejected even though
 *   that service genuinely was being booked.
 * @param {number} [params.quantity]
 * @param {string} [params.userId] - required to enforce perUserLimit and userScope: 'specific'
 * @param {string} [params.zoneId] - booking's zone, checked against promo.zoneIds
 * @returns {Promise<{ promo: Object, discountAmount: number }>}
 * @throws {PromoValidationError} with a user-facing message on any validation failure
 */
const validateAndCalculatePromo = async ({ code, basePrice, serviceId, serviceIds, quantity, userId, zoneId }) => {
  if (!code) {
    throw new PromoValidationError('Promo code is required.');
  }

  const promo = await PromoCode.findOne({ code: String(code).trim().toUpperCase(), isActive: true });
  if (!promo) {
    throw new PromoValidationError('Invalid or inactive promo code.');
  }

  // Valid until 11:59:59.999 PM of the expiry date.
  const promoExp = new Date(promo.expiryDate);
  promoExp.setHours(23, 59, 59, 999);
  if (promoExp < new Date()) {
    throw new PromoValidationError('This promo code has expired.');
  }

  if (promo.usageLimit !== null && promo.usageCount >= promo.usageLimit) {
    throw new PromoValidationError('Usage limit for this promo code has been reached.');
  }

  // Zone scoping. Empty zoneIds = global, matching the Category.zoneIds convention documented
  // on the model. Previously this field was stored but never enforced, so a promo a Zone Admin
  // scoped to their own zone was in fact redeemable everywhere.
  if (Array.isArray(promo.zoneIds) && promo.zoneIds.length > 0) {
    if (!zoneId) {
      throw new PromoValidationError('This promo code is not available in your area.');
    }
    const inZone = promo.zoneIds.some((z) => String(z) === String(zoneId));
    if (!inZone) {
      throw new PromoValidationError('This promo code is not available in your area.');
    }
  }

  // Audience gate. 'all' (the default) is every existing promo's behaviour, unaffected. A
  // 'specific' promo is redeemable only by the exact customers the admin picked — checked
  // before per-user-limit/first-booking below so a non-targeted user gets "not valid for your
  // account" rather than a misleading limit/eligibility message.
  if (promo.userScope === 'specific') {
    if (!userId) {
      throw new PromoValidationError('Please sign in to use this promo code.');
    }
    if (!isUserAllowedForPromo(promo, userId)) {
      throw new PromoValidationError('This promo code is not valid for your account.');
    }
  }

  // First-booking-only ("welcome offer"). A cancelled or rejected booking doesn't count as
  // having booked, so a customer who cancels by mistake keeps their welcome offer.
  if (promo.firstBookingOnly) {
    if (!userId) {
      throw new PromoValidationError('Please sign in to use this promo code.');
    }
    const Booking = require('../models/Booking');
    const priorBookings = await Booking.countDocuments({
      userId,
      status: { $nin: [BOOKING_STATUS.CANCELLED, BOOKING_STATUS.REJECTED] }
    });
    if (priorBookings > 0) {
      throw new PromoValidationError('This promo code is valid on your first booking only.');
    }
  }

  // Per-user limit. Booking.promoCodeId/promoApplied IS the ledger (see promoController's
  // analytics, which reads the same fields), so this counts the user's own prior redemptions
  // rather than maintaining a second table that could drift.
  //
  // Cancelled/rejected bookings are excluded — same rule the firstBookingOnly "have they ever
  // booked" check just above already uses, and for the same reason: a booking that never
  // actually happened shouldn't permanently burn the user's one shot at this code. This used to
  // count every booking regardless of status specifically to close a "book → cancel (which
  // un-counts the booking) → rebook" farming loop, but that traded a farming risk that never
  // actually paid out (a cancelled booking collects no money, so "farming" it gains nothing) for
  // a real bug: a customer who cancelled by mistake, or whose vendor cancelled on them, found the
  // promo permanently "used up" and unusable on any future booking — the exact opposite of "used
  // only once the booking that spent it actually completes". Still correctly blocks a second
  // SIMULTANEOUS booking on a limit-1 code — an active (not yet cancelled) booking still counts.
  const effectivePerUserLimit =
    promo.perUserLimit !== null && promo.perUserLimit !== undefined
      ? promo.perUserLimit
      : (promo.firstBookingOnly ? 1 : null);

  if (effectivePerUserLimit !== null) {
    if (!userId) {
      throw new PromoValidationError('Please sign in to use this promo code.');
    }
    const Booking = require('../models/Booking');
    const usedByUser = await Booking.countDocuments({
      userId,
      promoCodeId: promo._id,
      promoApplied: true,
      status: { $nin: [BOOKING_STATUS.CANCELLED, BOOKING_STATUS.REJECTED] }
    });
    if (usedByUser >= effectivePerUserLimit) {
      throw new PromoValidationError(
        effectivePerUserLimit === 1
          ? 'You have already used this promo code.'
          : `You have already used this promo code ${effectivePerUserLimit} times.`
      );
    }
  }

  const price = Number(basePrice) || 0;
  if (price < promo.minOrderValue) {
    throw new PromoValidationError(`Minimum order value of ₹${promo.minOrderValue} is required to apply this code.`);
  }

  const allServiceIds = normalizeServiceIds(serviceId, serviceIds);

  if (promo.appliesTo === 'service') {
    if (!matchesServiceScope(allServiceIds, promo.serviceId)) {
      throw new PromoValidationError('This promo code is not applicable to the selected service.');
    }
  } else if (promo.appliesTo === 'category') {
    // A checkout is already constrained to one category per booking (MIXED_CATEGORY_BOOKING),
    // so any single line's category already equals every other line's — checking just the first
    // resolvable one is sufficient and keeps this branch exactly as it was.
    const primaryServiceId = allServiceIds[0] || null;
    const service = primaryServiceId ? await Service.findById(primaryServiceId).select('categoryId').lean() : null;
    if (!service || String(service.categoryId) !== String(promo.categoryId)) {
      throw new PromoValidationError('This promo code is not applicable to services in this category.');
    }
  }

  const itemQty = Number(quantity || 1) || 1;
  const eligibleQty = promo.maxDiscountQty ? Math.min(itemQty, Number(promo.maxDiscountQty)) : itemQty;
  const unitPrice = price / itemQty;
  const eligiblePrice = unitPrice * eligibleQty;

  let discountAmount = 0;
  if (promo.discountType === 'flat') {
    discountAmount = promo.discountValue * eligibleQty;
  } else {
    discountAmount = (eligiblePrice * promo.discountValue) / 100;
    if (promo.maxDiscountAmount !== null && discountAmount > promo.maxDiscountAmount) {
      discountAmount = promo.maxDiscountAmount;
    }
  }

  if (discountAmount > eligiblePrice) discountAmount = eligiblePrice;
  if (discountAmount > price) discountAmount = price;

  return {
    promo,
    discountAmount: Number(discountAmount.toFixed(2))
  };
};

/**
 * Multi-category resolution: tries the promo against each category's OWN basePrice/serviceIds in
 * turn (in the order given) and returns the first one it validates against.
 *
 * This is the single source of truth for "which of my several categories does this promo apply
 * to, and for how much" — used by BOTH the real multi-category booking creation
 * (bookingGroupController.createBookingGroup) and the checkout preview
 * (promoController.applyPromo's categoryGroups path). Before this existed, the preview computed
 * the discount against the CART'S COMBINED total across every category, while the real booking
 * correctly scoped it to just the targeted category — so a 15% code on a ₹881 Electrician booking
 * previewed as 15% of ₹1059 (₹881 Electrician + ₹178 Carpenter) instead of the correct ₹881.
 * Sharing this one function is what makes that impossible to drift apart again.
 *
 * @param {Object} params
 * @param {string} params.code
 * @param {Array<{ label: string, basePrice: number, serviceIds: string[], quantity?: number }>} params.groups
 *   - one entry per category, in the order they should be tried
 * @param {string} [params.userId]
 * @param {string} [params.zoneId]
 * @returns {Promise<{ groupIndex: number, label: string, promo: Object, discountAmount: number }>}
 * @throws {PromoValidationError} the error from the LAST group tried, if none matched — the same
 *   message a single-category checkout would show for that category
 */
const resolvePromoAcrossGroups = async ({ code, groups, userId, zoneId }) => {
  let lastError = new PromoValidationError('No categories to apply this promo code to.');
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i];
    try {
      const { promo, discountAmount } = await validateAndCalculatePromo({
        code,
        basePrice: group.basePrice,
        serviceIds: group.serviceIds,
        quantity: group.quantity,
        userId,
        zoneId
      });
      return { groupIndex: i, label: group.label, promo, discountAmount };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
};

/**
 * Atomically reserves one usage slot on a promo (compare-and-increment), so concurrent bookings
 * can never push usageCount past usageLimit — the previous background `$inc` had no such guard.
 * @returns {Promise<Object|null>} the updated PromoCode doc, or null if the limit was already hit
 */
const reservePromoUsage = async (promoId) => {
  return PromoCode.findOneAndUpdate(
    {
      _id: promoId,
      $or: [{ usageLimit: null }, { $expr: { $lt: ['$usageCount', '$usageLimit'] } }]
    },
    { $inc: { usageCount: 1 } },
    { new: true }
  );
};

/**
 * Releases a previously reserved usage slot (e.g. on booking cancellation), floored at 0.
 */
const releasePromoUsage = async (promoId) => {
  const promo = await PromoCode.findById(promoId).select('usageCount');
  if (!promo || promo.usageCount <= 0) return;
  await PromoCode.findByIdAndUpdate(promoId, { $inc: { usageCount: -1 } });
};

module.exports = {
  PromoValidationError,
  validateAndCalculatePromo,
  resolvePromoAcrossGroups,
  reservePromoUsage,
  releasePromoUsage,
  // exported for unit tests
  normalizeServiceIds,
  matchesServiceScope,
  isUserAllowedForPromo
};
