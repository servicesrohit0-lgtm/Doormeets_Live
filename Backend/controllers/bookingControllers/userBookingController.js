const mongoose = require('mongoose');
const Booking = require('../../models/Booking');
const { isOnlinePaymentDisabledFor } = require('../../utils/onlinePaymentGuard');
const Service = require('../../models/Service');
const Category = require('../../models/Category');
const Cart = require('../../models/Cart');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const Review = require('../../models/Review');
const Worker = require('../../models/Worker');
const { validationResult } = require('express-validator');
const { BOOKING_STATUS, PAYMENT_STATUS } = require('../../utils/constants');
const { createNotification } = require('../notificationControllers/notificationController');
const { sendNotificationToUser, sendNotificationToVendor, sendNotificationToWorker } = require('../../services/firebaseAdmin');
const { sanitizeCustomerNameForVendor } = require('../../utils/customerPrivacy');
const { isInstantBookingEnabledForZone } = require('../../utils/instantBookingAvailability');

/**
 * Create a new booking
 */
const createBooking = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    let {
      serviceId,
      vendorId,
      address,
      scheduledDate,
      scheduledTime,
      timeSlot,
      userNotes,
      paymentMethod,
      amount,
      isPlusAdded,
      bookedItems, // Array of specific items from cart
      visitingCharges: reqVisitingCharges,
      visitationFee: reqVisitationFee, // Backward compatibility
      basePrice: reqBasePrice,
      discount: reqDiscount,
      tax: reqTax,
      // Metadata from frontend
      serviceCategory: reqServiceCategory,
      categoryIcon: reqCategoryIcon,
      brandName: reqBrandName,
      brandIcon: reqBrandIcon,
      bookingType, // Extract bookingType
      isConsultation,
      promoCode,
      voucherCode,
      dynamicFields,
      redeemLoyaltyPoints,
      applyWallet,
      walletAmountRequested,
      userGstNumber,
      zoneId,
      // Internal-only flag set by bookingGroupController for every category booking after the
      // first in a multi-category checkout — see its own comment for why. Never sent by the
      // client directly (the checkout payload has no such field).
      skipInstantMarkup,
      // IMAGE_CONSULTANT bookings only: catalog products the customer picked and photos they
      // uploaded of their own space/item, both informational for the vendor — see
      // Booking.js's selectedConsultantProducts/customerUploadedImages for the schema.
      selectedConsultantProducts: reqSelectedConsultantProducts,
      customerUploadedImages: reqCustomerUploadedImages
    } = req.body;

    // Accounts that may not pay online (Razorpay): no online booking and no online COD advance.
    const onlinePaymentBlocked = await isOnlinePaymentDisabledFor(req);
    if (onlinePaymentBlocked && (paymentMethod === 'online' || paymentMethod === 'razorpay')) {
      return res.status(403).json({
        success: false,
        code: 'ONLINE_PAYMENT_DISABLED',
        message: 'Online payment is not available for this account. Please choose Pay At Home.'
      });
    }

    let visitingCharges = reqVisitingCharges !== undefined ? reqVisitingCharges : (reqVisitationFee || 0);

    // Calculate total value from booked items or fallback to base (Move to top)
    let totalServiceValue = 0;
    if (bookedItems && bookedItems.length > 0) {
      totalServiceValue = bookedItems.reduce((sum, item) => {
        const itemPrice = item.card?.price || item.price || 0;
        return sum + (itemPrice * (item.quantity || 1));
      }, 0);
    }
    // What the client's cart lines add up to, before any server-side fallback below — the
    // IMAGE_CONSULTANT fee check compares against this.
    const clientItemsTotal = totalServiceValue;
    // Note: Fallback to service.basePrice is done later if totalServiceValue is 0 AND service is loaded.
    // But we need 'service' to define fallback.
    // 'service' is loaded at line 46.
    // So we must calculate it AFTER loading service but BEFORE usage.
    // Usage is at line 98. Service loaded at 46.
    // So distinct placement: AFTER line 52.

    // Handle serviceId if it's an object (from populated cart data)
    if (typeof serviceId === 'object' && serviceId._id) {
      serviceId = serviceId._id;
    }

    // 1. Parallel Fetching: Service and User
    const [service, user] = await Promise.all([
      Service.findById(serviceId).select('title basePrice discountPrice description images iconUrl categoryId category categoryIds type serviceType isConsultation codAdvanceAmount codEnabled packages subCategoryId').lean(),
      User.findById(userId).select('name phone wallet plans loyaltyPoints')
    ]);

    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found'
      });
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // 2. Fetch Category if exists
    const categoryId = service.categoryId || service.categoryIds?.[0];
    const category = categoryId ? await Category.findById(categoryId).select('title icon image slug status zoneIds comingSoonZoneIds minWalletBalance minCartAmount minCartServiceCharge minCartServiceChargeAdminShare minCartServiceChargeVendorShare').lean() : null;

    // 2b. Resolve the real category/sub-category of EVERY booked line from its Service.
    //
    // A booking is one category's worth of work: checkout sends one card (one category) at a
    // time, so a payload spanning two categories is a client bug and is rejected rather than
    // silently dispatched to a vendor who only covers the first one.
    //
    // The sub-categories collected here become the booking's requiredSubCategoryIds — the vendor
    // who receives it must be assigned all of them (see vendorMatchService.buildSubCategoryCondition).
    // Resolved from the Service documents, never from the client, so a tampered or stale cart
    // payload cannot widen the vendor pool.
    let requiredSubCategoryIds = [];
    let lineServiceMeta = [];
    const lineServiceIds = Array.isArray(bookedItems)
      ? Array.from(new Set(
          bookedItems
            .map((item) => {
              const raw = item.serviceId;
              if (!raw) return null;
              return typeof raw === 'object' ? (raw._id || raw.id) : raw;
            })
            .filter(Boolean)
            .map(String)
        ))
      : [];

    if (lineServiceIds.length > 0) {
      lineServiceMeta = await Service.find({ _id: { $in: lineServiceIds } })
        .select('categoryId categoryIds subCategoryId title')
        .lean();

      const lineCategoryIds = new Set();
      lineServiceMeta.forEach((svc) => {
        const catId = svc.categoryId || svc.categoryIds?.[0];
        if (catId) lineCategoryIds.add(catId.toString());
        if (svc.subCategoryId) requiredSubCategoryIds.push(svc.subCategoryId.toString());
      });

      if (categoryId) lineCategoryIds.add(categoryId.toString());

      if (lineCategoryIds.size > 1) {
        return res.status(400).json({
          success: false,
          code: 'MIXED_CATEGORY_BOOKING',
          message: 'A booking can only contain services from one category. Please book each category separately.'
        });
      }

      requiredSubCategoryIds = Array.from(new Set(requiredSubCategoryIds));
    }

    // Older clients don't send per-line serviceIds; fall back to the primary service so those
    // bookings keep matching exactly as they did before.
    if (requiredSubCategoryIds.length === 0 && service.subCategoryId) {
      requiredSubCategoryIds = [service.subCategoryId.toString()];
    }

    // Calculate total value from booked items or fallback to service base price
    if (totalServiceValue === 0) {
      totalServiceValue = service.basePrice || 500;
    }

    // Pending admin-imposed penalty (User.wallet.penalty, set from Admin -> Users). It is added to
    // THIS booking's payable amount and belongs 100% to the platform: the amount entered is the
    // GST-inclusive figure the customer pays, split into pre-tax (net) and GST with the usual
    // inclusive formula  net = gross * 100 / (100 + rate)  (100 at 18% -> 84.75 + 15.25 GST).
    // commissionService.js reads these from the booking and credits all of it to admin revenue,
    // never to the vendor.
    const r2p = (n) => parseFloat(Number(n).toFixed(2));
    const pendingPenalty = r2p(Math.max(0, Number(user?.wallet?.penalty) || 0));
    // A customer with a pending penalty must pay it first (Pay penalty in the app); only then can they book.
    // Bookings an admin makes for the customer are not blocked: the admin collects it with that booking.
    if (pendingPenalty > 0 && !req.body.adminNoOtp) {
      return res.status(403).json({
        success: false,
        code: 'PENALTY_DUE',
        penalty: pendingPenalty,
        message: `You have a pending penalty of ₹${pendingPenalty}. Please pay it first to book a service.`
      });
    }
    // Pre-tax / GST split of the penalty is computed just before the booking is saved, once the
    // zone is known, at the SAME GST % the admin's income on this booking is taxed at.
    let penaltyNet = 0;
    let penaltyGst = 0;

    // --- VENDOR SEARCH LOGIC ---
    const { findNearbyVendors, geocodeAddress } = require('../../services/locationService');
    const { findZoneByLocation } = require('../../services/zoneService');
    let nearbyVendors = [];
    // Vendors eligible for this service/zone, before any time-based filtering. Kept at this
    // scope so the slot-availability gate below can tell "nobody serves this" apart from
    // "everybody who serves this is busy at the requested time".
    let eligibleVendorIds = [];
    let slotHadEligibleVendors = false;
    // The EXACT params the zone match ran with. The slot gate re-uses this object rather than
    // rebuilding it, so the diagnostic funnel can never describe a different query than the one
    // that actually selected the vendors.
    let vendorMatchParams = null;

    // Determine booking location (prioritize frontend coordinates)
    let bookingLocation;
    if (address.lat && address.lng) {
      bookingLocation = { lat: address.lat, lng: address.lng };
    } else {
      bookingLocation = await geocodeAddress(
        `${address.addressLine1}, ${address.city}, ${address.state} ${address.pincode}`
      );
    }

    // STEP 1: Resolve the booking's zone FIRST, directly from its coordinates. This is the
    // single source of truth used for every vendor match below — we deliberately do not
    // trust a client-supplied zoneId, the server derives it independently from the address
    // so it can never be spoofed or stale.
    let resolvedBookingZone = null;
    if (bookingLocation && typeof bookingLocation.lat === 'number' && typeof bookingLocation.lng === 'number') {
      resolvedBookingZone = await findZoneByLocation(bookingLocation.lat, bookingLocation.lng);
    }
    // Fallback: If coordinates failed to resolve a zone, match by city name
    if (!resolvedBookingZone && (address?.city || req.body?.cityName)) {
      const searchCity = (address?.city || req.body?.cityName || '').trim();
      if (searchCity) {
        const Zone = require('../../models/Zone');
        resolvedBookingZone = await Zone.findOne({
          isActive: true,
          name: new RegExp(`^${searchCity}`, 'i')
        });
        if (resolvedBookingZone) {
          console.log(`[CreateBooking] Resolved booking zone via city fallback: ${resolvedBookingZone.name} (${resolvedBookingZone._id})`);
        }
      }
    }
    if (resolvedBookingZone) {
      console.log(`[CreateBooking] Resolved booking zone: ${resolvedBookingZone.name} (${resolvedBookingZone._id})`);
    } else {
      console.warn('[CreateBooking] Could not resolve a zone for this booking address. Booking will require manual admin assignment.');
    }

    let instantBookingSettings = null;
    if (bookingType === 'instant') {
      const Settings = require('../../models/Settings');
      instantBookingSettings = await Settings.findOne({ type: 'global' })
        .select('isInstantBookingEnabled instantBookingZoneIds instantBookingZoneSettings')
        .populate('instantBookingZoneSettings.zoneId', 'name isActive').lean();
      if (!isInstantBookingEnabledForZone(instantBookingSettings, resolvedBookingZone?._id, address?.city || resolvedBookingZone?.name)) {
        return res.status(400).json({
          success: false,
          code: 'INSTANT_BOOKING_DISABLED_FOR_ZONE',
          message: `Instant booking is currently unavailable in ${resolvedBookingZone?.name || address?.city || 'this area'}. Please choose a scheduled time.`
        });
      }
    }

    // Zone consistency validation — "Customer Zone, Category Zone, Price Matrix Zone, Vendor
    // Zone must all belong to the same zone." Vendor zone is already enforced below (direct-
    // booking guard + auto-match query). Category/pricing use the same "empty/null = global"
    // convention established for Category.zoneIds elsewhere — only reject when the admin has
    // explicitly restricted this category/price to zones that exclude the customer's own.
    if (resolvedBookingZone) {
      if (resolvedBookingZone.isComingSoon) {
        return res.status(400).json({
          success: false,
          message: `Services in ${resolvedBookingZone.name} are coming soon and not yet available for booking.`
        });
      }

      // Zone-wise order pause: the zone itself, its categories and vendors all stay visible to
      // the customer (browsing is unaffected) — only NEW order/booking creation is blocked, with
      // whatever message the admin set for this zone. This is deliberately separate from
      // isActive/isComingSoon, which hide the zone entirely.
      // Zone-wise payment switches (Admin > Settings): COD off = online only, online off = pay at home only.
      if (!req.body.adminNoOtp) {
        const wantsCod = paymentMethod === 'pay_at_home';
        const wantsOnline = ['online', 'razorpay'].includes(String(paymentMethod || '').toLowerCase());
        if (wantsCod && resolvedBookingZone.codEnabled === false) {
          return res.status(400).json({ success: false, code: 'ZONE_COD_DISABLED', message: `Pay at home is not available in ${resolvedBookingZone.name}. Please pay online.` });
        }
        if (wantsOnline && resolvedBookingZone.onlinePaymentEnabled === false) {
          return res.status(400).json({ success: false, code: 'ZONE_ONLINE_DISABLED', message: `Online payment is not available in ${resolvedBookingZone.name}. Please choose pay at home.` });
        }
      }

      if (resolvedBookingZone.isOrderingPaused) {
        return res.status(400).json({
          success: false,
          code: 'ZONE_ORDERING_PAUSED',
          message: resolvedBookingZone.pausedMessage
            || `Orders in ${resolvedBookingZone.name} are temporarily paused. Please try again later.`
        });
      }

      // Enforce the zone blackout on the server as well as in the picker. Instant bookings
      // are unaffected; this only closes scheduled slots for the configured calendar days.
      if (bookingType !== 'instant' && scheduledDate) {
        const { getZoneSlotBookingBlock } = require('../../services/slotAvailabilityService');
        const zoneBlock = await getZoneSlotBookingBlock(resolvedBookingZone._id, scheduledDate, timeSlot?.start || scheduledTime);
        if (zoneBlock.blocked) {
          return res.status(409).json({
            success: false,
            code: 'ZONE_SLOT_BLOCKED',
            message: zoneBlock.message || `Scheduled slots in ${resolvedBookingZone.name} are unavailable for the next ${zoneBlock.days} day(s). Please choose another date.`,
            reopensOn: zoneBlock.reopensOn,
            reopensAt: zoneBlock.reopensAt
          });
        }
      }

      // Zone-wise "Coming Soon": the category is Active elsewhere but not open in this zone yet
      if (category && require('../../utils/categoryZoneStatus').isZoneOnlyComingSoon(category, resolvedBookingZone._id)) {
        return res.status(400).json({
          success: false,
          code: 'CATEGORY_COMING_SOON_IN_ZONE',
          message: `${category.title || 'This service'} is coming soon in ${resolvedBookingZone.name} and cannot be booked yet.`
        });
      }

      if (category && Array.isArray(category.zoneIds) && category.zoneIds.length > 0) {
        const categoryCoversZone = category.zoneIds.some(z => z.toString() === resolvedBookingZone._id.toString());
        if (!categoryCoversZone) {
          return res.status(400).json({
            success: false,
            message: 'This service category is not available in your zone.'
          });
        }
      }

      try {
        const PricingConfig = require('../../models/PricingConfig');
        const anyPricingForService = await PricingConfig.exists({ serviceId, isActive: { $ne: false } });
        if (anyPricingForService) {
          const validPricingExists = await PricingConfig.exists({
            serviceId,
            isActive: { $ne: false },
            $or: [{ zoneId: resolvedBookingZone._id }, { zoneId: null }]
          });
          if (!validPricingExists) {
            return res.status(400).json({
              success: false,
              message: 'This service is not priced for your zone yet. Please contact support.'
            });
          }
        }
      } catch (pricingZoneErr) {
        console.error('[CreateBooking] Price matrix zone validation error:', pricingZoneErr);
      }
    }

    // ─── MINUTE_BASED: the booking's price must cover the duration the customer picked. The cart line
    // carries that duration's price; a stale/wrong basePrice (an older cart that recorded only the
    // minimum-duration price) would otherwise bill a 45-minute booking as the 2-minute minimum.
    if (service.serviceType === 'minute_base' && reqBasePrice !== undefined && clientItemsTotal > 0
      && Number(reqBasePrice) + 0.5 < clientItemsTotal) {
      return res.status(400).json({
        success: false,
        code: 'MINUTE_PRICE_MISMATCH',
        message: 'The price for the selected duration is out of date. Please remove this service from your cart, add it again and retry.'
      });
    }

    // ─── IMAGE_CONSULTANT (image_base): the consultation is a paid booking at the fee the admin
    // set in the service's Price Matrix for this zone, and its request goes to the ONE vendor the
    // admin assigned as consultant. Both are resolved here on the server — never from the client:
    //  • the fee the customer's cart carries must equal it (a stale/tampered price is rejected);
    //  • the assigned vendor is used exactly like a direct booking (only they get the request).
    // With no consultant assigned, normal zone/category vendor matching applies as before.
    if (service.serviceType === 'image_base' && categoryId) {
      const ConsultantPage = require('../../models/ConsultantPage');
      const { resolveConsultationFee } = require('../../utils/consultantFee');
      const consultantPage = await ConsultantPage.findOne({ categoryId }).select('consultantVendorId consultationFee').lean();
      const { available, fee } = await resolveConsultationFee(serviceId, resolvedBookingZone?._id, consultantPage?.consultationFee);
      if (!available) {
        return res.status(400).json({
          success: false,
          message: 'Consultation booking is not available in your zone.'
        });
      }
      if (Math.abs(Number(clientItemsTotal || 0) - fee) > 0.5) {
        return res.status(400).json({
          success: false,
          code: 'CONSULTATION_FEE_CHANGED',
          message: `The consultation fee is ₹${fee}. Please re-add the consultation to your cart and try again.`
        });
      }
      if (consultantPage?.consultantVendorId && !vendorId) {
        vendorId = String(consultantPage.consultantVendorId);
        console.log(`[CreateBooking] IMAGE_CONSULTANT: routing to assigned consultant ${vendorId}`);
      }
    }

    // ─── Painting site survey: a consultation booking at the fee admin set per zone (Admin → Painting →
    // Consultation Fee). Resolved here from the Price Matrix — the cart's price must equal it, so a
    // stale or tampered price is rejected. With no fee rows set the survey stays free, as before.
    {
      const { isPaintingSurveyService } = require('../../utils/paintingSurvey');
      if (await isPaintingSurveyService(serviceId, categoryId)) {
        const { resolveConsultationFee } = require('../../utils/consultantFee');
        const { available, fee } = await resolveConsultationFee(serviceId, resolvedBookingZone?._id, 0);
        if (!available) {
          return res.status(400).json({ success: false, message: 'Painting survey is not available in your zone.' });
        }
        if (Math.abs(Number(clientItemsTotal || 0) - fee) > 0.5) {
          return res.status(400).json({
            success: false,
            code: 'CONSULTATION_FEE_CHANGED',
            message: `The survey fee is ₹${fee}. Please book the survey again to continue.`
          });
        }
      }
    }

    // NOTE: the "Booking Control" toggle (Admin.bookingControlEnabled) used to skip vendor
    // search entirely and route every booking in that zone straight to the admin queue whenever
    // a zone admin had it turned ON. That's no longer how bookings work: every booking now
    // always searches for a vendor in its zone first, exactly like a zone with the toggle OFF —
    // only when no vendor is found (or none accept) does it fall back to the admin queue (which
    // already correctly notifies the specific zone admin responsible for that zone). The toggle
    // field/UI is left in place (dormant) rather than removed, per explicit instruction.
    if (vendorId) {
      // DIRECT BOOKING: User picked a specific vendor
      console.log(`[CreateBooking] Direct booking for vendorId: ${vendorId}`);
      const targetVendor = await Vendor.findById(vendorId).select('name businessName phone address isOnline availability approvalStatus isActive geoLocation settings zoneId zoneIds');

      if (!targetVendor) {
        return res.status(404).json({ success: false, message: 'The selected vendor was not found.' });
      }

      // Admin handing the job to one specific vendor: the vendor must be approved, active and
      // actually qualify for this booking (zone + category + every sub-category) — the same
      // rule the broadcast applies. Customer-picked direct bookings keep their old behaviour.
      if (req.body._adminDirectAssign) {
        const { VENDOR_STATUS } = require('../../utils/constants');
        if (targetVendor.approvalStatus !== VENDOR_STATUS.APPROVED || targetVendor.isActive === false) {
          return res.status(400).json({
            success: false,
            message: `${targetVendor.businessName || targetVendor.name} is not an approved, active vendor.`
          });
        }
        const { findQualifiedVendorIds } = require('../../services/vendorMatchService');
        let adminBrandName = reqBrandName;
        if (!adminBrandName && bookedItems && bookedItems.length > 0) {
          const brands = [...new Set(bookedItems.map(item => item.brandName || item.sectionTitle || item.brand).filter(Boolean))];
          if (brands.length > 0) adminBrandName = brands.join(', ');
        }
        const qualifiedForAdmin = await findQualifiedVendorIds({
          service,
          category,
          categoryTitle: category ? category.title : (reqServiceCategory || service.category),
          zone: resolvedBookingZone,
          brandName: adminBrandName,
          requiredSubCategoryIds,
          isConsultation
        });
        if (!qualifiedForAdmin.map(String).includes(String(targetVendor._id))) {
          return res.status(400).json({
            success: false,
            code: 'VENDOR_NOT_ELIGIBLE',
            message: `${targetVendor.businessName || targetVendor.name} does not cover every service in this booking for this zone. Choose another vendor or broadcast it.`
          });
        }
      }

      // Check if vendor is online/available
      if (!targetVendor.isOnline || targetVendor.availability === 'OFFLINE') {
        return res.status(400).json({
          success: false,
          message: `${targetVendor.businessName || targetVendor.name} is currently offline. Please try another vendor or book later.`
        });
      }

      // Zone guard: a vendor scoped to Zone A must never receive a direct booking whose
      // service location resolves to Zone B, even if the client supplied that vendorId
      // directly (e.g. via a stale cart or a vendor-linked brand/service). Vendors with no
      // zone assigned at all are legacy/unscoped and are allowed through unchanged.
      const vendorHasZoneScope = !!targetVendor.zoneId || (Array.isArray(targetVendor.zoneIds) && targetVendor.zoneIds.length > 0);
      if (vendorHasZoneScope) {
        const vendorZoneIds = new Set([
          ...(targetVendor.zoneId ? [targetVendor.zoneId.toString()] : []),
          ...((targetVendor.zoneIds || []).map(z => z.toString()))
        ]);

        if (!resolvedBookingZone || !vendorZoneIds.has(resolvedBookingZone._id.toString())) {
          return res.status(400).json({
            success: false,
            message: `${targetVendor.businessName || targetVendor.name} does not serve this location. Please choose a vendor available in your zone.`
          });
        }
      }

      // If online, they are the only target
      const vendorObj = targetVendor.toObject();
      vendorObj.distance = 0; // Dist is not critical for direct booking
      nearbyVendors = [vendorObj];
    } else {
      // STEP 2: Zone-first auto-match. If the booking's zone couldn't be resolved at all,
      // there is nothing safe to search — skip straight to an empty result so the booking
      // is routed to admin below, rather than guessing via a city-wide vendor pool.
      // Eligibility (category / zone / sub-category / brand) is resolved by the shared
      // vendorMatchService, so the slot-availability endpoint offers exactly the vendor set
      // this path will look for.
      const { findQualifiedVendorIds } = require('../../services/vendorMatchService');
      const searchCategoryTitle = category ? category.title : (reqServiceCategory || service.category);

      let targetBrandName = reqBrandName;
      if (!targetBrandName && bookedItems && bookedItems.length > 0) {
        const distinctBrands = [...new Set(bookedItems.map(item => item.brandName || item.sectionTitle || item.brand).filter(Boolean))];
        if (distinctBrands.length > 0) {
          targetBrandName = distinctBrands.join(', ');
        }
      }

      vendorMatchParams = {
        service,
        category,
        categoryTitle: searchCategoryTitle,
        zone: resolvedBookingZone,
        brandName: targetBrandName,
        requiredSubCategoryIds,
        isConsultation,
        isScheduledSlot: require('../../services/slotAvailabilityService')
          .isScheduledSlotBooking({ bookingType, scheduledDate, timeSlot, scheduledTime })
      };

      const qualifiedVendorIds = await findQualifiedVendorIds(vendorMatchParams);

      eligibleVendorIds = qualifiedVendorIds;
      slotHadEligibleVendors = qualifiedVendorIds.length > 0;

      console.log(`[CreateBooking] Found ${qualifiedVendorIds.length} vendors offering category "${category ? category.title : 'Unknown'}" in zone "${resolvedBookingZone ? resolvedBookingZone.name : 'unresolved'}".`);

      if (qualifiedVendorIds.length === 0) {
        // No vendor exists in this zone for this category (or the zone couldn't be
        // resolved) — this booking must go to admin for manual reassignment, never to a
        // vendor outside the customer's zone.
        nearbyVendors = [];
      } else {
        // Re-confirm zone + availability/conflict rules on the qualified set (defense in
        // depth — findNearbyVendors independently re-derives the zone from bookingLocation).
        const vendorFilters = {
          _id: { $in: qualifiedVendorIds },
          checkCashLimit: paymentMethod === 'cash',
          bookingType,
          scheduledDate: scheduledDate,
          timeSlot: timeSlot,
          scheduledTime: scheduledTime
        };

        console.log(`[CreateBooking] Searching for ${qualifiedVendorIds.length} specific vendors in zone...`);
        nearbyVendors = await findNearbyVendors(bookingLocation, 10, vendorFilters);
        console.log(`[CreateBooking] Found ${nearbyVendors.length} qualified vendors in the resolved zone.`);
      }
    }

    console.log(`[CreateBooking] Targeting ${nearbyVendors.length} vendors for this booking`);
    // If no vendor is available in the customer's own zone, the booking is routed to admin
    // (bookingStatus 'pending_admin' below) instead of matching a vendor from a different
    // zone. Admin can then manually reassign any vendor via the existing admin queue.
    // --- END VENDOR SEARCH BLOCK ---

    // ─── Slot availability gate ───────────────────────────────────────────────────────
    // "No vendor" is FOUR different situations in this zone, and they must not be conflated:
    //
    //   (a) nobody in this zone serves this category at all -> route to admin. Picking a
    //       different time would not help the customer.
    //   (b) vendors serve it in this zone but none are approved/active/ONLINE right now ->
    //       also route to admin. This is NOT a slot problem: no alternative time can fix it,
    //       and telling the customer "all our professionals are booked" is simply wrong.
    //   (c) vendors are online in this zone but every free identity (owner + online workers)
    //       is occupied for the requested window -> refuse, so the customer picks a time that
    //       actually works. Previously this silently created a pending_admin booking and
    //       charged the customer for a slot no one could work.
    //   (d) at least one is available -> dispatch (handled below).
    //
    // (b) and (c) were previously indistinguishable — both produced SLOT_UNAVAILABLE. The
    // funnel is the zone-scoped count of who survives each gate, so `dispatchable` answers
    // exactly the question "was anyone online and ready before the slot check removed them?".
    if (!vendorId && slotHadEligibleVendors && nearbyVendors.length === 0) {
      const { describeZoneFunnel, formatZoneFunnel } = require('../../services/vendorMatchService');
      const zoneName = resolvedBookingZone?.name || resolvedBookingZone?._id;

      const funnel = await describeZoneFunnel(vendorMatchParams);
      console.warn(formatZoneFunnel(funnel, zoneName));

      // No funnel (diagnostic failed) is treated as "booked", preserving the previous
      // behaviour rather than silently routing a bookable slot to admin.
      const anyoneWasDispatchable = !funnel || funnel.dispatchable > 0;

      if (!anyoneWasDispatchable) {
        console.warn(
          `[CreateBooking] Zone "${zoneName}": ${funnel.eligible} vendor(s) serve this service but ` +
          `${funnel.online} are online and ${funnel.dispatchable} are available — this is an OFFLINE ` +
          'problem, not a booked-slot problem. Routing to admin instead of asking for another time.'
        );
        // Falls through: nearbyVendors is empty, so bookingStatus becomes 'pending_admin' below.
      } else {
        const { getDaySlotAvailability } = require('../../services/slotAvailabilityService');
        const { buildBookingSlots } = require('../../utils/slotUtils');

        let alternativeSlots = [];
        try {
          const slots = await buildBookingSlots(scheduledDate);
          const availability = await getDaySlotAvailability(eligibleVendorIds, scheduledDate, slots);
          alternativeSlots = availability.filter(s => s.available);
        } catch (availErr) {
          console.error('[CreateBooking] Could not compute alternative slots:', availErr);
        }

        console.warn(
          `[CreateBooking] Zone "${zoneName}": ${funnel ? `${funnel.dispatchable} vendor(s) were` : 'vendors were'} ` +
          'online and available but all are occupied for the requested window. Offering ' +
          `${alternativeSlots.length} alternative slot(s).`
        );

        return res.status(409).json({
          success: false,
          code: 'SLOT_UNAVAILABLE',
          message: 'All our professionals are booked for this time slot. Please choose another time.',
          data: {
            requestedSlot: { date: scheduledDate, start: timeSlot?.start, end: timeSlot?.end },
            alternativeSlots
          }
        });
      }
    }

    // Calculate pricing - use amount from frontend if provided, otherwise calculate
    let basePrice, discount, tax, finalAmount;
    let bookingStatus = nearbyVendors.length === 0 ? 'pending_admin' : BOOKING_STATUS.SEARCHING;
    let bookingPaymentStatus = PAYMENT_STATUS.PENDING;

    // -------------------------------------------------------------------------
    // PRICING CALCULATION LOGIC
    // -------------------------------------------------------------------------

    // 1. Determine if we can use Plan Benefits
    let usePlanBenefits = false;
    if (paymentMethod === 'plan_benefit') {
      if (user.plans && user.plans.isActive) {
        if (user.plans.expiry && new Date() > new Date(user.plans.expiry)) {
          // Plan expired - update status and FALLBACK to normal
          console.log(`[CreateBooking] Plan expired for user ${userId}. Falling back to normal booking.`);
          user.plans.isActive = false;
          await user.save();
          paymentMethod = 'pay_at_home'; // Fallback to Pay at Home
        } else {
          usePlanBenefits = true;
        }
      } else {
        // No active plan or invalid status - Fallback
        paymentMethod = 'pay_at_home';
      }
    }

    // 2. Logic Branch: Plan Benefit vs Standard
    if (usePlanBenefits) {
      const Plan = require('../../models/Plan');
      const userPlan = await Plan.findOne({ name: user.plans.name });

      if (!userPlan) {
        // Fallback if data missing (rare)
        usePlanBenefits = false;
        paymentMethod = 'pay_at_home';
      } else {
        // Check Coverage
        const isCategoryCovered = categoryId && userPlan.freeCategories &&
          userPlan.freeCategories.some(cat => String(cat) === String(categoryId));
        const isServiceCovered = serviceId && userPlan.freeServices &&
          userPlan.freeServices.some(svc => String(svc) === String(serviceId));

        if (isCategoryCovered || isServiceCovered) {
          // >>> APPLY FREE PRICING <<<
          basePrice = totalServiceValue > 0 ? totalServiceValue : (service.basePrice || 500);
          discount = basePrice; // Full discount
          tax = 0;
          visitingCharges = 0;
          finalAmount = pendingPenalty; // User only pays penalty

          bookingStatus = BOOKING_STATUS.SEARCHING;
          bookingPaymentStatus = finalAmount > 0 ? PAYMENT_STATUS.PENDING : PAYMENT_STATUS.PLAN_COVERED;
        } else {
          // Not covered -> Fallback
          usePlanBenefits = false;
          paymentMethod = 'pay_at_home';
        }
      }
    }

    // 3. Standard Pricing (Fallback) if NOT using Plan Benefits
    if (!usePlanBenefits) {
      // `amount` here is a COD-specific "advance to pay right now" figure (see amountToPay in
      // Checkout/index.jsx) — for pay_at_home with no advance configured for the category it is
      // legitimately 0, which used to fall through this whole branch and silently ignore the
      // frontend's real basePrice/tax breakdown, landing on the hardcoded-500 service-pricing
      // fallback below instead of the customer's actual cart total. Whether a real breakdown was
      // sent must be checked independently of `amount`'s magnitude.
      if (reqBasePrice !== undefined && reqTax !== undefined) {
        // Use breakdown provided by frontend
        basePrice = reqBasePrice;
        discount = reqDiscount || 0;
        tax = reqTax;
        visitingCharges = (reqVisitingCharges !== undefined) ? reqVisitingCharges : (visitingCharges || 0);
        finalAmount = (basePrice - discount + tax + visitingCharges) + pendingPenalty;
      } else if (amount && amount > 0) {
        // Accurate calculation without aggressive rounding to prevent 1-rupee gap
        if (!visitingCharges) visitingCharges = 0;
        const totalAfterCharges = amount - visitingCharges;
        basePrice = parseFloat((totalAfterCharges / 1.18).toFixed(2));
        tax = parseFloat((totalAfterCharges - basePrice).toFixed(2));
        discount = reqDiscount || 0;
        finalAmount = amount - discount + pendingPenalty;
      } else {
        // Fallback to service pricing (if no amount sent)
        if (!visitingCharges) visitingCharges = 0;
        const serviceBase = service.basePrice || 500;
        const serviceDiscount = service.discountPrice ? (serviceBase - service.discountPrice) : 0;
        let netBase = serviceBase - serviceDiscount;

        // Dynamic Pricing Rule calculation:
        try {
          const PricingRule = require('../../models/PricingRule');
          const rules = await PricingRule.find({ serviceId });
          if (rules && rules.length > 0) {
            const fieldInputs = {};
            if (Array.isArray(dynamicFields)) {
              dynamicFields.forEach(f => {
                fieldInputs[f.name] = f.value;
              });
            }
            const { evaluatePricingRules } = require('../../utils/pricingEngine');
            netBase = evaluatePricingRules(netBase, rules, fieldInputs);
          }
        } catch (ruleErr) {
          console.error('[CreateBooking] Dynamic pricing evaluation failed:', ruleErr);
        }

        basePrice = netBase;
        discount = serviceDiscount;
        tax = parseFloat((netBase * 0.18).toFixed(2));
        finalAmount = parseFloat((netBase + tax + visitingCharges).toFixed(2)) + pendingPenalty;
      }
    }

    // ─── Promo Code (server-side, re-validated — never trust a discount number from the
    // client). Kept fully separate from `discount` above (plan-benefit/service-markdown), and
    // from anything the frontend already computed, so it can never mix with vendor payout / GST
    // math downstream, and so a stale/tampered client-side amount can never be charged. The
    // frontend only ever sends `promoCode` for a code that already passed the checkout preview
    // (`applyPromo`) — a code that's actually a Gift Voucher never reaches here (see
    // `voucherCode` below), so a validation failure at this point is a genuine error (expired /
    // limit hit in the few seconds since preview) worth surfacing directly rather than silently
    // dropping the discount the customer was shown.
    const discountQuantity = bookedItems?.length
      ? bookedItems.reduce((s, i) => s + (i.quantity || 1), 0)
      : 1;

    let promoDiscountAmount = 0;
    let promoApplied = false;
    let appliedPromoDoc = null;
    // Snapshotted at booking creation and never re-derived later — see Booking.promoAdminShare's
    // doc comment. A promo (unlike voucher/loyalty) is split 50/50 between admin's margin and the
    // vendor's payout; commissionService.js#processBookingCompletion deducts promoVendorShare from
    // the vendor's settled earning using exactly these two numbers.
    let promoAdminShare = 0;
    let promoVendorShare = 0;
    if (promoCode && !usePlanBenefits) {
      const { validateAndCalculatePromo, reservePromoUsage, PromoValidationError } = require('../../utils/promoValidator');
      try {
        const { promo, discountAmount, adminShare, vendorShare } = await validateAndCalculatePromo({
          code: promoCode,
          basePrice,
          serviceId,
          // Every line's service, not just the primary one — a service-scoped promo targeting
          // the 2nd+ different service in this booking's cart must still match (see
          // promoValidator's "THE FIX" comment). lineServiceIds is already computed above from
          // the same bookedItems, deduped.
          serviceIds: lineServiceIds,
          // Which variants of which service were actually booked — a variant-limited promo is
          // checked against this server-built list, never a client-supplied one.
          lineVariants: require('../../utils/pricingResolver').bookedLineVariants({ bookedItems }),
          quantity: discountQuantity,
          userId,
          zoneId: resolvedBookingZone?._id || null
        });
        const reserved = await reservePromoUsage(promo._id);
        if (!reserved) {
          return res.status(400).json({ success: false, message: 'This promo code just reached its usage limit. Please remove it and try again.' });
        }
        promoDiscountAmount = discountAmount;
        promoAdminShare = adminShare || 0;
        promoVendorShare = vendorShare || 0;
        promoApplied = true;
        appliedPromoDoc = promo;
        finalAmount = Math.max(0, parseFloat((finalAmount - promoDiscountAmount).toFixed(2)));
      } catch (promoErr) {
        if (promoErr instanceof PromoValidationError) {
          return res.status(400).json({ success: false, message: promoErr.message });
        }
        console.error('[CreateBooking] Promo validation error:', promoErr);
        return res.status(500).json({ success: false, message: 'Failed to validate promo code. Please try again.' });
      }
    }

    // ─── Gift Voucher — same contract as the promo block above: re-validated and recomputed
    // server-side from `basePrice`, never taken from the client. The discount used to arrive
    // folded into the generic `discount` field, which meant the server charged whatever the
    // client claimed and consumed the voucher afterwards without re-checking it was still valid.
    // The usage slot is claimed atomically here (wallet vouchers are consumed at /redeem instead).
    let voucherDiscountAmount = 0;
    let voucherApplied = false;
    let appliedVoucherDoc = null;
    if (voucherCode && !usePlanBenefits) {
      const { validateAndCalculateVoucher, reserveVoucherUsage, VoucherValidationError } = require('../../utils/voucherValidator');
      try {
        const { voucher, discountAmount } = await validateAndCalculateVoucher({
          code: voucherCode,
          basePrice,
          serviceId,
          quantity: discountQuantity,
          userId
        });

        // A wallet gift card carries no checkout discount — it was already credited at /redeem.
        if (voucher.type === 'wallet') {
          return res.status(400).json({
            success: false,
            message: 'This is a wallet gift card. Its balance has already been added to your wallet and cannot be applied as a discount.'
          });
        }

        const reserved = await reserveVoucherUsage(voucher._id, userId);
        if (!reserved) {
          return res.status(400).json({ success: false, message: 'This gift voucher has just been fully claimed. Please remove it and try again.' });
        }

        voucherDiscountAmount = discountAmount;
        voucherApplied = true;
        appliedVoucherDoc = voucher;
        finalAmount = Math.max(0, parseFloat((finalAmount - voucherDiscountAmount).toFixed(2)));
      } catch (voucherErr) {
        // Roll the promo slot back so a voucher failure doesn't silently burn the user's promo.
        if (appliedPromoDoc) {
          try {
            const { releasePromoUsage } = require('../../utils/promoValidator');
            await releasePromoUsage(appliedPromoDoc._id);
          } catch (releaseErr) {
            console.error('[CreateBooking] Failed to release promo after voucher error:', releaseErr);
          }
        }
        if (voucherErr instanceof VoucherValidationError) {
          return res.status(400).json({ success: false, message: voucherErr.message });
        }
        console.error('[CreateBooking] Voucher validation error:', voucherErr);
        return res.status(500).json({ success: false, message: 'Failed to validate gift voucher. Please try again.' });
      }
    }

    // Calculate Minimum-Cart charge (category-wise, Category.minCartAmount / minCartServiceCharge).
    // totalServiceValue — the sum of bookedItems computed at the top of this function, i.e. what
    // the customer actually put in the cart, untouched by promo/voucher/instant — is what gets
    // judged against the category's minimum. A booking is always allowed below the minimum; this
    // only changes what it costs, never blocks it. Plan-covered bookings are exempt, same as the
    // instant markup below.
    //
    // The item/service is never topped up to the minimum — the customer pays their actual cart
    // total plus the flat service charge on top, nothing more.
    let minCartApplied = false;
    let minCartServiceCharge = 0;
    // Snapshot of the category's configured admin/vendor split at the moment this booking is
    // created — see Booking.js's minCartServiceChargeAdminShare/VendorShare comment. Only
    // meaningful when minCartApplied is true; left at 0 otherwise.
    let minCartServiceChargeAdminShare = 0;
    let minCartServiceChargeVendorShare = 0;
    if (!usePlanBenefits) {
      const { calculateMinCartCharge } = require('../../utils/minCartPricing');
      const minCart = calculateMinCartCharge({
        cartTotal: totalServiceValue,
        minCartAmount: category?.minCartAmount,
        minCartServiceCharge: category?.minCartServiceCharge
      });
      minCartApplied = minCart.applies;
      minCartServiceCharge = minCart.serviceCharge;
      if (minCartApplied) {
        finalAmount = parseFloat((finalAmount + minCartServiceCharge).toFixed(2));
        minCartServiceChargeAdminShare = Number(category?.minCartServiceChargeAdminShare) || 0;
        minCartServiceChargeVendorShare = Number(category?.minCartServiceChargeVendorShare) || 0;
      }
    }

    // Calculate Instant Booking Surcharge — charged once per CATEGORY booking, same as Minimum
    // Cart Charge. A multi-category cart creates one Booking per category (see
    // bookingGroupController), each dispatched to its own vendor who does their own job and earns
    // their own instantBookingVendorShare out of THEIR OWN booking's fee — so each category
    // booking must carry its own instant fee, not share one flat charge across the whole
    // checkout. (skipInstantMarkup used to suppress every booking after the first in a group;
    // still accepted from the request but no longer set by bookingGroupController — see there.)
    let instantMarkupCharged = 0;
    if (bookingType === 'instant' && paymentMethod !== 'plan_benefit' && !skipInstantMarkup) {
      const Settings = require('../../models/Settings');
      const globalSettings = instantBookingSettings || await Settings.findOne({ type: 'global' }).lean();
      if (isInstantBookingEnabledForZone(globalSettings, resolvedBookingZone?._id, address?.city || resolvedBookingZone?.name)) {
        instantMarkupCharged = globalSettings?.instantBookingMarkup !== undefined ? globalSettings.instantBookingMarkup : 99;
        finalAmount = parseFloat((finalAmount + instantMarkupCharged).toFixed(2));
      }
    }

    // Calculate Loyalty Points Redemption. Always reads Settings fresh — no hardcoded rate — so
    // an Admin change to loyaltyPointsRedemptionRate takes effect on the very next booking with
    // no restart needed.
    let pointsToRedeem = 0;
    let loyaltyDiscountAmount = 0;
    let loyaltyRedemptionRateApplied = null;
    if (redeemLoyaltyPoints && (paymentMethod === 'razorpay' || paymentMethod === 'wallet' || paymentMethod === 'online' || paymentMethod === 'pay_at_home' || paymentMethod === 'cash')) {
      // Use finalAmount as already computed above (post-promo-discount, post-instant-markup) —
      // NOT a from-scratch recompute of basePrice-discount+tax+visitingCharges, which predates
      // promo codes and instant markup and would let a customer redeem more points than they
      // actually still owe.
      const orderNetValue = Math.max(0, finalAmount);
      const Settings = require('../../models/Settings');
      const globalSettings = await Settings.findOne({ type: 'global' }).lean();
      const redemptionRate = globalSettings?.loyaltyPointsRedemptionRate !== undefined ? globalSettings.loyaltyPointsRedemptionRate : 1;

      if (redemptionRate > 0) {
        const pointsNeeded = Math.ceil(orderNetValue / redemptionRate);
        pointsToRedeem = Math.min(user.loyaltyPoints || 0, pointsNeeded);
        loyaltyDiscountAmount = pointsToRedeem * redemptionRate;

        if (pointsToRedeem > 0) {
          finalAmount = Math.max(0, finalAmount - loyaltyDiscountAmount);
          user.loyaltyPoints = (user.loyaltyPoints || 0) - pointsToRedeem;
          loyaltyRedemptionRateApplied = redemptionRate;
        }
      }
    }

    // What the customer would owe with every PLATFORM-FUNDED discount removed (promo, gift
    // voucher, loyalty), but each other charge (instant markup, plan/service discount) kept
    // exactly as computed above. Equals finalAmount when none were applied — safe, backward-
    // compatible default. This is the figure commissionService.js's fallback commission branches
    // use, so vendor payout/GST stay blind to all three.
    //
    // The voucher term is what keeps a gift voucher from being partly funded by the vendor: it
    // used to reach the server inside the generic `discount` field, which lowered `amount` and
    // therefore lowered vendorShare on any service without a Price Matrix row.
    const originalAmount = parseFloat(
      (finalAmount + promoDiscountAmount + voucherDiscountAmount + loyaltyDiscountAmount).toFixed(2)
    );

    // bookingNumber itself is left unset here — Booking's pre-save hook generates a short,
    // readable one (e.g. DM-8F42K) automatically.

    // Short, human-readable reference for the same booking (BUG-047), kept alongside the
    // now-equally-short bookingNumber for older bookings/any code still reading this field.
    // Collision odds on 5 chars from a 32-symbol alphabet (~33M combinations) are already tiny;
    // the retry loop makes a collision a non-issue rather than a rare failure.
    const generateShortReference = async () => {
      const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I — easy to read/type aloud
      for (let attempt = 0; attempt < 5; attempt++) {
        let code = '';
        for (let i = 0; i < 5; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
        const candidate = `DM-${code}`;
        const clash = await Booking.findOne({ shortReference: candidate }).select('_id').lean();
        if (!clash) return candidate;
      }
      return null; // Exceedingly unlikely — booking still saves fine without one (sparse index).
    };
    const shortReference = await generateShortReference();

    // Calculate and Apply Wallet Balance (max percentage limit from settings)
    let walletAmountUsed = 0;
    if (applyWallet !== false && user.wallet && user.wallet.balance > 0 && finalAmount > 0 && paymentMethod !== 'plan_benefit') {
      const Settings = require('../../models/Settings');
      const globalSettings = await Settings.findOne({ type: 'global' }).lean();
      const maxWalletUsagePercentage = globalSettings?.maxWalletUsagePercentage !== undefined ? globalSettings.maxWalletUsagePercentage : 30;

      if (maxWalletUsagePercentage > 0) {
        // The penalty is not discountable: the wallet limit is a share of the service amount only.
        const maxWalletUse = Math.max(0, finalAmount - pendingPenalty) * (maxWalletUsagePercentage / 100);
        let allowedMax = Math.min(user.wallet.balance, maxWalletUse);
        allowedMax = parseFloat(allowedMax.toFixed(2));

        if (walletAmountRequested !== undefined && walletAmountRequested !== null) {
          walletAmountUsed = Math.min(parseFloat(walletAmountRequested) || 0, allowedMax);
        } else {
          walletAmountUsed = allowedMax;
        }
        walletAmountUsed = parseFloat(walletAmountUsed.toFixed(2));

        if (walletAmountUsed > 0) {
          finalAmount = parseFloat((finalAmount - walletAmountUsed).toFixed(2));
          user.wallet.balance = parseFloat((user.wallet.balance - walletAmountUsed).toFixed(2));
        }
      }
    }

    // NOTE: vendor earnings are NOT calculated at booking creation.
    // They are computed ONLY at bill generation (completeSelfJob) and stored in VendorBill.
    // This prevents inconsistency between Booking and VendorBill.
    console.log(`[CreateBooking] Payment=${paymentMethod}, FinalAmount=${finalAmount}, Penalty=${pendingPenalty}, pointsToRedeem=${pointsToRedeem}, walletAmountUsed=${walletAmountUsed}`);

    // Save user if we modified points or wallet balance. The penalty is NOT cleared here: it is
    // cleared only once the booking that carries it has actually been created (below), so a
    // failed booking never wipes a customer's pending penalty.
    if (pointsToRedeem > 0 || walletAmountUsed > 0) {
      await user.save();
    }

    // Ensure minimum amount for Razorpay (₹1) for paid bookings
    if (finalAmount < 1 && paymentMethod !== 'plan_benefit' && !req.body.adminNoOtp) {
      finalAmount = 1;
    }

    // Improve Category Fetching if ID is missing (Fallback to title match)
    let finalCategory = category;
    if (!finalCategory && service.category) {
      // Try finding by name if ID lookup failed
      const Category = require('../../models/Category');
      finalCategory = await Category.findOne({ title: service.category });
    }

    // Map booked items to new schema (sectionTitle -> brandName)
    // `selectedVariants` MUST survive this mapping — checkout already sends it (which specific
    // customization the customer picked, e.g. "2x Switch" on a customized-items service), and
    // commissionService.js reads it back off the saved booking to match the correct per-variant
    // PricingConfig row for vendor payout. Dropping it here doesn't just blank the display; a
    // variant-priced service silently falls through to the generic fallback payout instead of
    // the rate the customer's actual selection should have used.
    const lineServiceMetaById = new Map(
      (lineServiceMeta || []).map((svc) => [svc._id.toString(), svc])
    );

    const formattedBookedItems = (Array.isArray(bookedItems) && bookedItems.length > 0) ? bookedItems.map(item => {
      const rawServiceId = item.serviceId
        ? (typeof item.serviceId === 'object' ? (item.serviceId._id || item.serviceId.id) : item.serviceId)
        : null;
      const meta = rawServiceId ? lineServiceMetaById.get(String(rawServiceId)) : null;

      return {
        brandName: item.brandName || item.sectionTitle || item.brand || '', // Robust fallback
        brandIcon: item.brandIcon || item.sectionIcon || item.icon || null,
        card: item.card || item,
        quantity: item.quantity || 1,
        selectedVariants: Array.isArray(item.selectedVariants) ? item.selectedVariants : [],
        // Resolved from the Service, not the client — this is what admin reassignment and
        // re-broadcast re-derive vendor eligibility from.
        serviceId: rawServiceId || null,
        categoryId: meta?.categoryId || meta?.categoryIds?.[0] || null,
        subCategoryId: meta?.subCategoryId || null,
        // categoryTitle/category are display-only category labels the cart already carries per
        // item (see buildCartItemData) — only used below to compute allServiceCategories, not
        // stored on the item itself (bookedItems schema has no category field per line item).
        _categoryLabel: item.categoryTitle || item.category || ''
      };
    }) : [];

    console.log('[CreateBooking] About to save with formatted items:', JSON.stringify(formattedBookedItems, null, 2));

    // Extract Visual Identity Details
    const categoryIcon = finalCategory?.icon || finalCategory?.image || service.iconUrl || 'https://cdn-icons-png.flaticon.com/512/3500/3500833.png';
    let brandName = null;
    let brandIcon = null;
    let allServiceCategories;

    if (formattedBookedItems.length > 0) {
      // Try to find a distinct brand name
      const distinctBrands = [...new Set(formattedBookedItems.map(item => item.brandName).filter(Boolean))];
      if (distinctBrands.length > 0) {
        brandName = distinctBrands.join(', ');
      }

      // Try to find brand icon
      brandIcon = formattedBookedItems[0].brandIcon || null;

      // Every distinct category actually present across bookedItems — see the
      // allServiceCategories schema comment for why this can't just replace serviceCategory.
      // 'Service' is only the cart's placeholder for a line without a category title — not a real category
      const distinctCategories = [...new Set(formattedBookedItems.map(item => item._categoryLabel).filter((c) => c && !/^service$/i.test(String(c).trim())))];
      if (distinctCategories.length > 0) allServiceCategories = distinctCategories;
    }

    // Admin Find Vendors uses the searching / new_booking_request path. Price-on-visit
    // (finalAmount === 0) would otherwise force BIDDING, which vendor alerts ignore.
    const isBiddingRequired = req.body.adminNoOtp
      ? false
      : !!(finalCategory?.isBiddingEnabled || finalAmount === 0 || service.type === 'product');
    const biddingDeadline = isBiddingRequired ? new Date(Date.now() + 5 * 60 * 1000) : null;

    let computedCodAdvanceAmount = 0;
    if (paymentMethod === 'pay_at_home' && service) {
      const actualServiceType = service.serviceType || service.type;
      let codIsEnabledForItem = true;
      if (actualServiceType === 'package_base' && service.packages && service.packages.length > 0) {
        const pkgTitle = formattedBookedItems[0]?.card?.title || service.title;
        const matchedPkg = service.packages.find(p => p.title === pkgTitle);
        codIsEnabledForItem = !matchedPkg || matchedPkg.codEnabled !== false;
        if (matchedPkg && matchedPkg.codEnabled !== false) {
          computedCodAdvanceAmount = matchedPkg.codAdvanceAmount || 0;
        }
      } else {
        codIsEnabledForItem = service.codEnabled !== false;
        if (service.codEnabled !== false) {
          computedCodAdvanceAmount = service.codAdvanceAmount || 0;
        }
      }

      // Admin-created bookings (adminNoOtp) collect cash at home regardless — the toggle only
      // governs what regular customers are offered at checkout, not admin's own manual bookings.
      if (!codIsEnabledForItem && !req.body.adminNoOtp) {
        return res.status(400).json({
          success: false,
          code: 'COD_DISABLED',
          message: 'Pay At Home (COD) is not available for this service. Please pay online.'
        });
      }
    }

    if (paymentMethod === 'pay_at_home' && computedCodAdvanceAmount > 0 && walletAmountUsed > 0) {
      computedCodAdvanceAmount = Math.max(0, computedCodAdvanceAmount - walletAmountUsed);
    }

    // Admin-created COD bookings collect the full amount at home — skip the user-app
    // online-advance gate so vendor search starts immediately.
    if (req.body.adminNoOtp || onlinePaymentBlocked) {
      computedCodAdvanceAmount = 0;
    }

    // COD (pay at home): the advance is whatever admin set on that service / package (Services > COD
    // advance). With an advance the customer pays it FIRST and the vendor search starts after that;
    // with none (0) nothing is paid in the app and the whole amount is collected at home.
    if (paymentMethod === 'pay_at_home' && computedCodAdvanceAmount > 0) {
      bookingStatus = BOOKING_STATUS.AWAITING_PAYMENT;
    }

    // ONLINE: the customer pays FIRST. The booking is kept in `awaiting_payment` (not shown to any
    // vendor, no search) until the payment is verified; that verification (paymentController) then
    // starts the vendor search. Not for admin bookings, a customer-picked vendor, bidding, a Plus
    // purchase, or a booking nobody can take (those keep the old flow), and never when nothing is due.
    const wantsOnline = ['online', 'razorpay'].includes(String(paymentMethod || '').toLowerCase());
    const payFirst = wantsOnline
      && !req.body.adminNoOtp
      && !onlinePaymentBlocked
      && !vendorId
      && !isBiddingRequired
      && !isPlusAdded
      && bookingStatus === BOOKING_STATUS.SEARCHING
      && Number(finalAmount) > 0;
    if (payFirst) {
      bookingStatus = BOOKING_STATUS.AWAITING_PAYMENT;
    }

    let searchExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    if (nearbyVendors.length > 0 && bookingStatus === BOOKING_STATUS.SEARCHING) {
      try {
        const SettingsModel = require('../../models/Settings');
        const globalSettings = await SettingsModel.findOne({ type: 'global' }).select('waveDuration').lean();
        const waveDurationMs = ((globalSettings?.waveDuration) || 60) * 1000;
        searchExpiresAt = new Date(Date.now() + waveDurationMs);
      } catch (expErr) {
        console.error('[CreateBooking] Could not resolve waveDuration for expiresAt:', expErr);
        searchExpiresAt = new Date(Date.now() + 60 * 1000);
      }
    }

    // Sanitize the IMAGE_CONSULTANT extras — only ever attach them to a real consultation
    // booking, and never trust the client for anything beyond a plain array of strings/ids.
    const isImageConsultantBooking = service.serviceType === 'image_base';
    const sanitizedSelectedConsultantProducts = isImageConsultantBooking && Array.isArray(reqSelectedConsultantProducts)
      ? reqSelectedConsultantProducts
          .filter(p => p && (p.productId || p.isSet === true))
          .slice(0, 50)
          .map(p => ({
            isSet: p.isSet === true,
            productId: p.isSet === true ? undefined : p.productId,
            name: typeof p.name === 'string' ? p.name.slice(0, 200) : '',
            price: Number(p.price) || 0,
            image: typeof p.image === 'string' ? p.image.slice(0, 1000) : '',
            quantity: Math.min(Math.max(parseInt(p.quantity, 10) || 1, 1), 99)
          }))
      : [];
    const sanitizedCustomerUploadedImages = isImageConsultantBooking && Array.isArray(reqCustomerUploadedImages)
      ? reqCustomerUploadedImages.filter(url => typeof url === 'string' && url).slice(0, 20)
      : [];

    if (pendingPenalty > 0) {
      const { resolveAdminGstPct } = require('../../utils/adminGstRate');
      const penaltyGstPct = await resolveAdminGstPct({ serviceId, zoneId: resolvedBookingZone?._id });
      penaltyNet = r2p((pendingPenalty * 100) / (100 + penaltyGstPct));
      penaltyGst = r2p(pendingPenalty - penaltyNet);
    }

    const booking = await Booking.create({
      bookingNumber: shortReference,
      shortReference,
      codAdvanceAmount: computedCodAdvanceAmount,
      userId,
      vendorId: null, // Will be assigned when vendor accepts
      // Single source of truth for every zone-scoped admin query — resolved server-side above,
      // never trusted from the client.
      zoneId: resolvedBookingZone?._id || null,
      serviceId,
      categoryId: finalCategory?._id || categoryId,
      subCategoryId: service.subCategoryId || null,
      requiredSubCategoryIds,
      serviceName: service.title,
      serviceCategory: reqServiceCategory || finalCategory?.title || service.category || 'General',
      allServiceCategories,
      // Visual Identity Fields
      categoryIcon: reqCategoryIcon || categoryIcon,
      brandName: reqBrandName || brandName,
      brandIcon: reqBrandIcon || brandIcon,
      bookingType: bookingType || 'scheduled',
      isConsultation: isConsultation || service.isConsultation || isImageConsultantBooking,
      selectedConsultantProducts: sanitizedSelectedConsultantProducts,
      customerUploadedImages: sanitizedCustomerUploadedImages,
      instantMarkupCharged,
      minCartApplied,
      minCartServiceCharge,
      minCartServiceChargeAdminShare,
      minCartServiceChargeVendorShare,
      // Only set when this booking is one of several created together by createBookingGroup —
      // null for every ordinary single-category booking.
      bookingGroupId: req.body.bookingGroupId || null,

      description: service.description,
      serviceImages: service.images || [],
      bookedItems: formattedBookedItems,
      basePrice,
      discount,
      tax,
      visitingCharges,
      finalAmount,
      userPayableAmount: finalAmount,
      loyaltyPointsRedeemed: pointsToRedeem,
      loyaltyDiscountAmount,
      loyaltyRedemptionRateApplied,
      // Promo code — kept fully separate from `discount` above (see the validation block
      // earlier in this function). Every field here is 0/null/false whenever no promo was used.
      promoCodeId: appliedPromoDoc?._id || null,
      promoCode: appliedPromoDoc?.code || null,
      promoDiscountAmount,
      promoAdminShare,
      promoVendorShare,
      promoApplied,
      // Gift voucher — same contract as the promo fields above.
      voucherId: appliedVoucherDoc?._id || null,
      voucherCode: appliedVoucherDoc?.code || null,
      voucherDiscountAmount,
      voucherApplied,
      originalAmount,
      // Admin-imposed penalty carried by this booking (gross, pre-tax and GST) — 100% platform revenue.
      penalty: pendingPenalty,
      penaltyNet,
      penaltyGst,
      address: {
        type: address.type || 'home',
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2 || '',
        city: address.city,
        state: address.state,
        pincode: address.pincode,
        landmark: address.landmark || '',
        lat: address.lat || null,
        lng: address.lng || null
      },
      scheduledDate: new Date(scheduledDate),
      scheduledTime,
      timeSlot: {
        start: timeSlot.start,
        end: timeSlot.end
      },
      serviceType: service.type || 'service',
      paymentMethod: isBiddingRequired ? 'bidding' : (paymentMethod || null),
      status: isBiddingRequired ? BOOKING_STATUS.BIDDING : bookingStatus,
      paymentStatus: isBiddingRequired ? PAYMENT_STATUS.PENDING : bookingPaymentStatus,
      biddingDeadline: biddingDeadline,
      expiresAt: searchExpiresAt,
      dynamicFields: dynamicFields || [],
      walletAmountApplied: walletAmountUsed,
      userGstNumber: userGstNumber ? String(userGstNumber).trim().toUpperCase() : null
    });

    // Admin self-bookings: mark so OTP UI/entry can be bypassed in admin manage flow.
    if (req.body.adminNoOtp) {
      booking.adminNoOtp = true;
      await booking.save();
    }

    // The booking now carries the penalty, so take it off the customer's pending balance. Atomic
    // and guarded: it only deducts when that much is still pending (a second booking placed at
    // the same moment cannot push it below zero).
    if (pendingPenalty > 0) {
      try {
        await User.updateOne(
          { _id: userId, 'wallet.penalty': { $gte: pendingPenalty } },
          { $inc: { 'wallet.penalty': -pendingPenalty } }
        );
      } catch (penaltyClearErr) {
        console.error('[CreateBooking] Failed to clear pending penalty after booking:', penaltyClearErr);
      }
    }

    // Create Wallet debit transaction log
    if (walletAmountUsed > 0) {
      try {
        const Transaction = require('../../models/Transaction');
        await Transaction.create({
          userId,
          bookingId: booking._id,
          zoneId: booking.zoneId || null,
          amount: walletAmountUsed,
          type: 'debit',
          paymentMethod: 'wallet',
          status: 'completed',
          description: `Applied ₹${walletAmountUsed} wallet balance (max limit discount) to booking #${booking.bookingNumber}`,
          balanceAfter: user.wallet.balance
        });
      } catch (txnErr) {
        console.error('[CreateBooking] Failed to log wallet transaction:', txnErr);
      }
    }

    // Create Loyalty Points debit transaction log
    if (pointsToRedeem > 0) {
      try {
        const Transaction = require('../../models/Transaction');
        await Transaction.create({
          userId: user._id,
          bookingId: booking._id,
          type: 'debit',
          amount: pointsToRedeem,
          status: 'completed',
          paymentMethod: 'system',
          description: `Redeemed ${pointsToRedeem} Loyalty Points for booking ${booking.bookingNumber}`,
          metadata: { type: 'loyalty_points', pointsRedeemed: pointsToRedeem }
        });
      } catch (txErr) {
        console.error('[CreateBooking] Error creating loyalty points transaction log:', txErr);
      }
    }

    // --- IMMEDIATE RESPONSE ---
    // Send immediate response to the client. All subsequent operations will run in the background.
    const responsePayload = {
      success: true,
      paymentRequired: payFirst,
      message: nearbyVendors.length === 0 ? 'No vendors available at the moment.' : (payFirst ? 'Booking created. Complete the payment and we will find a partner for you.' : 'Booking created successfully. We are finding vendors for you.'),
      data: {
        _id: booking._id,
        bookingNumber: booking.bookingNumber,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        finalAmount: booking.finalAmount,
        scheduledDate: booking.scheduledDate,
        scheduledTime: booking.scheduledTime,
        address: booking.address,
        serviceName: booking.serviceName,
        serviceCategory: booking.serviceCategory,
        categoryIcon: booking.categoryIcon,
        brandName: booking.brandName,
        brandIcon: booking.brandIcon,
        bookingGroupId: booking.bookingGroupId || null,
        expiresAt: booking.expiresAt,
        createdAt: booking.createdAt
      }
    };

    if (nearbyVendors.length === 0) {
      responsePayload.noVendorsFound = true;
    }

    res.status(201).json(responsePayload);

    // --- DEFERRED POST-BOOKING OPERATIONS ---
    // All operations below will run non-blocking after the HTTP response has been sent.
    setImmediate(async () => {
      try {
        if (booking.status === BOOKING_STATUS.AWAITING_PAYMENT) {
          // pay-first: no vendor is told anything until the payment is verified (paymentController)
          console.log(`[CreateBooking][bg] Booking ${booking._id} is waiting for the customer's payment. Skipping background vendor matching/notifications.`);
          return;
        }

        // 1. Sync geoLocation coordinates from address.lat/lng for all approved/active/online vendors who have no real-time coordinates
        try {
          const Vendor = require('../../models/Vendor');
          await Vendor.updateMany(
            {
              isActive: true,
              approvalStatus: 'APPROVED',
              isOnline: true,
              $or: [
                { geoLocation: { $exists: false } },
                { 'geoLocation.coordinates': [0, 0] }
              ],
              'address.lat': { $ne: null },
              'address.lng': { $ne: null }
            },
            [
              {
                $set: {
                  geoLocation: {
                    type: 'Point',
                    coordinates: ['$address.lng', '$address.lat']
                  }
                }
              }
            ]
          );
        } catch (syncErr) {
          console.error('[CreateBooking] Background vendor geoLocation sync failed:', syncErr);
        }

        // 2. Generate visits for this booking based on its workflow configuration
        try {
          const { scheduleVisitsForBooking } = require('../../services/workflowScheduler');
          await scheduleVisitsForBooking(booking);
        } catch (schedErr) {
          console.error('[CreateBooking] Workflow visits scheduling failed:', schedErr);
        }

        // 3. Neither PromoCode nor Voucher usage is handled here any more. Both are now
        // reserved atomically and synchronously in their validation blocks above (see
        // reservePromoUsage / reserveVoucherUsage), so incrementing either here would
        // double-count every redemption. The old block also re-found the voucher by code with
        // no validity checks at all, which recorded — and honoured — expired and inactive codes.

        // 4. If Plus membership was added, update user status
        if (isPlusAdded) {
          const expiryDate = new Date();
          expiryDate.setFullYear(expiryDate.getFullYear() + 1); // 1 year membership
          user.plans = {
            isActive: true,
            name: 'Plus Membership',
            expiry: expiryDate,
            price: 999
          };
          await user.save();
          console.log(`User ${userId} upgraded to Plus Membership until ${expiryDate}`);
        }

        // 5. Group qualified vendors by Level
        const getPriority = (v) => {
          const cLevel = String(v.currentLevel || '').toUpperCase();
          if (cLevel === 'L1' || v.level === 1) return 1;
          if (cLevel === 'L2' || v.level === 2) return 2;
          return 3;
        };

        const sortedVendors = nearbyVendors.sort((a, b) => {
          const pA = getPriority(a);
          const pB = getPriority(b);
          if (pA !== pB) return pA - pB;
          return (a.distance || 0) - (b.distance || 0);
        });

        // Determine if this is a Product (Broadcast to all) or Service (Wave based)
        const isProduct = 
          service.type === 'product' || 
          booking.serviceType === 'product' ||
          finalCategory?.categoryType === 'product';

        // Assign waves to vendors
        const potentialVendorsWithWaves = sortedVendors.map((v) => {
          return {
            vendorId: v._id,
            distance: v.distance || 0,
            wave: 1 // Always wave 1 — all vendors notified at once
          };
        });

        // Find the lowest wave that has vendors
        const initialWave = potentialVendorsWithWaves.length > 0 
          ? Math.min(...potentialVendorsWithWaves.map(v => v.wave)) 
          : 1;

        // Get initial wave vendors
        const initialWaveVendorsDetails = potentialVendorsWithWaves.filter(v => v.wave === initialWave);
        const initialWaveVendorsIds = initialWaveVendorsDetails.map(v => v.vendorId);
        const initialWaveVendors = sortedVendors.filter(v => initialWaveVendorsIds.some(id => id.toString() === v._id.toString()));

        console.log(`[CreateBooking] ${isProduct ? 'PRODUCT' : 'SERVICE'} Flow: Wave ${initialWave} will notify ${initialWaveVendors.length} vendors`);

        // Store all potential vendors in booking for scheduler to use
        booking.potentialVendors = potentialVendorsWithWaves.map(v => ({
          vendorId: v.vendorId,
          distance: v.distance,
          wave: v.wave
        }));
        booking.currentWave = initialWave;
        booking.waveStartedAt = new Date();
        booking.notifiedVendors = initialWaveVendors.map(v => v._id);

        // Stamp the real search deadline NOW, from the same waveDuration the scheduler uses to
        // move an unaccepted booking to pending_admin. bookingScheduler backfills expiresAt on a
        // later tick, so until it ran the vendor app had no expiry to show and fell back to the
        // `maxSearchTime` admin setting — a completely different number (10 min in production)
        // for a window the backend actually closes after 60s.
        try {
          const SettingsModel = require('../../models/Settings');
          const globalSettings = await SettingsModel.findOne({ type: 'global' }).lean();
          const waveDurationMs = ((globalSettings?.waveDuration) || 60) * 1000;
          booking.expiresAt = new Date(booking.waveStartedAt.getTime() + waveDurationMs);
        } catch (expErr) {
          console.error('[CreateBooking] Could not stamp expiresAt, scheduler will backfill:', expErr);
        }

        await booking.save();

        if (initialWaveVendors.length > 0) {
          console.log(`[CreateBooking] Wave ${initialWave}: Alerting ${initialWaveVendors.length} closest vendors (of ${sortedVendors.length} total)`);

          // Create BookingRequest entries for initial wave vendors
          const BookingRequest = require('../../models/BookingRequest');
          const bookingRequests = initialWaveVendors.map(vendor => ({
            bookingId: booking._id,
            vendorId: vendor._id,
            status: 'PENDING',
            wave: initialWave,
            distance: vendor.distance || null,
            sentAt: new Date(),
            expiresAt: new Date(Date.now() + 60 * 60 * 1000) // Expires in 1 hour
          }));

          try {
            await BookingRequest.insertMany(bookingRequests, { ordered: false });
            console.log(`[CreateBooking] Created ${bookingRequests.length} BookingRequest entries`);
          } catch (err) {
            // Ignore duplicate key errors (if retrying)
            if (err.code !== 11000) console.error('[CreateBooking] BookingRequest insert error:', err);
          }

          // Alert vendors even if insertMany failed — polling + socket replay still need the emit.
          try {
            const { getScheduler } = require('../../services/bookingScheduler');
            const scheduler = getScheduler();
            if (scheduler) {
              await scheduler.notifyVendors(booking, booking.potentialVendors);
            }
          } catch (notifyErr) {
            console.error('[CreateBooking] Vendor notify error:', notifyErr);
          }
        } else {
          console.warn(`[CreateBooking] NO VENDORS FOUND nearby! Push notifications will not be sent.`);
          booking.status = 'pending_admin';
          await booking.save();

          // Notify the Zone Admin(s) responsible for this booking's zone (plus Super Admin for
          // oversight) — see utils/adminNotifyHelper.js for why the old User.find({role:'ADMIN'})
          // + io.to('all_admins') pattern never actually reached the right admin.
          const { notifyBookingAdmins } = require('../../utils/adminNotifyHelper');
          await notifyBookingAdmins(booking, {
            title: 'Manual Assignment Needed',
            message: `Booking #${booking.bookingNumber} has no available vendors. Manual assignment needed.`
          });
        }

        // Vendor alert (socket 'new_booking_request' with the correct `requiredCredits`, plus the
        // per-vendor DB/FCM "New Booking Request" notification) is already sent above via
        // `scheduler.notifyVendors(booking, booking.potentialVendors)`. A second, independent
        // implementation used to live here — its own deductionAmount calculation, its own
        // 'new_booking_request' emit (field named `deductionAmount` instead of `requiredCredits`,
        // which BookingAlertModal.jsx doesn't read at all), and its own duplicate FCM notification
        // loop. Both fired for every booking, racing each other over the same socket room; whichever
        // arrived second silently overwrote the first in the vendor's UI, so the credits badge came
        // and went depending on which one happened to lose the race — this is what made an instant
        // booking's alert intermittently show no credits requirement while a scheduled one's didn't.
        // Removed rather than fixed-in-place: scheduler.notifyVendors is the one implementation also
        // shared with the REST polling fallback (GlobalBookingAlert.jsx) and with replayPendingAlertsForVendor,
        // so it's the single source of truth this needed to converge on.

        // NOTIFY USER: Send actionable notification so they can track status
        try {
          const { createNotification } = require('../notificationControllers/notificationController');
          await createNotification({
            userId,
            type: 'booking_requested',
            title: 'Booking Created',
            message: `Your booking ${booking.bookingNumber} has been created successfully.`,
            relatedId: booking._id,
            relatedType: 'booking',
            pushData: {
              type: 'booking_requested',
              bookingId: booking._id.toString(),
              link: `/user/booking/${booking._id}`
            }
          });
        } catch (usrNotifErr) {
          console.error('[CreateBooking] Failed to create user notification:', usrNotifErr);
        }

        // Remove only the lines this booking actually consumed. Checkout books one category at a
        // time, so clearing the whole cart here would silently delete the customer's other
        // categories the moment they booked the first one.
        if (lineServiceIds.length > 0) {
          await Cart.updateOne(
            { userId },
            { $pull: { items: { serviceId: { $in: lineServiceIds } } } }
          );
          console.log(`[CreateBooking][bg] Cleared ${lineServiceIds.length} booked line(s) from cart for user ${userId}`);
        } else {
          await Cart.findOneAndUpdate({ userId }, { $set: { items: [] } });
          console.log(`[CreateBooking][bg] Cart cleared for user ${userId}`);
        }

        // Send vendor notification if it was a direct booking (vendorId provided)
        if (vendorId) {
          try {
            const { createNotification } = require('../notificationControllers/notificationController');
            await createNotification({
              vendorId,
              type: 'booking_created',
              title: 'New Booking Received',
              message: `You have received a new booking ${booking.bookingNumber} for ${service.title}.`,
              relatedId: booking._id,
              relatedType: 'booking'
            });
          } catch (dirNotifErr) {
            console.error('[CreateBooking] Failed to create direct vendor notification:', dirNotifErr);
          }
        }

        // Send confirmation emails (fire-and-forget — never blocks)
        const vendorObj = vendorId ? await require('../../models/Vendor').findById(vendorId).lean() : null;
        const { sendBookingEmails } = require('../../services/emailService');
        sendBookingEmails(booking, user, vendorObj, service)
          .catch(err => console.error('[CreateBooking][bg] Email error:', err));

      } catch (bgErr) {
        console.error('[CreateBooking][bg] Background task failed:', bgErr);
      }
    });

  } catch (error) {
    console.error('Create booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create booking. Please try again.'
    });
  }
};

