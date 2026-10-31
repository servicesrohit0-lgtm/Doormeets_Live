const PromoCode = require('../../models/PromoCode');
const Booking = require('../../models/Booking');
const { getZoneMatchFilter, addScope } = require('../../utils/adminFilterHelper');
const { validateAndCalculatePromo, PromoValidationError } = require('../../utils/promoValidator');

// Create Promo Code (Admin Only)
exports.createPromo = async (req, res) => {
  try {
    const { code, discountType, discountValue, expiryDate, minOrderValue, appliesTo, serviceId, categoryId, usageLimit, perUserLimit, firstBookingOnly, maxDiscountAmount, maxDiscountQty, zoneIds, userScope, allowedUserIds, isHidden } = req.body;

    if (!code || !discountType || !discountValue || !expiryDate) {
      return res.status(400).json({ success: false, message: 'Code, discount type, value and expiry date are required.' });
    }

    const uppercaseCode = code.trim().toUpperCase();

    // Check if code already exists
    const existing = await PromoCode.findOne({ code: uppercaseCode });
    if (existing) {
      return res.status(400).json({ success: false, message: 'A promo code with this name already exists.' });
    }

    const expDate = new Date(expiryDate);
    expDate.setHours(23, 59, 59, 999);

    // Zone Admin can only scope a promo to their own zone(s), never someone else's, and never
    // leave it global (empty zoneIds) unless they explicitly have no zone assigned. Super Admin
    // can set any zoneIds (or none, for a global promo).
    const zoneScope = req.zoneScope;
    let finalZoneIds = Array.isArray(zoneIds) ? zoneIds : [];
    if (zoneScope && !zoneScope.isSuperAdmin) {
      finalZoneIds = finalZoneIds.filter(z => zoneScope.zoneIds.includes(z.toString()));
      if (finalZoneIds.length === 0) finalZoneIds = zoneScope.zoneIds;
    }

    // 'specific' with an empty list would silently behave like "nobody" once enforced — reject
    // it up front rather than creating a promo the admin didn't mean to lock out everyone from.
    const finalUserScope = userScope === 'specific' ? 'specific' : 'all';
    const finalAllowedUserIds = finalUserScope === 'specific' ? (Array.isArray(allowedUserIds) ? allowedUserIds : []) : [];
    if (finalUserScope === 'specific' && finalAllowedUserIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one user for a specific-user promo code.' });
    }

    // Per-service overrides — see PromoCode.serviceOverrides' own doc comment. Each entry needs
    // both a serviceId and a non-negative discountValue; anything malformed is silently dropped
    // rather than failing the whole create, since the margin-preview UI is what populates this.
    const finalServiceOverrides = Array.isArray(req.body.serviceOverrides)
      ? req.body.serviceOverrides
          .filter(o => o && o.serviceId && o.discountValue !== undefined && o.discountValue !== null && Number(o.discountValue) >= 0)
          .map(o => ({ serviceId: o.serviceId, discountValue: Number(o.discountValue) }))
      : [];

    const promo = await PromoCode.create({
      code: uppercaseCode,
      discountType,
      discountValue: Number(discountValue),
      minOrderValue: Number(minOrderValue || 0),
      appliesTo: appliesTo || 'all',
      serviceId: serviceId || null,
      categoryId: categoryId || null,
      // Variant limit only makes sense for a single-service promo
      variantIds: (appliesTo === 'service' && Array.isArray(req.body.variantIds)) ? req.body.variantIds.filter(Boolean) : [],
      serviceOverrides: finalServiceOverrides,
      zoneIds: finalZoneIds,
      expiryDate: expDate,
      usageLimit: usageLimit ? Number(usageLimit) : null,
      // null = unlimited per user (historical behaviour); set a number to cap redemptions per customer.
      perUserLimit: perUserLimit ? Number(perUserLimit) : null,
      // Welcome offer — implicitly one redemption per customer (see utils/promoValidator.js).
      firstBookingOnly: Boolean(firstBookingOnly),
      maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : null,
      maxDiscountQty: maxDiscountQty ? Number(maxDiscountQty) : null,
      userScope: finalUserScope,
      allowedUserIds: finalAllowedUserIds,
      isHidden: Boolean(isHidden)
    });

    res.status(201).json({ success: true, data: promo });
  } catch (error) {
    console.error('Create promo error:', error);
    res.status(500).json({ success: false, message: 'Server error while creating promo code' });
  }
};

