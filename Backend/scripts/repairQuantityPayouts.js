/**
 * repairQuantityPayouts.js — one-off correction for bookings settled before the per-unit payout
 * fix (utils/pricingResolver.js#bookedQuantityForRow).
 *
 * A PricingConfig row prices ONE unit, but booking.basePrice already covers every unit booked.
 * The base-service branch of the bill generator assigned that per-unit vendorPayoutBase raw, so a
 * booking of the same service x2 paid the vendor for one unit and silently moved the other unit's
 * money into admin's margin (and, on a cash job, into the dues the vendor still owed).
 *
 * This recomputes the ORIGINAL service line of each affected bill through the very same helpers
 * the fixed code now uses (settleServiceLine + bookedQuantityForRow), then rolls the difference
 * through the bill totals, the booking's vendorShare and the vendor's wallet.
 *
 * SAFETY:
 *   - Dry run by default. Nothing is written unless --apply is passed.
 *   - Skips any booking whose bill carries parts, instant markup or a min-cart charge: those fold
 *     extra components into the bill aggregates that this script does not attempt to re-derive.
 *     They are listed as SKIPPED so they can be handled deliberately rather than silently.
 *   - Wallet is adjusted by the DELTA only, with $inc, so it stays correct alongside other jobs.
 *
 * Usage:
 *   node scripts/repairQuantityPayouts.js            # dry run — prints a report, writes nothing
 *   node scripts/repairQuantityPayouts.js --apply    # performs the correction
 *   node scripts/repairQuantityPayouts.js --booking <id> [--apply]
 */
const mongoose = require('mongoose');
require('dotenv').config();

const { settleServiceLine, pickLevelCommission } = require('../utils/vendorBillSettlement');
const { resolvePricingRow, bookedQuantityForRow } = require('../utils/pricingResolver');
const { rupeesToCredits } = require('../utils/walletCreditHelper');

const APPLY = process.argv.includes('--apply');
const bookingArgIdx = process.argv.indexOf('--booking');
const ONLY_BOOKING = bookingArgIdx !== -1 ? process.argv[bookingArgIdx + 1] : null;