/**
 * Get user bookings with filters
 */
const getUserBookings = async (req, res) => {
  try {
    const userId = req.user.id;
    const { status, startDate, endDate, page = 1, limit = 10 } = req.query;

    // Build query. A pay-first booking that was never paid (no vendor, still unpaid) is not a booking yet.
    const query = {
      userId,
      $nor: [{ status: BOOKING_STATUS.AWAITING_PAYMENT, vendorId: null, paymentStatus: PAYMENT_STATUS.PENDING }]
    };
    if (status) {
      if (status.includes(',')) {
        query.status = { $in: status.split(',') };
      } else {
        query.status = status;
      }
    } else {
      // Default: Fetch all, including SEARCHING. Frontend will filter for active.
    }
    if (startDate || endDate) {
      query.scheduledDate = {};
      if (startDate) query.scheduledDate.$gte = new Date(startDate);
      if (endDate) query.scheduledDate.$lte = new Date(endDate);
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get bookings
    const bookings = await Booking.find(query)
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('vendorId', 'name businessName profilePhoto level currentLevel rating')
      .populate('serviceId', 'title iconUrl')
      .populate('categoryId', 'title slug')
      .populate('workerId', 'name profilePhoto')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    // Get total count
    const total = await Booking.countDocuments(query);

    // Apply Settings Privacy Masks for Customers
    const Settings = require('../../models/Settings');
    const globalSettings = await Settings.findOne({ type: 'global' }).lean();
    const showVendorNameToUser = globalSettings ? globalSettings.showVendorNameToUser !== false : true;
    const showVendorPhoneToUser = globalSettings ? globalSettings.showVendorPhoneToUser !== false : true;

    for (const b of bookings) {
      if (b.vendorId) {
        if (!showVendorNameToUser) {
          b.vendorId.name = "Service Provider";
          b.vendorId.businessName = "Service Provider";
        }
        if (!showVendorPhoneToUser) {
          b.vendorId.phone = undefined;
          b.vendorId.email = undefined;
        }
      }
    }

    res.status(200).json({
      success: true,
      data: bookings,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get user bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bookings. Please try again.'
    });
  }
};

/**
 * Get booking details by ID
 */
const getBookingById = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const booking = await Booking.findOne({ _id: id, userId })
      .select('+visitOtp +paymentOtp') // Include secure OTPs for the user
      .populate('userId', 'name phone email')
      // `gstin` is needed by the partner tax invoice the customer downloads from this screen.
      .populate('vendorId', 'name businessName phone email address profilePhoto gstin level currentLevel rating')
      .populate('serviceId', 'title description iconUrl images')
      .populate('categoryId', 'title slug sacCode')
      .populate({
        path: 'workerId',
        select: 'name phone rating totalJobs location profilePhoto vendorId',
        populate: { path: 'vendorId', select: 'name businessName profilePhoto level currentLevel rating' }
      })
      .populate({ path: 'visits', options: { sort: { visitNumber: 1 } } })
      .lean();

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const Settings = require('../../models/Settings');
    const globalSettings = await Settings.findOne({ type: 'global' }).lean();
    const showVendorNameToUser = globalSettings ? globalSettings.showVendorNameToUser !== false : true;
    const showVendorPhoneToUser = globalSettings ? globalSettings.showVendorPhoneToUser !== false : true;

    // Hide both parties' real numbers after the booking is completed, even when number masking is off.
    const phoneRevealedStatuses = ['journey_started', 'visited', 'in_progress', 'work_done', 'work_done_submitted', 'awaiting_next_visit', 'final_settlement'];
    // With masking enabled, the opposite party's real number must never be serialized to the
    // browser, even after journey start. Calls are bridged server-side instead.
    const canSeePhone = !globalSettings?.numberMaskingEnabled && phoneRevealedStatuses.includes(booking.status) && showVendorPhoneToUser;
    
    if (booking.vendorId) {
      if (!showVendorNameToUser) {
        booking.vendorId.name = "Service Provider";
        booking.vendorId.businessName = "Service Provider";
      }
      if (!canSeePhone) {
        booking.vendorId.phone = undefined;
        booking.vendorId.email = undefined;
      }
    }
    if (booking.workerId && !canSeePhone) {
      booking.workerId.phone = undefined;
    }

    const { stripCustomerOtps } = require('../../utils/adminNoOtp');
    stripCustomerOtps(booking);

    // Fetch Vendor Bill if exists
    const VendorBill = require('../../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });

    // Booking is already a plain object due to .lean()
    const bookingData = booking;
    if (bill) {
      bookingData.bill = bill;
    }

    const { attachVisitContextToBooking } = require('../../services/visitLifecycleService');
    await attachVisitContextToBooking(bookingData);

    // Other still-active bookings from the SAME multi-category checkout (see
    // bookingGroupController.js — one booking per category, sharing bookingGroupId). Lets the
    // booking-details screen offer "Cancel just this / Cancel all N bookings" instead of
    // cancelling this one with no idea the others exist.
    if (bookingData.bookingGroupId) {
      bookingData.groupSiblings = await Booking.find({
        bookingGroupId: bookingData.bookingGroupId,
        userId,
        _id: { $ne: bookingData._id },
        status: { $nin: [BOOKING_STATUS.CANCELLED, BOOKING_STATUS.COMPLETED] }
      }).select('_id bookingNumber serviceCategory status').lean();
    }

    res.status(200).json({
      success: true,
      // serverNow: lets the customer's live service-timer card run on the server's clock
      data: { ...bookingData, serverNow: Date.now() }
    });
  } catch (error) {
    console.error('Get booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch booking. Please try again.'
    });
  }
};