// Get All Promo Codes (Admin Only)
exports.getAllPromos = async (req, res) => {
  try {
    const query = {};
    // Zone Admins see promos scoped to their zone + global ones (empty zoneIds), same
    // "empty = global" convention as Category.zoneIds.
    const zoneFilter = await getZoneMatchFilter(req.user, 'zoneIds', { includeGlobal: true });
    if (Object.keys(zoneFilter).length > 0) addScope(query, zoneFilter);

    const promos = await PromoCode.find(query)
      .populate('serviceId', 'title variants._id variants.title')
      .populate('categoryId', 'title')
      .populate('allowedUserIds', 'name phone')
      .populate('serviceOverrides.serviceId', 'title')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, data: promos });
  } catch (error) {
    console.error('Get promos error:', error);
    res.status(500).json({ success: false, message: 'Server error while fetching promo codes' });
  }
};

// Update Promo Code (Admin Only)
exports.updatePromo = async (req, res) => {
  try {
    const { code, discountType, discountValue, expiryDate, minOrderValue, appliesTo, serviceId, categoryId, usageLimit, perUserLimit, firstBookingOnly, maxDiscountAmount, maxDiscountQty, isActive, userScope, allowedUserIds, isHidden } = req.body;

    const promo = await PromoCode.findById(req.params.id);
    if (!promo) {
      return res.status(404).json({ success: false, message: 'Promo code not found.' });
    }

    const updateFields = {
      isActive: isActive !== undefined ? isActive : promo.isActive
    };

    // Only touch appliesTo/serviceId/categoryId when appliesTo is actually part of THIS update —
    // previously this unconditionally reset serviceId/categoryId to null on every save (even a
    // plain isActive toggle), silently wiping out a promo's service/category scope.
    if (appliesTo !== undefined) {
      updateFields.appliesTo = appliesTo;
      updateFields.serviceId = appliesTo === 'service' ? serviceId : null;
      updateFields.categoryId = appliesTo === 'category' ? categoryId : null;
    }

    // Same guard as create: only touch userScope/allowedUserIds when userScope is actually part
    // of THIS update, and always clear allowedUserIds back to [] when switching to 'all' so a
    // stale list can never linger and silently re-restrict the promo later.
    if (userScope !== undefined) {
      const finalUserScope = userScope === 'specific' ? 'specific' : 'all';
      const finalAllowedUserIds = finalUserScope === 'specific' ? (Array.isArray(allowedUserIds) ? allowedUserIds : []) : [];
      if (finalUserScope === 'specific' && finalAllowedUserIds.length === 0) {
        return res.status(400).json({ success: false, message: 'Select at least one user for a specific-user promo code.' });
      }
      updateFields.userScope = finalUserScope;
      updateFields.allowedUserIds = finalAllowedUserIds;
    }

    if (isHidden !== undefined) updateFields.isHidden = Boolean(isHidden);

    if (code) {
      const uppercaseCode = code.trim().toUpperCase();
      const existing = await PromoCode.findOne({ code: uppercaseCode, _id: { $ne: promo._id } });
      if (existing) {
        return res.status(400).json({ success: false, message: 'Another promo code with this name already exists.' });
      }
      updateFields.code = uppercaseCode;
    }

    if (discountType) updateFields.discountType = discountType;
    if (discountValue !== undefined) updateFields.discountValue = Number(discountValue);
    if (expiryDate) {
      const expDate = new Date(expiryDate);
      expDate.setHours(23, 59, 59, 999);
      updateFields.expiryDate = expDate;
    }
    if (minOrderValue !== undefined) updateFields.minOrderValue = Number(minOrderValue);
    if (usageLimit !== undefined) updateFields.usageLimit = usageLimit ? Number(usageLimit) : null;
    if (perUserLimit !== undefined) updateFields.perUserLimit = perUserLimit ? Number(perUserLimit) : null;
    if (firstBookingOnly !== undefined) updateFields.firstBookingOnly = Boolean(firstBookingOnly);
    if (maxDiscountAmount !== undefined) updateFields.maxDiscountAmount = maxDiscountAmount ? Number(maxDiscountAmount) : null;
    if (maxDiscountQty !== undefined) updateFields.maxDiscountQty = maxDiscountQty ? Number(maxDiscountQty) : null;
    // Variant limit: kept only while the scope is still a single service; switching the scope
    // away from 'service' clears it so a stale list can't silently restrict a later promo.
    if (req.body.variantIds !== undefined || appliesTo !== undefined) {
      const effectiveScope = appliesTo !== undefined ? appliesTo : promo.appliesTo;
      const incoming = req.body.variantIds !== undefined ? req.body.variantIds : promo.variantIds;
      updateFields.variantIds = (effectiveScope === 'service' && Array.isArray(incoming)) ? incoming.filter(Boolean) : [];
    }

    // Zones this promo is limited to (empty = every zone). Same rule as createPromo: a Zone Admin
    // can only ever scope to their own zone(s). Previously update ignored zoneIds entirely, so a
    // promo's zones could be set at creation but never edited afterwards.
    if (req.body.zoneIds !== undefined) {
      let ids = Array.isArray(req.body.zoneIds) ? req.body.zoneIds : [];
      const zoneScope = req.zoneScope;
      if (zoneScope && !zoneScope.isSuperAdmin) {
        ids = ids.filter(z => zoneScope.zoneIds.includes(z.toString()));
        if (ids.length === 0) ids = zoneScope.zoneIds;
      }
      updateFields.zoneIds = ids;
    }
    if (req.body.serviceOverrides !== undefined) {
      updateFields.serviceOverrides = Array.isArray(req.body.serviceOverrides)
        ? req.body.serviceOverrides
            .filter(o => o && o.serviceId && o.discountValue !== undefined && o.discountValue !== null && Number(o.discountValue) >= 0)
            .map(o => ({ serviceId: o.serviceId, discountValue: Number(o.discountValue) }))
        : [];
    }

    const updatedPromo = await PromoCode.findByIdAndUpdate(
      req.params.id,
      updateFields,
      { new: true, runValidators: true }
    );

    res.status(200).json({ success: true, data: updatedPromo });
  } catch (error) {
    console.error('Update promo error:', error);
    res.status(500).json({ success: false, message: 'Server error while updating promo code' });
  }
};

