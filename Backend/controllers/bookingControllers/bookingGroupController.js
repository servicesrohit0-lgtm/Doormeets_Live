const mongoose = require('mongoose');
const Service = require('../../models/Service');
const { createBooking } = require('./userBookingController');

/**
 * Multi-category checkout: ONE cart -> ONE checkout -> N bookings (one per category).
 *
 * A booking is one category's worth of work — a single vendor has to be able to fulfil it, and no
 * vendor covers every category — so an Electrician card and a Carpenter card can never be merged
 * into one job. What this controller changes is only the *checkout*: the customer picks a slot,
 * an address and a payment method once, and gets back a set of independent bookings that each
 * dispatch to their own category's vendors and each cancel/refund on their own. The bookings are
 * tied together only by `bookingGroupId`, which exists purely so a single payment can settle all
 * of them (see paymentController.createPaymentOrder).
 *
 * Every booking is produced by the REAL createBooking controller, unchanged — see
 * invokeCreateBooking below. That is deliberate: pricing (min-cart charge, promo/voucher, wallet,
 * loyalty), zone resolution, slot availability, the single-category guard, vendor matching,
 * cart-line removal, notifications and emails all stay byte-identical to the single-category flow
 * instead of being re-implemented (and drifting) here. The one deliberate exception is the
 * instant booking fee: it's a single flat charge for the whole checkout (not per category, unlike
 * Minimum Cart Charge, which genuinely is per category) — see skipInstantMarkup below.
 */

/**
 * Runs the real createBooking controller against an in-memory response.
 *
 * `Object.create(req)` rather than a spread: it keeps the prototype chain, `req.user` and the
 * express-validator symbol state intact, so createBooking's own `validationResult(req)` and auth
 * reads behave exactly as they do on a normal request. Only `body` is overridden.
 */
const invokeCreateBooking = (req, body) => new Promise((resolve, reject) => {
  const subReq = Object.create(req);
  subReq.body = body;

  let statusCode = 200;
  let settled = false;
  const subRes = {
    status(code) { statusCode = code; return this; },
    json(payload) {
      if (settled) return this; // createBooking answers exactly once; guard against a double-send
      settled = true;
      resolve({ statusCode, payload });
      return this;
    }
  };

  try {
    createBooking(subReq, subRes, (err) => { if (!settled) { settled = true; reject(err); } });
  } catch (err) {
    if (!settled) { settled = true; reject(err); }
  }
});

const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

const lineServiceId = (item) => {
  const raw = item?.serviceId;
  if (!raw) return null;
  return String(typeof raw === 'object' ? (raw._id || raw.id) : raw);
};

// Mirrors createBooking's own totalServiceValue sum, so a category's subtotal here is exactly the
// figure that booking would have been priced at on its own.
const lineAmount = (item) => {
  const price = Number(item?.card?.price ?? item?.price ?? 0) || 0;
  return price * (Number(item?.quantity) || 1);
};

const lineOriginalAmount = (item) => {
  const original = Number(item?.card?.originalPrice ?? item?.originalPrice ?? 0) || 0;
  const price = Number(item?.card?.price ?? item?.price ?? 0) || 0;
  return Math.max(original, price) * (Number(item?.quantity) || 1);
};

/**
 * Buckets the checkout's booked lines by the category each line's Service actually belongs to.
 *
 * Resolved from the Service documents, never from the client-supplied categoryId/categoryTitle —
 * the same rule createBooking already applies when deriving requiredSubCategoryIds. A tampered or
 * stale cart payload therefore cannot merge two real categories into one booking (which would be
 * dispatched to a vendor who only covers half of it) or split one category into two.
 */
const groupItemsByCategory = (bookedItems, serviceDocs) => {
  const categoryOfService = new Map(
    serviceDocs.map((svc) => [String(svc._id), String(svc.categoryId || svc.categoryIds?.[0] || '')])
  );

  const groups = new Map();
  for (const item of bookedItems) {
    const sId = lineServiceId(item);
    // A line with no resolvable service can't be attributed to a category; keep it with the
    // first group rather than silently dropping the customer's item.
    const catId = (sId && categoryOfService.get(sId)) || '__unresolved__';
    if (!groups.has(catId)) {
      groups.set(catId, {
        categoryId: catId === '__unresolved__' ? null : catId,
        categoryTitle: item.categoryTitle || item.category || '',
        items: [],
        subtotal: 0,
        originalSubtotal: 0
      });
    }
    const bucket = groups.get(catId);
    bucket.items.push(item);
    bucket.subtotal = r2(bucket.subtotal + lineAmount(item));
    bucket.originalSubtotal = r2(bucket.originalSubtotal + lineOriginalAmount(item));
    if (!bucket.categoryTitle) bucket.categoryTitle = item.categoryTitle || item.category || '';
  }
  return [...groups.values()];
};