/**
 * Cancel booking
 */
const cancelBooking = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { id } = req.params;
    // cancelGroup: this booking came from a multi-category checkout (bookingGroupId shared with
    // sibling bookings, one per category — see bookingGroupController.js) and the customer chose
    // "Cancel all" rather than just this one category. Never sent by invokeCancelSibling below
    // (it deliberately omits it) so this can't recurse into every sibling cancelling every other
    // sibling in turn.
    const { cancellationReason, cancelGroup } = req.body;

    const booking = await Booking.findOne({ _id: id, userId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if booking can be cancelled
    if (booking.status === BOOKING_STATUS.CANCELLED) {
      return res.status(400).json({
        success: false,
        message: 'Booking is already cancelled'
      });
    }

    if (booking.bookingKind === 'revisit') {
      const requestedDate = new Date(scheduledDate);
      const lastAllowedDay = new Date(booking.revisit?.expiresAt);
      lastAllowedDay.setHours(23, 59, 59, 999);
      if (Number.isNaN(requestedDate.getTime()) || Number.isNaN(lastAllowedDay.getTime()) || requestedDate > lastAllowedDay) {
        return res.status(400).json({ success: false, message: 'The revisit must stay inside its configured revisit window.' });
      }
    }

    if (booking.status === BOOKING_STATUS.COMPLETED) {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel completed booking'
      });
    }

    // A paid booking is cancelled by the customer directly within the free-cancel window (3 minutes from
    // creating it) — the money goes back to their wallet below. Only after that window does a paid
    // booking become a cancellation REQUEST that admin has to approve.
    const { CANCEL_WINDOW_MS: FREE_CANCEL_MS } = require('../../utils/constants');
    const withinFreeCancelWindow = (Date.now() - new Date(booking.createdAt).getTime()) <= FREE_CANCEL_MS;

    // Check if the booking is paid (online, success, paid, completed)
    const isPaidBooking = ['success', 'completed', 'paid'].includes(booking.paymentStatus?.toLowerCase());
    if (isPaidBooking && !withinFreeCancelWindow) {
      booking.cancelRequestStatus = 'pending';
      booking.cancelRequestedBy = 'user';
      booking.cancelRequestReason = cancellationReason || 'User requested cancellation after payment';
      booking.cancelRequestAt = new Date();
      await booking.save();

      console.log(`[CancelRequest] User ${userId} requested cancellation for paid booking ${booking.bookingNumber}`);

      // Notify admins — send ONE DB notification and ONE socket event
      try {
        const Admin = require('../../models/Admin');
        const { createNotification } = require('../notificationControllers/notificationController');

        const admins = await Admin.find({ role: { $in: ['admin', 'super_admin', 'super-admin'] } });
        const { getIO } = require('../../sockets');
        const io = getIO();
        const msg = `User has requested cancellation for Paid Booking #${booking.bookingNumber}. Reason: ${cancellationReason || 'User requested cancellation after payment'}`;

        // Create one DB notification per admin (for their notification list)
        for (const admin of admins) {
          await createNotification({
            adminId: admin._id,
            type: 'booking_escalation',
            title: 'Cancellation Request (User)',
            message: msg,
            relatedId: booking._id,
            relatedType: 'booking',
            skipPush: true, // We'll emit socket manually below (avoid double)
            pushData: {
              type: 'booking_escalation',
              bookingId: booking._id.toString(),
              link: `/admin/bookings/${booking._id}`
            }
          });
        }

        // Emit socket event ONCE to 'all_admins' room (all admins get it exactly once)
        if (io) {
          io.to('all_admins').emit('booking_escalation', {
            bookingId: booking._id,
            bookingNumber: booking.bookingNumber,
            message: msg,
            severity: 'MEDIUM',
            playSound: true
          });
        }
      } catch (notifErr) {
        console.error('Error notifying admins about user cancellation request:', notifErr);
      }

      return res.status(200).json({
        success: true,
        message: 'Paid bookings cannot be cancelled directly. Cancellation request submitted to admin.',
        data: booking
      });
    }

    // Cancellation window check: strictly 3 minutes from booking creation
    // EXCEPTION: If no vendor has been assigned yet (pending_admin, searching, etc.),
    // user can always cancel freely — no vendor has committed to the job.
    const freeToCancel = ['pending_admin', 'searching', 'bidding', 'no_vendors', 'requested'].includes(
      booking.status?.toLowerCase()
    ) && !booking.vendorId;

    if (!freeToCancel) {
      const { CANCEL_WINDOW_MS } = require('../../utils/constants');
      const timeSinceBookingMs = Date.now() - new Date(booking.createdAt).getTime();
      if (timeSinceBookingMs > CANCEL_WINDOW_MS) {
        return res.status(400).json({
          success: false,
          message: 'You can only cancel a booking within 3 minutes of creating it.'
        });
      }
    }

    // --- REFUND & CANCELLATION FEE LOGIC ---
    let refundAmount = 0;
    let cancellationFee = 0;
    let refundMessage = '';

    // Fetch dynamic cancellation penalty from Settings
    const Settings = require('../../models/Settings');
    let settingsPenalty = 49; // Default
    try {
      const globalSettings = await Settings.findOne({ type: 'global' });
      if (globalSettings && globalSettings.cancellationPenalty !== undefined) {
        settingsPenalty = globalSettings.cancellationPenalty;
      }
    } catch (err) {
      console.error('Error fetching settings for cancellation penalty:', err);
    }

    const hasStartedJourney = !!booking.journeyStartedAt;
    const isPaid = ['success', 'completed', 'paid', 'partially_paid'].includes(booking.paymentStatus?.toLowerCase());
    const isWalletOrOnline = ['wallet', 'razorpay', 'online', 'upi', 'card', 'pay_at_home'].includes(booking.paymentMethod);
    const isCash = booking.paymentMethod === 'cash';

    cancellationFee = 0;
    if (isPaid && isWalletOrOnline) {
      refundAmount = booking.paymentStatus?.toLowerCase() === 'partially_paid' ? (booking.codAdvanceAmount || 0) : booking.finalAmount;
      refundMessage = `Booking cancelled successfully. Refund of ₹${refundAmount} initiated to your wallet.`;
    } else {
      refundAmount = 0;
      refundMessage = 'Booking cancelled successfully.';
    }

    // Update User Wallet — shared with the "paid but no vendor could be found" path so both
    // refund through identical logic. Only ever returns THIS booking's own money, which is what
    // keeps a cancelled booking from touching its siblings in a multi-category checkout.
    if (refundAmount > 0) {
      const { refundBookingToWallet } = require('../../utils/bookingRefund');
      refundAmount = await refundBookingToWallet(booking);
    }

    // Refund vendor acceptance fee (lead fee) on cancellation
    try {
      const { refundVendorLeadFee } = require('./vendorBookingController');
      await refundVendorLeadFee(booking._id);
    } catch (refundErr) {
      console.error('[UserCancelBooking] Error refunding vendor lead fee:', refundErr);
    }

    // Update booking status
    booking.status = BOOKING_STATUS.CANCELLED;
    booking.cancelledAt = new Date();
    booking.cancelledBy = 'user';
    booking.cancellationReason = cancellationReason || 'Cancelled by user';

    await booking.save();

    // Release the promo's reserved usage slot — a cancelled order shouldn't permanently burn a
    // customer's/global promo redemption, same as real marketplaces.
    if (booking.promoApplied && booking.promoCodeId) {
      try {
        const { releasePromoUsage } = require('../../utils/promoValidator');
        await releasePromoUsage(booking.promoCodeId);
      } catch (promoReleaseErr) {
        console.error('[UserCancelBooking] Error releasing promo usage:', promoReleaseErr);
      }
    }

    // Same for a gift voucher — and it matters more here, because a oneTimePerUser voucher
    // would otherwise be permanently unusable after a single cancelled booking.
    if (booking.voucherApplied && booking.voucherId) {
      try {
        const { releaseVoucherUsage } = require('../../utils/voucherValidator');
        await releaseVoucherUsage(booking.voucherId, booking.userId);
      } catch (voucherReleaseErr) {
        console.error('[UserCancelBooking] Error releasing voucher usage:', voucherReleaseErr);
      }
    }

    // ── REAL-TIME: Notify vendor/worker/all notified vendors via Socket.IO ──
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        // Notify assigned vendor
        if (booking.vendorId) {
          io.to(`vendor_${booking.vendorId}`).emit('booking_cancelled', {
            bookingId: booking._id.toString(),
            bookingNumber: booking.bookingNumber,
            message: `Booking #${booking.bookingNumber} has been cancelled by the customer.`
          });
          io.to(`vendor_${booking.vendorId}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: 'cancelled'
          });
        }

        // Notify assigned worker
        if (booking.workerId) {
          io.to(`worker_${booking.workerId}`).emit('booking_cancelled', {
            bookingId: booking._id.toString(),
            bookingNumber: booking.bookingNumber,
            message: `Job #${booking.bookingNumber} has been cancelled by the customer.`
          });
          io.to(`worker_${booking.workerId}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: 'cancelled'
          });
        }

        // Remove from ALL notified vendors who haven't been assigned
        if (booking.notifiedVendors && booking.notifiedVendors.length > 0) {
          const { dismissVendorBookingAlert } = require('../../services/firebaseAdmin');
          booking.notifiedVendors.forEach(vId => {
            io.to(`vendor_${vId}`).emit('booking_cancelled', {
              bookingId: booking._id.toString(),
              bookingNumber: booking.bookingNumber,
              message: `Booking #${booking.bookingNumber} has been cancelled.`
            });
            io.to(`vendor_${vId}`).emit('removeVendorBooking', {
              id: booking._id.toString()
            });
            // Closes the "New Booking Request" push already sitting in the OS tray of any
            // notified vendor whose app isn't open right now — the socket events above only
            // ever reach one whose app is.
            dismissVendorBookingAlert(vId, booking._id).catch(() => {});
          });
        }

        // Notify user
        io.to(`user_${userId}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: 'cancelled'
        });
      }
    } catch (socketErr) {
      console.error('[CancelBooking] Socket notification failed:', socketErr);
    }

    // Expire all pending BookingRequests for this booking
    try {
      const BookingRequest = require('../../models/BookingRequest');
      await BookingRequest.updateMany(
        { bookingId: booking._id, status: { $in: ['PENDING', 'VIEWED'] } },
        { $set: { status: 'EXPIRED' } }
      );
    } catch (brErr) {
      console.error('[CancelBooking] Failed to expire BookingRequests:', brErr);
    }

    // Send notification to user
    await createNotification({
      userId,
      type: 'booking_cancelled',
      title: 'Booking Cancelled',
      message: refundMessage || `Your booking ${booking.bookingNumber} has been cancelled.`,
      relatedId: booking._id,
      relatedType: 'booking',
      pushData: {
        type: 'booking_cancelled',
        bookingId: booking._id.toString(),
        link: `/user/booking/${booking._id}`
      }
    });

    // Manual FCM push removed (handled by createNotification)

    // Send notification to vendor
    if (booking.vendorId) {
      await createNotification({
        vendorId: booking.vendorId,
        type: 'booking_cancelled',
        title: 'Booking Cancelled',
        message: `Booking ${booking.bookingNumber} has been cancelled by the customer.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: {
          type: 'booking_cancelled',
          bookingId: booking._id.toString(),
          link: `/vendor/booking/${booking._id}`
        }
      });
      // Manual FCM push removed
    }

    // Notify worker if assigned
    if (booking.workerId) {
      await createNotification({
        workerId: booking.workerId,
        type: 'booking_cancelled',
        title: 'Booking Cancelled',
        message: `Job ${booking.bookingNumber} has been cancelled by the customer.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: {
          type: 'job_cancelled',
          bookingId: booking._id.toString(),
          link: `/worker/booking/${booking._id}`
        }
      });
      // Manual FCM push removed
    }

    // ── Update Vendor Performance Stats & Availability ──
    if (booking.vendorId) {
      try {
        const { updateVendorStats } = require('../../utils/vendorStatsHelper');
        updateVendorStats(booking.vendorId);

        // Also free up the vendor's availability so they appear online to new users
        const Vendor = require('../../models/Vendor');
        await Vendor.findByIdAndUpdate(booking.vendorId, {
          availability: 'AVAILABLE',
          workStatus: 'available',
          availabilityStatus: 'ONLINE',
          reservedFrom: null,
          reservedBookingId: null
        });
        await Vendor.updateWorkStatus(booking.vendorId);
      } catch (statsErr) {
        console.error('Error updating vendor stats after user cancellation:', statsErr);
      }
    }

    // Cancel every other still-active booking in this group too, if asked. Each sibling goes
    // through this exact same function (refund, promo/voucher release, socket + push
    // notifications, vendor stats/availability reset) — nothing about a sibling's own
    // cancellation is reimplemented here, so it's exactly as correct as cancelling it directly
    // would have been. Sequential, not parallel, so one sibling's wallet refund can't race
    // another's read of the same user's balance.
    let groupCancelResults = [];
    if (cancelGroup && booking.bookingGroupId) {
      const siblings = await Booking.find({
        bookingGroupId: booking.bookingGroupId,
        userId,
        _id: { $ne: booking._id },
        status: { $nin: [BOOKING_STATUS.CANCELLED, BOOKING_STATUS.COMPLETED] }
      }).select('_id bookingNumber serviceCategory').lean();

      for (const sibling of siblings) {
        const { statusCode, payload } = await invokeCancelSibling(req, sibling._id.toString(), cancellationReason);
        groupCancelResults.push({
          bookingId: sibling._id.toString(),
          bookingNumber: sibling.bookingNumber,
          serviceCategory: sibling.serviceCategory,
          success: statusCode < 400 && !!payload?.success,
          message: payload?.message
        });
      }
    }

    res.status(200).json({
      success: true,
      message: refundMessage || 'Booking cancelled successfully',
      data: booking,
      groupCancelResults
    });
  } catch (error) {
    console.error('Cancel booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to cancel booking. Please try again.'
    });
  }
};

/**
 * Runs cancelBooking again against a sibling booking in the same group, via an in-memory
 * response — same "run the real controller" pattern bookingGroupController.js uses for
 * booking creation. `cancelGroup` is deliberately left out of the sub-request body so a
 * sibling's own cancellation can never try to cancel the group again in turn.
 */
const invokeCancelSibling = (req, siblingBookingId, cancellationReason) => new Promise((resolve, reject) => {
  const subReq = Object.create(req);
  subReq.params = { id: siblingBookingId };
  subReq.body = { cancellationReason };

  let statusCode = 200;
  let settled = false;
  const subRes = {
    status(code) { statusCode = code; return this; },
    json(payload) {
      if (settled) return this;
      settled = true;
      resolve({ statusCode, payload });
      return this;
    }
  };

  try {
    cancelBooking(subReq, subRes);
  } catch (err) {
    if (!settled) { settled = true; reject(err); }
  }
});

/**
 * Reschedule booking
 */
const rescheduleBooking = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { id } = req.params;
    const { scheduledDate, scheduledTime, timeSlot } = req.body;

    const booking = await Booking.findOne({ _id: id, userId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if booking can be rescheduled
    if (booking.status === BOOKING_STATUS.COMPLETED) {
      return res.status(400).json({
        success: false,
        message: 'Cannot reschedule completed booking'
      });
    }

    if (booking.status === BOOKING_STATUS.CANCELLED) {
      return res.status(400).json({
        success: false,
        message: 'Cannot reschedule cancelled booking'
      });
    }

    if (booking.bookingType === 'scheduled' && booking.zoneId && scheduledDate) {
      const { getZoneSlotBookingBlock } = require('../../services/slotAvailabilityService');
      const zoneBlock = await getZoneSlotBookingBlock(booking.zoneId, scheduledDate, timeSlot?.start || scheduledTime);
      if (zoneBlock.blocked) {
        return res.status(409).json({
          success: false,
          code: 'ZONE_SLOT_BLOCKED',
          message: zoneBlock.message || `Scheduled slots in this zone are unavailable for the next ${zoneBlock.days} day(s). Please choose another date.`,
          reopensOn: zoneBlock.reopensOn,
          reopensAt: zoneBlock.reopensAt
        });
      }
    }

    if (booking.bookingType === 'scheduled' && booking.vendorId) {
      // Slot booking with assigned vendor: send approval request
      const Settings = require('../../models/Settings');
      const globalSettings = await Settings.findOne({ type: 'global' }).lean();
      const rescheduleResponseTimeoutMinutes = globalSettings?.rescheduleResponseTimeoutMinutes || 10;
      const requestedAt = new Date();

      booking.rescheduleRequest = {
        status: 'pending',
        newScheduledDate: new Date(scheduledDate),
        newScheduledTime: scheduledTime,
        newTimeSlot: {
          start: timeSlot.start,
          end: timeSlot.end
        },
        requestedAt,
        expiresAt: new Date(requestedAt.getTime() + rescheduleResponseTimeoutMinutes * 60 * 1000)
      };

      await booking.save();

      // Emit socket event to vendor
      try {
        const { getIO } = require('../../sockets');
        const io = getIO();
        if (io) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('reschedule_request', {
            bookingId: booking._id,
            bookingNumber: booking.bookingNumber,
            oldScheduledDate: booking.scheduledDate,
            oldScheduledTime: booking.scheduledTime,
            newScheduledDate: scheduledDate,
            newScheduledTime: scheduledTime,
            message: `User has requested to reschedule booking ${booking.bookingNumber}`
          });
        }
      } catch (err) {
        console.error('[Reschedule] Socket emission failed:', err);
      }

      // Send notification to vendor
      await createNotification({
        vendorId: booking.vendorId,
        type: 'reschedule_request',
        title: 'Booking Reschedule Request',
        message: `User wants to reschedule booking ${booking.bookingNumber} to ${scheduledTime}. Please accept or reject.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: {
          type: 'booking_rescheduled',
          bookingId: booking._id.toString(),
          link: `/vendor/booking/${booking._id}`
        }
      });

      return res.status(200).json({
        success: true,
        message: 'Reschedule request sent to vendor for approval',
        data: booking
      });
    } else {
      // Direct update
      booking.scheduledDate = new Date(scheduledDate);
      booking.scheduledTime = scheduledTime;
      booking.timeSlot = {
        start: timeSlot.start,
        end: timeSlot.end
      };
      booking.hasBeenRescheduled = true;

      // Reset status to pending if it was confirmed
      if (booking.status === BOOKING_STATUS.CONFIRMED) {
        booking.status = BOOKING_STATUS.PENDING;
      }

      await booking.save();

      if (booking.vendorId) {
        // Send notification to vendor
        await createNotification({
          vendorId: booking.vendorId,
          type: 'booking_created', // Keeping type as is for now
          title: 'Booking Rescheduled',
          message: `Booking ${booking.bookingNumber} has been rescheduled.`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_rescheduled',
            bookingId: booking._id.toString(),
            link: `/vendor/booking/${booking._id}`
          }
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Booking rescheduled successfully',
        data: booking
      });
    }
  } catch (error) {
    console.error('Reschedule booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reschedule booking. Please try again.'
    });
  }
};

