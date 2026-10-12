const VendorBill = require('../../models/VendorBill');
const Booking = require('../../models/Booking');
const VendorServiceCatalog = require('../../models/VendorServiceCatalog');
const VendorPartsCatalog = require('../../models/VendorPartsCatalog');
const Settings = require('../../models/Settings');
const { BILL_STATUS } = require('../../utils/constants');
const { calculateInclusiveGST } = require('../../utils/gstCalculator');
// settleServiceLine/pickLevelCommission are shared with cashCollectionController.js's extra-items
// fold (see confirmCashCollection there) so both add-on paths pay the vendor identically — see
// utils/vendorBillSettlement.js's doc comment.
const { settleServiceLine, pickLevelCommission, foldCommissionIntoMargin } = require('../../utils/vendorBillSettlement');

/**
 * Create or Update Vendor Bill
 * ────────────────────────────
 * Revenue Model:
 *   Vendor → 70% of total service BASE (excl GST)
 *   Vendor → 10% of total parts BASE  (excl GST)
 *   GST   → 100% retained by company
 *
 * VendorBill is the SINGLE source of truth for earnings.
 * Booking does NOT store vendorEarnings/adminCommission.
 *
 * POST /api/vendors/bookings/:bookingId/bill
 */
const createOrUpdateBill = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { services, parts, customItems, transportCharges, note } = req.body;

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const { canAccessBookingBill, isAdminRole } = require('../../utils/bookingActorAuth');

    if (!booking.vendorId) {
      return res.status(400).json({ success: false, message: 'Cannot generate bill for an unassigned booking' });
    }

    if (!canAccessBookingBill(req, booking)) {
      return res.status(403).json({ success: false, message: 'Not authorized for this booking' });
    }

    if (isAdminRole(req)) {
      const status = booking.status?.toLowerCase();
      // Admin may add services while the vendor is on the way or on site, but NOT once the vendor
      // has marked the work done: from there the bill is final and the customer is being asked to pay.
      const closedStatuses = ['work_done', 'work_done_submitted', 'final_settlement', 'completed', 'payment_collected', 'cancelled', 'rejected'];
      if (!status || closedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: 'Services cannot be added after the vendor has marked the work done.'
        });
      }
    }

    // Always use the booking's vendorId for the bill
    const billVendorId = booking.vendorId;

    // ── Fetch Settings (frozen snapshot) + vendor's tier (drives level commission %) ──
    const settings = await Settings.findOne({ type: 'global' });
    const serviceSplitPct = settings?.servicePayoutPercentage ?? 70;
    const partsSplitPct = settings?.partsPayoutPercentage ?? 10;
    const serviceGstPct = settings?.serviceGstPercentage ?? 18;
    const partsGstPct = 0;
    const globalPlatformCommPct = settings?.commissionPercentage ?? 0;
    const globalLevelDefaults = {
      l1Commission: settings?.commissionRates?.level1 ?? 10,
      l2Commission: settings?.commissionRates?.level2 ?? 15,
      l3Commission: settings?.commissionRates?.level3 ?? 20
    };

    const Vendor = require('../../models/Vendor');
    const vendorDoc = await Vendor.findById(billVendorId).select('currentLevel vendorType').lean();
    const vendorCurrentLevel = vendorDoc?.currentLevel || 'L3';
    const globalLevelCommPct = pickLevelCommission(globalLevelDefaults, vendorCurrentLevel, 0);

    // Vendor's own SGST/CGST is driven by their registration type (Settings.vendorTaxRatesByType
    // — registered/unregistered/composite), not a flat 2.5%/2.5% or a per-catalog-item/
    // per-service override — same source every other payout path in this system now uses, so a
    // vendor's actual tax depends on whether they're registered/unregistered/composite here too.
    const { getVendorTaxPercents, applyVendorDeductions } = require('../../services/commissionService');
    const { sgstPct: vendorSgstPct, cgstPct: vendorCgstPct } = getVendorTaxPercents(vendorDoc?.vendorType, settings);

    // ═══════════════════════════════════════
    // 1. ORIGINAL SERVICE (from booking)
    // ═══════════════════════════════════════
    const isPlanBooking = booking.paymentMethod === 'plan_benefit';
    const basePriceRaw = Math.max(0, (booking.basePrice || 0) - (booking.discount || 0));
    const originalGST = isPlanBooking ? 0 : (booking.tax > 0 ? parseFloat(booking.tax.toFixed(2)) : parseFloat((basePriceRaw * (serviceGstPct / 100)).toFixed(2)));
    const originalServiceBaseForBill = isPlanBooking ? 0 : (booking.tax > 0 ? basePriceRaw : parseFloat((basePriceRaw - originalGST).toFixed(2)));
    const originalServiceBaseForEarnings = originalServiceBaseForBill;
    const visitingCharges = Number(booking.visitingCharges) || 0;

    // ═══════════════════════════════════════
    // 2. VENDOR-ADDED SERVICES (from the central VendorServiceCatalog library)
    // ═══════════════════════════════════════
    // Each add-on is settled through the exact same cascade as the originally booked service —
    // its OWN gst%, sgst/cgst%, platform commission and level commission (falling back to
    // global Settings when the catalog item doesn't override them), never a hardcoded 18%.
    const processedServices = [];
    const addonServiceSettlements = [];
    let vendorServiceBase = 0;
    let vendorServiceGST = 0;
    // Same-category add-on total (customer-facing, GST-inclusive) — feeds the min-cart-charge
    // re-evaluation below. A catalog item with no categoryId of its own, or a free-text custom
    // item with no catalog link at all, is counted as belonging to this booking's category: it
    // was added by this vendor while working THIS job, in THIS category, and there's no other
    // category signal to judge it against.
    let sameCategoryAddonTotal = 0;

    // MINUTE_BASED: the service timer's extra time is an add-on line built HERE from the booking's
    // server-side timer (never from the client). Any "Extra time (N min)" line the client echoes back
    // (the Add Services modal re-sends the bill's existing add-ons) is dropped so it can't be
    // duplicated or re-priced as an ordinary uncatalogued add-on.
    const inputServices = (Array.isArray(services) ? services : [])
      .filter((s) => !s?.isTimerExtra && !/^Extra time \(/.test(s?.name || ''));
    const timerExtraItem = await require('../../services/minuteTimerService').buildTimerExtraItem(booking, { inclusive: true });
    if (timerExtraItem) inputServices.push(timerExtraItem);

    if (inputServices.length > 0) {
      for (const item of inputServices) {
        let catalogItem = null;
        // Vendor picked this add-on from the "Services" tab of the Add Services modal — the SAME
        // customer-facing catalog the ORIGINAL booked service comes from, not the separate
        // VendorServiceCatalog list ("Addons" tab). item.catalogId there is a real Service._id
        // (Frontend/.../BookingDetails/index.jsx's categoryServices mapping uses `_id: s.id`
        // directly for a plain service), not a VendorServiceCatalog one — looking it up against
        // VendorServiceCatalog below always came back null (different collection, disjoint id
        // space), silently discarding the admin's own per-service Pricing Matrix payout and
        // falling back to the flat serviceSplitPercentage default meant for genuinely
        // uncatalogued add-ons. The exact same real service, added as an add-on instead of
        // booked originally, then paid the vendor a completely different, unintended percentage.
        // Frontend's Add Services modal never actually sent `isCategoryService` on this payload
        // (BookingDetails.jsx#handleToggleAddon dropped it), so this branch was unreachable in
        // practice — every "Services" tab add-on fell straight to the `else if (item.catalogId)`
        // VendorServiceCatalog lookup below, which always returned null for a real Service id
        // (disjoint collection), silently discarding the admin's configured vendorPayoutBase for
        // the flat serviceSplitPercentage fallback. Frontend now sends the flag, plus — for a
        // variant/package service, whose catalog tile only ever had a synthetic, non-ObjectId
        // `_id` (`<serviceId>_<variantOrPackageId>`) that gets stripped before the request even
        // reaches here — the real `realServiceId` and the specific `variantId`/`packageTitle`
        // selected, so this can resolve the exact row instead of never running at all.
        let servicePricingRow = null;
        const realCategoryServiceId = item.isCategoryService
          ? (item.catalogId || item.realServiceId)
          : null;
        if (realCategoryServiceId && item.packageTitle) {
          // Package-based services price per package on the Service document itself
          // (Service.packages[].vendorPayout), never through PricingConfig — same source
          // acceptanceFeeHelper.js/commissionService.js read for a package-priced original line.
          try {
            const ServiceModel = require('../../models/Service');
            const svcDoc = await ServiceModel.findById(realCategoryServiceId).select('packages').lean();
            const matchedPkg = svcDoc?.packages?.find(p => p.title === item.packageTitle);
            if (matchedPkg) {
              servicePricingRow = {
                customerPrice: matchedPkg.price || matchedPkg.originalPrice || 0,
                vendorPayoutBase: matchedPkg.vendorPayout || 0,
                gstPercentage: serviceGstPct,
                gstIncluded: true
              };
            }
          } catch (pkgErr) {
            console.error('[CreateOrUpdateBill] Error resolving package pricing for add-on:', pkgErr);
          }
        } else if (realCategoryServiceId) {
          try {
            const PricingConfig = require('../../models/PricingConfig');
            const { resolvePricingRow } = require('../../utils/pricingResolver');
            const pricings = await PricingConfig.find({ serviceId: realCategoryServiceId });
            // A variant service's own booking (this add-on) has to be matched by ITS selected
            // variant, not the original booking's — passing `booking` as-is here resolved
            // whatever variant the customer originally booked, not the one the vendor just added.
            // `booking` is a live Mongoose document, not a plain object — its schema fields
            // (zoneId, brandId, ...) are getters on the prototype, not own enumerable properties,
            // so `{ ...booking, ... }` silently dropped every one of them (spread only copies own
            // enumerable props: `$__`, `$isNew`, `_doc`). resolvePricingRow's zone match then
            // always failed, and since this service's PricingConfig rows are all zone-specific
            // (no global/zone-less row), the variant lookup returned null entirely — silently
            // falling back to the flat serviceSplitPercentage payout instead of the configured
            // per-variant vendorPayoutBase. Passing the needed fields explicitly instead of
            // spreading fixes this regardless of whether `booking` is a document or a lean object.
            const matchTarget = item.variantId
              ? { zoneId: booking.zoneId, brandId: booking.brandId, bookedItems: [{ selectedVariants: [{ variantId: item.variantId, quantity: 1 }] }] }
              : booking;
            servicePricingRow = resolvePricingRow(pricings, matchTarget);
          } catch (pricingErr) {
            console.error('[CreateOrUpdateBill] Error resolving service pricing for add-on:', pricingErr);
          }
        } else if (item.catalogId) {
          catalogItem = await VendorServiceCatalog.findById(item.catalogId);
        }

        const name = catalogItem ? catalogItem.name : item.name;
        // Treat catalog/pricing-matrix prices as GST-inclusive customer prices — same trust rule
        // for a real Service's own Pricing Matrix row as already applied to a VendorServiceCatalog
        // item, over whatever price the client happened to send.
        const customerPrice = catalogItem
          ? catalogItem.price
          : (servicePricingRow?.customerPrice > 0 ? servicePricingRow.customerPrice : (Number(item.price) || 0));
        const quantity = Number(item.quantity) || 1;
        const itemGstPct = catalogItem
          ? Number(catalogItem.gstPercentage ?? serviceGstPct)
          : (servicePricingRow ? Number(servicePricingRow.gstPercentage ?? serviceGstPct) : serviceGstPct);

        const totalInclusive = customerPrice * quantity;
        const gst = parseFloat((totalInclusive * (itemGstPct / 100)).toFixed(2));
        const base = parseFloat((totalInclusive - gst).toFixed(2));

        vendorServiceBase += base;
        vendorServiceGST += gst;

        const itemCategoryId = catalogItem?.categoryId || servicePricingRow?.categoryId;
        const isSameCategory = !itemCategoryId
          || !booking.categoryId
          || String(itemCategoryId) === String(booking.categoryId);
        if (isSameCategory) {
          sameCategoryAddonTotal = parseFloat((sameCategoryAddonTotal + totalInclusive).toFixed(2));
        }

        // Vendor payout base for this add-on: catalog's own vendorPayoutBase if set, else this
        // real service's own Pricing Matrix vendorPayoutBase if it's a catalogued Service add-on,
        // else the flat service-split fallback used for genuinely uncatalogued add-ons.
        let itemVendorPayoutBase;
        if (item.isTimerExtra) {
          // The frozen "vendor payout extra ₹/10 min" × billed blocks (see minuteTimerService).
          itemVendorPayoutBase = Number(item.vendorPayoutBaseOverride) || 0;
        } else if (catalogItem && catalogItem.vendorPayoutBase > 0) {
          itemVendorPayoutBase = catalogItem.vendorPayoutBase * quantity;
        } else if (servicePricingRow && servicePricingRow.vendorPayoutBase > 0) {
          itemVendorPayoutBase = servicePricingRow.vendorPayoutBase * quantity;
        } else {
          itemVendorPayoutBase = parseFloat((base * (serviceSplitPct / 100)).toFixed(2));
        }

        const commissionSource = catalogItem || servicePricingRow;
        const addonSettlement = settleServiceLine({
          itemTotal: totalInclusive,
          vendorPayoutBase: itemVendorPayoutBase,
          gstPct: itemGstPct,
          gstIncluded: true,
          sgstPct: vendorSgstPct,
          cgstPct: vendorCgstPct,
          platformCommPct: commissionSource ? Number(commissionSource.platformCommission ?? globalPlatformCommPct) : globalPlatformCommPct,
          levelCommPct: commissionSource ? Number(pickLevelCommission(commissionSource, vendorCurrentLevel, globalLevelCommPct)) : globalLevelCommPct
        });
        addonSettlement.vendorPayoutBase = itemVendorPayoutBase;
        addonServiceSettlements.push(addonSettlement);

        processedServices.push({
          catalogId: item.catalogId,
          name,
          price: base,
          gstPercentage: itemGstPct,
          quantity,
          gstAmount: gst,
          total: totalInclusive,
          isOriginal: false,
          note: item.note || '',
          // This line's own settlement, not a share of the bill-level aggregate — see the schema
          // comment on VendorBill.services for why this is stored per line.
          vendorPayoutBase: itemVendorPayoutBase,
          vendorEarning: addonSettlement.vendorEarning,
          adminMarginGross: addonSettlement.adminMarginGross
        });
      }
    }

    // ═══════════════════════════════════════
    // 3. PARTS
    // ═══════════════════════════════════════
    const processedParts = [];
    let totalPartsBase = 0;
    const partsGST = 0;

    if (parts && Array.isArray(parts)) {
      for (const item of parts) {
        let catalogItem = null;
        if (item.catalogId) {
          catalogItem = await VendorPartsCatalog.findById(item.catalogId);
        }

        const name = catalogItem ? catalogItem.name : item.name;
        const unitBasePrice = catalogItem ? catalogItem.price : (Number(item.price) || 0);
        const quantity = Number(item.quantity) || 1;
        const base = unitBasePrice * quantity;

        processedParts.push({
          catalogId: item.catalogId,
          name,
          price: unitBasePrice,
          gstPercentage: 0,
          quantity,
          gstAmount: 0,
          total: parseFloat(base.toFixed(2))
        });

        totalPartsBase += base;
      }
    }

    // ═══════════════════════════════════════
    // 3.5 CUSTOM ITEMS (treated as Parts for revenue logic)
    // ═══════════════════════════════════════
    const processedCustomItems = []; // To store in bill

    if (customItems && Array.isArray(customItems)) {
      for (const item of customItems) {
        const name = item.name || 'Custom Item';
        const unitBasePrice = Number(item.price) || 0;
        const quantity = Number(item.quantity) || 1;
        const base = unitBasePrice * quantity;

        processedCustomItems.push({
          name,
          price: unitBasePrice,
          gstPercentage: 0,
          quantity,
          gstAmount: 0,
          total: parseFloat(base.toFixed(2)),
          hsnCode: item.hsnCode || '',
          gstApplicable: false
        });

        // Add to PARTS totals
        totalPartsBase += base;
      }
    }

    // ═══════════════════════════════════════
    // 4. AGGREGATION
    // ═══════════════════════════════════════
    const totalServiceBaseForBill = parseFloat((originalServiceBaseForBill + vendorServiceBase).toFixed(2));
    const totalServiceBaseForEarnings = parseFloat((originalServiceBaseForEarnings + vendorServiceBase).toFixed(2));
    totalPartsBase = parseFloat(totalPartsBase.toFixed(2));

    const totalGST = parseFloat((originalGST + vendorServiceGST).toFixed(2));
    const finalTransportCharges = Number(transportCharges) || 0;
    const instantMarkup = booking.bookingType === 'instant' ? (parseFloat(booking.instantMarkupCharged) || 0) : 0;

    // ═══════════════════════════════════════
    // MIN-CART CHARGE — re-evaluate against this add-on
    // ═══════════════════════════════════════
    // The charge was applied at booking creation because the ORIGINAL item alone was below
    // Category.minCartAmount. If the vendor has now added a same-category add-on that brings the
    // Minimum Cart Charge is part of the original checkout contract and must NOT be waived when on-site add-ons are added.
    const minCartCharge = (booking.minCartApplied && Number(booking.minCartServiceCharge) > 0)
      ? Number(booking.minCartServiceCharge)
      : (Number(booking.minCartServiceCharge) || 0);

    const grandTotal = parseFloat((totalServiceBaseForBill + totalPartsBase + totalGST + visitingCharges + finalTransportCharges + instantMarkup + minCartCharge).toFixed(2));

    // ═══════════════════════════════════════
    // 5. REVENUE SPLIT (% applied on BASE only)
    // ═══════════════════════════════════════
    // A booking whose lines span several DIFFERENT services is priced per service (each line
    // against its own service's package / Price Matrix) — see utils/bookingPayout.js. null for a
    // single-service booking, which keeps the logic below unchanged.
    const { resolveMultiServicePayout } = require('../../utils/bookingPayout');
    const multiServicePayout = await resolveMultiServicePayout(booking, { splitPct: serviceSplitPct, gstPct: serviceGstPct });

    let packageVendorPayout = 0;
    try {
      const Service = require('../../models/Service');
      const serviceDoc = multiServicePayout ? null : await Service.findById(booking.serviceId);
      if (serviceDoc && serviceDoc.packages && serviceDoc.packages.length > 0 && booking.bookedItems && booking.bookedItems.length > 0) {
        for (const bookedItem of booking.bookedItems) {
          const bookedTitle = bookedItem.card?.title;
          const qty = Number(bookedItem.quantity) || 1;
          if (bookedTitle) {
            const matchingPackage = serviceDoc.packages.find(pkg => 
              pkg.title === bookedTitle || 
              bookedTitle.includes(pkg.title) || 
              pkg.title.includes(bookedTitle)
            );
            if (matchingPackage && matchingPackage.vendorPayout > 0) {
              packageVendorPayout += matchingPackage.vendorPayout * qty;
            }
          }
        }
      }
    } catch (err) {
      console.error('Error finding package vendor payout:', err);
    }

    const PricingConfig = require('../../models/PricingConfig');
    let pricing = null;
    let totalVendorPayoutBaseFromPricing = 0;
    if (multiServicePayout) {
      pricing = multiServicePayout.pricing;
      totalVendorPayoutBaseFromPricing = multiServicePayout.totalPayoutBase;
    } else if (packageVendorPayout === 0 && booking.serviceId) {
      const pricings = await PricingConfig.find({ serviceId: booking.serviceId });
      // Zone/variant-aware selection, shared with the payout engine (completeSelfJob,
      // processBookingCompletion), the acceptance-fee quote and every other place vendor money is
      // derived — see pricingResolver.js's own doc comment for why this must be the one place
      // this logic lives. This used to resolve a SINGLE row here (resolvePricingRow), so a
      // booking that bundles multiple DIFFERENT services/variants together in one booking
      // (booking.bookedItems with more than one distinct variant — e.g. "Regular switch" +
      // "Power switch (16 AMP)" booked together) only ever paid the vendor for whichever ONE
      // service resolvePricingRow happened to match; the other service's payout silently
      // disappeared into admin's margin. resolveTotalVendorPayoutBase resolves and sums EVERY
      // distinct booked variant's own row (the same per-variant summing
      // commissionService.js#processBookingCompletion already does for its own path), and falls
      // back to the old single-row-by-quantity behavior for a plain single-service booking, so
      // this is fully backward compatible for the common case.
      const { resolveTotalVendorPayoutBase } = require('../../utils/pricingResolver');
      const resolved = resolveTotalVendorPayoutBase(pricings, booking);
      pricing = resolved.pricing;
      totalVendorPayoutBaseFromPricing = resolved.totalPayoutBase;
    }

    // Original service's vendor payout BASE (before the sgst/cgst/commission cascade below).
    let originalVendorPayoutBase = 0;
    if (multiServicePayout) {
      originalVendorPayoutBase = multiServicePayout.totalPayoutBase;
    } else if (packageVendorPayout > 0) {
      originalVendorPayoutBase = packageVendorPayout;
    } else if (pricing) {
      originalVendorPayoutBase = totalVendorPayoutBaseFromPricing;
    } else {
      originalVendorPayoutBase = parseFloat((originalServiceBaseForBill * (serviceSplitPct / 100)).toFixed(2));
    }

    // Settle the original service through the SAME cascade as every add-on service — sgst/cgst
    // + platform commission (off the base) → level commission (off what's left) → vendor's net.
    // This closes the gap where a booking with add-ons used to skip this cascade entirely for
    // its own original service and just hand the vendor the raw, undiminished payout base.
    const originalItemTotal = parseFloat((originalServiceBaseForBill + originalGST).toFixed(2));
    const originalSettlement = settleServiceLine({
      itemTotal: originalItemTotal,
      vendorPayoutBase: originalVendorPayoutBase,
      gstPct: pricing ? Number(pricing.gstPercentage ?? serviceGstPct) : serviceGstPct,
      gstIncluded: pricing ? (pricing.gstIncluded !== false) : true,
      sgstPct: vendorSgstPct,
      cgstPct: vendorCgstPct,
      platformCommPct: pricing ? Number(pricing.platformCommission ?? globalPlatformCommPct) : globalPlatformCommPct,
      levelCommPct: pricing ? Number(pickLevelCommission(pricing, vendorCurrentLevel, globalLevelCommPct)) : globalLevelCommPct
    });
    originalSettlement.vendorPayoutBase = originalVendorPayoutBase;

    // Instant booking markup — a flat convenience fee on top of the cascade above, split
    // between vendor and platform by instantBookingVendorShare. The vendor's half goes through
    // the same sgst/cgst/platform-commission/level-commission cascade as every other payout
    // component. The admin's half is folded into the taxable margin and GST-split the same
    // uniform way (calculateInclusiveGST, same as the original/add-on lines) instead of being
    // added as a flat untaxed remainder — matching services/commissionService.js's own tax
    // cascade (both its Price Matrix and percentage-fallback branches already fold the admin's
    // instant-markup share into adminMarginGross before splitting), which this self-job/on-site
    // bill-generation path had drifted from.
    let vendorInstantMarkupShare = 0;
    let adminInstantMarkupShare = 0;
    let instantDeductions = { sgst: 0, cgst: 0, platformCommission: 0, levelCommission: 0, net: 0 };
    if (booking.bookingType === 'instant') {
      const configuredMarkup = settings?.instantBookingMarkup !== undefined ? settings.instantBookingMarkup : 99;
      vendorInstantMarkupShare = settings?.instantBookingVendorShare !== undefined ? settings.instantBookingVendorShare : 50;
      adminInstantMarkupShare = Math.max(0, configuredMarkup - vendorInstantMarkupShare);
      instantDeductions = applyVendorDeductions(vendorInstantMarkupShare, {
        sgstPct: vendorSgstPct,
        cgstPct: vendorCgstPct,
        platformCommPct: globalPlatformCommPct,
        levelCommPct: globalLevelCommPct
      });
    }

    let vendorServiceEarning = parseFloat((originalSettlement.vendorEarning + instantDeductions.net).toFixed(2));

    // Fold in every add-on service's settlement (computed alongside processedServices above).
    let vendorServiceSgst = parseFloat((originalSettlement.sgstAmount + instantDeductions.sgst).toFixed(2));
    let vendorServiceCgst = parseFloat((originalSettlement.cgstAmount + instantDeductions.cgst).toFixed(2));
    let platformCommissionAmount = parseFloat((originalSettlement.platformCommissionAmount + instantDeductions.platformCommission).toFixed(2));
    let levelCommissionAmount = parseFloat((originalSettlement.levelCommissionAmount + instantDeductions.levelCommission).toFixed(2));

    // Admin's instant-markup share joins the original service's margin BEFORE the GST split, so
    // the whole combined base is taxed uniformly at the same %, instead of only the service
    // portion being taxed and the instant portion being tacked on to the net afterwards.
    const marginGstPct = pricing ? Number(pricing.gstPercentage ?? serviceGstPct) : serviceGstPct;
    const marginGstIncluded = pricing ? (pricing.gstIncluded !== false) : true;
    let adminMarginGross = parseFloat((originalSettlement.adminMarginGross + adminInstantMarkupShare).toFixed(2));
    const originalMarginTax = calculateInclusiveGST(adminMarginGross, marginGstPct);
    let adminMarginGst = marginGstIncluded ? originalMarginTax.totalGST : parseFloat((adminMarginGross * (marginGstPct / 100)).toFixed(2));
    let adminMarginNet = marginGstIncluded ? originalMarginTax.baseAmount : adminMarginGross;

    addonServiceSettlements.forEach(s => {
      vendorServiceEarning = parseFloat((vendorServiceEarning + s.vendorEarning).toFixed(2));
      vendorServiceSgst = parseFloat((vendorServiceSgst + s.sgstAmount).toFixed(2));
      vendorServiceCgst = parseFloat((vendorServiceCgst + s.cgstAmount).toFixed(2));
      platformCommissionAmount = parseFloat((platformCommissionAmount + s.platformCommissionAmount).toFixed(2));
      levelCommissionAmount = parseFloat((levelCommissionAmount + s.levelCommissionAmount).toFixed(2));
      adminMarginGross = parseFloat((adminMarginGross + s.adminMarginGross).toFixed(2));
      adminMarginGst = parseFloat((adminMarginGst + s.adminMarginGst).toFixed(2));
      adminMarginNet = parseFloat((adminMarginNet + s.adminMarginNet).toFixed(2));
    });

    // Rounding reconciliation. Each line above (the original service and every add-on, e.g. the
    // minute-based "Extra time" line) was taxed and rounded to paise ON ITS OWN, so a payout base
    // split across lines (₹80 + ₹300) can land a couple of paise away from taxing the combined base
    // once (₹380) — which is how completeSelfJob, and the customer-visible maths, compute it. When
    // every line runs at the same rates the difference is pure rounding, so the totals are taken
    // from ONE pass over the combined base; lines with genuinely different rates (a catalog add-on
    // with its own commission) differ by far more than a few paise and keep their per-line sums.
    let reconciledService = null;
    {
      const lines = [originalSettlement, ...addonServiceSettlements];
      const sum = (key) => lines.reduce((acc, l) => acc + (Number(l[key]) || 0), 0);
      const combinedBase = parseFloat(sum('vendorPayoutBase').toFixed(2));
      const agg = applyVendorDeductions(combinedBase, {
        sgstPct: vendorSgstPct,
        cgstPct: vendorCgstPct,
        platformCommPct: pricing ? Number(pricing.platformCommission ?? globalPlatformCommPct) : globalPlatformCommPct,
        levelCommPct: pricing ? Number(pickLevelCommission(pricing, vendorCurrentLevel, globalLevelCommPct)) : globalLevelCommPct
      });
      const lineNet = sum('vendorEarning');
      const tolerance = 0.02 * lines.length + 0.02;
      if (lines.length > 1 && Math.abs(agg.net - lineNet) > 0 && Math.abs(agg.net - lineNet) <= tolerance) {
        const r2 = (n) => parseFloat(Number(n).toFixed(2));
        vendorServiceEarning = r2(vendorServiceEarning - lineNet + agg.net);
        vendorServiceSgst = r2(vendorServiceSgst - sum('sgstAmount') + agg.sgst);
        vendorServiceCgst = r2(vendorServiceCgst - sum('cgstAmount') + agg.cgst);
        platformCommissionAmount = r2(platformCommissionAmount - sum('platformCommissionAmount') + agg.platformCommission);
        levelCommissionAmount = r2(levelCommissionAmount - sum('levelCommissionAmount') + agg.levelCommission);
        reconciledService = agg;
      }
    }

    // Category-wise minimum-cart service charge (Booking.minCartServiceCharge), split between
    // admin and vendor per configured shares and taxed.
    let serviceChargeBreakdown = null;
    if (minCartCharge > 0) {
      const { calculateServiceChargeSplit } = require('../../utils/minCartPricing');
      serviceChargeBreakdown = calculateServiceChargeSplit({
        adminShareConfigured: booking.minCartServiceChargeAdminShare,
        vendorShareConfigured: booking.minCartServiceChargeVendorShare,
        vendorType: vendorDoc?.vendorType,
        settings,
        platformCommPct: pricing ? Number(pricing.platformCommission ?? globalPlatformCommPct) : globalPlatformCommPct,
        levelCommPct: pricing ? Number(pickLevelCommission(pricing, vendorCurrentLevel, globalLevelCommPct)) : globalLevelCommPct
      });
      vendorServiceEarning = parseFloat((vendorServiceEarning + serviceChargeBreakdown.vendorNet).toFixed(2));
      vendorServiceSgst = parseFloat((vendorServiceSgst + (serviceChargeBreakdown.vendorSgst || 0)).toFixed(2));
      vendorServiceCgst = parseFloat((vendorServiceCgst + (serviceChargeBreakdown.vendorCgst || 0)).toFixed(2));
      platformCommissionAmount = parseFloat((platformCommissionAmount + (serviceChargeBreakdown.vendorPlatformCommission || 0)).toFixed(2));
      levelCommissionAmount = parseFloat((levelCommissionAmount + (serviceChargeBreakdown.vendorLevelCommission || 0)).toFixed(2));
      adminMarginGross = parseFloat((adminMarginGross + (serviceChargeBreakdown.adminShareConfigured || 0)).toFixed(2));
      adminMarginGst = parseFloat((adminMarginGst + (serviceChargeBreakdown.adminGst || 0)).toFixed(2));
      adminMarginNet = parseFloat((adminMarginNet + (serviceChargeBreakdown.adminNet || 0)).toFixed(2));
    }

    // Platform + level commission withheld from the vendor's payout is admin revenue too — fold it
    // into admin's margin (same inclusive GST as the rest of it) now that every commission
    // component (original, add-ons, instant share, min-cart) is final. Does not touch vendor
    // earnings, companyRevenue, or the cash admin-due.
    ({ gross: adminMarginGross, gst: adminMarginGst, net: adminMarginNet } = foldCommissionIntoMargin(
      { gross: adminMarginGross, gst: adminMarginGst, net: adminMarginNet },
      platformCommissionAmount + levelCommissionAmount,
      marginGstPct,
      marginGstIncluded
    ));

    // Parts earnings (partsSplitPct) — kept as a flat split; parts are physical materials with
    // their own per-item GST%, not run through the sgst/cgst/commission cascade like labour.
    const vendorPartsEarning = parseFloat((totalPartsBase * (partsSplitPct / 100)).toFixed(2));

    const vendorTotalEarning = parseFloat((vendorServiceEarning + vendorPartsEarning).toFixed(2));
    const companyRevenue = parseFloat((grandTotal - vendorTotalEarning).toFixed(2));

    // Clean admin-facing totals: what was originally booked vs what got added on site.
    const totalServiceCharge = originalServiceBaseForBill;
    // GST-INCLUSIVE — this is the customer-facing "extra services added" figure: it feeds
    // booking.extraChargesTotal (which the user's booking-details screen shows and adds straight
    // into what the customer owes) and the "Extra services worth ₹X" push notification below.
    const totalAddonCharge = parseFloat((vendorServiceBase + vendorServiceGST + totalPartsBase).toFixed(2));

    // ═══════════════════════════════════════
    // 6. ALL SERVICES (original + vendor-added)
    // ═══════════════════════════════════════
    const originalServiceQuantity = (Array.isArray(booking.bookedItems) && booking.bookedItems.length > 0)
      ? booking.bookedItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0) || 1
      : (Number(booking.quantity) || 1);

    const allServices = [
      {
        name: booking.serviceName || 'Original Service',
        price: originalServiceBaseForBill,
        gstPercentage: serviceGstPct,
        quantity: originalServiceQuantity,
        gstAmount: originalGST,
        total: parseFloat((originalServiceBaseForBill + originalGST).toFixed(2)),
        isOriginal: true,
        // Same per-line settlement fields as every add-on below — see the schema comment on
        // VendorBill.services. Excludes the instant-booking markup (folded into the bill-level
        // aggregate separately), matching what this line's own total represents.
        vendorPayoutBase: originalVendorPayoutBase,
        vendorEarning: originalSettlement.vendorEarning,
        adminMarginGross: originalSettlement.adminMarginGross
      },
      ...processedServices
    ];

    // ═══════════════════════════════════════
    // 7. SAVE BILL
    // ═══════════════════════════════════════
    let bill = await VendorBill.findOne({ bookingId });

    const billData = {
      vendorId: billVendorId,
      services: allServices,
      parts: processedParts,
      customItems: processedCustomItems,
      originalServiceBase: originalServiceBaseForBill,
      vendorServiceBase: parseFloat(vendorServiceBase.toFixed(2)),
      totalServiceBase: totalServiceBaseForBill,
      totalPartsBase,
      originalGST,
      vendorServiceGST: parseFloat(vendorServiceGST.toFixed(2)),
      partsGST: 0,
      totalGST,
      visitingCharges,
      transportCharges: finalTransportCharges,
      grandTotal,
      payoutConfig: {
        serviceSplitPercentage: serviceSplitPct,
        partsSplitPercentage: partsSplitPct,
        serviceGstPercentage: serviceGstPct,
        partsGstPercentage: 0
      },
      vendorServiceEarning,
      vendorPartsEarning,
      vendorTotalEarning,
      vendorInstantMarkupEarning: vendorInstantMarkupShare,
      companyRevenue,
      adminInstantMarkupEarning: adminInstantMarkupShare,
      // Clean admin-facing breakdown — see model comments for what each figure represents.
      vendorServiceSgst,
      vendorServiceCgst,
      platformCommissionAmount,
      levelCommissionAmount,
      adminMarginGross,
      adminMarginGst,
      adminMarginNet,
      adminMarginIncludesCommission: true,
      totalServiceCharge,
      totalAddonCharge,
      applyPartsGST: false,
      status: BILL_STATUS.GENERATED,
      generatedAt: new Date(),
      note: note !== undefined ? note : (bill ? bill.note : null)
    };

    if (bill) {
      Object.assign(bill, billData);
      await bill.save();
    } else {
      bill = await VendorBill.create({ bookingId, ...billData });
    }

    // ═══════════════════════════════════════
    // 8. UPDATE BOOKING (no earnings!)
    // ═══════════════════════════════════════
    const previousFinalAmount = Number(booking.finalAmount) || Number(booking.totalAmount) || 0;
    const paidStatuses = ['success', 'paid', 'completed', 'collected_by_vendor'];
    const paymentStatusLower = (booking.paymentStatus || '').toLowerCase();
    const isAlreadyPaid = paidStatuses.includes(paymentStatusLower);
    const isAdminAction = isAdminRole(req);

    // grandTotal above is a GROSS figure (built from booking.basePrice, the same base
    // VendorBill/vendor-payout/admin-margin accounting uses) — it carries none of the discounts
    // that were already applied to the ORIGINAL booking (promo/voucher/loyalty discounts, and
    // wallet balance auto-applied at checkout, all subtracted from finalAmount back in
    // createBooking, not from basePrice). Assigning grandTotal straight to finalAmount/
    // userPayableAmount, as this used to, silently discarded all of that — a customer who'd
    // already paid part of the booking via wallet (or had a promo/voucher/loyalty discount)
    // was shown, and asked to pay, the FULL undiscounted total the moment any add-on touched
    // the bill, as if none of it had been paid. Subtract the same reductions here so what the
    // customer is shown/asked to pay next is genuinely just what's left owing.
    const priorReductions = (Number(booking.promoDiscountAmount) || 0)
      + (Number(booking.voucherDiscountAmount) || 0)
      + (Number(booking.loyaltyDiscountAmount) || 0)
      + (Number(booking.walletAmountApplied) || 0);
    // The admin-imposed penalty (Booking.penalty) is owed on top of the service bill — grandTotal
    // is the service/parts total only and never contained it, so add it back or the customer
    // would silently stop being asked for it the moment the bill is generated.
    const penaltyOwed = Number(booking.penalty) || 0;
    const customerPayable = Math.max(0, parseFloat((grandTotal + penaltyOwed - priorReductions).toFixed(2)));

    booking.finalAmount = customerPayable;
    booking.userPayableAmount = customerPayable;
    booking.vendorBillId = bill._id;
    booking.vendorShare = vendorTotalEarning;
    booking.adminCommission = companyRevenue;
    booking.platformCommission = adminMarginNet;

    // Keep extraCharges in sync so user/admin/vendor UIs show added services & pending amounts
    // correctly. This used to be gated behind `totalAddonCharge > 0`, which correctly rebuilt the
    // array on every add/edit but never ran at all once a vendor removed their last remaining
    // add-on (totalAddonCharge back to 0) — booking.extraCharges was simply left at its last
    // non-empty value forever, so a fully-removed add-on kept showing in every UI that reads it.
    // Always reassign it to whatever processedServices/processedParts actually is right now
    // (empty when there are none) so removal is reflected the same way addition already was.
    booking.extraCharges = [
      ...processedServices.map((s) => ({
        name: s.name,
        price: s.price,
        quantity: s.quantity || 1,
        total: s.total,
        type: 'service'
      })),
      ...processedParts.map((p) => ({
        name: p.name,
        price: p.price,
        quantity: p.quantity || 1,
        total: p.total,
        type: 'part'
      }))
    ];
    booking.extraChargesTotal = parseFloat((totalAddonCharge || 0).toFixed(2));
    booking.markModified('extraCharges');

    const { buildTaxBreakdown } = require('../../services/commissionService');
    const totalServiceVendorBase = parseFloat((
      (originalSettlement.vendorPayoutBase || 0) +
      addonServiceSettlements.reduce((sum, s) => sum + (s.vendorPayoutBase || 0), 0)
    ).toFixed(2));
    const totalServiceSgst = parseFloat((
      (reconciledService ? reconciledService.sgst : (originalSettlement.sgstAmount || 0) +
      addonServiceSettlements.reduce((sum, s) => sum + (s.sgstAmount || 0), 0)) +
      (serviceChargeBreakdown?.vendorSgst || 0)
    ).toFixed(2));
    const totalServiceCgst = parseFloat((
      (reconciledService ? reconciledService.cgst : (originalSettlement.cgstAmount || 0) +
      addonServiceSettlements.reduce((sum, s) => sum + (s.cgstAmount || 0), 0)) +
      (serviceChargeBreakdown?.vendorCgst || 0)
    ).toFixed(2));
    const totalServicePlatformComm = parseFloat((
      (reconciledService ? reconciledService.platformCommission : (originalSettlement.platformCommissionAmount || 0) +
      addonServiceSettlements.reduce((sum, s) => sum + (s.platformCommissionAmount || 0), 0)) +
      (serviceChargeBreakdown?.vendorPlatformCommission || 0)
    ).toFixed(2));
    const totalServiceLevelComm = parseFloat((
      (reconciledService ? reconciledService.levelCommission : (originalSettlement.levelCommissionAmount || 0) +
      addonServiceSettlements.reduce((sum, s) => sum + (s.levelCommissionAmount || 0), 0)) +
      (serviceChargeBreakdown?.vendorLevelCommission || 0)
    ).toFixed(2));
    const totalServiceNet = parseFloat((
      (reconciledService ? reconciledService.net : (originalSettlement.vendorEarning || 0) +
      addonServiceSettlements.reduce((sum, s) => sum + (s.vendorEarning || 0), 0)) +
      (serviceChargeBreakdown?.vendorNet || 0)
    ).toFixed(2));
    const totalServiceTaxableBase = parseFloat(Math.max(0, totalServiceVendorBase - totalServiceSgst - totalServiceCgst).toFixed(2));

    const billTaxBreakdown = buildTaxBreakdown({
      source: 'vendor_bill',
      isInstant: booking.bookingType === 'instant',
      rates: {
        sgstPct: vendorSgstPct,
        cgstPct: vendorCgstPct,
        platformCommPct: pricing ? Number(pricing.platformCommission ?? globalPlatformCommPct) : globalPlatformCommPct,
        levelCommPct: pricing ? Number(pickLevelCommission(pricing, vendorCurrentLevel, globalLevelCommPct)) : globalLevelCommPct,
        gstPct: marginGstPct,
        gstIncluded: marginGstIncluded
      },
      vendorLevel: vendorCurrentLevel,
      service: {
        base: totalServiceVendorBase,
        taxableBase: totalServiceTaxableBase,
        sgst: totalServiceSgst,
        cgst: totalServiceCgst,
        platformCommission: totalServicePlatformComm,
        levelCommission: totalServiceLevelComm,
        net: totalServiceNet
      },
      instant: instantDeductions,
      partsPayout: vendorPartsEarning,
      adminMarginGross,
      adminMarginGst,
      adminMarginNet,
      instantMarkupTotal: instantMarkup
    });
    if (serviceChargeBreakdown) {
      billTaxBreakdown.serviceCharge = serviceChargeBreakdown;
    }
    booking.taxBreakdown = billTaxBreakdown;
    booking.markModified('taxBreakdown');

    // Never bump totalAmount here — it is the settled baseline. When finalAmount > totalAmount
    // after a prior online payment, the payment controller treats the difference as addon due.
    await booking.save();

    const addonPaymentPending = isAlreadyPaid && booking.finalAmount > booking.totalAmount;
    const pendingAddonAmount = addonPaymentPending
      ? parseFloat((booking.finalAmount - booking.totalAmount).toFixed(2))
      : 0;
    // Compare against the same net (post-discount) figure previousFinalAmount already is, not
    // the gross grandTotal — otherwise a booking with any prior discount would look like its
    // amount "increased" even when nothing actually changed for the customer.
    const amountIncreased = customerPayable > previousFinalAmount;

    let socketMessage = isAdminAction
      ? `Admin added services to your booking. Updated total: ₹${customerPayable.toFixed(2)}.`
      : 'Professional has added addon services to your booking.';

    if (addonPaymentPending) {
      socketMessage += ` Please pay ₹${pendingAddonAmount.toFixed(2)} for the added services.`;
    } else if (!isAlreadyPaid && amountIncreased) {
      socketMessage += ` Updated amount to pay: ₹${customerPayable.toFixed(2)}.`;
    }

    // Emit real-time update to the user
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          finalAmount: booking.finalAmount,
          totalAmount: booking.totalAmount,
          userPayableAmount: booking.userPayableAmount,
          extraChargesTotal: booking.extraChargesTotal,
          bill: bill,
          addonPaymentPending,
          pendingAddonAmount,
          message: socketMessage
        });

        if (booking.vendorId) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            finalAmount: booking.finalAmount,
            totalAmount: booking.totalAmount,
            bill: bill,
            message: socketMessage
          });
        }
      }
    } catch (sockErr) {
      console.error('Failed to emit socket update for addon bill:', sockErr);
    }

    if (totalAddonCharge > 0 && booking.userId) {
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        let notifyMessage = isAdminAction
          ? `Admin added services to your booking. New total: ₹${customerPayable.toFixed(2)}.`
          : `Extra services worth ₹${totalAddonCharge.toFixed(2)} were added to your booking.`;
        if (addonPaymentPending) {
          notifyMessage += ` Please pay ₹${pendingAddonAmount.toFixed(2)} online or to the professional.`;
        } else if (!isAlreadyPaid && amountIncreased) {
          notifyMessage += ` Updated amount to pay: ₹${customerPayable.toFixed(2)}.`;
        }
        await createNotification({
          userId: booking.userId,
          type: 'booking_addon',
          title: 'Booking Updated',
          message: notifyMessage,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_addon',
            link: `/user/booking/${booking._id}`
          }
        });
      } catch (notifyErr) {
        console.error('Failed to notify user about addon bill:', notifyErr.message);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Bill generated successfully',
      bill,
      payment: {
        finalAmount: booking.finalAmount,
        totalAmount: booking.totalAmount,
        userPayableAmount: booking.userPayableAmount,
        paymentStatus: booking.paymentStatus,
        addonPaymentPending,
        pendingAddonAmount,
        bookingType: booking.bookingType
      },
      financials: {
        grandTotal,
        vendorTotalEarning,
        companyRevenue,
        // Clean summary for the admin panel: what the customer paid, split by originally-booked
        // vs added-on-site, plus the admin's own margin net of its GST.
        adminSummary: {
          customerPaid: grandTotal,
          totalServiceCharge,
          totalAddonCharge,
          totalGST,
          vendorProfit: vendorTotalEarning,
          adminMarginGross,
          adminMarginGst,
          adminProfit: adminMarginNet
        },
        breakdown: {
          serviceBase: totalServiceBaseForBill,
          partsBase: totalPartsBase,
          totalGST
        }
      }
    });

  } catch (error) {
    console.error('Create bill error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate bill' });
  }
};

/**
 * Get Bill by Booking ID
 * GET /api/vendors/bookings/:bookingId/bill
 */
const getBillByBookingId = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const { canAccessBookingBill } = require('../../utils/bookingActorAuth');

    if (!booking.vendorId) {
      return res.status(200).json({ success: true, bill: null, message: 'Booking is unassigned. No bill exists.' });
    }

    if (!canAccessBookingBill(req, booking)) {
      return res.status(403).json({ success: false, message: 'Not authorized for this booking' });
    }

    const bill = await VendorBill.findOne({ bookingId }).populate('services.catalogId parts.catalogId');

    if (!bill) {
      // Return 200 instead of 404 to gracefully tell the frontend that a bill is not yet created
      // This prevents Ugly `404 (Not Found)` network errors in the console from Axios on page load
      return res.status(200).json({ success: true, bill: null, message: 'Bill not found' });
    }

    res.status(200).json({ success: true, bill });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch bill' });
  }
};

module.exports = {
  createOrUpdateBill,
  getBillByBookingId
};
