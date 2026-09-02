const PromoCode = require('../../models/PromoCode');
const Booking = require('../../models/Booking');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');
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

    const promo = await PromoCode.create({
      code: uppercaseCode,
      discountType,
      discountValue: Number(discountValue),
      minOrderValue: Number(minOrderValue || 0),
      appliesTo: appliesTo || 'all',
      serviceId: serviceId || null,
      categoryId: categoryId || null,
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
    if (Object.keys(zoneFilter).length > 0) Object.assign(query, zoneFilter);

    const promos = await PromoCode.find(query)
      .populate('serviceId', 'title')
      .populate('categoryId', 'title')
      .populate('allowedUserIds', 'name phone')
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
    const { code, serviceId, serviceIds, basePrice, quantity, lat, lng, categoryGroups } = req.body;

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

    const promos = await PromoCode.find({
      isActive: true,
      expiryDate: { $gt: today },
      // Hidden promos are redeemable (by typing the exact code) but never listed here — for
      // 'all'-audience and 'specific'-audience promos alike.
      isHidden: { $ne: true },
      // A 'specific'-audience promo only appears in the list for the exact customers it targets;
      // a guest (no resolvable userId) never sees one. 'all'-audience promos are unaffected.
      $or: [
        { userScope: { $ne: 'specific' } },
        ...(userId ? [{ userScope: 'specific', allowedUserIds: userId }] : [])
      ]
    })
      .populate('serviceId', 'title')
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