// Delete Promo Code (Admin Only)
exports.deletePromo = async (req, res) => {
  try {
    const promo = await PromoCode.findByIdAndDelete(req.params.id);
    if (!promo) {
      return res.status(404).json({ success: false, message: 'Promo code not found.' });
    }
    res.status(200).json({ success: true, message: 'Promo code deleted successfully.' });
  } catch (error) {
    console.error('Delete promo error:', error);
    res.status(500).json({ success: false, message: 'Server error while deleting promo code' });
  }
};

// Apply/Verify Promo Code (User checkout — preview only, never persists anything).
// Uses the exact same validation/calculation as createBooking's real, server-side re-check
// (utils/promoValidator.js), so this preview can never drift out of sync with what actually
// gets charged when the booking is placed.
exports.applyPromo = async (req, res) => {
  try {
    // serviceIds (every line in the cart) is preferred; serviceId (legacy, first line only) is
    // kept for any older caller — validateAndCalculatePromo falls back to it automatically.
    //
    // `categoryGroups` is only sent by a MULTI-category checkout (one booking per category —
    // see bookingGroupController) — one entry per category, each with its OWN basePrice/
    // serviceIds. A single-category checkout never sends it, so that path is completely
    // unchanged below.
    // `lineVariants` ([{ serviceId, variantId }]) = the variants actually in the cart; needed only
    // to check a variant-limited promo (booking creation builds its own from the booked items).
    const { code, serviceId, serviceIds, basePrice, quantity, lat, lng, categoryGroups, lineVariants } = req.body;

    // Resolve the zone the same way createBooking does — from coordinates, server-side, never
    // from a client-supplied zoneId. Keeping both call sites on findZoneByLocation is what stops
    // the preview from offering a discount that the booking would then reject as out-of-area.
    // When no usable coordinates are sent, zoneId stays null and the zone check is skipped here;
    // the booking still enforces it against the address it resolves for itself.
    let zoneId = null;
    if (typeof lat === 'number' && typeof lng === 'number') {
      try {
        const { findZoneByLocation } = require('../../services/zoneService');
        const zone = await findZoneByLocation(lat, lng);
        zoneId = zone?._id || null;
      } catch (zoneErr) {
        console.error('Apply promo: zone resolution failed, skipping zone check:', zoneErr);
      }
    }

    if (Array.isArray(categoryGroups) && categoryGroups.length > 0) {
      // Multi-category preview: the SAME resolution bookingGroupController.createBookingGroup
      // uses for the real bookings, so the amount shown here can never drift from what actually
      // gets charged — this is the fix for the bug where a service-scoped code previewed its
      // discount against the cart's COMBINED total instead of just the category it targets.
      const { resolvePromoAcrossGroups } = require('../../utils/promoValidator');
      const { label, promo, discountAmount } = await resolvePromoAcrossGroups({
        code,
        groups: categoryGroups.map((g) => ({
          label: g.categoryTitle,
          basePrice: g.basePrice,
          serviceIds: g.serviceIds,
          lineVariants: g.lineVariants,
          quantity: g.quantity
        })),
        userId: req.user?.id || null,
        zoneId
      });

      const targetGroup = categoryGroups.find((g) => g.categoryTitle === label);
      const targetBasePrice = Number(targetGroup?.basePrice) || 0;

      return res.status(200).json({
        success: true,
        message: 'Promo code applied successfully!',
        data: {
          code: promo.code,
          discountType: promo.discountType,
          discountValue: promo.discountValue,
          discountAmount,
          // Which category this discount belongs to, and that category's own price before/after
          // the discount — so the checkout can attribute the discount to the right line instead
          // of subtracting it from the combined total.
          categoryTitle: label,
          categoryBasePrice: targetBasePrice,
          categoryFinalPrice: Number((targetBasePrice - discountAmount).toFixed(2)),
          finalPrice: Number((Number(basePrice) - discountAmount).toFixed(2))
        }
      });
    }

    // Preview runs the same validation the booking will, including the per-user limit and zone
    // scope, so the customer is never shown a discount that will be rejected at checkout.
    const { discountAmount, promo } = await validateAndCalculatePromo({
      lineVariants,
      code,
      basePrice,
      serviceId,
      serviceIds,
      quantity,
      userId: req.user?.id || null,
      zoneId
    });

    res.status(200).json({
      success: true,
      message: 'Promo code applied successfully!',
      data: {
        code: promo.code,
        discountType: promo.discountType,
        discountValue: promo.discountValue,
        discountAmount,
        finalPrice: Number((Number(basePrice) - discountAmount).toFixed(2))
      }
    });
  } catch (error) {
    if (error instanceof PromoValidationError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Apply promo error:', error);
    res.status(500).json({ success: false, message: 'Server error while validating promo code' });
  }
};

// Get Active Promo Codes (Public)
// This route is intentionally NOT behind `authenticate` (see routes/public-routes/promo.routes.js)
// — guests can browse offers before signing in. But deciding whether to include a 'specific'
// -audience promo needs to know who's asking, so this reads the bearer token IF one is present
// and silently treats any failure (missing/expired/invalid) as "guest" rather than rejecting the
// request. Self-contained to this one function — it does not touch the shared `authenticate`
// middleware or any other route.
const softResolveUserId = (req) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return null;
    const { verifyAccessToken } = require('../../utils/tokenService');
    const decoded = verifyAccessToken(header.split(' ')[1]);
    return decoded?.userId || null;
  } catch (_err) {
    return null;
  }
};

