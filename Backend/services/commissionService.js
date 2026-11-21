const Booking = require('../models/Booking');
const Settings = require('../models/Settings');
const Transaction = require('../models/Transaction');
const Vendor = require('../models/Vendor');
const { calculateInclusiveGST, calculateInclusiveTaxSplit } = require('../utils/gstCalculator');
const { foldCommissionIntoMargin } = require('../utils/vendorBillSettlement');

/**
 * Split a platform margin into its GST component and net-of-GST profit.
 * gstIncluded=true: the margin figure is treated as already inclusive of GST (matches how
 * customer-facing prices are configured across this system — see PricingConfig.gstIncluded),
 * so GST is subtracted out to find the real net profit admin actually keeps.
 * gstIncluded=false: the margin is a pure pre-tax figure and GST is collected on top from the
 * customer separately, so the margin itself isn't reduced.
 */
const splitMarginGst = (grossMargin, gstPct, gstIncluded) => {
  if (gstIncluded) {
    const { totalGST: gst, baseAmount: net } = calculateInclusiveGST(grossMargin, gstPct);
    return { gst, net };
  }

  const gst = parseFloat((grossMargin * (gstPct / 100)).toFixed(2));
  const net = grossMargin;
  return { gst, net };
};

const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

// A vendor's own SGST/CGST liability is driven by their registration status
// (Vendor.vendorType), not by the service they perform — three vendors doing the same job pay
// different tax depending on whether they're GST-registered, unregistered, or under the
// composite scheme. Admin sets one total-tax % per type in Settings.vendorTaxRatesByType; it's
// split 50/50 into CGST+SGST here, matching how every other GST figure in this system is split.
const VENDOR_TYPE_TAX_DEFAULTS = { unregistered: 5, registered: 5, composite: 5 };
const getVendorTaxPercents = (vendorType, settings) => {
  const type = (vendorType === 'registered' || vendorType === 'composite') ? vendorType : 'unregistered';
  const rates = settings?.vendorTaxRatesByType || {};
  const totalPct = Number(rates[type] ?? VENDOR_TYPE_TAX_DEFAULTS[type]) || 0;
  const half = r2(totalPct / 2);
  return { cgstPct: half, sgstPct: half, totalPct };
};

/**
 * The vendor-side deduction pipeline, in the order the platform applies it:
 *
 *   gross vendor share (GST-inclusive)
 *     - SGST + CGST          (extracted via the Pre-Tax-inclusive formula: total × 100 ÷ (100 + rate))
 *     - platform commission  (extracted the SAME way, chained off what's left after tax)
 *     - level commission     (extracted the SAME way again, chained off what's left after that)
 *     = net payout to vendor
 *
 * Every deduction uses the one formula, each chained off the previous step's leftover — e.g. a
 * ₹2450 base at 5% combined SGST+CGST then 5% level commission (0% platform commission) becomes
 * ₹2450 × 100 ÷ 105 = ₹2333.33 after tax, then ₹2333.33 × 100 ÷ 105 = ₹2222.21 net — instead of
 * SGST/CGST alone being extracted inclusively while commission was a flat % of whatever was left
 * (a flat 5% of ₹2333.33 is ₹116.67, not the ₹111.12 the inclusive formula gives here).
 *
 * Extracted into one function so it can be applied identically to the service payout base
 * AND to the vendor's instant-booking share. Previously the instant share was added to
 * vendorShare *after* this pipeline, so it escaped SGST/CGST/commission entirely while the
 * service base paid all four — the two can no longer drift apart.
 */
const applyVendorDeductions = (base, rates) => {
  const safeBase = Math.max(0, Number(base) || 0);

  // The configured vendor share already includes vendor GST. For example, Rs.800 at 2.5%
  // CGST + 2.5% SGST is Rs.761.90 taxable value plus Rs.19.05 of each tax head.
  const vendorTax = calculateInclusiveTaxSplit(safeBase, rates);
  const sgst = vendorTax.sgst;
  const cgst = vendorTax.cgst;
  const afterTax = vendorTax.taxableAmount;

  // Platform commission is a plain percentage of the post-tax amount, like level commission below.
  const platformCommission = r2(afterTax * ((Number(rates.platformCommPct) || 0) / 100));
  const afterPlatformCommission = r2(afterTax - platformCommission);

  // Level commission is a plain percentage of what's left (e.g. ₹497.14 × 10% = ₹49.71), NOT the
  // inclusive extraction used for tax/platform commission above.
  const levelCommission = r2(afterPlatformCommission * ((Number(rates.levelCommPct) || 0) / 100));
  const net = Math.max(0, r2(afterPlatformCommission - levelCommission));

  return {
    base: r2(safeBase),
    taxableBase: afterTax,
    sgst,
    cgst,
    platformCommission,
    levelCommission,
    net
  };
};

/** Sum two applyVendorDeductions results into one line-by-line total. */
const sumDeductions = (a, b) => ({
  base: r2(a.base + b.base),
  taxableBase: r2((a.taxableBase || 0) + (b.taxableBase || 0)),
  sgst: r2(a.sgst + b.sgst),
  cgst: r2(a.cgst + b.cgst),
  platformCommission: r2(a.platformCommission + b.platformCommission),
  levelCommission: r2(a.levelCommission + b.levelCommission),
  net: r2(a.net + b.net)
});

/**
 * Assemble the full, admin-facing money trail for a completed booking: every rate applied,
 * every deduction taken, who bore which tax, and what each side ended up with.
 *
 * Persisted on the booking so the Admin panel can render the split without re-deriving it
 * (and without drifting from the numbers actually paid out).
 */
const buildTaxBreakdown = ({
  source, isInstant, rates, vendorLevel,
  service, instant, partsPayout,
  adminMarginGross, adminMarginGst, adminMarginNet,
  instantMarkupTotal
}) => {
  const totals = sumDeductions(service, instant);

  // Tax borne by the vendor: their own SGST + CGST liability, withheld by the platform.
  const vendorTaxTotal = r2(totals.sgst + totals.cgst);
  // Commission retained by the platform out of the vendor's gross base.
  const vendorCommissionTotal = r2(totals.platformCommission + totals.levelCommission);
  // Tax borne by the platform: GST on its own margin.
  const adminTaxTotal = r2(adminMarginGst);

  const vendorInstantGross = instant.base;
  const adminInstantGross = r2(Math.max(0, (Number(instantMarkupTotal) || 0) - vendorInstantGross));

  return {
    source,
    isInstant: Boolean(isInstant),
    vendorLevel: vendorLevel || null,
    calculatedAt: new Date(),

    rates: {
      sgstPercentage: rates.sgstPct || 0,
      cgstPercentage: rates.cgstPct || 0,
      platformCommissionPercentage: rates.platformCommPct || 0,
      levelCommissionPercentage: rates.levelCommPct || 0,
      gstPercentage: rates.gstPct || 0,
      gstIncluded: rates.gstIncluded !== false
    },

    // Vendor side, split so admin can see the instant portion is now treated like the rest.
    vendor: {
      service,
      instant,
      partsPayout: r2(partsPayout),
      totals,
      taxPaid: vendorTaxTotal,
      commissionPaid: vendorCommissionTotal,
      netPayout: r2(totals.net + (Number(partsPayout) || 0))
    },

    // Platform side.
    admin: {
      marginGross: r2(adminMarginGross),
      gstOnMargin: r2(adminMarginGst),
      marginNet: r2(adminMarginNet),
      // Callers pass margin figures that already include the vendor's platform + level commission.
      includesCommission: true,
      taxPaid: adminTaxTotal,
      commissionCollected: vendorCommissionTotal,
      taxCollectedFromVendor: vendorTaxTotal
    },

    // Instant markup, isolated — this is the split the question was about.
    instantMarkup: {
      total: r2(instantMarkupTotal),
      vendorGross: vendorInstantGross,
      vendorSgst: instant.sgst,
      vendorCgst: instant.cgst,
      vendorPlatformCommission: instant.platformCommission,
      vendorLevelCommission: instant.levelCommission,
      vendorNet: instant.net,
      adminGross: adminInstantGross
    },

    totalTax: r2(vendorTaxTotal + adminTaxTotal)
  };
};