const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));
const money = (n) => `₹${r2(n).toFixed(2)}`;

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`DB: ${mongoose.connection.name}   mode: ${APPLY ? 'APPLY (writing)' : 'DRY RUN (no writes)'}\n`);

  const Booking = require('../models/Booking');
  const VendorBill = require('../models/VendorBill');
  const Vendor = require('../models/Vendor');
  const Settings = require('../models/Settings');
  const PricingConfig = require('../models/PricingConfig');
  const Service = require('../models/Service');
  const { getVendorTaxPercents } = require('../services/commissionService');

  const settings = await Settings.findOne({ type: 'global' });
  const globalPlatformCommPct = settings?.commissionPercentage ?? 0;
  const globalLevelDefaults = {
    l1Commission: settings?.commissionRates?.level1 ?? 10,
    l2Commission: settings?.commissionRates?.level2 ?? 15,
    l3Commission: settings?.commissionRates?.level3 ?? 20
  };
  const serviceGstPct = settings?.serviceGstPercentage ?? 18;

  const billQuery = ONLY_BOOKING ? { bookingId: ONLY_BOOKING } : {};
  const bills = await VendorBill.find(billQuery).lean();

  const changes = [];
  const skipped = [];

  for (const bill of bills) {
    const booking = await Booking.findById(bill.bookingId).lean();
    if (!booking) continue;

    const originalLine = (bill.services || []).find((s) => s.isOriginal);
    if (!originalLine) continue;

    // Only the Price-Matrix branch was affected; a package-priced line already multiplied.
    const serviceDoc = await Service.findById(booking.serviceId).select('packages').lean();
    const hasPackagePayout = (serviceDoc?.packages || []).some((p) => p.vendorPayout > 0);
    if (hasPackagePayout) continue;

    const pricings = await PricingConfig.find({ serviceId: booking.serviceId }).lean();
    const pricing = resolvePricingRow(pricings, booking);
    if (!pricing) continue;

    const qty = bookedQuantityForRow(booking, pricing);
    if (qty <= 1) continue;

    const perUnit = pricing.vendorPayoutBase !== undefined && pricing.vendorPayoutBase !== null ? pricing.vendorPayoutBase : 0;
    const correctBase = r2(perUnit * qty);
    const storedBase = r2(originalLine.vendorPayoutBase || 0);
    if (correctBase === storedBase) continue;

    if ((bill.totalPartsBase || 0) > 0 || (booking.instantMarkupCharged || 0) > 0 || (booking.minCartServiceCharge || 0) > 0) {
      skipped.push({ booking, bill, reason: 'bill includes parts / instant markup / min-cart — needs manual review' });
      continue;
    }

    const vendorDoc = await Vendor.findById(bill.vendorId || booking.vendorId).select('currentLevel vendorType wallet name').lean();
    const { sgstPct, cgstPct } = getVendorTaxPercents(vendorDoc?.vendorType, settings);
    const levelCommPct = pricing
      ? Number(pickLevelCommission(pricing, vendorDoc?.currentLevel || 'L3', pickLevelCommission(globalLevelDefaults, vendorDoc?.currentLevel || 'L3', 0)))
      : pickLevelCommission(globalLevelDefaults, vendorDoc?.currentLevel || 'L3', 0);

    const settled = settleServiceLine({
      itemTotal: originalLine.total || 0,
      vendorPayoutBase: correctBase,
      gstPct: Number(pricing.gstPercentage ?? serviceGstPct),
      gstIncluded: pricing.gstIncluded !== false,
      sgstPct,
      cgstPct,
      platformCommPct: Number(pricing.platformCommission ?? globalPlatformCommPct),
      levelCommPct
    });

    // Bill totals = original line (recomputed) + every add-on line (untouched).
    const addonLines = (bill.services || []).filter((s) => !s.isOriginal);
    const addonEarning = addonLines.reduce((sum, s) => sum + (s.vendorEarning || 0), 0);
    const addonAdminMargin = addonLines.reduce((sum, s) => sum + (s.adminMarginGross || 0), 0);

    const newVendorTotalEarning = r2(settled.vendorEarning + addonEarning);
    const newCompanyRevenue = r2((bill.grandTotal || 0) - newVendorTotalEarning);
    const newAdminMarginGross = r2(settled.adminMarginGross + addonAdminMargin);

    const oldVendorTotalEarning = r2(bill.vendorTotalEarning || 0);
    const vendorDelta = r2(newVendorTotalEarning - oldVendorTotalEarning);
    // Same list processBookingCompletion settles against — a completed booking has already been
    // normalised to 'cash'/'online', but a pay_at_home booking repaired before completion must
    // still be treated as cash.
    const isCash = ['cash', 'pay_at_home', 'cash collected', 'hand_to_hand'].includes((booking.paymentMethod || '').toLowerCase());

    changes.push({
      booking, bill, vendorDoc, originalLine,
      qty, perUnit, storedBase, correctBase,
      settled, newVendorTotalEarning, oldVendorTotalEarning, vendorDelta,
      newCompanyRevenue, newAdminMarginGross, isCash
    });
  }

  if (changes.length === 0 && skipped.length === 0) {
    console.log('No affected bookings found — nothing to repair.');
    await mongoose.disconnect();
    return;
  }

  for (const c of changes) {
    console.log(`── Booking ${c.booking.bookingNumber}  (${c.booking._id})`);
    console.log(`   vendor            : ${c.vendorDoc?.name || c.booking.vendorId}`);
    console.log(`   service line      : "${c.originalLine.name}"  qty ${c.qty} x ${money(c.perUnit)}/unit`);
    console.log(`   payout base       : ${money(c.storedBase)}  ->  ${money(c.correctBase)}`);
    console.log(`   vendor earning    : ${money(c.oldVendorTotalEarning)}  ->  ${money(c.newVendorTotalEarning)}   (${c.vendorDelta >= 0 ? '+' : ''}${money(c.vendorDelta)})`);
    console.log(`   platform revenue  : ${money(c.bill.companyRevenue)}  ->  ${money(c.newCompanyRevenue)}`);
    if (c.isCash) {
      console.log(`   CASH job -> wallet.earnings +${money(c.vendorDelta)} , wallet.dues -${money(c.vendorDelta)}`);
    } else {
      console.log(`   wallet.earnings   : +${money(c.vendorDelta)}`);
    }
    console.log('');
  }

  for (const s of skipped) {
    console.log(`── SKIPPED ${s.booking.bookingNumber} (${s.booking._id}): ${s.reason}\n`);
  }

  console.log(`${changes.length} booking(s) to repair, ${skipped.length} skipped.`);

  if (!APPLY) {
    console.log('\nDRY RUN — nothing was written. Re-run with --apply to perform these changes.');
    await mongoose.disconnect();
    return;
  }

  for (const c of changes) {
    const services = (c.bill.services || []).map((s) =>
      s.isOriginal
        ? { ...s, vendorPayoutBase: c.correctBase, vendorEarning: r2(c.settled.vendorEarning), adminMarginGross: r2(c.settled.adminMarginGross) }
        : s
    );

    await VendorBill.updateOne({ _id: c.bill._id }, {
      $set: {
        services,
        vendorTotalEarning: c.newVendorTotalEarning,
        vendorServiceEarning: c.newVendorTotalEarning,
        companyRevenue: c.newCompanyRevenue,
        adminMarginGross: c.newAdminMarginGross,
        adminMarginGst: r2(c.settled.adminMarginGst),
        adminMarginNet: r2(c.settled.adminMarginNet)
      }
    });

    await Booking.updateOne({ _id: c.booking._id }, {
      $set: { vendorShare: c.newVendorTotalEarning, vendorEarnings: c.newVendorTotalEarning, adminCommission: c.newCompanyRevenue }
    });

    const vendorId = c.bill.vendorId || c.booking.vendorId;
    if (vendorId && c.vendorDelta !== 0) {
      const inc = {
        'wallet.earnings': c.vendorDelta,
        'wallet.credits': await rupeesToCredits(c.vendorDelta)
      };
      // Cash job: the vendor is holding the customer's money, so paying them more means they
      // owe admin correspondingly less.
      if (c.isCash) inc['wallet.dues'] = -c.vendorDelta;
      await Vendor.updateOne({ _id: vendorId }, { $inc: inc });
    }

    console.log(`repaired ${c.booking.bookingNumber}`);
  }

  console.log('\nDone.');
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error(err);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