exports.getActivePublicPromos = async (req, res) => {
  try {
    const today = new Date();
    const userId = softResolveUserId(req);

    // Zone the customer is in, resolved from their coordinates the same way checkout/booking
    // creation does. A promo limited to specific zones (PromoCode.zoneIds) must only be LISTED to
    // customers in those zones — it used to be listed everywhere and only rejected ("not
    // available in your area") once tapped. With no usable coordinates the zone is unknown, so
    // only promos that work in every zone are listed rather than guessing.
    let zoneId = null;
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (req.query.lat !== undefined && req.query.lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng)) {
      try {
        const { findZoneByLocation } = require('../../services/zoneService');
        const zone = await findZoneByLocation(lat, lng);
        zoneId = zone?._id || null;
      } catch (zoneErr) {
        console.error('Public promos: zone resolution failed, listing zone-free promos only:', zoneErr);
      }
    }

    const promos = await PromoCode.find({
      isActive: true,
      expiryDate: { $gt: today },
      // Hidden promos are redeemable (by typing the exact code) but never listed here — for
      // 'all'-audience and 'specific'-audience promos alike.
      isHidden: { $ne: true },
      $and: [
        // A 'specific'-audience promo only appears in the list for the exact customers it targets;
        // a guest (no resolvable userId) never sees one. 'all'-audience promos are unaffected.
        {
          $or: [
            { userScope: { $ne: 'specific' } },
            ...(userId ? [{ userScope: 'specific', allowedUserIds: userId }] : [])
          ]
        },
        // Zone: every-zone promos (empty/absent zoneIds) always; a zone-limited one only when the
        // customer's zone is among its zones.
        {
          $or: [
            { zoneIds: { $exists: false } },
            { zoneIds: { $size: 0 } },
            ...(zoneId ? [{ zoneIds: zoneId }] : [])
          ]
        }
      ]
    })
      .populate('serviceId', 'title variants._id variants.title')
      .populate('categoryId', 'title')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, data: promos });
  } catch (error) {
    console.error('Get public active promos error:', error);
    res.status(500).json({ success: false, message: 'Server error while fetching active promo codes' });
  }
};