/**
 * Add review and rating after completion
 */
const addReview = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { id } = req.params;
    const { rating, review, reviewImages } = req.body;

    const booking = await Booking.findOne({ _id: id, userId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if booking is completed or work is done
    if (booking.status !== BOOKING_STATUS.COMPLETED && booking.status !== BOOKING_STATUS.WORK_DONE) {
      return res.status(400).json({
        success: false,
        message: 'Can only review bookings after work is done'
      });
    }

    // Check if already reviewed
    if (booking.rating) {
      return res.status(400).json({
        success: false,
        message: 'Booking already reviewed'
      });
    }

    // Update booking
    booking.rating = rating;
    booking.review = review || null;
    booking.reviewImages = reviewImages || [];
    booking.reviewedAt = new Date();

    await booking.save();

    // Create a new Review document for the Review model (used by Admin)
    try {
      await Review.create({
        bookingId: booking._id,
        userId: booking.userId,
        serviceId: booking.serviceId,
        vendorId: booking.vendorId,
        workerId: booking.workerId,
        rating: rating,
        review: review || '',
        images: reviewImages || [],
        status: 'active'
      });
    } catch (reviewErr) {
      console.error('Error creating separate review document:', reviewErr);
      // We don't fail the request if the separate review creation fails
    }

    // Helper to update cumulative rating on Model
    const updateCumulativeRating = async (Model, docId, newRating) => {
      try {
        const doc = await Model.findById(docId);
        if (!doc) return;

        const oldTotal = doc.totalReviews || 0;
        const oldRating = doc.rating || 0;

        const newTotal = oldTotal + 1;
        const updatedRating = ((oldRating * oldTotal) + newRating) / newTotal;

        doc.rating = Number(updatedRating.toFixed(2));
        doc.totalReviews = newTotal;
        await doc.save();
      } catch (err) {
        console.error(`Error updating rating for ${Model.modelName}:`, err);
      }
    };

    // Update Vendor Rating (Always)
    if (booking.vendorId) {
      await updateCumulativeRating(Vendor, booking.vendorId, rating);
    }

    // Update Worker Rating (Only if worker was assigned)
    if (booking.workerId) {
      await updateCumulativeRating(Worker, booking.workerId, rating);
    }

    // Send notification to vendor
    await createNotification({
      vendorId: booking.vendorId,
      type: 'review_submitted',
      title: 'New Review Received',
      message: `You have received a ${rating}-star review for booking ${booking.bookingNumber}.`,
      relatedId: booking._id,
      relatedType: 'booking'
    });

    // ── Update Vendor Performance Stats ──
    try {
      const { updateVendorStats } = require('../../utils/vendorStatsHelper');
      updateVendorStats(booking.vendorId);
    } catch (statsErr) {
      console.error('Error updating vendor stats after review:', statsErr);
    }

    res.status(200).json({
      success: true,
      message: 'Review added successfully',
      data: booking
    });
  } catch (error) {
    console.error('Add review error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add review. Please try again.'
    });
  }
};