/**
 * Splits a wallet amount across the group in proportion to each category's subtotal.
 *
 * The customer's wallet is spendable against the combined total, but each booking is paid for
 * individually, so the requested amount has to be handed out per booking. createBooking then
 * applies its own maxWalletUsagePercentage cap to each share — and the per-booking caps sum to
 * the same cap on the whole group, so the split never lets more wallet through than a single
 * booking of the same total would.
 *
 * The last group absorbs the rounding remainder so the shares always add back up to exactly the
 * requested amount rather than losing a paisa to repeated rounding.
 */
const splitWalletAcrossGroups = (requested, groups) => {
  const total = groups.reduce((sum, g) => sum + g.subtotal, 0);
  const want = Math.max(0, Number(requested) || 0);
  if (want <= 0 || total <= 0) return groups.map(() => 0);

  const shares = groups.map((g) => r2((g.subtotal / total) * want));
  const allocated = r2(shares.slice(0, -1).reduce((a, b) => a + b, 0));
  shares[shares.length - 1] = r2(want - allocated);
  return shares;
};

/**
 * Picks the ONE category a promo code may be spent on.
 *
 * PromoCode.appliesTo scopes a code to a single service or a single category, so a code the
 * customer holds for Electrician must discount the Electrician booking and leave Carpenter at
 * full price. Delegates to promoValidator.resolvePromoAcrossGroups — the same function the
 * checkout preview (promoController.applyPromo) uses for its categoryGroups path — so the amount
 * previewed to the customer can never drift from what gets charged here. A code that matches no
 * category simply ends up unused rather than failing the whole checkout.
 */
const resolvePromoTargetIndex = async ({ promoCode, groups, userId, zoneId }) => {
  if (!promoCode) return -1;
  const { resolvePromoAcrossGroups } = require('../../utils/promoValidator');

  try {
    const { groupIndex } = await resolvePromoAcrossGroups({
      code: promoCode,
      groups: groups.map((g) => ({
        // Every service in THIS category's bucket, not just the first item — a service-scoped
        // promo targeting the 2nd+ different service under one category must still match it.
        serviceIds: g.items.map(lineServiceId).filter(Boolean),
        basePrice: g.subtotal,
        quantity: g.items.length,
        label: g.categoryTitle
      })),
      userId,
      zoneId: zoneId || null
    });
    return groupIndex;
  } catch (_err) {
    // Not applicable to any category — the code simply ends up unused, exactly as before.
    return -1;
  }
};

/**
 * POST /api/users/bookings/group
 *
 * Body: the same payload createBooking takes, except `bookedItems` may span several categories.
 */