/**
 * The single place that decides how a payment settlement moves a vendor's wallet — shared by
 * whole-booking completion (processBookingCompletion, below) AND per-visit settlement on a
 * multi-visit booking (visitLifecycleService.settleIntermediateVisitPayment), so the two can
 * never drift into different cash-vs-online rules.
 *
 * Cash: the vendor is physically holding the FULL gross amount already, so `dues` (what they
 * owe the platform back) rises by the whole gross amount, while `credits` (their own take-home,
 * withdrawable) only rises by their share — the difference between the two IS the platform's
 * commission, tracked as the vendor's running debt until settled.
 * Online: the platform already has the customer's money, so only `credits` rises by the
 * vendor's share — nothing is owed back the other way.
 *
 * Applied as a single atomic `$inc`, not a read-then-save — a vendor with two bookings completing
 * close together (very easy to hit in practice: same vendor, two jobs finishing minutes apart)
 * used to have this run as read-vendor -> mutate-in-JS -> vendor.save() for each, and whichever
 * save() landed second silently overwrote the first's dues/earnings increment with its own
 * stale-based total, quietly losing an entire booking's worth of dues. `$inc` can't lose a
 * concurrent write like that — MongoDB applies both increments regardless of ordering.
 */
const applyVendorWalletSettlement = async (vendorId, { isCash, grossAmount, vendorShareAmount, skipVendorCredit = false }) => {
  const inc = {};
  // Admin-configurable ₹-per-Credit rate (Settings.walletCreditValue, default ₹10) — see
  // walletCreditHelper.js. Read once here rather than inside each branch below.
  const { rupeesToCredits } = require('../utils/walletCreditHelper');

  if (isCash) {
    // Admin Due is only the platform's share (admin commission + platform taxes) that the
    // vendor must remit back to admin. The vendor keeps their own profit (vendorShareAmount)
    // in hand. Storing only the admin due in wallet.dues makes the wallet transparent and simple:
    // dues == what is owed to admin.
    const adminDue = parseFloat(Math.max(0, (grossAmount || 0) - (vendorShareAmount || 0)).toFixed(2));
    if (adminDue > 0) {
      inc['wallet.dues'] = adminDue;
    }
    if (grossAmount > 0) {
      inc['wallet.totalCashCollected'] = grossAmount;
    }
    // The vendor already holds the customer's cash, including their own profit — crediting the
    // same profit to wallet.credits/earnings would let them withdraw it a second time. The
    // earning is shown in the history ledger only (earnings_credit Transaction), never in the
    // withdrawable wallet. (Worker cash jobs are credited to the worker's wallet by the caller.)
  } else if (!skipVendorCredit && vendorShareAmount > 0) {
    inc['wallet.credits'] = await rupeesToCredits(vendorShareAmount);
    inc['wallet.earnings'] = vendorShareAmount;
  }

  if (Object.keys(inc).length === 0) {
    return Vendor.findById(vendorId);
  }

  return Vendor.findByIdAndUpdate(vendorId, { $inc: inc }, { new: true });
};

/**
 * Blocks a vendor whose cash-collected debt has outrun their limit, and
 * notifies admins.
 */
const enforceVendorCashLimit = async (vendor) => {
  if (!vendor) return vendor;
  const netOwed = vendor.wallet?.dues || 0;
  const cashLimit = vendor.wallet?.cashLimit || 10000;
  if (netOwed <= cashLimit) return vendor;

  const blockReason = `Cash limit exceeded. Net owed: ₹${netOwed.toFixed(2)}, Limit: ₹${cashLimit}`;
  const updated = await Vendor.findByIdAndUpdate(
    vendor._id,
    { $set: { 'wallet.isBlocked': true, 'wallet.blockedAt': new Date(), 'wallet.blockReason': blockReason } },
    { new: true }
  ) || vendor;

  try {
    const { createNotification } = require('../controllers/notificationControllers/notificationController');
    const Admin = require('../models/Admin');
    // Callers may pass either a full vendor document or a minimal { _id, wallet } shape (when the
    // wallet numbers were already known from elsewhere) — look the name up fresh here rather than
    // assuming businessName/name are present on whatever was handed in.
    const vendorName = vendor.businessName || vendor.name
      || (await Vendor.findById(vendor._id).select('businessName name').lean())?.businessName
      || 'Vendor';
    const admins = await Admin.find({ isActive: true }).select('_id');
    for (const admin of admins) {
      await createNotification({
        adminId: admin._id,
        type: 'vendor_cash_limit_exceeded',
        title: '⚠️ Cash Limit Exceeded',
        message: `${vendorName} exceeded cash limit! Net owed: ₹${netOwed.toFixed(2)}, Limit: ₹${cashLimit}`,
        relatedId: vendor._id,
        relatedType: 'vendor',
        data: {
          vendorId: vendor._id,
          vendorName,
          netOwed,
          cashLimit
        },
        pushData: {
          type: 'admin_alert',
          link: '/admin/settlements'
        }
      });
    }
  } catch (notifyErr) {
    console.error('[CommissionService] Failed to notify admins about cash limit block:', notifyErr);
  }

  return updated;
};

/**
 * Centrally processes booking completion, computes commission & records transaction ledger entries.
 * @param {string} bookingId - Mongoose Booking ID.
 */