/**
 * Get user ratings and reviews (given by the user)
 */
const getUserRatings = async (req, res) => {
  try {
    const userId = req.user.id;
    const { page = 1, limit = 10 } = req.query;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Fetch bookings where rating is not null
    const bookings = await Booking.find({ userId, rating: { $ne: null } })
      .populate('vendorId', 'name businessName profilePhoto')
      .populate('serviceId', 'title iconUrl')
      .populate('workerId', 'name profilePhoto')
      .sort({ reviewedAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Booking.countDocuments({ userId, rating: { $ne: null } });

    // Apply name masking if settings dictate
    const Settings = require('../../models/Settings');
    const globalSettings = await Settings.findOne({ type: 'global' }).lean();
    const showVendorNameToUser = globalSettings ? globalSettings.showVendorNameToUser !== false : true;

    if (!showVendorNameToUser) {
      bookings.forEach(b => {
        if (b.vendorId) {
          b.vendorId.name = "Service Provider";
          b.vendorId.businessName = "Service Provider";
        }
      });
    }

    res.status(200).json({
      success: true,
      data: bookings,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get user ratings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch your ratings'
    });
  }
};

/**
 * Approve or Decline Inspection Estimate (Step 7 - Addon Services)
 */
const approveInspectionEstimate = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { approve } = req.body; // boolean: true to approve, false to decline

    const booking = await Booking.findOne({ _id: id, userId });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.estimateStatus !== 'pending') {
      return res.status(400).json({ success: false, message: 'No pending estimate found for this booking' });
    }

    if (approve) {
      booking.estimateStatus = 'approved';
      const estimateTotal = booking.inspectionEstimate?.totalAmount || 0;
      
      // Update booking final amount
      booking.finalAmount = (booking.finalAmount || 0) + estimateTotal;
      booking.userPayableAmount = booking.finalAmount;

      // Sync with VendorBill
      const VendorBill = require('../../models/VendorBill');
      let bill = await VendorBill.findOne({ bookingId: booking._id });
      const serviceGstPct = 18;

      const estimateServices = (booking.inspectionEstimate.services || []).map(s => {
        const gst = parseFloat(((s.price * s.quantity * serviceGstPct) / 100).toFixed(2));
        return {
          name: s.name,
          price: s.price,
          gstPercentage: serviceGstPct,
          quantity: s.quantity,
          gstAmount: gst,
          total: parseFloat((s.price * s.quantity + gst).toFixed(2)),
          isOriginal: false
        };
      });

      const estimateParts = (booking.inspectionEstimate.parts || []).map(p => {
        const base = p.price * p.quantity;
        return {
          name: p.name,
          price: p.price,
          gstPercentage: 0,
          quantity: p.quantity,
          gstAmount: 0,
          total: parseFloat(base.toFixed(2))
        };
      });

      if (!bill) {
        await VendorBill.create({
          bookingId: booking._id,
          vendorId: booking.vendorId,
          services: estimateServices,
          parts: estimateParts,
          status: 'draft',
          grandTotal: estimateTotal
        });
      } else {
        bill.services.push(...estimateServices);
        bill.parts.push(...estimateParts);
        bill.grandTotal = (bill.grandTotal || 0) + estimateTotal;
        await bill.save();
      }
    } else {
      booking.estimateStatus = 'declined';
    }

    await booking.save();

    // Notify Worker via Socket & Notifications
    const io = req.app.get('io');
    if (io && booking.workerId) {
      io.to(`worker_${booking.workerId.toString()}`).emit('estimate_responded', {
        bookingId: booking._id,
        status: booking.estimateStatus
      });
    } else if (io && booking.vendorId) {
      io.to(`vendor_${booking.vendorId.toString()}`).emit('estimate_responded', {
        bookingId: booking._id,
        status: booking.estimateStatus
      });
    }

    const { createNotification } = require('../notificationControllers/notificationController');
    const recipientObj = booking.workerId ? { workerId: booking.workerId } : { vendorId: booking.vendorId };
    
    await createNotification({
      ...recipientObj,
      type: 'estimate_responded',
      title: `Estimate ${approve ? 'Approved' : 'Declined'}`,
      message: `The customer has ${approve ? 'approved' : 'declined'} the inspection estimate for booking #${booking.bookingNumber}.`,
      relatedId: booking._id,
      relatedType: 'booking',
      pushData: {
        type: 'estimate_responded',
        bookingId: booking._id.toString(),
        status: booking.estimateStatus
      }
    });

    res.status(200).json({
      success: true,
      message: `Estimate ${approve ? 'approved' : 'declined'} successfully`,
      data: booking
    });
  } catch (error) {
    console.error('Approve estimate error:', error);
    res.status(500).json({ success: false, message: 'Failed to process estimate response' });
  }
};