const createBookingGroup = async (req, res) => {
  try {
    const userId = req.user.id;
    const { bookedItems, promoCode, walletAmountRequested, applyWallet, zoneId } = req.body;

    if (!Array.isArray(bookedItems) || bookedItems.length === 0) {
      return res.status(400).json({ success: false, message: 'No items to book' });
    }

    const serviceIds = [...new Set(bookedItems.map(lineServiceId).filter(Boolean))];
    if (serviceIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Booked items are missing service references' });
    }

    const serviceDocs = await Service.find({ _id: { $in: serviceIds } })
      .select('categoryId categoryIds title')
      .lean();

    const groups = groupItemsByCategory(bookedItems, serviceDocs);

    // Nothing multi-category about this checkout — hand it straight to the untouched
    // single-booking path so a one-category cart behaves exactly as it always has (no
    // bookingGroupId, single response shape, one payment against one bookingId).
    //
    // serviceId is filled in from the cart because this route's validation, unlike
    // createBookingValidation, does not require a top-level one: a multi-category payload has no
    // single service to name, so the client never sends it.
    if (groups.length === 1) {
      const soleReq = Object.create(req);
      soleReq.body = { ...req.body, serviceId: req.body.serviceId || lineServiceId(groups[0].items[0]) };
      return createBooking(soleReq, res);
    }

    const bookingGroupId = new mongoose.Types.ObjectId().toString();
    const promoTargetIndex = await resolvePromoTargetIndex({ promoCode, groups, userId, zoneId });
    const walletShares = (applyWallet === false)
      ? groups.map(() => 0)
      : splitWalletAcrossGroups(walletAmountRequested, groups);

    const created = [];

    // Sequential, never parallel: createBooking re-reads the user's wallet balance and loyalty
    // points fresh and decrements them as it goes, so running one after another makes the spend
    // across the group correct with no extra bookkeeping here. Parallel calls would each read the
    // same starting balance and overspend it.
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i];
      const perCategoryBody = {
        ...req.body,
        bookingGroupId,
        bookedItems: group.items,
        serviceId: lineServiceId(group.items[0]),
        serviceCategory: group.categoryTitle || undefined,
        categoryIcon: group.items[0]?.categoryIcon || null,
        brandName: group.items[0]?.brandName || '',
        brandIcon: group.items[0]?.brandIcon || null,
        // This category's own money — never the whole cart's, or every booking would be priced
        // as if it contained everything. basePrice/discount keep the pre-markdown price and the
        // markdown split, so each booking still shows its own savings rather than a flat total.
        amount: group.subtotal > 0 ? group.subtotal : undefined,
        basePrice: group.originalSubtotal > 0 ? group.originalSubtotal : (group.subtotal || undefined),
        tax: 0,
        // Platform-funded discounts are single-target: the promo lands on the one category it is
        // scoped to, wallet is handed out as this category's proportional share.
        promoCode: i === promoTargetIndex ? promoCode : null,
        voucherCode: i === promoTargetIndex ? req.body.voucherCode : null,
        applyWallet: walletShares[i] > 0,
        walletAmountRequested: walletShares[i],
        discount: r2(Math.max(0, group.originalSubtotal - group.subtotal)),
        // Instant booking fee is one flat charge for the whole checkout, not per category — the
        // customer sees a single "+₹99" on the checkout screen regardless of how many category
        // cards are in the cart. Every category booking still gets bookingType: 'instant' (from
        // req.body, unchanged below) so each one still dispatches/searches with the same instant
        // priority treatment — only the MONEY is charged once, on the first booking in the group.
        // (Minimum Cart Charge is the one figure that genuinely IS per category, left untouched.)
        skipInstantMarkup: i > 0
      };

      const { statusCode, payload } = await invokeCreateBooking(req, perCategoryBody);

      if (statusCode >= 400 || !payload?.success) {
        // Stop here rather than pressing on: the bookings already created are real and valid, so
        // report exactly which category failed and let the customer retry just that one.
        return res.status(statusCode >= 400 ? statusCode : 400).json({
          success: false,
          code: payload?.code || 'GROUP_BOOKING_PARTIAL',
          message: payload?.message || `Could not create the ${group.categoryTitle || 'selected'} booking.`,
          data: payload?.data || null,
          bookingGroupId,
          failedCategory: group.categoryTitle || null,
          bookings: created
        });
      }

      created.push({
        ...payload.data,
        serviceCategory: payload.data.serviceCategory || group.categoryTitle,
        // Preserved from the sub-call's top-level payload (createBooking sets it as a sibling of
        // `data`, not inside it) - dropping it here would silently hide the case where THIS
        // category found no vendor while others in the group did.
        noVendorsFound: payload.noVendorsFound || false
      });
    }

    return res.status(201).json({
      success: true,
      message: `${created.length} bookings created. We are finding professionals for each of them.`,
      bookingGroupId,
      bookings: created,
      // True when at least one category found nobody immediately (that booking still went
      // pending_admin) - checked the same way a single booking's own noVendorsFound is.
      noVendorsFound: created.some((b) => b.noVendorsFound),
      totalPayable: r2(created.reduce((sum, b) => sum + (Number(b.finalAmount) || 0), 0))
    });
  } catch (error) {
    console.error('[CreateBookingGroup] Failed:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create bookings. Please try again.'
    });
  }
};

module.exports = {
  createBookingGroup,
  // exported for unit tests
  groupItemsByCategory,
  splitWalletAcrossGroups,
  resolvePromoTargetIndex
};