async function processBookingCompletion(bookingId) {
  try {
    console.log(`[CommissionService] Processing booking completion for: ${bookingId}`);
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      console.error(`[CommissionService] Booking not found: ${bookingId}`);
      return { success: false, message: 'Booking not found' };
    }

    if (booking.status !== 'completed') {
      console.log(`[CommissionService] Booking #${bookingId} is not completed (current status: ${booking.status}). Skipping commission processing.`);
      return { success: false, message: 'Booking is not completed' };
    }

    // Work is done: hand the vendor's frozen lead-acceptance fee back. Runs before the idempotency
    // guard below so a booking settled earlier still releases; the release itself is idempotent.
    try {
      const { releaseLeadFeeHold } = require('./leadFeeHoldService');
      await releaseLeadFeeHold(booking._id, 'work_done');
    } catch (holdErr) {
      console.error('[CommissionService] Lead fee release failed:', holdErr);
    }

    if (booking.commissionStatus && booking.commissionStatus !== 'none') {
      console.log(`[CommissionService] Booking #${bookingId} commission already processed.`);
      return { success: true, booking };
    }

    // Revisit bookings are always free to the customer. Their only money movement is the fixed
    // vendor payout snapshotted by the service policy/admin; no customer collection, GST split,
    // platform commission, lead fee, or VendorBill participates in this branch.
    if (booking.bookingKind === 'revisit') {
      const payout = r2(Math.max(0, Number(booking.revisit?.vendorPayout) || 0));
      if (!booking.vendorId || payout === 0) {
        booking.vendorShare = payout;
        booking.adminCommission = 0;
        booking.platformCommission = 0;
        booking.platformProfit = 0;
        booking.paymentMethod = 'revisit';
        booking.paymentStatus = 'success';
        booking.commissionStatus = 'received';
        booking.revisit.payoutStatus = 'not_applicable';
        await booking.save();
        return { success: true, booking };
      }

      let claimed = await Booking.findOneAndUpdate(
        { _id: booking._id, 'revisit.payoutStatus': 'unpaid', commissionStatus: 'none' },
        { $set: { 'revisit.payoutStatus': 'processing' } },
        { new: true }
      );
      if (!claimed) {
        const fresh = await Booking.findById(booking._id);
        if (fresh?.revisit?.payoutStatus !== 'processing') {
          return { success: true, booking: fresh, message: 'Revisit payout already processed.' };
        }
        claimed = fresh;
      }

      try {
        const { rupeesToCredits } = require('../utils/walletCreditHelper');
        const credits = await rupeesToCredits(payout);
        await Vendor.findOneAndUpdate(
          { _id: claimed.vendorId, revisitPayoutBookingIds: { $ne: claimed._id } },
          {
            $inc: { 'wallet.credits': credits, 'wallet.earnings': payout },
            $addToSet: { revisitPayoutBookingIds: claimed._id }
          }
        );
        const hasPayoutLedger = await Transaction.exists({
          bookingId: claimed._id,
          type: 'earnings_credit',
          'metadata.type': 'revisit_payout'
        });
        if (!hasPayoutLedger) await Transaction.create({
          userId: claimed.userId || null,
          vendorId: claimed.vendorId,
          workerId: claimed.workerId || undefined,
          bookingId: claimed._id,
          zoneId: claimed.zoneId || null,
          amount: payout,
          type: 'earnings_credit',
          status: 'completed',
          paymentMethod: 'system',
          description: `Revisit payout ₹${payout} credited for booking #${claimed.bookingNumber}`,
          metadata: {
            type: 'revisit_payout',
            originalBookingId: claimed.revisit?.originalBookingId,
            isAlternateVendor: claimed.revisit?.isAlternateVendor === true,
            addedToWallet: true
          }
        });
        claimed.vendorShare = payout;
        claimed.adminCommission = 0;
        claimed.platformCommission = 0;
        claimed.platformProfit = 0;
        claimed.paymentMethod = 'revisit';
        claimed.paymentStatus = 'success';
        claimed.commissionStatus = 'received';
        claimed.revisit.payoutStatus = 'paid';
        claimed.revisit.payoutPaidAt = new Date();
        await claimed.save();
        return { success: true, booking: claimed };
      } catch (error) {
        await Booking.updateOne(
          { _id: claimed._id, 'revisit.payoutStatus': 'processing' },
          { $set: { 'revisit.payoutStatus': 'unpaid' } }
        );
        throw error;
      }
    }

    // 1. Load System Commission Rate from settings
    const settings = await Settings.findOne({ type: 'global' });
    const commissionPct = settings && settings.commissionPercentage !== undefined ? settings.commissionPercentage : 20;

    // 2. Determine base amount to calculate commission on. Prefer originalAmount (the pre-promo
    // total) so a promo discount can never bleed into vendor-share percentage math in the
    // fallback branches below — it must only ever reduce the platform's own margin, computed
    // separately at the end of this function. Bookings created before this field existed have no
    // originalAmount, so this falls through to finalAmount exactly as before — fully backward
    // compatible.
    let amount = Number(booking.originalAmount || booking.finalAmount || booking.basePrice || 0);

    // Admin-imposed penalty carried by this booking (Booking.penalty, GST-inclusive). It is
    // already inside originalAmount/finalAmount, but it is not part of the SERVICE value the
    // vendor share and commission percentages are cut from — so take it out here and credit it
    // to the platform separately below. (A VendorBill's grandTotal, used further down when a
    // bill exists, never contained it, so nothing is subtracted in that case.)
    const penaltyCharged = r2(Math.max(0, Number(booking.penalty) || 0));
    if (penaltyCharged > 0) {
      amount = r2(Math.max(0, amount - penaltyCharged));
    }

    // 3. Compute Splits (Use custom Price Matrix if configured, otherwise fallback to percentage split)
    let adminCommission = 0;
    let vendorShare = 0;
    // Admin's raw margin (before the platform's own GST on that margin), and what's left of
    // it after remitting that GST — kept distinct from adminCommission, which also folds in
    // the SGST/CGST/commission siphoned from the vendor's share.
    let adminMarginGross = 0;
    let adminMarginGst = 0;
    let adminMarginNet = 0;
    // Full admin-facing money trail; null when this booking took a path that has no
    // per-line rates to report (e.g. a VendorBill that already computed its own split).
    let taxBreakdown = null;

    const VendorBill = require('../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });

    // A vendor can add on-site services to the bill (createOrUpdateBill) even after the booking
    // is already marked completed — nothing currently blocks that on the vendor's own bill-edit
    // endpoint, only on the admin one. When that happens, `amount` above (frozen at booking
    // creation/last completion snapshot) undercounts the real total by however much was added
    // afterwards, while vendorShare below is read live off the bill — so a vendor's earning could
    // end up bigger than the "total" it's meant to be a share of. The bill's own grandTotal is
    // always the true, current, complete figure once a bill exists (it's already trusted as the
    // "single source of truth" for vendorShare/adminCommission just below), so prefer it here too
    // for every downstream use of `amount` in this branch — the ledger Transaction amount and the
    // wallet's dues/totalCashCollected increment both read `amount`, and both need to reflect
    // what the vendor is actually holding, not a stale pre-addon snapshot.
    if (bill && bill.grandTotal > 0) {
      amount = bill.grandTotal;
    }

    if (bill && bill.vendorTotalEarning !== undefined && bill.vendorTotalEarning !== null) {
      vendorShare = bill.vendorTotalEarning;
      adminCommission = bill.companyRevenue ?? parseFloat((amount - vendorShare).toFixed(2));
      console.log(`[CommissionService] Using VendorBill single source of truth: vendorShare=${vendorShare}, adminCommission=${adminCommission}`);
      // The bill already computed its own admin-margin GST split per service line (original +
      // every add-on, each through its own gst%/sgst%/cgst%/commission) — use that directly
      // instead of re-deriving it here with a blind 18% guess.
      if (bill.adminMarginGross !== undefined && bill.adminMarginGross !== null && bill.adminMarginGross > 0) {
        adminMarginGross = bill.adminMarginGross;
        adminMarginGst = bill.adminMarginGst || 0;
        adminMarginNet = bill.adminMarginNet || 0;
      } else {
        // Older bills generated before this breakdown existed — fall back to treating the
        // whole companyRevenue as the margin at the standard 18%.
        adminMarginGross = Math.max(0, adminCommission);
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, 18, true));
      }
    } else {
      let basePayout = 0;
      let acceptanceFee = 0;

      // Lines of several DIFFERENT services in one booking: each priced on its own service
      // (utils/bookingPayout.js). null for a single-service booking — the logic below is unchanged.
      const { resolveMultiServicePayout } = require('../utils/bookingPayout');
      const multiServicePayout = await resolveMultiServicePayout(booking, { activeOnly: true });

      // Check Combo Package Payout / Options Group Payout in Service Model for ALL booked items!
      try {
        const Service = require('../models/Service');
        const serviceDoc = multiServicePayout ? null : await Service.findById(booking.serviceId).select('serviceType packages serviceGroups').lean();
        if (serviceDoc && Array.isArray(booking.bookedItems)) {
          for (const bookedItem of booking.bookedItems) {
            const bookedTitle = bookedItem.card?.title;
            const qty = Number(bookedItem.quantity) || 1;
            if (bookedTitle) {
              let itemPayout = 0;
              let itemAcceptance = 0;
              
              // A. Check Option Groups first
              if (Array.isArray(serviceDoc.serviceGroups)) {
                for (const grp of serviceDoc.serviceGroups) {
                  if (Array.isArray(grp.items)) {
                    const matchedItem = grp.items.find(item => 
                      item.title === bookedTitle || 
                      bookedTitle.endsWith(` - ${item.title}`) || 
                      bookedTitle.includes(item.title) ||
                      item.title.includes(bookedTitle)
                    );
                    if (matchedItem) {
                      itemPayout = Number(matchedItem.vendorPayout) || 0;
                      itemAcceptance = Number(matchedItem.vendorAcceptanceFee) || 0;
                      break;
                    }
                  }
                }
              }
              
              // B. Check Combo Packages
              if (itemPayout === 0 && Array.isArray(serviceDoc.packages)) {
                const matchedPkg = serviceDoc.packages.find(pkg => 
                  pkg.title === bookedTitle || 
                  bookedTitle.endsWith(` - ${pkg.title}`) || 
                  bookedTitle.includes(pkg.title) ||
                  pkg.title.includes(bookedTitle)
                );
                if (matchedPkg) {
                  itemPayout = Number(matchedPkg.vendorPayout) || 0;
                  itemAcceptance = Number(matchedPkg.vendorAcceptanceFee) || 0;
                }
              }

              basePayout += itemPayout * qty;
              acceptanceFee += itemAcceptance * qty;
            }
          }
        }
      } catch (err) {
        console.error('[CommissionService] Error finding package vendor payout:', err);
      }

      const PricingConfig = require('../models/PricingConfig');
      let pricing = null;

      // Set once the per-variant sum below has produced a payout, so the single-row assignment
      // at the end of this block doesn't overwrite it.
      let variantPayoutResolved = false;

      if (multiServicePayout) {
        pricing = multiServicePayout.pricing;
        basePayout = multiServicePayout.totalPayoutBase;
        acceptanceFee = pricing && pricing.vendorAcceptanceFee !== undefined && pricing.vendorAcceptanceFee !== null ? pricing.vendorAcceptanceFee : 0;
      } else if (basePayout === 0 && booking.serviceId) {
        const pricings = await PricingConfig.find({ serviceId: booking.serviceId, isActive: { $ne: false } }).lean();

        if (pricings.length > 0) {
          // Which variants were actually booked. A variant-based service (MULTI_VISIT) carries
          // one pricing row per variant per zone, so picking a row without matching the variant
          // pays the vendor on some other variant's figures.
          // Normalise every shape a booking line may carry into { variantId, quantity }:
          //   selectedVariants[{variantId, quantity}]  - current
          //   variantIds[]                             - earlier build, quantity 1 each
          //   variantId                                - single legacy value
          const lineVariants = (item) => {
            if (Array.isArray(item.selectedVariants) && item.selectedVariants.length) {
              return item.selectedVariants
                .filter(v => v && v.variantId)
                .map(v => ({ variantId: v.variantId, quantity: Number(v.quantity) || 1 }));
            }
            if (Array.isArray(item.variantIds) && item.variantIds.length) {
              return item.variantIds.filter(Boolean).map(variantId => ({ variantId, quantity: 1 }));
            }
            return item.variantId ? [{ variantId: item.variantId, quantity: 1 }] : [];
          };
          const bookedVariantIds = (booking.bookedItems || [])
            .flatMap(lineVariants)
            .map(v => String(v.variantId));

          const zoneId = booking.zoneId ? String(booking.zoneId) : null;
          const brandId = booking.brandId ? String(booking.brandId) : null;

          const matchesZone = p => zoneId && p.zoneId && String(p.zoneId) === zoneId;
          const isGlobalZone = p => !p.zoneId;
          const pickBy = (predicate) => pricings.find(predicate) || null;

          // Resolve one variant's row: exact zone first, then a global row. Never fall back to
          // another zone's row (that would leak one region's pricing into another), and never
          // to a base-service row (they price different things).
          const rowForVariant = (variantId) => {
            const isThisVariant = p => p.variantId && String(p.variantId) === String(variantId);
            return pickBy(p => isThisVariant(p) && matchesZone(p))
              || pickBy(p => isThisVariant(p) && isGlobalZone(p));
          };

          if (bookedVariantIds.length > 0) {
            // Sum across every booked variant × quantity — a booking may contain more than one.
            let variantPayout = 0;
            let matched = 0;
            const unpriced = [];

            // A variant quantity counts only when the line's card price includes it (some cart
            // flows copy the line count into it) — see pricingResolver.js#effectiveLineVariants.
            const { effectiveLineVariants } = require('../utils/pricingResolver');
            for (const item of booking.bookedItems || []) {
              const lineQty = Number(item.quantity) || 1;
              for (const { variantId, quantity } of effectiveLineVariants(item, pricings, booking)) {
                const row = rowForVariant(variantId);
                if (!row) {
                  unpriced.push(String(variantId));
                  continue;
                }
                matched += 1;
                if (!pricing) pricing = row; // first matched row supplies rates + acceptance fee
                // Per-variant quantity AND line quantity both count: 2 lines of "3x add-on".
                variantPayout += (Number(row.vendorPayoutBase) || 0) * quantity * lineQty;
              }
            }

            if (unpriced.length > 0) {
              console.warn(`[CommissionService] Booking ${booking._id}: no pricing row for variant(s) ${unpriced.join(', ')} in zone ${zoneId || 'global'} — those lines contribute 0 to vendor payout.`);
            }

            if (matched > 0) {
              basePayout = variantPayout;
              variantPayoutResolved = true;
            }
          }

          // Base-service rows (variantId null) — zone-specific, then brand, then global.
          if (!pricing) {
            const isBaseRow = p => !p.variantId;
            pricing =
              pickBy(p => isBaseRow(p) && matchesZone(p)) ||
              pickBy(p => isBaseRow(p) && brandId && p.brandId && String(p.brandId) === brandId) ||
              pickBy(p => isBaseRow(p) && isGlobalZone(p) && !p.brandId) ||
              pickBy(isBaseRow) ||
              null;
          }
        }

        if (pricing) {
          // `pricing` also supplies the commission/GST rates used further down. Only take its
          // vendorPayoutBase when the per-variant sum above didn't already produce one.
          if (!variantPayoutResolved) {
            // × booked quantity — the row is per-unit while the customer total it settles against
            // already covers every unit (see bookedQuantityForRow). The per-variant branch above
            // and the package branch further up both already multiply; this base-service row was
            // the one path still paying a single unit for a multi-unit booking.
            const { bookedQuantityForRow } = require('../utils/pricingResolver');
            const perUnitPayoutBase = pricing.vendorPayoutBase !== undefined && pricing.vendorPayoutBase !== null ? pricing.vendorPayoutBase : 0;
            basePayout = parseFloat((perUnitPayoutBase * bookedQuantityForRow(booking, pricing, pricings)).toFixed(2));
          }
          acceptanceFee = pricing.vendorAcceptanceFee !== undefined && pricing.vendorAcceptanceFee !== null ? pricing.vendorAcceptanceFee : 0;
        }
      }

      // Vendor level drives the level-commission rate. Resolved here, above the branch, so the
      // Price Matrix path and the percentage-fallback path apply the same rate to the instant share.
      const vendorDocForLevel = booking.vendorId ? await Vendor.findById(booking.vendorId) : null;
      const currentLevel = vendorDocForLevel ? String(vendorDocForLevel.currentLevel || '').toUpperCase() : 'L3';
      let levelCommPct = 20; // default L3
      if (currentLevel === 'L1') levelCommPct = pricing ? (pricing.l1Commission ?? 10) : 10;
      else if (currentLevel === 'L2') levelCommPct = pricing ? (pricing.l2Commission ?? 15) : 15;
      else if (currentLevel === 'L3') levelCommPct = pricing ? (pricing.l3Commission ?? 20) : 20;

      // If we have a basePayout resolved, calculate the exact matrix requested by user
      if (basePayout > 0) {
        let instantShare = 0;
        if (booking.bookingType === 'instant' && settings) {
          instantShare = settings.instantBookingVendorShare !== undefined ? settings.instantBookingVendorShare : 50;
        }

        let partsPayout = 0;

        // Check if there is a generated VendorBill for this booking to aggregate addon prices
        try {
          const VendorServiceCatalog = require('../models/VendorServiceCatalog');
          const VendorPartsCatalog = require('../models/VendorPartsCatalog');

          if (bill) {
            // Add vendorPayoutBase for selected services
            if (bill.services && bill.services.length > 0) {
              const svcCatalogIds = bill.services.map(s => s.catalogId).filter(Boolean);
              const svcCatalogItems = await VendorServiceCatalog.find({ _id: { $in: svcCatalogIds } });
              const svcCatalogMap = {};
              svcCatalogItems.forEach(item => { svcCatalogMap[item._id.toString()] = item; });

              bill.services.forEach(s => {
                if (!s.isOriginal) {
                  if (s.vendorPayoutBase > 0) {
                    basePayout += s.vendorPayoutBase;
                  } else if (s.catalogId) {
                    const catalogItem = svcCatalogMap[s.catalogId.toString()];
                    if (catalogItem && catalogItem.vendorPayoutBase > 0) {
                      basePayout += catalogItem.vendorPayoutBase * (s.quantity || 1);
                    }
                  }
                }
              });
            }

            // Calculate vendorPayoutBase for selected parts (credited directly to partsPayout)
            if (bill.parts && bill.parts.length > 0) {
              const partCatalogIds = bill.parts.map(p => p.catalogId).filter(Boolean);
              const partCatalogItems = await VendorPartsCatalog.find({ _id: { $in: partCatalogIds } });
              const partCatalogMap = {};
              partCatalogItems.forEach(item => { partCatalogMap[item._id.toString()] = item; });

              bill.parts.forEach(p => {
                if (p.catalogId) {
                  const catalogItem = partCatalogMap[p.catalogId.toString()];
                  if (catalogItem && catalogItem.vendorPayoutBase > 0) {
                    partsPayout += catalogItem.vendorPayoutBase * (p.quantity || 1);
                  }
                }
              });
            }
          }
        } catch (err) {
          console.error('[CommissionService] Error aggregating addon prices:', err);
        }

        // Payout configuration (currentLevel / levelCommPct resolved above the branch)
        const platformCommPct = pricing ? (pricing.platformCommission ?? 0) : 0;
        const { sgstPct, cgstPct } = getVendorTaxPercents(vendorDocForLevel?.vendorType, settings);

        const rates = { sgstPct, cgstPct, platformCommPct, levelCommPct };

        // Identical pipeline for both bases — the instant share is taxed and commissioned
        // exactly like the service payout base.
        const serviceDeductions = applyVendorDeductions(basePayout, rates);
        const instantDeductions = applyVendorDeductions(instantShare, rates);
        const vendorTotals = sumDeductions(serviceDeductions, instantDeductions);

        // Parts are passed through at cost — no commission or tax is levied on them.
        vendorShare = r2(vendorTotals.net + partsPayout);
        adminCommission = r2(amount - vendorShare);

        // Admin's own margin is customerPrice-equivalent minus the vendor's GROSS bases
        // — before the vendor-side sgst/cgst/commission deductions above, which are the
        // vendor's own tax/commission obligations, not platform revenue subject to this GST.
        // `instantShare` is subtracted for the same reason `basePayout` is: `amount` already
        // includes the full instant markup, and the vendor was allocated their gross cut of it.
        const gstPctForMargin = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
        const gstIncludedForMargin = pricing ? (pricing.gstIncluded !== false) : true;
        adminMarginGross = Math.max(0, r2(amount - basePayout - instantShare));
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, gstPctForMargin, gstIncludedForMargin));
        // Platform + level commission withheld from the vendor is admin revenue too — add it to the
        // margin and extract GST from the combined figure with the same inclusive formula.
        ({ gross: adminMarginGross, gst: adminMarginGst, net: adminMarginNet } = foldCommissionIntoMargin(
          { gross: adminMarginGross, gst: adminMarginGst, net: adminMarginNet },
          vendorTotals.platformCommission + vendorTotals.levelCommission,
          gstPctForMargin, gstIncludedForMargin
        ));

        taxBreakdown = buildTaxBreakdown({
          source: 'price_matrix',
          isInstant: booking.bookingType === 'instant',
          rates: { ...rates, gstPct: gstPctForMargin, gstIncluded: gstIncludedForMargin },
          vendorLevel: currentLevel,
          service: serviceDeductions,
          instant: instantDeductions,
          partsPayout,
          adminMarginGross,
          adminMarginGst,
          adminMarginNet,
          instantMarkupTotal: booking.bookingType === 'instant' ? Number(booking.instantMarkupCharged) || 0 : 0
        });
      } else if (booking.bookingType === 'instant' && settings) {
        const markupFee = settings.instantBookingMarkup !== undefined ? settings.instantBookingMarkup : 99;
        const vendorMarkupShare = settings.instantBookingVendorShare !== undefined ? settings.instantBookingVendorShare : 50;
        const adminMarkupShare = Math.max(0, markupFee - vendorMarkupShare);

        const baseForCommission = Math.max(0, amount - markupFee);
        const baseAdminCommission = parseFloat(((baseForCommission * commissionPct) / 100).toFixed(2));
        const baseVendorShare = parseFloat((baseForCommission - baseAdminCommission).toFixed(2));

        // No Price Matrix row for this service, so there is no vendorPayoutBase to run the full
        // pipeline on. The vendor's instant share is still taxed and level-commissioned here, so
        // it is treated the same way as in the Price Matrix branch above.
        const { sgstPct: fbSgstPct, cgstPct: fbCgstPct } = getVendorTaxPercents(vendorDocForLevel?.vendorType, settings);
        const fbRates = {
          sgstPct: fbSgstPct,
          cgstPct: fbCgstPct,
          platformCommPct: 0,      // already taken as baseAdminCommission on the service portion
          levelCommPct: levelCommPct
        };
        const instantDeductions = applyVendorDeductions(vendorMarkupShare, fbRates);

        vendorShare = r2(baseVendorShare + instantDeductions.net);
        adminCommission = r2(amount - vendorShare);

        const instantGstPct = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
        const instantGstIncluded = pricing ? (pricing.gstIncluded !== false) : true;
        // Admin's margin excludes the vendor's gross instant share, matching the Price Matrix
        // branch: what is withheld from that share is the vendor's liability, not platform margin.
        adminMarginGross = Math.max(0, r2(baseAdminCommission + adminMarkupShare));
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, instantGstPct, instantGstIncluded));
        // The service portion's commission (baseAdminCommission) is already in adminMarginGross;
        // only the commission taken from the vendor's instant share is added here.
        ({ gross: adminMarginGross, gst: adminMarginGst, net: adminMarginNet } = foldCommissionIntoMargin(
          { gross: adminMarginGross, gst: adminMarginGst, net: adminMarginNet },
          instantDeductions.platformCommission + instantDeductions.levelCommission,
          instantGstPct, instantGstIncluded
        ));

        taxBreakdown = buildTaxBreakdown({
          source: 'percentage_fallback',
          isInstant: true,
          rates: { ...fbRates, gstPct: instantGstPct, gstIncluded: instantGstIncluded },
          vendorLevel: currentLevel,
          service: {
            base: r2(baseForCommission),
            sgst: 0,
            cgst: 0,
            platformCommission: baseAdminCommission,
            levelCommission: 0,
            net: baseVendorShare
          },
          instant: instantDeductions,
          partsPayout: 0,
          adminMarginGross,
          adminMarginGst,
          adminMarginNet,
          instantMarkupTotal: markupFee
        });
      } else {
        adminCommission = parseFloat(((amount * commissionPct) / 100).toFixed(2));
        vendorShare = parseFloat((amount - adminCommission).toFixed(2));

        const fallbackGstPct = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
        const fallbackGstIncluded = pricing ? (pricing.gstIncluded !== false) : true;
        adminMarginGross = Math.max(0, adminCommission);
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, fallbackGstPct, fallbackGstIncluded));
      }

      // Category-wise minimum-cart service charge (Booking.minCartServiceCharge) — only reached
      // here when there's no VendorBill (completeSelfJob already folded it into
      // vendorTotalEarning/companyRevenue when one exists, so adding it again here would
      // double-count it). Split between admin/vendor per the shares snapshotted on the booking at
      // creation, taxed the same way as everywhere else in this file.
      if (booking.minCartServiceCharge > 0) {
        const { calculateServiceChargeSplit } = require('../utils/minCartPricing');
        // platformCommPct is scoped inside the basePayout>0 branch above (line ~553); re-resolve
        // it here from the same `pricing` row so the min-cart vendor share gets the full cascade
        // regardless of which branch above actually ran.
        const minCartPlatformCommPct = pricing ? (pricing.platformCommission ?? 0) : 0;
        const serviceChargeBreakdown = calculateServiceChargeSplit({
          adminShareConfigured: booking.minCartServiceChargeAdminShare,
          vendorShareConfigured: booking.minCartServiceChargeVendorShare,
          vendorType: vendorDocForLevel?.vendorType,
          settings,
          platformCommPct: minCartPlatformCommPct,
          levelCommPct
        });
        vendorShare = r2(vendorShare + serviceChargeBreakdown.vendorNet);
        adminCommission = r2(adminCommission + serviceChargeBreakdown.adminNet + serviceChargeBreakdown.adminGst);
        // Fold the min-cart charge's admin share into the same admin-margin totals used
        // everywhere else, so this stays one complete figure rather than a partial one.
        adminMarginGross = r2(adminMarginGross + serviceChargeBreakdown.adminShareConfigured);
        adminMarginGst = r2(adminMarginGst + serviceChargeBreakdown.adminGst);
        adminMarginNet = r2(adminMarginNet + serviceChargeBreakdown.adminNet);
        if (taxBreakdown) {
          taxBreakdown.serviceCharge = serviceChargeBreakdown;
        } else {
          taxBreakdown = { serviceCharge: serviceChargeBreakdown };
        }
      }
    }

    // Penalty: 100% platform revenue, with its GST taken out the same inclusive way as the rest of
    // the admin margin (net = gross * 100 / (100 + rate); 100 @18% -> 84.75 + 15.25). The vendor
    // gets none of it, but — for a cash job — the vendor is the one holding the cash, so it is
    // included in what they collected (actualCollected below) and therefore in what they owe admin.
    if (penaltyCharged > 0) {
      // Same GST % the admin's income on this booking is taxed at (Price Matrix row), applied to the
      // GST-inclusive penalty:  net = gross * 100 / (100 + rate).
      const { resolveAdminGstPct } = require('../utils/adminGstRate');
      const penaltyGstPct = await resolveAdminGstPct({ serviceId: booking.serviceId, zoneId: booking.zoneId });
      const penaltyNet = r2((penaltyCharged * 100) / (100 + penaltyGstPct));
      const penaltyGst = r2(penaltyCharged - penaltyNet);
      booking.penaltyNet = penaltyNet;
      booking.penaltyGst = penaltyGst;
      adminCommission = r2(adminCommission + penaltyCharged);
      adminMarginGross = r2(adminMarginGross + penaltyCharged);
      adminMarginGst = r2(adminMarginGst + penaltyGst);
      adminMarginNet = r2(adminMarginNet + penaltyNet);
      const penaltyBreakdown = { gross: penaltyCharged, net: penaltyNet, gst: penaltyGst, gstPct: penaltyGstPct };
      if (taxBreakdown) {
        taxBreakdown.penalty = penaltyBreakdown;
      } else {
        taxBreakdown = { penalty: penaltyBreakdown };
      }
    }

    booking.totalAmount = r2(amount + penaltyCharged);
    booking.adminCommission = adminCommission;
    booking.adminMarginGross = adminMarginGross;
    booking.adminMarginGst = adminMarginGst;
    booking.adminMarginNet = adminMarginNet;
    booking.vendorShare = vendorShare;
    if (taxBreakdown) {
      booking.taxBreakdown = taxBreakdown;
    }

    // Voucher discount and Loyalty Points Redemption are both 100% Platform Marketing Expense.
    // Applied HERE, once, centrally — after vendorShare/adminMarginNet have already been computed
    // above (against `amount`, which prefers booking.originalAmount — a total that already
    // excludes all three discount types, see userBookingController.js) without any awareness of
    // them — so they can only ever reduce the platform's own profit, never vendor earnings, never
    // GST, never the commission calculation itself.
    const loyaltyDiscountAmount = Number(booking.loyaltyDiscountAmount) || 0;
    // Gift vouchers are a platform-funded giveaway exactly like loyalty, so they land here too.
    // They are already excluded from `amount` via booking.originalAmount, so the vendor's payout
    // never sees them — this line is what makes the platform, not the vendor, actually eat the cost.
    const voucherDiscountAmount = Number(booking.voucherDiscountAmount) || 0;

    // A promo code is different: it's split 50/50 between admin's margin and the vendor's own
    // payout (see Booking.promoAdminShare's doc comment and utils/promoValidator.js for how this
    // was computed and capped at booking-creation time). promoVendorShare is deducted from
    // vendorShare HERE — the single authoritative settlement point every completion path (direct,
    // self-job, cash-collection) funnels through — so it's reflected consistently in the vendor's
    // wallet credit, the ledger Transaction, and (below) the underlying VendorBill's own stored
    // figures, never just in this one booking field.
    // Guards against a retry (a partial/crashed prior run that already saved the bill before
    // failing later, or any other re-trigger) applying this deduction a second time — see
    // VendorBill.promoDeductionApplied's own doc comment. When the bill already carries the
    // flag, `vendorShare`/`adminCommission` above were already seeded from its post-deduction
    // vendorTotalEarning/companyRevenue, so there's nothing left to subtract.
    const alreadyAppliedPromo = bill?.promoDeductionApplied === true;
    const promoVendorShare = alreadyAppliedPromo ? 0 : Math.min(vendorShare, Number(booking.promoVendorShare) || 0);
    const promoAdminShare = alreadyAppliedPromo ? 0 : (Number(booking.promoAdminShare) || 0);
    if (promoVendorShare > 0 || promoAdminShare > 0) {
      vendorShare = r2(vendorShare - promoVendorShare);
      booking.vendorShare = vendorShare;
      // THE FIX: admin's own commission/revenue figure must lose ITS OWN half of the promo
      // (promoAdminShare), never gain the vendor's forgone half. `adminCommission += promoVendorShare`
      // preserved the old "adminCommission = amount - vendorShare" identity, which silently handed
      // the vendor's entire discount contribution to admin — so admin's displayed "kept" revenue
      // went UP the moment a promo made the vendor's share go down, instead of both sides losing
      // their own 50%. The pool actually split between vendor+admin after a promo is
      // `amount - totalDiscount` (= actualCollected below), not the full gross `amount` anymore —
      // the discount is money neither side receives, not admin's windfall.
      adminCommission = r2(adminCommission - promoAdminShare);
      booking.adminCommission = adminCommission;

      // Keep the VendorBill itself (the "single source of truth" the admin Revenue Split panel
      // reads bill.vendorTotalEarning/companyRevenue directly from — see
      // adminTransactionController.js) in sync, or that panel would keep showing the pre-split
      // "Vendor Got"/"Admin Kept" figures even though the wallet credit below is already the
      // reduced amount.
      if (bill) {
        bill.vendorServiceEarning = r2((bill.vendorServiceEarning || 0) - promoVendorShare);
        bill.vendorTotalEarning = r2((bill.vendorTotalEarning || 0) - promoVendorShare);
        bill.companyRevenue = r2((bill.companyRevenue || 0) - promoAdminShare);
        bill.promoDeductionApplied = true;
        await bill.save();
      }
    }

    // TDS (u/s 194-O): withheld from the vendor's PROFIT on every booking — vendorShare here is already after SGST / CGST,
    // the platform + level commission and any promo share, so e.g. a vendor profit of ₹50 at 1% loses ₹0.50. It comes out of
    // vendorShare (so the wallet credit, the cash admin-due, the ledger and the bill all follow) and is recorded on the
    // booking and as a `tds_deduction` ledger line for the TDS report. Applied once (booking / bill flags), never twice.
    // The rate for vendor earning is Settings.tdsPercentage (0 = off); the withdrawal has its own rate.
    const tdsPct = Math.max(0, Number(settings?.tdsPercentage ?? 1) || 0);
    // A retry that starts from a bill which already carries the TDS (vendorShare was seeded from its post-TDS earning) must not take it
    // again; everything else is recomputed from scratch each run, so the deduction is applied again with it.
    const tdsAlreadyApplied = bill?.tdsApplied === true;
    let vendorTds = tdsAlreadyApplied ? (Number(bill?.vendorTds) || Number(booking.vendorTds) || 0) : 0;
    if (!tdsAlreadyApplied && booking.vendorId && tdsPct > 0 && vendorShare > 0) {
      const tdsBase = vendorShare;
      vendorTds = r2(tdsBase * tdsPct / 100);
      vendorShare = r2(vendorShare - vendorTds);
      booking.vendorShare = vendorShare;
      booking.vendorTds = vendorTds;
      booking.tdsPercentage = tdsPct;
      booking.tdsBase = r2(tdsBase);
      if (bill) {
        bill.vendorServiceEarning = r2((bill.vendorServiceEarning || 0) - vendorTds);
        bill.vendorTotalEarning = r2((bill.vendorTotalEarning || 0) - vendorTds);
        bill.vendorTds = vendorTds;
        bill.tdsApplied = true;
        await bill.save();
      }
      [taxBreakdown, booking.taxBreakdown].forEach((tb) => {
        if (tb && tb.vendor) {
          tb.vendor.tdsDeducted = vendorTds;
          tb.vendor.netPayout = r2((Number(tb.vendor.netPayout) || 0) - vendorTds);
        }
      });
      if (booking.taxBreakdown) booking.markModified('taxBreakdown');
    }

    booking.platformCommission = adminMarginNet;
    booking.platformProfit = parseFloat(
      (adminMarginNet - promoAdminShare - voucherDiscountAmount - loyaltyDiscountAmount).toFixed(2)
    );

    // What the customer actually paid/handed over — `amount` above is deliberately GROSS (never
    // discount-aware, see its own comment) so vendor-share/admin-margin RATIOS are never distorted
    // by a promo/voucher/loyalty discount. But for a CASH booking specifically, `amount` was also
    // being used as if it were the literal cash the vendor physically collected from the customer
    // — it isn't; the customer only ever handed over `finalAmount` (or the current bill's
    // equivalent, net of these same reductions). Using gross `amount` there overstated "Cash
    // collected" in the vendor's own wallet history, and overstated admin's due back from the
    // vendor, by the exact size of the discount, on every discounted cash booking.
    const actualCollected = Math.max(0, parseFloat(
      (amount + penaltyCharged - (Number(booking.promoDiscountAmount) || 0) - voucherDiscountAmount - loyaltyDiscountAmount).toFixed(2)
    ));

    // 4. Map paymentMethod and set status values
    const originalMethod = (booking.paymentMethod || '').toLowerCase();
    // A vendor-owned static QR is paid directly to the vendor, like COD. It must create vendor
    // cash due/admin collection (not platform online revenue) when the completed booking settles.
    const isCash = ['cash', 'pay_at_home', 'cash collected', 'hand_to_hand', 'vendor_qr'].includes(originalMethod);

    if (isCash) {
      booking.paymentMethod = 'cash';
      booking.paymentStatus = 'completed';
      booking.commissionStatus = 'pending';
    } else {
      booking.paymentMethod = 'online';
      booking.paymentStatus = 'completed';
      booking.commissionStatus = 'received';
    }

    await booking.save();

    // 5. Create Ledger Transaction entry
    const vendorId = booking.vendorId || null;
    const type = isCash ? 'cash_collection' : 'online_collection';
    // For a cash job that also had an add-on paid in cash, that add-on's cash, vendor share and
    // admin due were already recorded separately (collectAddonCash) — only the REST belongs in
    // this entry, or the booking's ledger would count the add-on's cash and due twice.
    const cashCollectedNow = Math.max(0, actualCollected - (Number(booking.addonCashCollected) || 0));
    const adminDue = parseFloat(Math.max(0, cashCollectedNow - (vendorShare - (Number(booking.addonVendorShareCredited) || 0))).toFixed(2));
    // An add-on paid in CASH on an otherwise online booking was already recorded on its own
    // (collectAddonCash), so it must not be counted again inside this "online collection" total.
    const onlineCollected = parseFloat(Math.max(0, actualCollected - (Number(booking.addonCashCollected) || 0)).toFixed(2));

    await Transaction.create({
      userId: booking.userId || null,
      vendorId: vendorId,
      bookingId: booking._id,
      zoneId: booking.zoneId || null,
      amount: isCash ? adminDue : onlineCollected,
      type: type,
      status: 'completed',
      paymentMethod: isCash ? 'cash' : 'online',
      description: isCash
        ? `COD Admin Due of ₹${adminDue} recorded for booking #${booking.bookingNumber} (Cash collected: ₹${cashCollectedNow}, Vendor Profit: ₹${vendorShare})`
        : `Online payment collection of ₹${onlineCollected} recorded for booking #${booking.bookingNumber}`,
      metadata: {
        adminCommission,
        adminMarginGross,
        adminMarginGst,
        adminMarginNet,
        vendorShare,
        adminDue: isCash ? adminDue : 0,
        totalCashCollected: isCash ? cashCollectedNow : 0,
        commissionPercentage: commissionPct,
        taxBreakdown: taxBreakdown || undefined
      }
    });

    // the TDS ledger line (one per booking)
    if (vendorTds > 0 && vendorId) {
      const hasTdsLine = await Transaction.exists({ bookingId: booking._id, type: 'tds_deduction' });
      if (!hasTdsLine) {
        await Transaction.create({
          vendorId, bookingId: booking._id, zoneId: booking.zoneId || null, userId: booking.userId || null,
          amount: vendorTds, type: 'tds_deduction', status: 'completed', paymentMethod: 'system',
          description: `TDS ${booking.tdsPercentage || tdsPct}% on vendor profit ₹${booking.tdsBase || ''} for booking #${booking.bookingNumber}`,
          metadata: { type: 'booking_tds', tdsRate: booking.tdsPercentage || tdsPct, tdsBase: booking.tdsBase, bookingId: String(booking._id), customerGstNo: booking.userGstNumber || null }
        });
      }
    }

    // A worker may physically collect the cash, but workers have no wallet: the cash is the VENDOR's
    // (same dues / cash-limit handling as when the vendor collects it), and the ledger below only
    // records which worker collected it.
    const workerId = booking.workerId || null;
    const isWorkerCashJob = false; // never credit a worker wallet
    const workerCollectedCash = isCash && !!workerId;

    // 6. Update Vendor's wallet balance (Sole source of wallet updates now!)
    let walletVendorShare = vendorShare;
    if (vendorId) {
      // Multi-visit: intermediate visits already settled their own share of BOTH the vendor
      // credit and the gross dues (see settleIntermediateVisitPayment in visitLifecycleService.js)
      // — only the remainder is left for this final-visit close, on both counts. Without also
      // subtracting multiVisitCollectedAmount here, a cash intermediate visit's gross would be
      // dued twice: once when that visit settled, again here against the whole-booking amount.
      const alreadyReleased = Number(booking.multiVisitReleasedAmount) || 0;
      const alreadyCollectedGross = Number(booking.multiVisitCollectedAmount) || 0;
      const isMultiVisit = Number(booking.totalVisits) > 1;
      const addonAlreadyCredited = Number(booking.addonVendorShareCredited) || 0;
      const addonCashCollected = Number(booking.addonCashCollected) || 0;

      walletVendorShare = isMultiVisit
        ? parseFloat(Math.max(0, vendorShare - alreadyReleased).toFixed(2))
        : parseFloat(Math.max(0, vendorShare - addonAlreadyCredited).toFixed(2));
      const walletGrossAmount = isMultiVisit
        ? parseFloat(Math.max(0, actualCollected - alreadyCollectedGross).toFixed(2))
        : parseFloat(Math.max(0, actualCollected - addonCashCollected).toFixed(2));

      const updatedVendor = await applyVendorWalletSettlement(vendorId, { isCash, grossAmount: walletGrossAmount, vendorShareAmount: walletVendorShare, skipVendorCredit: isWorkerCashJob });
      if (updatedVendor) {
        await enforceVendorCashLimit(updatedVendor);
        console.log(`[CommissionService] Updated wallet for Vendor ${vendorId}. Dues: ${updatedVendor.wallet.dues}, Credits: ${updatedVendor.wallet.credits}`);
      }
    }

    // 7. Create earnings credit transaction for ledger visibility — tagged with workerId too
    // whenever a worker performed the job, whether or not the money went to their wallet, so the
    // vendor can always see which worker earned what on which booking.
    const alreadyReleased = Number(booking.multiVisitReleasedAmount) || 0;
    const isMultiVisit = Number(booking.totalVisits) > 1;
    const addonAlreadyCredited = Number(booking.addonVendorShareCredited) || 0;
    const finalWalletCredit = isMultiVisit
      ? parseFloat(Math.max(0, vendorShare - alreadyReleased).toFixed(2))
      : parseFloat(Math.max(0, vendorShare - addonAlreadyCredited).toFixed(2));

    if ((vendorId || workerId) && finalWalletCredit > 0) {
      await Transaction.create({
        vendorId: vendorId,
        workerId: workerId || undefined,
        bookingId: booking._id,
        zoneId: booking.zoneId || null,
        amount: finalWalletCredit,
        type: 'earnings_credit',
        status: 'completed',
        paymentMethod: 'system',
        description: workerCollectedCash
          ? `Cash earnings ₹${finalWalletCredit} for booking #${booking.bookingNumber} (cash collected by the worker, not added to wallet)`
          : isCash
            ? `Cash earnings ₹${finalWalletCredit} for booking #${booking.bookingNumber} (collected in cash, not added to wallet)`
            : `Earnings ₹${finalWalletCredit} credited for booking #${booking.bookingNumber}`,
        metadata: {
          type: 'earnings_increase',
          vendorShare,
          creditedTo: 'vendor',
          collectedByWorker: workerCollectedCash,
          isCash: isCash,
          addedToWallet: !isCash
        }
      });
    }

    console.log(`[CommissionService] Booking #${booking.bookingNumber} completed successfully. Cash=${isCash}, Commission=${adminCommission}, VendorShare=${vendorShare}`);
    // the Google Sheet row of this person becomes "Customer" (queued; never blocks or fails the completion)
    try { require('./sheetSyncService').enqueue(booking.userId); } catch (e) { /* sheet sync is optional */ }
    return { success: true, booking };
  } catch (error) {
    console.error('[CommissionService] Completion processing failed:', error);
    return { success: false, error: error.message };
  }
}

module.exports = {
  processBookingCompletion,
  // Shared with visitLifecycleService.settleIntermediateVisitPayment so a multi-visit booking's
  // per-visit settlements and its final-visit close apply identical wallet rules.
  applyVendorWalletSettlement,
  enforceVendorCashLimit,
  // Exported for unit testing — these are the functions that decide real money.
  applyVendorDeductions,
  sumDeductions,
  splitMarginGst,
  buildTaxBreakdown,
  getVendorTaxPercents
};