const requestCancelBooking = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: 'Cancellation reason is required' });
    }

    const booking = await Booking.findOne({ _id: id, userId });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (['cancelled', 'completed'].includes(booking.status)) {
      return res.status(400).json({ 
        success: false, 
        message: `Cannot request cancellation for a booking that is already ${booking.status}` 
      });
    }

    booking.cancelRequestStatus = 'pending';
    booking.cancelRequestedBy = 'user';
    booking.cancelRequestReason = reason;
    booking.cancelRequestAt = new Date();
    await booking.save();

    console.log(`[CancelRequest] User ${userId} requested cancellation for booking ${booking.bookingNumber}`);

    // Send notifications to admins
    try {
      const Admin = require('../../models/Admin');
      const City = require('../../models/City');
      const { createNotification } = require('../notificationControllers/notificationController');

      const city = booking.address?.city || '';
      const cityDoc = await City.findOne({ name: new RegExp(`^${city}$`, 'i') });
      let adminQuery = { role: { $in: ['admin', 'super_admin', 'super-admin'] } };
      if (cityDoc) {
        adminQuery = {
          $or: [
            { role: { $in: ['admin', 'super_admin', 'super-admin'] } },
            { role: 'CITY_ADMIN', assignedCities: cityDoc._id }
          ]
        };
      }

      const admins = await Admin.find(adminQuery);
      const io = req.app.get('io');
      const msg = `User has requested cancellation for Booking #${booking.bookingNumber}. Reason: ${reason}`;

      for (const admin of admins) {
        await createNotification({
          adminId: admin._id,
          type: 'booking_escalation',
          title: 'Cancellation Request (User)',
          message: msg,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_escalation',
            bookingId: booking._id.toString(),
            link: `/admin/bookings/${booking._id}`
          }
        });

        if (io) {
          io.to(`admin_${admin._id.toString()}`).emit('booking_escalation', {
            bookingId: booking._id,
            bookingNumber: booking.bookingNumber,
            message: msg,
            severity: 'MEDIUM'
          });
        }
      }
    } catch (notifErr) {
      console.error('Error notifying admins about user cancellation request:', notifErr);
    }

    res.status(200).json({
      success: true,
      message: 'Cancellation request submitted to admin successfully',
      data: booking
    });
  } catch (error) {
    console.error('User request cancel booking error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit cancellation request' });
  }
};