// Promo Analytics (Admin Only)
// Total/active/expired counts + usage-based stats (usage, discount given, revenue generated,
// most-used, highest-discount, average discount, last-used) computed straight from Booking
// records — no separate ledger to keep in sync, Booking.promoApplied/promoCodeId IS the ledger.
exports.getPromoAnalytics = async (req, res) => {
  try {
    const now = new Date();

    const [totalPromoCodes, activePromoCodes, expiredPromoCodes] = await Promise.all([
      PromoCode.countDocuments({}),
      PromoCode.countDocuments({ isActive: true, expiryDate: { $gte: now } }),
      PromoCode.countDocuments({ expiryDate: { $lt: now } })
    ]);

    const usageStats = await Booking.aggregate([
      { $match: { promoApplied: true, promoCodeId: { $ne: null } } },
      {
        $group: {
          _id: '$promoCodeId',
          code: { $first: '$promoCode' },
          totalUsage: { $sum: 1 },
          totalDiscountGiven: { $sum: '$promoDiscountAmount' },
          totalRevenueGenerated: { $sum: '$finalAmount' },
          lastUsedDate: { $max: '$createdAt' }
        }
      }
    ]);

    const totalUsage = usageStats.reduce((sum, s) => sum + s.totalUsage, 0);
    const totalDiscountGiven = parseFloat(usageStats.reduce((sum, s) => sum + s.totalDiscountGiven, 0).toFixed(2));
    const totalRevenueGenerated = parseFloat(usageStats.reduce((sum, s) => sum + s.totalRevenueGenerated, 0).toFixed(2));
    const averageDiscount = totalUsage > 0 ? parseFloat((totalDiscountGiven / totalUsage).toFixed(2)) : 0;
    const lastUsedDate = usageStats.reduce((latest, s) => (!latest || s.lastUsedDate > latest ? s.lastUsedDate : latest), null);

    const mostUsedPromo = usageStats.length > 0
      ? usageStats.reduce((max, s) => (s.totalUsage > max.totalUsage ? s : max))
      : null;
    const highestDiscountPromo = usageStats.length > 0
      ? usageStats.reduce((max, s) => (s.totalDiscountGiven > max.totalDiscountGiven ? s : max))
      : null;

    res.status(200).json({
      success: true,
      data: {
        totalPromoCodes,
        activePromoCodes,
        expiredPromoCodes,
        totalUsage,
        totalDiscountGiven,
        totalRevenueGenerated,
        averageDiscount,
        lastUsedDate,
        mostUsedPromo: mostUsedPromo ? { code: mostUsedPromo.code, usage: mostUsedPromo.totalUsage } : null,
        highestDiscountPromo: highestDiscountPromo ? { code: highestDiscountPromo.code, discountGiven: parseFloat(highestDiscountPromo.totalDiscountGiven.toFixed(2)) } : null
      }
    });
  } catch (error) {
    console.error('Get promo analytics error:', error);
    res.status(500).json({ success: false, message: 'Server error while computing promo analytics' });
  }
};