/**
 * Get unique past services for Order Again section
 */
const getPastServices = async (req, res) => {
  try {
    const userId = req.user.id;
    const bookings = await Booking.find({ userId })
      .select('bookedItems serviceId serviceName categoryId vendorName finalAmount serviceImages')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const servicesMap = new Map();
    bookings.forEach(booking => {
      if (Array.isArray(booking.bookedItems) && booking.bookedItems.length > 0) {
        booking.bookedItems.forEach(item => {
          const sId = item.serviceId || item._id || item.id;
          if (sId && !servicesMap.has(sId.toString())) {
            servicesMap.set(sId.toString(), {
              id: sId,
              serviceId: sId,
              categoryId: item.categoryId || booking.categoryId,
              title: item.card?.title || item.title || item.name,
              price: item.price || 0,
              originalPrice: item.originalPrice || null,
              discount: item.discount || null,
              image: item.icon || item.image || '',
              vendorName: booking.vendorName || 'Evenox Clean',
              rating: item.rating || "4.8",
              reviews: item.reviews || "10k+"
            });
          }
        });
      } else if (booking.serviceId) {
        const sId = booking.serviceId;
        if (sId && !servicesMap.has(sId.toString())) {
          servicesMap.set(sId.toString(), {
            id: sId,
            serviceId: sId,
            categoryId: booking.categoryId,
            title: booking.serviceName || 'Service',
            price: booking.finalAmount || 0,
            originalPrice: null,
            image: booking.serviceImages?.[0] || '',
            vendorName: booking.vendorName || 'Evenox Clean',
            rating: "4.8",
            reviews: "10k+"
          });
        }
      }
    });

    res.status(200).json({
      success: true,
      data: Array.from(servicesMap.values())
    });
  } catch (error) {
    console.error('Get past services error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch past services.'
    });
  }
};

/**
 * Slot availability for a service on a given date at a given location.
 *
 * Powers the checkout slot picker: slots with no free professional are returned with
 * `available: false` so the customer can't pick one, instead of discovering it only after
 * paying. Uses the same vendorMatchService + slotAvailabilityService the booking path uses,
 * so the answer here and the decision at booking time cannot disagree.
 */
const getSlotAvailability = async (req, res) => {
  try {
    const { serviceId, date, lat, lng, brandName, isConsultation } = req.body;

    if (!serviceId || !date) {
      return res.status(400).json({ success: false, message: 'Service and date are required.' });
    }

    const { buildBookingSlots } = require('../../utils/slotUtils');
    const slots = await buildBookingSlots(date);

    const service = await Service.findById(serviceId).select('categoryId subCategoryId category serviceType').lean();
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    // Resolve the zone from coordinates, exactly as createBooking does.
    let zone = null;
    let zoneClosedStarts = new Set();
    let zoneClosedInfo = null;
    if (typeof lat === 'number' && typeof lng === 'number') {
      const { findZoneByLocation } = require('../../services/zoneService');
      zone = await findZoneByLocation(lat, lng);
    }

    const isAdminRequest = ['admin', 'super_admin', 'zone_admin', 'city_admin'].includes(String(req.user?.role || '').toLowerCase());
    if (zone && !isAdminRequest) {
      const { getZoneSlotRule, evaluateZoneSlotRule } = require('../../services/slotAvailabilityService');
      const slotRule = await getZoneSlotRule(zone._id);
      const rulePerSlot = slots.map((slot) => evaluateZoneSlotRule(slotRule, date, slot.start));
      const closedStarts = new Set(slots.filter((_, i) => rulePerSlot[i].blocked).map((slot) => slot.start));
      const zoneBlock = rulePerSlot.find((r) => r.blocked) || rulePerSlot[0] || { days: 0 };
      if (closedStarts.size > 0 && closedStarts.size === slots.length) {
        return res.status(200).json({
          success: true,
          data: {
            zoneResolved: true,
            hasEligibleVendors: false,
            zoneSlotBlocked: true,
            zoneSlotBlockDays: zoneBlock.days,
            zoneSlotMessage: zoneBlock.message || '',
            zoneSlotReopensOn: zoneBlock.reopensOn,
            zoneSlotReopensAt: zoneBlock.reopensAt,
            slots: slots.map((slot) => ({ ...slot, available: false, freeVendorCount: 0, blockedByAdmin: true }))
          }
        });
      }
      // only the early part of the day is closed (the closure ends in the middle of it): those slots show as booked
      zoneClosedStarts = closedStarts;
      zoneClosedInfo = zoneBlock;
    }

    // Without a zone there is no vendor set to search; createBooking routes such a booking to
    // admin, so slots stay selectable (only the time buffer applies).
    if (!zone) {
      return res.status(200).json({
        success: true,
        data: {
          zoneResolved: false,
          slots: slots.map(s => ({ ...s, available: true, freeVendorCount: 0 }))
        }
      });
    }

    const category = service.categoryId ? await Category.findById(service.categoryId).lean() : null;

    const { findQualifiedVendorIds } = require('../../services/vendorMatchService');
    // An IMAGE_CONSULTANT category with an assigned consultant is served by that one vendor only,
    // so slots are offered against their schedule — same rule createBooking routes with.
    let assignedConsultantId = null;
    if (service.serviceType === 'image_base' && service.categoryId) {
      const ConsultantPage = require('../../models/ConsultantPage');
      const cp = await ConsultantPage.findOne({ categoryId: service.categoryId }).select('consultantVendorId').lean();
      assignedConsultantId = cp?.consultantVendorId ? String(cp.consultantVendorId) : null;
    }
    const eligibleVendorIds = assignedConsultantId ? [assignedConsultantId] : await findQualifiedVendorIds({
      service,
      category,
      categoryTitle: category ? category.title : service.category,
      zone,
      brandName: brandName || null,
      isConsultation: Boolean(isConsultation)
    });

    // Nobody serves this service here: the booking is routed to admin for manual assignment
    // (see createBooking), so no time is "full" - keep every slot bookable. The checkout shows
    // the "our team will arrange someone" notice via hasEligibleVendors: false.
    const { getDaySlotAvailability } = require('../../services/slotAvailabilityService');
    const availability = eligibleVendorIds.length === 0
      ? slots.map((s) => ({ ...s, available: true, freeVendorCount: 0 }))
      : await getDaySlotAvailability(eligibleVendorIds, date, slots);
    const finalSlots = zoneClosedStarts.size
      ? availability.map((s) => (zoneClosedStarts.has(s.start) ? { ...s, available: false, freeVendorCount: 0, blockedByAdmin: true } : s))
      : availability;

    res.status(200).json({
      success: true,
      data: {
        zoneResolved: true,
        // some (not all) of this day's slots are closed by the zone's blocked-slot setting
        zoneSlotClosedSome: zoneClosedStarts.size > 0,
        zoneSlotMessage: zoneClosedStarts.size > 0 ? (zoneClosedInfo?.message || '') : '',
        zoneSlotReopensAt: zoneClosedStarts.size > 0 ? (zoneClosedInfo?.reopensAt || null) : null,
        zoneSlotReopensOn: zoneClosedStarts.size > 0 ? (zoneClosedInfo?.reopensOn || null) : null,
        // false here means nobody serves this service in this zone at all — a different time
        // won't help, which is a different message than "this slot is full".
        hasEligibleVendors: eligibleVendorIds.length > 0,
        totalVendors: eligibleVendorIds.length,
        slots: finalSlots
      }
    });
  } catch (error) {
    console.error('Get slot availability error:', error);
    res.status(500).json({ success: false, message: 'Failed to check slot availability.' });
  }
};

module.exports = {
  createBooking,
  getUserBookings,
  getBookingById,
  cancelBooking,
  rescheduleBooking,
  addReview,
  getUserRatings,
  approveInspectionEstimate,
  requestCancelBooking,
  getPastServices,
  getSlotAvailability
};