// Promo Usage History (Admin Only) — every booking a promo was actually redeemed on.
exports.getPromoUsageHistory = async (req, res) => {
  try {
    const { code, startDate, endDate, page = 1, limit = 20 } = req.query;

    const query = { promoApplied: true };
    if (code) query.promoCode = String(code).trim().toUpperCase();
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [bookings, total] = await Promise.all([
      Booking.find(query)
        .select('bookingNumber userId vendorId serviceId serviceName promoCode promoDiscountAmount originalAmount finalAmount createdAt paymentStatus status')
        .populate('userId', 'name phone')
        .populate('vendorId', 'name businessName')
        .populate('serviceId', 'title')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Booking.countDocuments(query)
    ]);

    const data = bookings.map(b => ({
      bookingId: b._id,
      bookingNumber: b.bookingNumber,
      customer: b.userId?.name || 'N/A',
      vendor: b.vendorId?.name || b.vendorId?.businessName || 'Unassigned',
      service: b.serviceId?.title || b.serviceName || 'N/A',
      promoCode: b.promoCode,
      discountAmount: b.promoDiscountAmount,
      originalAmount: b.originalAmount,
      finalPaidAmount: b.finalAmount,
      bookingDate: b.createdAt,
      paymentStatus: b.paymentStatus,
      bookingStatus: b.status
    }));

    res.status(200).json({
      success: true,
      data,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get promo usage history error:', error);
    res.status(500).json({ success: false, message: 'Server error while fetching promo usage history' });
  }
};

/**
 * A service's admin earning, for the promo-creation form's flat-discount cap (Admin -> Promos ->
 * Restricted Service). Vendor payout is a fixed amount per PricingConfig row
 * (serviceId+zoneId+variantId) — the customer price minus that fixed base IS exactly what admin
 * keeps on that row, independent of anything else (see vendorPayoutBase everywhere in
 * commissionService.js/vendorBookingController.js). A flat promo bigger than this margin doesn't
 * touch the vendor at all — vendorPayoutBase never becomes discount-aware — it just makes the
 * ADMIN's own take on this service negative, which is exactly what admin asked to see and avoid
 * before creating the code, not after.
 *
 * One service can have several PricingConfig rows (one per zone/variant combination) with
 * different customerPrice/vendorPayoutBase — this returns every row's own margin plus the
 * minimum across all of them, since a flat promo that fits the tightest-margin row can never
 * push ANY row's admin earning negative.
 */
exports.getServiceEarning = async (req, res) => {
  try {
    const { serviceId } = req.params;
    if (!serviceId) {
      return res.status(400).json({ success: false, message: 'serviceId is required' });
    }

    const PricingConfig = require('../../models/PricingConfig');
    const Zone = require('../../models/Zone');
    const rows = await PricingConfig.find({ serviceId })
      .select('customerPrice vendorPayoutBase zoneId variantId')
      .populate('zoneId', 'name')
      .populate('variantId', 'title')
      .lean();

    if (rows.length === 0) {
      return res.status(200).json({
        success: true,
        data: { rows: [], minAdminEarning: null, message: 'No pricing configured for this service yet.' }
      });
    }

    const rowsWithMargin = rows.map(r => {
      const customerPrice = Number(r.customerPrice) || 0;
      const vendorPayoutBase = Number(r.vendorPayoutBase) || 0;
      return {
        zoneName: r.zoneId?.name || 'Global',
        variantTitle: r.variantId?.title || null,
        customerPrice,
        vendorPayoutBase,
        adminEarning: Math.max(0, parseFloat((customerPrice - vendorPayoutBase).toFixed(2)))
      };
    });

    const minAdminEarning = Math.min(...rowsWithMargin.map(r => r.adminEarning));

    res.status(200).json({
      success: true,
      data: { rows: rowsWithMargin, minAdminEarning }
    });
  } catch (error) {
    console.error('Get service earning error:', error);
    res.status(500).json({ success: false, message: 'Server error while fetching service earning' });
  }
};

/**
 * Full "who keeps what, after this promo" picture for the admin's Create/Edit Promo screen —
 * feeds https://doormeets.com/admin/promos "20% off → admin keeps ₹X, vendor keeps ₹Y" table.
 *
 * A promo's discount is split 50/50 between admin's margin and the vendor's payout (see
 * Booking.promoAdminShare's doc comment and utils/promoValidator.js). For every service in scope
 * (one service, a whole category, or — with no filter — every service that has pricing configured),
 * this resolves that service's real PricingConfig figures and computes: what admin/vendor each
 * keep BEFORE the promo, what each would keep AFTER the given discount is split, and whether that
 * split is safe (never pushes either side negative). A service can have several PricingConfig
 * rows (one per zone/variant) — this uses the WORST-margin row for the safety flag/cap, since a
 * promo that's safe on the tightest row is safe everywhere; the admin can still see every row
 * as `rows` inside `lowestRow` context isn't needed here, this returns the summary the table
 * needs, same convention as getServiceEarning's own minAdminEarning-across-rows choice.
 *
 * Query: serviceId (single service) OR categoryId (every service in it) OR neither (every priced
 * service — capped to avoid returning a runaway payload). discountType/discountValue describe the
 * promo being drafted; promoId (optional) merges in that promo's already-saved serviceOverrides
 * so a reopened edit shows what's currently configured.
 *
 * GET /admin/promos/margin-preview
 */
exports.getPromoMarginPreview = async (req, res) => {
  try {
    const { serviceId, categoryId, promoId } = req.query;
    const discountType = req.query.discountType === 'flat' ? 'flat' : 'percentage';
    const discountValue = Number(req.query.discountValue) || 0;

    // Zones the promo is limited to (comma-separated ids). When given, only pricing rows for those
    // zones (plus zone-less/global rows) count — so safety is judged against the zones the promo
    // will actually run in, and services not sold there don't show up at all. Empty = all zones.
    const zoneIdSet = new Set(
      String(req.query.zoneIds || '').split(',').map(z => z.trim()).filter(Boolean)
    );
    // Variants the promo is limited to (single-service promos only): safety is judged on just
    // those variants' pricing, not the service's other variants.
    const variantIdSet = new Set(
      String(req.query.variantIds || '').split(',').map(v => v.trim()).filter(Boolean)
    );

    const Service = require('../../models/Service');
    const PricingConfig = require('../../models/PricingConfig');

    let targetServices;
    const SERVICE_CAP = 1000; // sane upper bound for the no-filter ("all services") case
    if (serviceId) {
      targetServices = await Service.find({ _id: serviceId }).select('title categoryId basePrice variants._id variants.title').lean();
    } else if (categoryId) {
      targetServices = await Service.find({ categoryId }).select('title categoryId basePrice variants._id variants.title').lean();
    } else {
      targetServices = await Service.find({}).select('title categoryId basePrice variants._id variants.title').limit(SERVICE_CAP).lean();
    }

    if (targetServices.length === 0) {
      return res.status(200).json({ success: true, data: { services: [], truncated: false } });
    }

    let existingOverrides = {};
    if (promoId) {
      const promo = await PromoCode.findById(promoId).select('serviceOverrides').lean();
      (promo?.serviceOverrides || []).forEach(o => { existingOverrides[String(o.serviceId)] = o.discountValue; });
    }

    const serviceIds = targetServices.map(s => s._id);
    const allRows = await PricingConfig.find({ serviceId: { $in: serviceIds } })
      .select('serviceId customerPrice vendorPayoutBase zoneId variantId')
      .populate('zoneId', 'name')
      .lean();

    const rowsByService = {};
    allRows.forEach(r => {
      if (zoneIdSet.size > 0 && r.zoneId && !zoneIdSet.has(String(r.zoneId._id || r.zoneId))) return;
      if (variantIdSet.size > 0 && serviceId && !(r.variantId && variantIdSet.has(String(r.variantId)))) return;
      const key = String(r.serviceId);
      if (!rowsByService[key]) rowsByService[key] = [];
      rowsByService[key].push(r);
    });

    const computeForRow = (customerPrice, vendorPayoutBase, value) => {
      const adminMargin = Math.max(0, parseFloat((customerPrice - vendorPayoutBase).toFixed(2)));
      const rawDiscount = discountType === 'flat' ? value : (customerPrice * value) / 100;
      const cappedDiscount = Math.min(rawDiscount, customerPrice);
      const requiredShare = parseFloat((cappedDiscount / 2).toFixed(2));
      const isSafe = requiredShare <= adminMargin && requiredShare <= vendorPayoutBase;
      const safeCeiling = Math.min(adminMargin, vendorPayoutBase) * 2;
      const maxSafeDiscountValue = discountType === 'flat'
        ? parseFloat(safeCeiling.toFixed(2))
        : parseFloat((customerPrice > 0 ? Math.min(100, (safeCeiling / customerPrice) * 100) : 0).toFixed(2));
      return {
        customerPrice,
        vendorPayoutBase,
        adminMarginBefore: adminMargin,
        vendorPayoutBefore: vendorPayoutBase,
        discountAmount: parseFloat(cappedDiscount.toFixed(2)),
        adminShare: requiredShare,
        vendorShare: requiredShare,
        adminMarginAfter: parseFloat(Math.max(0, adminMargin - requiredShare).toFixed(2)),
        vendorPayoutAfter: parseFloat(Math.max(0, vendorPayoutBase - requiredShare).toFixed(2)),
        isSafe,
        maxSafeDiscountValue
      };
    };

    const services = targetServices.map(svc => {
      const key = String(svc._id);
      const rows = rowsByService[key] || [];
      const effectiveValue = existingOverrides[key] !== undefined ? existingOverrides[key] : discountValue;

      if (rows.length === 0) {
        return {
          serviceId: svc._id,
          title: svc.title,
          hasPricing: false,
          isSafe: null,
          currentOverride: existingOverrides[key] !== undefined ? existingOverrides[key] : null
        };
      }

      // Variant names live on the Service itself (Service.variants[]), not in a separate
      // collection — so they're looked up here; a plain service with no variants has none.
      const variantTitle = (variantId) => (
        variantId ? (svc.variants || []).find(v => String(v._id) === String(variantId))?.title || null : null
      );
      const rowResults = rows.map(r => ({
        zoneName: r.zoneId?.name || 'Global',
        variantTitle: variantTitle(r.variantId),
        ...computeForRow(Number(r.customerPrice) || 0, Number(r.vendorPayoutBase) || 0, effectiveValue)
      }));
      // Worst-margin row drives the safety flag/cap — a split safe on the tightest row is safe
      // on every row (see doc comment above).
      const worst = rowResults.reduce((min, r) => (r.maxSafeDiscountValue < min.maxSafeDiscountValue ? r : min));

      return {
        serviceId: svc._id,
        title: svc.title,
        hasPricing: true,
        rows: rowResults,
        ...worst,
        currentOverride: existingOverrides[key] !== undefined ? existingOverrides[key] : null
      };
    });

    // With a zone filter, a service that has no pricing in the chosen zones isn't sold there —
    // leave it out rather than list it as "no pricing configured" (unless it was asked for by id).
    const zoneFiltered = zoneIdSet.size > 0 && !serviceId;
    const visibleServices = zoneFiltered ? services.filter(s => s.hasPricing) : services;

    res.status(200).json({
      success: true,
      data: {
        discountType,
        discountValue,
        services: visibleServices,
        zoneFiltered,
        hiddenNotInZones: zoneFiltered ? services.length - visibleServices.length : 0,
        truncated: !serviceId && !categoryId && targetServices.length === SERVICE_CAP
      }
    });
  } catch (error) {
    console.error('Get promo margin preview error:', error);
    res.status(500).json({ success: false, message: 'Server error while computing promo margin preview' });
  }
};
