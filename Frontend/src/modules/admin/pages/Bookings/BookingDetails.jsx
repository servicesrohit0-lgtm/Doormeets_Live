import React, { useState, useEffect, useMemo } from 'react';
import { getBookedDuration } from '../../../../utils/bookedDuration';
import { serviceTypeLabel, serviceTypeBadgeClass } from '../../utils/serviceTypeLabels';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiArrowLeft, FiClock, FiCheckCircle, FiXCircle, FiUser, FiBriefcase, FiMapPin, FiCreditCard, FiTrash2, FiActivity, FiCpu, FiAlertTriangle, FiPieChart, FiTool, FiCamera, FiX, FiFileText, FiRefreshCw, FiUploadCloud } from 'react-icons/fi';
import { adminBookingService } from '../../../../services/adminBookingService';
import adminVendorService from '../../../../services/adminVendorService';
import { toast } from 'react-hot-toast';
import { formatCurrency } from '../../utils/adminHelpers';
import { configService } from '../../../../services/configService';
// Generic (booking + companyDetails in, PDF out) — lives under the user module only because
// that's where it was first built, but nothing about it is user-specific. Reused here rather
// than duplicated so the customer's and admin's invoices can never drift into two different
// documents for the same booking.
import { downloadInvoice } from '../../../user/utils/invoiceGenerator';
import { useSocket } from '../../../../context/SocketContext';
import PaymentTrail from './PaymentTrail';
import useAdminRole from '../../hooks/useAdminRole';

// The cart gives a line the placeholder label "Service" when it has no category title; it is not a real category.
const realCats = (b) => (Array.isArray(b?.allServiceCategories) ? b.allServiceCategories : []).filter((c) => c && !/^service$/i.test(String(c).trim()));

const statusBadgeClass = (status) => {
  const s = (status || 'OTHER').toUpperCase();
  const map = {
    ACCEPTED: 'bg-blue-100 text-blue-700 border-blue-200',
    ASSIGNED: 'bg-yellow-100 text-yellow-700 border-yellow-200',
    VISITED: 'bg-cyan-100 text-cyan-700 border-cyan-200',
    WORK_DONE: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    FINAL_SETTLEMENT: 'bg-purple-100 text-purple-700 border-purple-200',
    COMPLETED: 'bg-green-100 text-green-700 border-green-200',
    CANCELLED: 'bg-red-100 text-red-700 border-red-200',
    CANCELED: 'bg-red-100 text-red-700 border-red-200',
    REJECTED: 'bg-red-100 text-red-700 border-red-200',
    // Set only when admin cancels a pending_admin booking — a fully-refunded terminal state,
    // same as CANCELLED, just labelled separately for the vendor-coverage heatmap analytics.
    NO_VENDORS: 'bg-red-100 text-red-700 border-red-200',
    PENDING_ADMIN: 'bg-amber-100 text-amber-700 border-amber-200',
  };
  return map[s] || 'bg-gray-100 text-gray-700 border-gray-200';
};

const money = (n) => formatCurrency(Number(n) || 0);
const pct = (n) => `${Number(n) || 0}%`;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** One deduction line: label, the rate it came from, and the amount withheld. */
const DeductionRow = ({ label, rate, amount, tone = 'debit' }) => (
  <div className="flex justify-between items-center gap-2">
    <span className="text-gray-500 flex items-center gap-1.5 min-w-0">
      <span className="truncate">{label}</span>
      {rate !== undefined && rate !== null && (
        <span className="text-[9px] font-bold text-gray-400 bg-gray-100 px-1 py-px rounded flex-shrink-0">{pct(rate)}</span>
      )}
    </span>
    <span className={`font-semibold tabular-nums flex-shrink-0 ${tone === 'debit' ? 'text-red-500' : 'text-gray-800'}`}>
      {tone === 'debit' ? '−' : ''}{money(amount)}
    </span>
  </div>
);

/**
 * Fallback for bookings with no persisted booking.taxBreakdown (every self-job/worker-completed
 * booking before commissionService.js's buildTaxBreakdown was wired into that path) but that DO
 * have a VendorBill — every number TaxBreakdownPanel needs is already sitting on the bill, just
 * shaped differently. Reconstructed here instead of showing nothing.
 *
 * The one thing the bill doesn't record is the service-vs-instant split WITHIN either side, so
 * both vendor and admin are shown as one combined bucket rather than two (isInstant: false skips
 * TaxBreakdownPanel's instant-only sub-lines on both sides, rather than show a fabricated split).
 * vendorBillController.js now folds the admin's instant-markup share into bill.adminMarginGross
 * (and GST-splits the combined figure uniformly) before saving, so instantAdminShare below
 * resolves to 0 on any bill generated after that fix — bill.adminMarginGross already covers it.
 * It's kept as a residual (companyRevenue minus every OTHER admin-side component, mathematically
 * guaranteed to reconcile per TaxBreakdownPanel's own invariant: vendor's gross base + admin's
 * gross margin always reconstructs the grand total) purely so bills generated BEFORE that fix —
 * whose bill.adminMarginGross only ever covered the service portion — still display correctly
 * without a backfill, rather than needing Settings' instantBookingVendorShare re-fetched here to
 * hardcode the split.
 */
const deriveBreakdownFromBill = (booking) => {
  const bill = booking?.vendorBill || booking?.bill;
  if (!bill) return null;

  const vendorNet = bill.vendorTotalEarning || 0;
  const sgst = bill.vendorServiceSgst || 0;
  const cgst = bill.vendorServiceCgst || 0;
  const platformCommission = bill.platformCommissionAmount || 0;
  const levelCommission = bill.levelCommissionAmount || 0;
  const vendorGrossBase = round2(vendorNet + sgst + cgst + platformCommission + levelCommission);

  const adminGrossShare = bill.companyRevenue !== undefined && bill.companyRevenue !== null
    ? bill.companyRevenue
    : round2((bill.grandTotal || 0) - vendorNet);
  const taxWithheld = round2(sgst + cgst);
  const commissionCollected = round2(platformCommission + levelCommission);
  // Whatever's left of admin's gross share once tax-withheld, commission and the bill's own
  // (service-only) margin figure are subtracted — on every booking checked so far this is exactly
  // the platform's cut of the instant fee, and 0 on a non-instant booking.
  // Newer bills already fold the vendor's platform + level commission into adminMarginGross/Gst/Net
  // (admin revenue, GST'd with the rest of the margin) — strip it back out for the residual below,
  // which is defined against the service-only margin.
  const includesCommission = bill.adminMarginIncludesCommission === true;
  const serviceOnlyMarginGross = round2((bill.adminMarginGross || 0) - (includesCommission ? commissionCollected : 0));
  const instantAdminShare = round2(Math.max(0, adminGrossShare - taxWithheld - commissionCollected - serviceOnlyMarginGross));
  const marginGross = round2((bill.adminMarginGross || 0) + instantAdminShare);
  const marginGst = bill.adminMarginGst || 0;
  // Trusted straight from the bill rather than recomputed as marginGross-marginGst — the stored
  // figure is already the true final net (matches booking.platformProfit) and, unlike
  // bill.adminMarginGross/adminMarginGst individually, already includes the instant residual.
  const marginNet = bill.adminMarginNet !== undefined && bill.adminMarginNet !== null
    ? bill.adminMarginNet
    : round2(marginGross - marginGst);

  const service = { base: vendorGrossBase, taxableBase: round2(vendorGrossBase - sgst - cgst), sgst, cgst, platformCommission, levelCommission, net: vendorNet };
  const zeroDeduction = { base: 0, taxableBase: 0, sgst: 0, cgst: 0, platformCommission: 0, levelCommission: 0, net: 0 };

  return {
    source: 'derived_from_bill',
    isInstant: false, // no real service/instant split available — see the function comment above
    vendorLevel: booking.vendorId?.currentLevel || booking.vendorId?.level || null,
    rates: { gstPercentage: bill.payoutConfig?.serviceGstPercentage },
    vendor: {
      service, instant: zeroDeduction, partsPayout: bill.vendorPartsEarning || 0,
      totals: service, taxPaid: taxWithheld, commissionPaid: commissionCollected,
      netPayout: round2(vendorNet + (bill.vendorPartsEarning || 0))
    },
    admin: { marginGross, gstOnMargin: marginGst, marginNet, includesCommission, taxPaid: marginGst, commissionCollected, taxCollectedFromVendor: taxWithheld },
    instantMarkup: { total: 0, adminGross: 0 },
    totalTax: round2(taxWithheld + marginGst)
  };
};

const getEffectiveBreakdown = (booking) => {
  const derived = deriveBreakdownFromBill(booking);
  const stored = booking?.taxBreakdown;
  if (!stored) return derived;
  if (!derived) return stored;
  if (round2(derived.vendor?.totals?.base || 0) > round2(stored.vendor?.totals?.base || 0)) {
    return {
      ...stored,
      vendor: {
        ...stored.vendor,
        service: {
          ...stored.vendor?.service,
          base: derived.vendor.service.base,
          taxableBase: derived.vendor.service.taxableBase,
          sgst: derived.vendor.service.sgst,
          cgst: derived.vendor.service.cgst,
          platformCommission: derived.vendor.service.platformCommission,
          levelCommission: derived.vendor.service.levelCommission,
          net: derived.vendor.service.net
        },
        totals: derived.vendor.totals,
        taxPaid: derived.vendor.taxPaid,
        commissionPaid: derived.vendor.commissionPaid,
        netPayout: derived.vendor.netPayout
      },
      totalTax: round2((derived.vendor.taxPaid || 0) + (stored.admin?.taxPaid || 0))
    };
  }
  return stored;
};

/**
 * Where the vendor's gross ₹155.92-style total and admin's gross ₹141.08-style total actually
 * came FROM — one row per revenue source (original service, add-ons, instant fee), each split
 * into what the vendor got vs what admin kept, before any of TaxBreakdownPanel's SGST/CGST/
 * commission deductions are taken out of either side.
 *
 * Every figure here is either read straight off the bill or derived as a residual against a
 * number already trusted elsewhere on this page, so it can't silently drift from
 * deriveBreakdownFromBill's own totals:
 *   - Add-on split is exact: vendorBillController.js#createOrUpdateBill pays a vendor-added
 *     add-on `line.price * payoutConfig.serviceSplitPercentage / 100` when the item has no
 *     catalog-level payout override (the common case) — same formula, applied here to the bill's
 *     own stored add-on line(s).
 *   - Instant fee split is the same residual deriveBreakdownFromBill computes (admin's cut =
 *     whatever of admin's gross share isn't tax-withheld, commission, or the bill's own
 *     adminMarginGross); the vendor's cut is just what's left of instantMarkupCharged.
 *   - Original service is whatever's left of each side's total once add-ons and instant are
 *     accounted for — so these three rows are guaranteed to add up to the vendor/admin gross
 *     totals shown above them, even though the bill has no per-line vendor-payout field to read
 *     for the original service directly.
 */
// Admin-imposed penalty carried by the booking (Booking.penalty). GST-inclusive; the pre-tax and
// GST parts are stored at booking time, and re-derived with the inclusive formula
// net = gross * 100 / (100 + rate) for older rows (18% default).
const getPenaltySplit = (booking) => {
  const gross = round2(Number(booking?.penalty) || 0);
  if (gross <= 0) return null;
  let net = round2(Number(booking?.penaltyNet) || 0);
  let gst = round2(Number(booking?.penaltyGst) || 0);
  if (net + gst <= 0) {
    net = round2((gross * 100) / 118);
    gst = round2(gross - net);
  }
  const ratePct = net > 0 ? Math.round((gst / net) * 100) : 18;
  return { gross, net, gst, ratePct };
};

const deriveRevenueSources = (booking) => {
  const bill = booking?.vendorBill;
  if (!bill) return null;

  const tb = booking.taxBreakdown;

  const addonLines = (bill.services || []).filter((s) => !s.isOriginal);
  const addonTotal = round2(addonLines.reduce((sum, s) => sum + (s.total || 0), 0));
  // Prefer each line's OWN stored settlement — its real, possibly per-service-overridden Pricing
  // Matrix split (vendorPayoutBase = the GROSS payout base, before sgst/cgst/commission, same
  // "Vendor Got" semantics as every other row here) — over re-deriving one from a flat
  // serviceSplitPercentage. Re-applying one flat % to every add-on used to show a different
  // "Vendor Got" for the exact same service depending on whether it was originally booked or
  // added on-site, whenever that service had its own per-item vendorPayoutBase configured.
  // Fall back to the flat-% estimate only for bills generated before this field existed.
  const addonLinesHaveSettlement = addonLines.some((s) => s.vendorPayoutBase !== undefined && s.vendorPayoutBase !== null);
  let addonVendor, addonAdmin;
  if (addonLinesHaveSettlement) {
    addonVendor = round2(addonLines.reduce((sum, s) => sum + (s.vendorPayoutBase || 0), 0));
    addonAdmin = round2(addonLines.reduce((sum, s) => sum + (s.adminMarginGross || 0), 0));
  } else {
    const addonBase = round2(addonLines.reduce((sum, s) => sum + (s.price || 0), 0));
    const serviceSplitPct = bill.payoutConfig?.serviceSplitPercentage ?? 70;
    addonVendor = round2(addonBase * (serviceSplitPct / 100));
    addonAdmin = round2(Math.max(0, addonTotal - addonVendor));
  }

  // Minimum Cart Charge (Category.minCartServiceCharge) is a THIRD, independent revenue source —
  // its admin/vendor shares are snapshotted directly on the booking at creation time (see
  // utils/minCartPricing.js) and folded into the bill's aggregate totals below exactly like every
  // other component's own tax/commission cascade, but it has no services[] line of its own. Left
  // unaccounted for here, its entire contribution silently misattributed to whichever other row
  // absorbed the residual (previously "Original Service" and "Instant Booking Fee" — that's why
  // their Vendor Got/Admin Kept could add up to more than that row's own Total).
  const minCartAdmin = round2(booking.minCartServiceChargeAdminShare || 0);
  const minCartVendor = round2(booking.minCartServiceChargeVendorShare || 0);
  const minCartTotal = round2(minCartAdmin + minCartVendor);

  const instantTotal = booking.instantMarkupCharged || 0;
  const vendorNet = bill.vendorTotalEarning || 0;
  const sgst = bill.vendorServiceSgst || 0;
  const cgst = bill.vendorServiceCgst || 0;
  const platformCommission = bill.platformCommissionAmount || 0;
  const levelCommission = bill.levelCommissionAmount || 0;

  // This table shows the REVENUE SPLIT as it originally broke down between vendor/admin, before
  // any promo discount — bill.vendorTotalEarning/companyRevenue are already promo-adjusted (see
  // commissionService.js), so both are added back here. The promo's 50/50 deduction is instead
  // shown as its own explicit step in the Vendor Side/Admin Side cascade below, so it's shown
  // once, in the place that walks through every other deduction too, rather than being silently
  // baked into this summary table where "Total" would stop reconciling with Vendor Got + Admin
  // Kept by the discount amount.
  const promoVendorShare = round2(booking.promoVendorShare || 0);
  const promoAdminShare = round2(booking.promoAdminShare || 0);

  const vendorGrossTotal = round2(vendorNet + sgst + cgst + platformCommission + levelCommission + promoVendorShare);
  const adminGrossShare = bill.companyRevenue !== undefined && bill.companyRevenue !== null
    ? bill.companyRevenue
    : round2((bill.grandTotal || 0) - vendorNet);
  const taxWithheld = round2(sgst + cgst);
  const commissionCollected = round2(platformCommission + levelCommission);
  const adminMarginTotal = round2(adminGrossShare - taxWithheld - commissionCollected + promoAdminShare);

  // Instant fee's own split — prefer the exact figures commissionService.js already computed and
  // stored at booking.taxBreakdown.instantMarkup over deriving it as "whatever's left" of the
  // bill's blended totals. That residual only holds up when every OTHER component folded into
  // those totals is already subtracted out below — which broke the moment Minimum Cart Charge
  // (also folded in, but with no services[] line of its own) went unrepresented here.
  const instantAdmin = instantTotal > 0
    ? round2(tb?.instantMarkup ? (tb.instantMarkup.adminGross || 0) : Math.max(0, adminMarginTotal - addonAdmin - minCartAdmin))
    : 0;
  const instantVendor = instantTotal > 0
    ? round2(tb?.instantMarkup ? (tb.instantMarkup.vendorGross || 0) : Math.max(0, instantTotal - instantAdmin))
    : 0;

  const originalLine = (bill.services || []).find((s) => s.isOriginal);
  const originalTotal = originalLine?.total ?? (booking.basePrice || 0);
  const originalHasSettlement = originalLine?.vendorPayoutBase !== undefined && originalLine?.vendorPayoutBase !== null;
  // Same preference as the add-on lines above: read this line's own stored settlement directly
  // when available. Otherwise, original service is whatever's left once every OTHER now-known
  // component (add-ons, Minimum Cart Charge, instant fee) is subtracted from the bill-level
  // aggregate — guaranteed to reconcile exactly since nothing is left unaccounted for anymore.
  const originalAdmin = originalHasSettlement
    ? (originalLine.adminMarginGross || 0)
    : round2(adminMarginTotal - addonAdmin - minCartAdmin - instantAdmin);
  const originalVendor = originalHasSettlement
    ? (originalLine.vendorPayoutBase || 0)
    : round2(vendorGrossTotal - addonVendor - minCartVendor - instantVendor);

  const rows = [
    { label: 'Original Service', total: originalTotal, vendor: originalVendor, admin: originalAdmin }
  ];
  if (addonTotal > 0) {
    rows.push({ label: `Add-on Service${addonLines.length > 1 ? 's' : ''}`, total: addonTotal, vendor: addonVendor, admin: addonAdmin });
  }
  if (minCartTotal > 0) {
    rows.push({ label: 'Minimum Cart Charge', total: minCartTotal, vendor: minCartVendor, admin: minCartAdmin });
  }
  if (instantTotal > 0) {
    rows.push({ label: 'Instant Booking Fee', total: instantTotal, vendor: instantVendor, admin: instantAdmin });
  }
  // Penalty is 100% platform revenue — nothing goes to the vendor.
  const penaltySplit = getPenaltySplit(booking);
  if (penaltySplit) {
    rows.push({ label: 'Previous Penalty', total: penaltySplit.gross, vendor: 0, admin: penaltySplit.gross });
  }

  return {
    rows,
    totals: {
      total: round2(rows.reduce((s, r) => s + r.total, 0)),
      vendor: vendorGrossTotal,
      admin: round2(adminMarginTotal + (penaltySplit ? penaltySplit.gross : 0)) // = admin's gross margin across all sources, matching deriveBreakdownFromBill's marginGross
    }
  };
};

/**
 * Full money trail for a completed booking. Prefers the persisted booking.taxBreakdown snapshot
 * (nothing recalculated); falls back to deriveBreakdownFromBill above when that's missing but a
 * VendorBill exists.
 */
const TaxBreakdownPanel = ({ breakdown, promoVendorShare = 0, promoAdminShare = 0, promoCode = null }) => {
  if (!breakdown || !breakdown.vendor || !breakdown.admin) return null;

  const { rates = {}, vendor, admin, instantMarkup, isInstant, vendorLevel, totalTax, source } = breakdown;
  const svc = vendor.service || {};
  const inst = vendor.instant || {};
  const tot = vendor.totals || {};
  // admin.marginGross now also carries the vendor's platform + level commission (admin revenue,
  // GST'd together with the rest of the margin). The vendor's gross base above already contains
  // that commission, so "Total" and "Admin got" use the service-only part to keep
  // vendor gross + admin gross = what the customer paid.
  const commissionInMargin = admin.includesCommission ? round2(admin.commissionCollected || 0) : 0;
  const serviceMarginGross = round2((admin.marginGross || 0) - commissionInMargin);

  return (
    <div className="border-t border-dashed border-gray-200 pt-3 mt-3 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h4 className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
          <FiPieChart className="w-3.5 h-3.5 text-indigo-500" />
          Tax &amp; Commission Breakdown
        </h4>
        <div className="flex items-center gap-1.5">
          {isInstant && (
            <span className="text-[9px] font-bold uppercase text-amber-700 bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded">
              ⚡ Instant
            </span>
          )}
          {vendorLevel && (
            <span className="text-[9px] font-bold uppercase text-indigo-700 bg-indigo-100 border border-indigo-200 px-1.5 py-0.5 rounded">
              {vendorLevel}
            </span>
          )}
          {source === 'percentage_fallback' && (
            <span className="text-[9px] font-bold uppercase text-gray-500 bg-gray-100 border border-gray-200 px-1.5 py-0.5 rounded">
              No matrix row
            </span>
          )}
        </div>
      </div>

      {/* Total, then who got what before any tax/commission is taken out — the number the rest
          of this panel breaks down. tot.base (vendor's gross service+instant base) + marginGross
          (admin's gross margin) always reconstructs the grand total paid, since every rupee is
          either the vendor's base or the platform's margin on top of it. */}
      <div className="bg-gradient-to-r from-slate-50 to-slate-100 border border-slate-200 rounded-lg p-2.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-slate-500 font-semibold">Total (Service{isInstant ? ' + Instant Fee' : ''})</span>
          <span className="font-bold text-slate-900 tabular-nums">{money(round2((tot.base || 0) + serviceMarginGross))}</span>
        </div>
        <div className="flex justify-between items-center text-[11px] mt-1 pt-1 border-t border-slate-200">
          <span className="text-slate-500">↳ Vendor got (gross)</span>
          <span className="font-semibold text-gray-800 tabular-nums">{money(tot.base)}</span>
        </div>
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-slate-500">↳ Admin got (gross)</span>
          <span className="font-semibold text-gray-800 tabular-nums">{money(serviceMarginGross)}</span>
        </div>
      </div>

      {/* Who paid what — the headline answer */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-red-50 border border-red-100 rounded-lg p-2">
          <p className="text-[9px] uppercase font-bold text-red-400">Vendor Tax Paid</p>
          <p className="text-sm font-bold text-red-700 tabular-nums mt-0.5">{money(vendor.taxPaid)}</p>
          <p className="text-[9px] text-red-400 mt-px">SGST + CGST</p>
        </div>
        <div className="bg-orange-50 border border-orange-100 rounded-lg p-2">
          <p className="text-[9px] uppercase font-bold text-orange-400">Admin Tax Paid</p>
          <p className="text-sm font-bold text-orange-700 tabular-nums mt-0.5">{money(admin.taxPaid)}</p>
          <p className="text-[9px] text-orange-400 mt-px">GST {pct(rates.gstPercentage)} on margin</p>
        </div>
        <div className="bg-slate-100 border border-slate-200 rounded-lg p-2">
          <p className="text-[9px] uppercase font-bold text-slate-500">Total Tax</p>
          <p className="text-sm font-bold text-slate-800 tabular-nums mt-0.5">{money(totalTax)}</p>
          <p className="text-[9px] text-slate-400 mt-px">Both sides</p>
        </div>
      </div>

      {/* Vendor side */}
      <div className="bg-white border border-gray-200 rounded-lg p-2.5 space-y-1.5 text-[11px]">
        <p className="text-[9px] uppercase font-bold text-gray-400 tracking-wide">Vendor Side</p>

        <div className="flex justify-between items-center">
          <span className="text-gray-600 font-medium">Service payout base</span>
          <span className="font-bold text-gray-900 tabular-nums">{money(svc.base)}</span>
        </div>
        {/* inst.base > 0 (not just isInstant) — a breakdown derived from a VendorBill (see
            deriveBreakdownFromBill above) doesn't know the service-vs-instant split within the
            vendor's own payout, so it reports the whole thing as one combined "service" bucket
            with instant.base left at 0. Gating on the real value instead of the flag alone avoids
            showing a fabricated "Instant share base: ₹0" next to the real combined total above. */}
        {isInstant && inst.base > 0 && (
          <div className="flex justify-between items-center">
            <span className="text-gray-600 font-medium">
              Instant share base
              <span className="ml-1 text-[9px] font-bold text-amber-700 bg-amber-100 px-1 rounded">TAXED</span>
            </span>
            <span className="font-bold text-gray-900 tabular-nums">{money(inst.base)}</span>
          </div>
        )}
        <div className="flex justify-between items-center border-t border-gray-100 pt-1.5">
          <span className="text-gray-700 font-semibold">Gross base</span>
          <span className="font-bold text-gray-900 tabular-nums">{money(tot.base)}</span>
        </div>

        <div className="pl-2 space-y-1 border-l-2 border-gray-100 ml-0.5 pt-0.5">
          <DeductionRow label="SGST" rate={rates.sgstPercentage} amount={tot.sgst} />
          <DeductionRow label="CGST" rate={rates.cgstPercentage} amount={tot.cgst} />
          <DeductionRow label="Platform commission" rate={rates.platformCommissionPercentage} amount={tot.platformCommission} />
          <DeductionRow label={`Level commission (${vendorLevel || 'L3'})`} rate={rates.levelCommissionPercentage} amount={tot.levelCommission} />
        </div>

        {vendor.partsPayout > 0 && (
          <div className="flex justify-between items-center">
            <span className="text-gray-500">+ Parts (at cost, untaxed)</span>
            <span className="font-semibold text-gray-800 tabular-nums">{money(vendor.partsPayout)}</span>
          </div>
        )}

        <div className="flex justify-between items-center border-t border-gray-200 pt-1.5">
          <span className="font-bold text-gray-800">Net vendor payout</span>
          <span className="font-bold text-green-700 tabular-nums text-xs">{money(vendor.netPayout)}</span>
        </div>

        {/* A promo code's cost is split 50/50 with the vendor's own payout (see
            Booking.promoAdminShare's doc comment) — deducted AFTER tax, from the net figure just
            above, never from the pre-tax base. taxBreakdown itself is never promo-adjusted (it's
            the frozen pre-discount settlement snapshot), so this is shown as its own explicit
            step here rather than silently baked into "Net vendor payout" above. */}
        {promoVendorShare > 0 && (
          <>
            <div className="flex justify-between items-center pt-1">
              <span className="text-red-500 font-medium">
                Promo Discount{promoCode ? ` (${promoCode})` : ''} · 50% share
              </span>
              <span className="font-semibold text-red-600 tabular-nums">-{money(promoVendorShare)}</span>
            </div>
            <div className="flex justify-between items-center border-t border-gray-200 pt-1.5">
              <span className="font-bold text-gray-800">Final Vendor Earning</span>
              <span className="font-bold text-green-700 tabular-nums text-xs">{money(round2(vendor.netPayout - promoVendorShare))}</span>
            </div>
          </>
        )}
      </div>

      {/* Admin side */}
      <div className="bg-white border border-gray-200 rounded-lg p-2.5 space-y-1.5 text-[11px]">
        <p className="text-[9px] uppercase font-bold text-gray-400 tracking-wide">Admin Side</p>

        {isInstant && instantMarkup && instantMarkup.total > 0 && (
          <div className="flex justify-between items-center">
            <span className="text-gray-600 font-medium">
              Instant fee share
              <span className="ml-1 text-[9px] font-bold text-amber-700 bg-amber-100 px-1 rounded">TAXED</span>
            </span>
            <span className="font-bold text-gray-900 tabular-nums">{money(instantMarkup.adminGross)}</span>
          </div>
        )}
        <div className="flex justify-between items-center border-t border-gray-100 pt-1.5">
          <span className="text-gray-700 font-semibold">Platform margin (gross)</span>
          <span className="font-bold text-gray-900 tabular-nums">{money(serviceMarginGross)}</span>
        </div>
        <div className="pl-2 space-y-1 border-l-2 border-gray-100 ml-0.5">
          <DeductionRow label="GST on own margin" rate={rates.gstPercentage} amount={admin.gstOnMargin} />
        </div>
        <div className="flex justify-between items-center border-t border-gray-100 pt-1.5">
          <span className="font-bold text-gray-800">Net margin</span>
          <span className="font-bold text-gray-900 tabular-nums">{money(round2((admin.marginNet || 0) - commissionInMargin))}</span>
        </div>
        {/* Vendor commission is added LAST, after GST — no GST is charged on it. */}
        {commissionInMargin > 0 && (
          <>
            <div className="flex justify-between items-center">
              <span className="text-gray-600 font-medium">
                + Platform commission
                {rates.platformCommissionPercentage != null && <span className="ml-1 text-[9px] font-bold text-gray-400 bg-gray-100 px-1 py-px rounded">{pct(rates.platformCommissionPercentage)}</span>}
              </span>
              <span className="font-bold text-gray-900 tabular-nums">{money(tot.platformCommission)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600 font-medium">
                + Level commission ({vendorLevel || 'L3'})
                {rates.levelCommissionPercentage != null && <span className="ml-1 text-[9px] font-bold text-gray-400 bg-gray-100 px-1 py-px rounded">{pct(rates.levelCommissionPercentage)}</span>}
              </span>
              <span className="font-bold text-gray-900 tabular-nums">{money(tot.levelCommission)}</span>
            </div>
            <div className="flex justify-between items-center border-t border-gray-100 pt-1.5">
              <span className="font-bold text-gray-800">Total admin profit</span>
              <span className="font-bold text-gray-900 tabular-nums">{money(admin.marginNet)}</span>
            </div>
          </>
        )}

        {/* Same promo split as the vendor side, deducted after admin's own margin-GST — this is
            the exact deduction that lands as booking.platformProfit, admin's true final take-home. */}
        {promoAdminShare > 0 && (
          <>
            <div className="flex justify-between items-center pt-1">
              <span className="text-red-500 font-medium">
                Promo Discount{promoCode ? ` (${promoCode})` : ''} · 50% share
              </span>
              <span className="font-semibold text-red-600 tabular-nums">-{money(promoAdminShare)}</span>
            </div>
            <div className="flex justify-between items-center border-t border-gray-200 pt-1.5">
              <span className="font-bold text-gray-800">Final Admin Profit</span>
              <span className="font-bold text-gray-900 tabular-nums text-xs">{money(round2(admin.marginNet - promoAdminShare))}</span>
            </div>
          </>
        )}

        <div className="border-t border-dashed border-gray-200 pt-1.5 space-y-1">
          <div className="flex justify-between items-center">
            <span className="text-gray-500">Commission collected from vendor</span>
            <span className="font-semibold text-gray-800 tabular-nums">{money(admin.commissionCollected)}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-gray-500">Tax withheld from vendor</span>
            <span className="font-semibold text-gray-800 tabular-nums">{money(admin.taxCollectedFromVendor)}</span>
          </div>
          <p className="text-[9px] text-gray-400 leading-snug pt-0.5">
            Withheld tax is the vendor&apos;s own liability, collected by the platform for remittance —
            it is not platform profit.
          </p>
        </div>
      </div>

    </div>
  );
};

const BookingDetails = () => {
  // Roles & Permissions: this page opens from every booking list, so each button follows its own right
  const { can } = useAdminRole();
  const canManage = can('bookings_all', 'edit');
  const canTrack = can('bookings_tracking', 'view');
  const canAssignVendor = ['bookings_all', 'vendors_manual', 'bookings_reassign'].some((p) => can(p, 'assign'));
  const canReschedule = can('bookings_all', 'edit');
  const canCancel = ['bookings_all', 'bookings_reassign'].some((p) => can(p, 'refund'));
  const canDecideCancel = can('bookings_all', 'approve');
  const { id } = useParams();
  const navigate = useNavigate();
  const [booking, setBooking] = useState(null);
  const [reviewingVendorQr, setReviewingVendorQr] = useState(false);
  const [loading, setLoading] = useState(true);
  const [paintingWorkPlan, setPaintingWorkPlan] = useState({ estimatedWorkDays: '', numberOfPainters: '' });
  const [savingPaintingWorkPlan, setSavingPaintingWorkPlan] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [lightboxImg, setLightboxImg] = useState(null);
  // Same company/tax config the customer's own invoice download reads (Admin → Settings →
  // Financial Configuration) — see the fetch effect below and downloadInvoice's own comments for
  // why every field here has a fallback (an invoice must still render something sane even before
  // an admin has ever filled these in).
  const [companyDetails, setCompanyDetails] = useState({});

  useEffect(() => {
    configService.getSettings().then((result) => {
      const settings = result?.settings;
      if (!settings) return;
      setCompanyDetails({
        companyName: settings.companyName || 'Doormeeets',
        companyGSTIN: settings.companyGSTIN || '',
        companyPAN: settings.companyPAN || '',
        companyAddress: settings.companyAddress || '',
        companyCity: settings.companyCity || '',
        companyState: settings.companyState || '',
        companyPincode: settings.companyPincode || '',
        companyPhone: settings.companyPhone || '',
        companyEmail: settings.companyEmail || '',
        companyCIN: settings.companyCIN || '',
        companyWebsite: settings.companyWebsite || '',
        vendorCgstPercentage: settings.vendorCgstPercentage || 2.5,
        vendorSgstPercentage: settings.vendorSgstPercentage || 2.5,
        platformGstPercentage: settings.serviceGstPercentage ?? 18,
        sacCode: (settings.sacCode !== undefined && settings.sacCode !== null) ? settings.sacCode : '998599',
        platformSacCode: settings.platformSacCode || '999799',
        invoicePrefix: settings.invoicePrefix || 'INV',
        partnerInvoicePrefix: settings.partnerInvoicePrefix || 'PART',
        invoiceTitle: settings.invoiceTitle || 'Convenience and Platform Fee',
        partnerInvoiceTitle: settings.partnerInvoiceTitle || 'Service Charges',
        companyLogo: settings.companyLogo || '',
        companySignature: settings.companySignature || '',
        // Vendor's flat rupee cut of the instant-booking fee (Settings → Financial Configuration)
        // — invoiceGenerator.js needs this to fold the fee's admin/vendor shares into each
        // page's Gross Amount instead of leaving them buried, unlabeled, inside a blended total.
        instantBookingVendorShare: settings.instantBookingVendorShare ?? 50
      });
    }).catch(() => { });
  }, []);

  // downloadInvoice reads `booking.bill` — this page's own fetch instead populates
  // `booking.vendorBill` (see the "Vendor Bill & Extra Services" card above), so it's aliased
  // here rather than duplicating the whole generator's field-reading logic under a second name.
  const handleDownloadInvoice = () => {
    downloadInvoice({ ...booking, bill: booking.vendorBill || booking.bill, taxBreakdown: getEffectiveBreakdown(booking) }, companyDetails);
  };

  // Assign Vendor States
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [vendors, setVendors] = useState([]);
  const [vendorsLoading, setVendorsLoading] = useState(false);
  const [vendorSearch, setVendorSearch] = useState('');
  const [selectedZoneFilter, setSelectedZoneFilter] = useState('booking_zone');
  const [assigning, setAssigning] = useState(false);
  const [penaltyAmount, setPenaltyAmount] = useState('');
  const [penaltyReason, setPenaltyReason] = useState('');
  const [broadcasting, setBroadcasting] = useState(false);
  const [revisitPayout, setRevisitPayout] = useState('');
  const [revisitResponseRequired, setRevisitResponseRequired] = useState(true);
  const [showCreateRevisitModal, setShowCreateRevisitModal] = useState(false);
  const [revisitEligibility, setRevisitEligibility] = useState(null);
  const [creatingRevisit, setCreatingRevisit] = useState(false);
  const [uploadingRevisitPhotos, setUploadingRevisitPhotos] = useState(false);
  const [revisitForm, setRevisitForm] = useState({
    bookedItemId: '', date: '', slot: null, vendorId: '', payout: 0,
    vendorResponseRequired: true, reason: '', description: '', photos: []
  });

  const fetchVendors = async (categoryId, scopeToBooking = true) => {
    try {
      setVendorsLoading(true);
      const params = { limit: 1000 };
      if (categoryId) {
        params.categoryId = categoryId;
      }
      // Scoping by booking makes the server drop vendors who don't cover every sub-service on
      // this booking — the same rule auto-dispatch uses, so the list can't offer someone the
      // assign call would then reject.
      if (scopeToBooking) params.bookingId = id;
      const res = await adminVendorService.getAllVendors(params);
      if (res.success) {
        setVendors(res.data || []);
      }
    } catch (err) {
      console.error('Error fetching vendors:', err);
      toast.error('Failed to load vendors list');
    } finally {
      setVendorsLoading(false);
    }
  };

  // The current partner already accepted (not just offered) — replacing them can carry a penalty.
  const currentPartnerAccepted = !!(booking?.vendorId && booking?.acceptedAt &&
    ['accepted', 'confirmed', 'assigned', 'journey_started', 'awaiting_payment'].includes(booking.status));
  const currentPartnerName = booking?.vendorId?.businessName || booking?.vendorId?.name || 'the current partner';
  const currentHolderId = String(booking?.vendorId?._id || booking?.vendorId || '');

  const handleOpenAssignModal = () => {
    setPenaltyAmount('');
    setPenaltyReason('');
    setSelectedZoneFilter('booking_zone');
    setRevisitPayout(booking?.revisit?.vendorPayout ?? 0);
    setRevisitResponseRequired(booking?.revisit?.vendorResponseRequired !== false);
    const categoryId = booking?.categoryId?._id || booking?.categoryId;
    fetchVendors(categoryId);
    setShowAssignModal(true);
  };

  // Admin reschedule (date / time change, no approval step)
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [reschedForm, setReschedForm] = useState({ date: '', slot: null, reason: '' });
  const [reschedSlots, setReschedSlots] = useState([]);
  const [reschedSlotsLoading, setReschedSlotsLoading] = useState(false);

  // Local calendar date as YYYY-MM-DD (toISOString would shift it by the UTC offset).
  const toLocalDateInput = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };

  const loadReschedSlots = async (date) => {
    if (!date) return;
    try {
      setReschedSlotsLoading(true);
      const res = await adminBookingService.getRescheduleSlots(id, date);
      setReschedSlots(res.success ? (res.data?.slots || []) : []);
    } catch (err) {
      setReschedSlots([]);
      toast.error(err.message || 'Failed to load time slots');
    } finally {
      setReschedSlotsLoading(false);
    }
  };

  const handleOpenReschedule = () => {
    const date = toLocalDateInput(booking?.scheduledDate || new Date());
    setReschedForm({ date, slot: null, reason: '' });
    setReschedSlots([]);
    setShowRescheduleModal(true);
    loadReschedSlots(date);
  };

  const loadCreateRevisitSlots = async (date, vendorId, bookedItemId) => {
    if (!date || !vendorId) {
      setReschedSlots([]);
      return;
    }
    try {
      setReschedSlotsLoading(true);
      const res = await adminBookingService.getRevisitSlots(id, { date, vendorId, bookedItemId: bookedItemId || undefined });
      setReschedSlots(res.success ? (res.data?.slots || []).filter((slot) => slot.available !== false) : []);
    } catch (err) {
      setReschedSlots([]);
      toast.error(err.message || 'Failed to load revisit slots');
    } finally {
      setReschedSlotsLoading(false);
    }
  };

  const loadRevisitEligibility = async (bookedItemId) => {
    const result = await adminBookingService.getRevisitEligibility(id, bookedItemId);
    setRevisitEligibility(result);
    return result;
  };

  const handleOpenCreateRevisit = async () => {
    try {
      const itemIds = (booking?.bookedItems || []).map((item) => String(item._id || '')).filter(Boolean);
      const checks = itemIds.length > 1
        ? await Promise.all(itemIds.map((itemId) => adminBookingService.getRevisitEligibility(id, itemId)))
        : [await adminBookingService.getRevisitEligibility(id, itemIds[0] || undefined)];
      const eligibleIndex = checks.findIndex((result) => result.eligible);
      const eligibility = eligibleIndex >= 0 ? checks[eligibleIndex] : checks[0];
      const firstItemId = eligibleIndex >= 0 ? (itemIds[eligibleIndex] || '') : (itemIds[0] || '');
      setRevisitEligibility(eligibility);
      if (!eligibility.eligible) {
        toast.error(eligibility.message || 'Revisit is not available for this service.');
        return;
      }
      const today = toLocalDateInput(new Date());
      setRevisitForm({
        bookedItemId: firstItemId,
        date: today,
        slot: null,
        vendorId: String(booking?.vendorId?._id || booking?.vendorId || ''),
        payout: eligibility.policy?.sameVendorPayout || 0,
        vendorResponseRequired: eligibility.policy?.vendorResponseRequired !== false,
        reason: '', description: '', photos: []
      });
      const originalVendorId = String(booking?.vendorId?._id || booking?.vendorId || '');
      await Promise.all([loadCreateRevisitSlots(today, originalVendorId, firstItemId), fetchVendors(booking?.categoryId?._id || booking?.categoryId, false)]);
      setShowCreateRevisitModal(true);
    } catch (err) {
      toast.error(err.message || 'Failed to check revisit availability.');
    }
  };

  const changeRevisitItem = async (bookedItemId) => {
    try {
      const eligibility = await loadRevisitEligibility(bookedItemId);
      setRevisitForm((form) => ({
        ...form,
        bookedItemId,
        payout: eligibility.policy?.sameVendorPayout || 0,
        vendorResponseRequired: eligibility.policy?.vendorResponseRequired !== false
      }));
      await loadCreateRevisitSlots(revisitForm.date, revisitForm.vendorId, bookedItemId);
    } catch (err) {
      toast.error(err.message || 'Failed to check this service.');
    }
  };

  const handleRevisitPhotos = async (event) => {
    const remaining = 5 - revisitForm.photos.length;
    const files = Array.from(event.target.files || []).slice(0, remaining);
    event.target.value = '';
    if (!files.length) return;
    try {
      setUploadingRevisitPhotos(true);
      const { uploadToCloudinary } = await import('../../../../utils/cloudinaryUpload');
      const urls = await Promise.all(files.map((file) => uploadToCloudinary(file, 'revisit-requests')));
      setRevisitForm((form) => ({ ...form, photos: [...form.photos, ...urls].slice(0, 5) }));
    } catch (err) {
      toast.error(err.message || 'Photo upload failed.');
    } finally {
      setUploadingRevisitPhotos(false);
    }
  };

  const submitCreateRevisit = async (forceSlot = false) => {
    if (!revisitForm.date || !revisitForm.slot || !revisitForm.vendorId) {
      toast.error('Date, time slot and vendor are required.');
      return;
    }
    try {
      setCreatingRevisit(true);
      const result = await adminBookingService.createRevisit(id, {
        bookedItemId: revisitForm.bookedItemId || undefined,
        scheduledDate: revisitForm.date,
        scheduledTime: revisitForm.slot.display,
        timeSlot: { start: revisitForm.slot.start, end: revisitForm.slot.end },
        vendorId: revisitForm.vendorId,
        vendorPayout: Math.max(0, Number(revisitForm.payout) || 0),
        vendorResponseRequired: revisitForm.vendorResponseRequired,
        reason: revisitForm.reason,
        description: revisitForm.description,
        photos: revisitForm.photos,
        forceSlot
      });
      toast.success(result.message || 'Revisit created.');
      setShowCreateRevisitModal(false);
      navigate(`/admin/bookings/${result.data?._id}`);
    } catch (err) {
      if (err.code === 'VENDOR_SLOT_CONFLICT' && window.confirm(`${err.message}\n\nCreate this revisit anyway?`)) {
        setCreatingRevisit(false);
        return submitCreateRevisit(true);
      }
      toast.error(err.message || 'Failed to create revisit.');
    } finally {
      setCreatingRevisit(false);
    }
  };

  const submitReschedule = async (force = false) => {
    if (!reschedForm.date || !reschedForm.slot) {
      toast.error('Please choose a new date and a time slot');
      return;
    }
    try {
      setRescheduling(true);
      const res = await adminBookingService.rescheduleBooking(id, {
        scheduledDate: reschedForm.date,
        scheduledTime: reschedForm.slot.display,
        timeSlot: { start: reschedForm.slot.start, end: reschedForm.slot.end },
        reason: reschedForm.reason,
        force
      });
      if (res.success) {
        toast.success(res.message || 'Booking rescheduled');
        setShowRescheduleModal(false);
        fetchBookingDetails();
      } else {
        toast.error(res.message || 'Failed to reschedule');
      }
    } catch (err) {
      if (err.code === 'VENDOR_SLOT_CONFLICT') {
        if (window.confirm(`${err.message}\n\nReschedule anyway?`)) {
          setRescheduling(false);
          return submitReschedule(true);
        }
      } else {
        toast.error(err.message || 'Error rescheduling booking');
      }
    } finally {
      setRescheduling(false);
    }
  };

  const handleBroadcastToZone = async () => {
    // A partner who already accepted: re-broadcast takes the job off them (same penalty / lead-fee
    // rules as Replace Partner) and offers it to every eligible partner in this booking's zone only.
    const penalty = currentPartnerAccepted ? Math.max(0, Number(penaltyAmount) || 0) : 0;
    const msg = currentPartnerAccepted
      ? `Broadcast this booking to ALL eligible partners in ${bookingZoneName || 'its zone'}, taking it away from ${currentPartnerName}?` +
        (penalty > 0 ? ` ₹${penalty} penalty will be deducted from their wallet.` : ' No penalty will be charged.') +
        ' Their frozen lead fee is returned. The first partner to accept gets the job.'
      : 'Send this booking to ALL eligible vendors in its zone? The first vendor to accept gets the job.';
    if (!window.confirm(msg)) return;
    try {
      setBroadcasting(true);
      const res = await adminBookingService.broadcastToZone(id, currentPartnerAccepted ? { penaltyAmount: penalty, penaltyReason: penaltyReason.trim() } : {});
      if (res.success) {
        toast.success(res.message || 'Broadcast sent to zone vendors.');
        setShowAssignModal(false);
        fetchBookingDetails();
      } else {
        toast.error(res.message || 'Failed to broadcast');
      }
    } catch (err) {
      toast.error(err.message || 'Error broadcasting booking');
    } finally {
      setBroadcasting(false);
    }
  };

  const handleAssignVendor = async (vendorId, forceSlot = false) => {
    const penalty = currentPartnerAccepted ? Math.max(0, Number(penaltyAmount) || 0) : 0;
    if (currentPartnerAccepted && booking?.bookingKind !== 'revisit') {
      const msg = `Replace ${currentPartnerName} on this booking?` +
        (penalty > 0
          ? ` ₹${penalty} penalty will be deducted from ${currentPartnerName}'s wallet.`
          : ' No penalty will be charged.') +
        ' Their frozen lead fee is returned.';
      if (!window.confirm(msg)) return;
    }
    try {
      setAssigning(true);
      const res = booking?.bookingKind === 'revisit'
        ? await adminBookingService.assignRevisitVendor(id, {
            vendorId,
            vendorPayout: Math.max(0, Number(revisitPayout) || 0),
            vendorResponseRequired: revisitResponseRequired,
            forceSlot
          })
        : await adminBookingService.assignVendor(id, vendorId, currentPartnerAccepted ? { penaltyAmount: penalty, penaltyReason: penaltyReason.trim() } : {});
      if (res.success) {
        toast.success(res.message || 'Vendor assigned successfully. Waiting for vendor response.');
        setShowAssignModal(false);
        fetchBookingDetails();
      } else {
        toast.error(res.message || 'Failed to assign vendor');
      }
    } catch (err) {
      console.error('Error assigning vendor:', err);
      if (booking?.bookingKind === 'revisit' && err.code === 'VENDOR_SLOT_CONFLICT' && window.confirm(`${err.message}\n\nAssign this vendor anyway?`)) {
        setAssigning(false);
        return handleAssignVendor(vendorId, true);
      }
      toast.error(err.message || 'Error assigning vendor');
    } finally {
      setAssigning(false);
    }
  };

  // Zone identification for booking
  const bookingZone = booking?.zoneId;
  const bookingZoneId = bookingZone?._id ? String(bookingZone._id) : (bookingZone ? String(bookingZone) : '');
  const bookingZoneName = bookingZone?.name || (booking?.address?.addressLine1?.toLowerCase().includes('kudwa') ? 'Kudwa, Gondia' : '');

  // Helper to extract clean zone names from a vendor
  const getVendorZoneNames = (v) => {
    const names = [];
    if (v.zoneId?.name) names.push(v.zoneId.name);
    if (Array.isArray(v.zoneIds)) {
      v.zoneIds.forEach(z => {
        const name = z?.name || (typeof z === 'string' ? '' : '');
        if (name && !names.includes(name)) names.push(name);
      });
    }
    if (names.length > 0) return names.join(', ');
    if (v.address?.city && v.address.city.toLowerCase() !== 'city') return v.address.city;
    return '';
  };

  // Helper to check if vendor belongs to target zone
  const isVendorInZone = (vendor, targetZId, targetZName) => {
    if (!targetZId && !targetZName) return false;

    // 1. Check primary zoneId
    const vPrimaryId = String(vendor.zoneId?._id || vendor.zoneId || '');
    if (targetZId && vPrimaryId === String(targetZId)) return true;

    const vPrimaryName = (vendor.zoneId?.name || '').trim().toLowerCase();
    if (targetZName && vPrimaryName && vPrimaryName === targetZName.trim().toLowerCase()) return true;

    // 2. Check multiple zoneIds array
    if (Array.isArray(vendor.zoneIds)) {
      for (const z of vendor.zoneIds) {
        const zid = String(z?._id || z || '');
        if (targetZId && zid === String(targetZId)) return true;
        const zname = (z?.name || '').trim().toLowerCase();
        if (targetZName && zname && zname === targetZName.trim().toLowerCase()) return true;
      }
    }

    // 3. Fallback: Address text contains zone keyword (e.g. "Kudwa")
    if (targetZName) {
      const keyword = targetZName.split(',')[0].trim().toLowerCase();
      const fullAddr = `${vendor.address?.fullAddress || ''} ${vendor.address?.addressLine1 || ''} ${vendor.address?.city || ''}`.toLowerCase();
      if (keyword && fullAddr.includes(keyword)) return true;
    }

    return false;
  };

  // Available unique zones from vendors list + booking zone
  const availableZones = useMemo(() => {
    const zoneMap = new Map();
    if (bookingZoneId && bookingZoneName) {
      zoneMap.set(bookingZoneId, bookingZoneName);
    }
    vendors.forEach(v => {
      if (v.zoneId?.name) {
        zoneMap.set(String(v.zoneId._id || v.zoneId), v.zoneId.name);
      }
      if (Array.isArray(v.zoneIds)) {
        v.zoneIds.forEach(z => {
          if (z?.name) {
            zoneMap.set(String(z._id || z), z.name);
          }
        });
      }
    });
    return Array.from(zoneMap.entries()).map(([zid, name]) => ({ id: zid, name }));
  }, [vendors, bookingZoneId, bookingZoneName]);

  const filteredVendors = vendors.filter(v => {
    const term = vendorSearch.toLowerCase();
    return (
      (v.name || '').toLowerCase().includes(term) ||
      (v.businessName || '').toLowerCase().includes(term) ||
      (v.phone || '').toLowerCase().includes(term) ||
      getVendorZoneNames(v).toLowerCase().includes(term)
    );
  });

  // Target zone for the "Nearby/Zone Vendors" column
  const activeFilterZoneId = selectedZoneFilter === 'booking_zone' ? bookingZoneId : (selectedZoneFilter === 'all' ? '' : selectedZoneFilter);
  const activeFilterZoneName = selectedZoneFilter === 'booking_zone' 
    ? bookingZoneName 
    : (availableZones.find(z => z.id === selectedZoneFilter)?.name || (selectedZoneFilter === 'all' ? 'All Zones' : ''));

  const nearbyVendors = useMemo(() => {
    if (selectedZoneFilter === 'all') {
      return filteredVendors;
    }
    return filteredVendors.filter(v => isVendorInZone(v, activeFilterZoneId, activeFilterZoneName));
  }, [filteredVendors, selectedZoneFilter, activeFilterZoneId, activeFilterZoneName]);

  const fetchBookingDetails = async () => {
    try {
      setLoading(true);
      const res = await adminBookingService.getBookingById(id);
      if (res.success) {
        setBooking(res.data);
        setPaintingWorkPlan({
          estimatedWorkDays: res.data?.paintingWorkPlan?.estimatedWorkDays || '',
          numberOfPainters: res.data?.paintingWorkPlan?.numberOfPainters || ''
        });
      } else {
        toast.error(res.message || 'Failed to load booking details');
      }
    } catch (error) {
      console.error('Error loading booking:', error);
      toast.error(error.message || 'Error fetching booking details');
    } finally {
      setLoading(false);
    }
  };

  const reviewVendorQrPayment = async (action) => {
    const reason = action === 'reject' ? (window.prompt('Reason for rejecting this payment?') || '') : '';
    if (action === 'reject' && !reason.trim()) return;
    try {
      setReviewingVendorQr(true);
      const result = await adminBookingService.reviewVendorQrPayment(id, action, reason);
      toast.success(result.message || 'Payment updated');
      await fetchBookingDetails();
    } catch (error) {
      toast.error(error?.message || 'Could not review vendor QR payment');
    } finally {
      setReviewingVendorQr(false);
    }
  };

  const handleSavePaintingWorkPlan = async (event) => {
    event.preventDefault();
    const estimatedWorkDays = Number(paintingWorkPlan.estimatedWorkDays);
    const numberOfPainters = Number(paintingWorkPlan.numberOfPainters);
    if (!Number.isInteger(estimatedWorkDays) || estimatedWorkDays < 1 || estimatedWorkDays > 365) {
      toast.error('Enter work days between 1 and 365');
      return;
    }
    if (!Number.isInteger(numberOfPainters) || numberOfPainters < 1 || numberOfPainters > 100) {
      toast.error('Enter number of painters between 1 and 100');
      return;
    }
    try {
      setSavingPaintingWorkPlan(true);
      const res = await adminBookingService.updatePaintingWorkPlan(id, { estimatedWorkDays, numberOfPainters });
      toast.success(res.message || 'Painting work plan saved');
      await fetchBookingDetails();
    } catch (error) {
      toast.error(error.message || 'Failed to save painting work plan');
    } finally {
      setSavingPaintingWorkPlan(false);
    }
  };

  const socket = useSocket();

  useEffect(() => {
    fetchBookingDetails();

    const handleRefresh = () => fetchBookingDetails();
    window.addEventListener('adminBookingUpdated', handleRefresh);
    window.addEventListener('focus', handleRefresh);

    if (socket) {
      socket.emit('join_booking', { bookingId: id });
      socket.on('booking_updated', handleRefresh);
      socket.on('booking_accepted', handleRefresh);
      socket.on('admin_booking_accepted', handleRefresh);
      socket.on('admin_booking_requested', handleRefresh);
      socket.on('admin_booking_rejected', handleRefresh);
    }

    return () => {
      window.removeEventListener('adminBookingUpdated', handleRefresh);
      window.removeEventListener('focus', handleRefresh);
      if (socket) {
        socket.emit('leave_booking', { bookingId: id });
        socket.off('booking_updated', handleRefresh);
        socket.off('booking_accepted', handleRefresh);
        socket.off('admin_booking_accepted', handleRefresh);
        socket.off('admin_booking_requested', handleRefresh);
        socket.off('admin_booking_rejected', handleRefresh);
      }
    };
  }, [id, socket]);

  const handleCancelBooking = async () => {
    if (!cancelReason.trim()) {
      toast.error('Please enter a cancellation reason');
      return;
    }
    try {
      setCancelling(true);
      const res = await adminBookingService.cancelBooking(id, cancelReason);
      if (res.success) {
        toast.success('Booking cancelled successfully');
        setShowCancelModal(false);
        fetchBookingDetails();
      } else {
        toast.error(res.message || 'Failed to cancel booking');
      }
    } catch (error) {
      console.error('Error cancelling booking:', error);
      toast.error(error.message || 'Error cancelling booking');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-500"></div>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="bg-white rounded-xl p-8 text-center border border-gray-100 shadow-sm">
        <FiXCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
        <h3 className="text-lg font-bold text-gray-800 mb-2">Booking Not Found</h3>
        <p className="text-gray-500 text-sm mb-6">The requested booking does not exist or you do not have permission to view it.</p>
        <button
          onClick={() => navigate('/admin/bookings')}
          className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-lg text-xs transition-colors"
        >
          Go Back to Bookings
        </button>
      </div>
    );
  }

  // Vendor-added extras only. The bill's own totalAddonCharge is the authoritative figure —
  // it is built from the add-on lines alone (vendorServiceBase + its GST + parts), whereas
  // booking.extraChargesTotal is rewritten by the cash-collection flow from whatever line items
  // the vendor app posts, and that payload includes the ORIGINAL service line. On a cash job it
  // therefore equals the whole grand total, so this row used to read "+ Extra/Add-on Services:
  // ₹667" on a booking whose add-on was ₹289. Once a bill exists it is trusted absolutely (even
  // at 0), exactly as every other figure in the Pricing & Settlement card already does.
  const addonChargeTotal = booking.vendorBill
    ? (booking.vendorBill.totalAddonCharge || 0)
    : (booking.extraChargesTotal || 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6 w-full"
    >
      {booking.cancelRequestStatus === 'pending' && (
        <div className="bg-red-50 border-2 border-red-200 rounded-xl p-5 shadow-sm space-y-3">
          <div className="flex items-start gap-3">
            <FiAlertTriangle className="w-6 h-6 text-red-650 shrink-0 mt-0.5" />
            <div className="flex-1">
              <h4 className="font-extrabold text-red-750 text-sm uppercase tracking-wide">{booking.cancelRequestedBy === 'vendor' ? 'Vendor' : 'User'} Cancellation Request Pending</h4>
              <p className="text-xs text-red-650 font-semibold mt-1">
                {booking.cancelRequestedBy === 'vendor' ? 'The assigned vendor has requested to cancel this booking.' : 'The customer has requested cancellation for this paid booking.'}
              </p>
              <div className="mt-2 text-xs text-gray-700 bg-white p-3 rounded-lg border border-red-100/50">
                <span className="font-bold text-gray-500 uppercase block text-[9px] mb-1">Reason provided by {booking.cancelRequestedBy === 'vendor' ? 'Vendor' : 'User'}:</span>
                <p className="font-medium text-gray-800">{booking.cancelRequestReason || 'No reason specified'}</p>
              </div>
            </div>
          </div>
          {canDecideCancel && <div className="flex gap-2 justify-end text-xs font-bold pt-1">
            <button
              onClick={async () => {
                const confirmed = window.confirm('Are you sure you want to reject this cancellation request? This will keep the booking assigned to the vendor.');
                if (!confirmed) return;
                toast.loading('Processing request...', { id: 'admin-cancel-action' });
                try {
                  const res = await adminBookingService.rejectCancelBooking(id);
                  toast.dismiss('admin-cancel-action');
                  if (res.success) {
                    toast.success('Cancellation request rejected successfully');
                    fetchBookingDetails();
                  } else {
                    toast.error(res.message || 'Failed to reject request');
                  }
                } catch (err) {
                  toast.dismiss('admin-cancel-action');
                  toast.error(err.message || 'Error processing request');
                }
              }}
              className="px-4 py-2 border border-gray-200 hover:bg-gray-50 text-gray-600 rounded-lg transition-colors"
            >
              Reject Request
            </button>
            <button
              onClick={async () => {
                const confirmed = window.confirm('Are you sure you want to approve this cancellation request?');
                if (!confirmed) return;
                toast.loading('Processing request...', { id: 'admin-cancel-action' });
                try {
                  const res = await adminBookingService.approveCancelBooking(id);
                  toast.dismiss('admin-cancel-action');
                  if (res.success) {
                    toast.success('Cancellation request approved and booking cancelled');
                    fetchBookingDetails();
                  } else {
                    toast.error(res.message || 'Failed to approve request');
                  }
                } catch (err) {
                  toast.dismiss('admin-cancel-action');
                  toast.error(err.message || 'Error processing request');
                }
              }}
              className="px-4 py-2 bg-red-650 hover:bg-red-750 text-white rounded-lg transition-colors shadow-sm"
            >
              Approve Request
            </button>
          </div>}
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-xl shadow-sm border border-gray-100">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/admin/bookings')}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors border border-gray-200"
          >
            <FiArrowLeft className="w-4 h-4 text-gray-600" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-gray-800">
                Booking Details
              </h2>
              {/* shortReference predates bookingNumber itself becoming short (see Booking.js's own
                  comment on the field) — every booking created since then gets the exact same
                  value in both, so showing this badge unconditionally just repeated the number
                  right next to itself. Only a genuinely older booking (a long-format bookingNumber
                  alongside its own separately-generated short reference) still has anything to
                  show here. */}
              {booking.shortReference && booking.shortReference !== booking.bookingNumber && (
                <span className="text-xs font-bold text-blue-700 px-2 py-0.5 bg-blue-50 rounded border border-blue-100" title="Short support reference">
                  #{booking.shortReference}
                </span>
              )}
              <span className="text-xs font-bold text-gray-500 px-2 py-0.5 bg-gray-100 rounded" title="Full booking number">
                {booking.bookingNumber || booking._id}
              </span>
              {booking.bookingKind === 'revisit' && (
                <span className="text-xs font-bold text-amber-700 px-2 py-0.5 bg-amber-50 rounded border border-amber-200">
                  Revisit
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500">
              Created on {new Date(booking.createdAt).toLocaleString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end flex-wrap">
          {canManage && booking.vendorId && !['requested', 'pending_admin'].includes(booking.status) && (
            <button
              onClick={() => navigate(`/admin/bookings/${booking._id || id}/manage`)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
            >
              <FiTool className="w-3.5 h-3.5" /> Manage Booking
            </button>
          )}
          {canTrack && <button
            onClick={() => navigate('/admin/bookings/tracking', { state: { selectedOrderId: booking._id } })}
            className="px-4 py-2 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5"
          >
            <FiActivity className="w-3.5 h-3.5" /> Track Booking
          </button>}
          {/* Same tax invoice the customer can already download for this booking (Download Tax
              Invoice on their own Booking Details) — admin had no way to see it at all before. */}
          {booking.bookingKind !== 'revisit' && ['completed', 'work_done'].includes((booking.status || '').toLowerCase()) && (
            <button
              onClick={handleDownloadInvoice}
              className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
            >
              <FiFileText className="w-3.5 h-3.5" /> Download Invoice
            </button>
          )}
          {booking.bookingKind !== 'revisit' && booking.status === 'completed' && (
            <button
              onClick={handleOpenCreateRevisit}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
            >
              <FiRefreshCw className="w-3.5 h-3.5" /> Create Revisit
            </button>
          )}
          {/* Allow Assign/Reassign if status is pending_admin OR requested with admin assignment/pending vendor response */}
          {canAssignVendor && (booking.status === 'pending_admin' || (booking.status === 'requested' && (booking.assignedByAdmin || !booking.acceptedAt)) || currentPartnerAccepted) && (
            <button
              onClick={handleOpenAssignModal}
              className={`px-4 py-2 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm ${booking.vendorId || (booking.cancellationReason && booking.cancellationReason.toLowerCase().includes('rejected'))
                ? 'bg-amber-500 hover:bg-amber-600'
                : 'bg-green-600 hover:bg-green-700'
                }`}
            >
              <FiUser className="w-3.5 h-3.5" />
              {booking.vendorId || (booking.cancellationReason && booking.cancellationReason.toLowerCase().includes('rejected'))
                ? (currentPartnerAccepted ? 'Replace Partner' : 'Reassign Vendor')
                : 'Assign Vendor'}
            </button>
          )}
          {canReschedule && ['pending', 'awaiting_payment', 'searching', 'requested', 'pending_admin', 'accepted', 'assigned', 'confirmed'].includes(booking.status) && !booking.visitSummary?.isMultiVisit && (
            <button
              onClick={handleOpenReschedule}
              className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
            >
              <FiClock className="w-3.5 h-3.5" />
              Reschedule
            </button>
          )}
          {booking.bookingKind !== 'revisit' && canAssignVendor && (booking.status === 'pending_admin' || currentPartnerAccepted) && (
            <button
              onClick={booking.status === 'pending_admin' ? handleBroadcastToZone : handleOpenAssignModal}
              disabled={broadcasting}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
            >
              <FiUser className="w-3.5 h-3.5" />
              {broadcasting ? 'Broadcasting...' : 'Broadcast to Zone'}
            </button>
          )}
          {/* no_vendors already means this pending_admin booking was cancelled by admin — all
              refunds/notifications already ran on that first click. Keeping the Cancel button
              visible for it made admins click Cancel a second time for nothing, which only then
              actually flipped status to 'cancelled'. */}
          {canCancel && !['cancelled', 'completed', 'no_vendors'].includes(booking.status) && (
            <button
              onClick={() => setShowCancelModal(true)}
              className="px-4 py-2 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <FiTrash2 className="w-3.5 h-3.5" /> Cancel Booking
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Main Info */}
        <div className="lg:col-span-2 space-y-6">
          {booking.bookingKind === 'revisit' && (
            <div className="bg-amber-50 rounded-xl p-4 border border-amber-200 text-sm text-amber-900">
              <p className="font-bold">Free customer revisit</p>
              <p className="text-xs mt-1">
                Original booking: #{booking.revisit?.originalBookingId?.bookingNumber || booking.revisit?.originalBookingId || '—'} · Vendor payout: {money(booking.revisit?.vendorPayout)} · Customer charge: {money(0)}
              </p>
              {(booking.revisit?.reason || booking.revisit?.description) && (
                <p className="text-xs mt-2">{booking.revisit.reason}{booking.revisit.reason && booking.revisit.description ? ' — ' : ''}{booking.revisit.description}</p>
              )}
              {booking.revisit?.photos?.length > 0 && (
                <div className="flex gap-2 mt-3 flex-wrap">
                  {booking.revisit.photos.map((url, index) => <img key={`${url}-${index}`} src={url} alt={`Revisit request ${index + 1}`} className="w-16 h-16 rounded-lg object-cover border border-amber-200" />)}
                </div>
              )}
            </div>
          )}
          {/* Service Details Card */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
            <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3 flex items-center gap-2">
              <FiCpu className="text-green-500" /> Service & Schedule Details
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400">Service Category</p>
                <p className="text-sm font-semibold text-gray-700">
                  {/* booking.serviceCategory/categoryId are single-value (also the vendor
                      zone-dispatch matching field) — for a multi-category booking (e.g.
                      Electrician + Plumber items in one cart) they only ever named the first
                      one. allServiceCategories has the full, distinct list from bookedItems. */}
                  {realCats(booking).length > 1
                    ? realCats(booking).join(' + ')
                    : (booking.categoryId?.title || booking.categoryId?.name || booking.serviceCategory || booking.serviceId?.category || booking.serviceId?.categoryId?.title || booking.serviceId?.categoryId?.name || 'N/A')}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400">Sub-Category</p>
                <p className="text-sm font-semibold text-gray-700">
                  {booking.subCategoryId?.title || booking.subCategoryId?.name || booking.subCategory || booking.serviceId?.subCategory || booking.serviceId?.subCategoryId?.title || booking.serviceId?.subCategoryId?.name || 'N/A'}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400">Specific Service</p>
                <p className="text-sm font-semibold text-gray-700">{booking.serviceId?.title || 'N/A'}</p>
              </div>
              {booking.serviceId?.serviceType && (
                <div>
                  <p className="text-[10px] uppercase font-bold text-gray-400">Service Type</p>
                  <span className={`inline-block mt-1 text-xs font-bold px-2.5 py-1 rounded-full border ${serviceTypeBadgeClass(booking.serviceId.serviceType)}`}>
                    {serviceTypeLabel(booking.serviceId.serviceType)}
                  </span>
                </div>
              )}
              {getBookedDuration(booking) && (
                <div>
                  <p className="text-[10px] uppercase font-bold text-gray-400">Booked Duration</p>
                  <span className="inline-flex items-center gap-1 mt-1 text-xs font-bold px-2.5 py-1 rounded-full border bg-blue-50 text-blue-700 border-blue-200">
                    ⏱ {getBookedDuration(booking).label}
                  </span>
                </div>
              )}
              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400">Status</p>
                <span className={`inline-block mt-1 text-xs font-bold px-2.5 py-1 rounded-full border ${statusBadgeClass(booking.status)}`}>
                  {booking.status === 'no_vendors' ? 'CANCELLED (NO VENDOR)' : booking.status?.replace('_', ' ').toUpperCase()}
                </span>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400">Scheduled Date</p>
                <p className="text-sm font-semibold text-gray-700 flex items-center gap-1.5 mt-1">
                  <FiClock className="text-gray-400 w-3.5 h-3.5" />
                  {booking.scheduledDate ? new Date(booking.scheduledDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : 'Flexible'}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400">Scheduled Time Slot</p>
                <p className="text-sm font-semibold text-gray-700 mt-1">
                  {booking.scheduledTime || (booking.timeSlot?.start ? `${booking.timeSlot.start} - ${booking.timeSlot.end}` : 'Flexible')}
                </p>
              </div>
            </div>

            {booking.notes && (
              <div className="pt-2">
                <p className="text-[10px] uppercase font-bold text-gray-400">Customer Instructions / Notes</p>
                <p className="text-xs text-gray-600 bg-gray-50 p-2.5 rounded-lg border border-gray-100 mt-1">{booking.notes}</p>
              </div>
            )}
          </div>

          {/* Customer in-app OTPs: Reached (visit) and Work Done (completion/payment) */}
          {!booking.adminNoOtp && (booking.visitOtp || booking.customerConfirmationOTP || booking.paymentOtp) && (
            <div className="bg-white rounded-xl p-5 shadow-sm border border-amber-100 space-y-3">
              <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3">Customer In-App OTPs</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {booking.visitOtp && (
                  <div>
                    <p className="text-[10px] uppercase font-bold text-gray-400">Reached OTP</p>
                    <p className="mt-1 inline-block text-lg font-extrabold tracking-[0.3em] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1">{booking.visitOtp}</p>
                  </div>
                )}
                {(booking.customerConfirmationOTP || booking.paymentOtp) && (
                  <div>
                    <p className="text-[10px] uppercase font-bold text-gray-400">Work Done OTP</p>
                    <p className="mt-1 inline-block text-lg font-extrabold tracking-[0.3em] text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-1">{booking.customerConfirmationOTP || booking.paymentOtp}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MINUTE_BASED: the vendor's live service timer, as recorded (extra time is billed with the work) */}
          {booking.serviceId?.serviceType === 'minute_base' && (() => {
            const t = booking.minuteTimer || {};
            const fmt = (sec) => `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m ${sec % 60}s`;
            const at = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
            return (
              <div className="bg-white rounded-xl p-5 shadow-sm border border-blue-100 space-y-4">
                <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3 flex items-center gap-2">
                  <FiClock className="text-blue-500" /> Minute-based Service Timer
                </h3>
                {!t.startedAt ? (
                  <p className="text-xs text-gray-500">The vendor has not started the timer yet.</p>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    <div><p className="text-[10px] uppercase font-bold text-gray-400">Booked</p><p className="text-sm font-semibold text-gray-700">{t.bookedMinutes} min</p></div>
                    <div><p className="text-[10px] uppercase font-bold text-gray-400">Started</p><p className="text-sm font-semibold text-gray-700">{at(t.startedAt)}</p></div>
                    <div><p className="text-[10px] uppercase font-bold text-gray-400">Ended</p><p className="text-sm font-semibold text-gray-700">{t.endedAt ? at(t.endedAt) : 'Running…'}</p></div>
                    {t.endedAt && (
                      <>
                        <div><p className="text-[10px] uppercase font-bold text-gray-400">Service time</p><p className="text-sm font-semibold text-gray-700">{fmt(t.elapsedSeconds || 0)}</p></div>
                        <div><p className="text-[10px] uppercase font-bold text-gray-400">Extra time</p><p className={`text-sm font-semibold ${t.extraMinutes > 0 ? 'text-red-600' : 'text-gray-700'}`}>{t.extraMinutes > 0 ? `${t.extraMinutes} min` : 'None'}</p></div>
                        <div><p className="text-[10px] uppercase font-bold text-gray-400">Extra charge (customer)</p><p className={`text-sm font-semibold ${t.extraCharge > 0 ? 'text-red-600' : 'text-gray-700'}`}>{formatCurrency(t.extraCharge || 0)}</p></div>
                        {t.extraCharge > 0 && (
                          <div><p className="text-[10px] uppercase font-bold text-gray-400">Vendor payout (extra, before tax)</p><p className="text-sm font-semibold text-gray-700">{formatCurrency(t.extraVendorPayout || 0)}</p></div>
                        )}
                      </>
                    )}
                  </div>
                )}
                <p className="text-[10px] text-gray-400">Extra time is billed per started 10 minutes at the service's "Extra ₹/10 min" rate and shows in the bill as "Extra time (N min)".</p>
              </div>
            );
          })()}

          {(booking.serviceId?.serviceType === 'image_base' || booking.consultantRecommendation?.submittedAt) && (
            <div className="bg-white rounded-xl p-5 shadow-sm border border-indigo-100 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-gray-800">{booking.consultantRecommendation?.mode === 'final_bill' ? 'Consultant Final Bill' : 'Image Consultation Product Order'}</h3>
                  <p className="text-[10px] text-gray-400 mt-0.5">Separate from the consultation fee</p>
                </div>
                <span className="text-[10px] font-bold uppercase rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-1">
                  {booking.consultantRecommendation?.mode === 'final_bill'
                    ? (booking.status === 'completed' ? 'Work done' : 'Final bill sent')
                    : booking.consultantRecommendation?.order?.status === 'declined' || booking.consultantRecommendation?.order?.status === 'cancelled'
                      ? 'Consultation only'
                      : (booking.consultantRecommendation?.order?.status || 'Awaiting vendor')}
                </span>
              </div>

              {(() => {
                const rec = booking.consultantRecommendation || {};
                const fmt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);
                const status = rec.order?.status;
                const steps = [
                  ['Consultant reached home', booking.arrivedAt || booking.visitedAt],
                  ['Final bill sent', rec.submittedAt],
                  ['Customer confirmed', rec.mode === 'final_bill' ? null : rec.order?.confirmedAt],
                  ['Cash collected', rec.order?.cashCollectedAt],
                  ['Work done', rec.mode === 'final_bill' && booking.status === 'completed' ? booking.completedAt : null],
                  ['Closed without items', rec.order?.declinedAt || rec.order?.cancelledAt]
                ].filter(([, at]) => at);
                return (
                  <>
                    <div className={`rounded-lg px-3 py-2 text-xs font-bold ${
                      rec.mode === 'final_bill' ? 'bg-emerald-50 text-emerald-800'
                      : ['paid', 'cash_collected'].includes(status) ? 'bg-emerald-50 text-emerald-800'
                        : ['declined', 'cancelled'].includes(status) ? 'bg-gray-100 text-gray-700'
                          : 'bg-amber-50 text-amber-800'}`}>
                      {rec.mode === 'final_bill'
                        ? `Final bill ${money(rec.itemsTotal)} · ${booking.status === 'completed' ? 'consultant marked Work Done' : 'waiting for the consultant to mark Work Done'}`
                        : ['paid', 'cash_collected'].includes(status)
                        ? `Items booked - ${money(rec.itemsTotal)} ${status === 'paid' ? 'paid online' : 'paid in cash'}`
                        : ['declined', 'cancelled'].includes(status)
                          ? 'No item booked - only the consultant visit happened'
                          : status === 'cash_pending' ? 'Customer chose cash - vendor to collect'
                            : status === 'awaiting_payment' ? 'Customer is paying online'
                              : status === 'awaiting_customer' ? 'Final bill sent - waiting for customer'
                                : 'Waiting for the consultant visit / final bill'}
                    </div>
                    {steps.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        {steps.map(([label, at]) => (
                          <div key={label} className="bg-gray-50 rounded-lg p-2"><span className="text-gray-400 block">{label}</span><strong>{fmt(at)}</strong></div>
                        ))}
                      </div>
                    )}
                    {booking.selectedConsultantProducts?.length > 0 && (
                      <div>
                        <p className="text-[10px] uppercase font-bold text-gray-400 mb-2">Customer initial selection (older bookings)</p>
                        <div className="space-y-1.5">
                          {booking.selectedConsultantProducts.map((item, index) => (
                            <div key={item.productId?._id || item.productId || `set-${index}`} className="flex justify-between gap-3 text-xs bg-gray-50 rounded-lg px-3 py-2">
                              <span className="font-semibold text-gray-700">{item.name}{item.isSet ? ' (Complete set)' : ''}</span>
                              <span className="text-gray-500">Qty {item.quantity || 1}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400 mb-2">Vendor final bill</p>
                {booking.consultantRecommendation?.items?.length > 0 ? (
                  <div className="space-y-1.5">
                    {booking.consultantRecommendation.items.map((item, index) => (
                      <div key={item.productId?._id || item.productId || `final-set-${index}`} className="flex justify-between gap-3 text-xs border border-gray-100 rounded-lg px-3 py-2">
                        <div>
                          <p className="font-semibold text-gray-700">{item.name}{item.isSet ? ' (Complete set)' : ''}</p>
                          {(item.masterTitle || item.productTitle) && (
                            <p className="text-[10px] text-indigo-500 font-medium">{item.masterTitle}{item.masterTitle && item.productTitle ? ' › ' : ''}{item.productTitle}</p>
                          )}
                          <p className="text-[10px] text-gray-400">{money(item.price)}{item.priceUnit ? ` / ${item.priceUnit}` : ''} x {item.quantity || 1}</p>
                        </div>
                        <span className="font-bold text-gray-800">{money(Number(item.price || 0) * Number(item.quantity || 1))}</span>
                      </div>
                    ))}
                    <div className="flex justify-between pt-2 text-sm font-bold text-gray-900">
                      <span>Product total</span>
                      <span>{money(booking.consultantRecommendation.itemsTotal)}</span>
                    </div>
                    {booking.consultantRecommendation.note ? <p className="text-xs text-gray-500 italic">Consultant note: {booking.consultantRecommendation.note}</p> : null}
                    {booking.consultantRecommendation.mode !== 'final_bill' && (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-gray-50 rounded-lg p-2"><span className="text-gray-400 block">Payment method</span><strong className="capitalize">{booking.consultantRecommendation.order?.paymentMethod || 'Pending'}</strong></div>
                      <div className="bg-gray-50 rounded-lg p-2"><span className="text-gray-400 block">Payment status</span><strong className="capitalize">{booking.consultantRecommendation.order?.paymentStatus || 'Pending'}</strong></div>
                    </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    {['declined', 'cancelled'].includes(booking.consultantRecommendation?.order?.status)
                      ? 'No items booked - only the consultation visit was completed.'
                      : 'Vendor has not sent a final product bill yet.'}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Admin confirms the customer-facing duration/team only after the painting visit is complete. */}
          {booking.isPaintingBooking && booking.status === 'completed' && (
            <form onSubmit={handleSavePaintingWorkPlan} className="bg-white rounded-xl p-5 shadow-sm border border-emerald-100 space-y-4">
              <div className="border-b border-gray-100 pb-3">
                <h3 className="text-sm font-bold text-gray-800">Painting Work Plan</h3>
                <p className="text-[11px] text-gray-500 mt-1">These details will be shown to the customer.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="block text-xs font-semibold text-gray-600">Estimated work days</span>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    step="1"
                    required
                    value={paintingWorkPlan.estimatedWorkDays}
                    onChange={(e) => setPaintingWorkPlan((prev) => ({ ...prev, estimatedWorkDays: e.target.value }))}
                    placeholder="e.g. 5"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm text-gray-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="block text-xs font-semibold text-gray-600">Number of painters</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    required
                    value={paintingWorkPlan.numberOfPainters}
                    onChange={(e) => setPaintingWorkPlan((prev) => ({ ...prev, numberOfPainters: e.target.value }))}
                    placeholder="e.g. 3"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm text-gray-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={savingPaintingWorkPlan}
                className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingPaintingWorkPlan ? 'Saving...' : booking.paintingWorkPlan?.updatedAt ? 'Update Work Plan' : 'Save Work Plan'}
              </button>
            </form>
          )}

          {/* Painting site survey: what the customer picked in "Get an estimate" */}
          {booking.paintingEstimate && (
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-2">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <h3 className="text-sm font-bold text-gray-800">Customer's estimate · {booking.paintingEstimate.propertyType || booking.paintingEstimate.serviceTitle}</h3>
                <span className="text-sm font-black text-gray-900">₹{Number(booking.paintingEstimate.total || 0).toLocaleString('en-IN')}</span>
              </div>
              {(booking.paintingEstimate.picked || []).map((x, i) => (
                <div key={i} className="flex justify-between text-xs text-gray-600">
                  <span className="font-semibold">{x.group}</span>
                  <span>{(x.options || []).map((o) => `${o.title} (₹${Number(o.price || 0).toLocaleString('en-IN')})`).join(', ')}</span>
                </div>
              ))}
              <p className="text-[11px] text-gray-400">Approximate, shown to the customer before booking. The final price is the vendor's quotation.</p>
            </div>
          )}

          {/* Painting site survey: the vendor's quotation */}
          {booking.paintingQuotation && (() => {
            const q = booking.paintingQuotation;
            const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
            const area = (Number(q.property?.interiorArea) || 0) + (Number(q.property?.ceilingArea) || 0) + (Number(q.property?.exteriorArea) || 0);
            return (
              <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-gray-100 pb-3">
                  <h3 className="text-sm font-bold text-gray-800">Painting Quotation {q.propertyType ? `· ${q.propertyType}` : ''}</h3>
                  <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-100">{String(q.status || '').replace(/_/g, ' ')}</span>
                </div>
                <div className="space-y-1.5">
                  {(q.rooms || []).map((r, i) => (
                    <div key={i} className="flex justify-between text-xs text-gray-600">
                      <span>{r.name} <span className="text-gray-400">· {r.sqft || 0} sq ft{r.pricing ? ` · ${r.pricing.brandName} ${r.pricing.tierName} ₹${r.pricing.ratePerSqft}/sq ft` : ''}</span></span>
                      <span className="font-semibold text-gray-800">{r.pricing ? money(r.pricing.cost) : '—'}</span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-gray-100 pt-3 space-y-1 text-xs">
                  <div className="flex justify-between text-gray-500"><span>Painted area</span><span>{Math.round(area * 100) / 100} sq ft</span></div>
                  {Number(q.summary?.discount) > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>−{money(q.summary.discount)}</span></div>}
                  <div className="flex justify-between text-gray-500"><span>GST</span><span>{money(q.summary?.gst)}</span></div>
                  <div className="flex justify-between text-sm font-black text-gray-900 pt-1"><span>Total</span><span>{money(q.summary?.grandTotal)}</span></div>
                </div>
                <a
                  href={`/admin/user-categories/templates/PAINTING/manage?tab=quotations&quotation=${q._id}`}
                  className="inline-flex items-center justify-center w-full py-2 rounded-lg text-xs font-bold text-white"
                  style={{ background: '#B33A35' }}
                >
                  Review / approve quotation
                </a>
              </div>
            );
          })()}

          {/* Booked Items (If any) */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
            <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3">Booked Items</h3>
            {(() => {
              const hasBookedItems = booking.bookedItems && booking.bookedItems.length > 0;
              const renderItems = hasBookedItems
                ? booking.bookedItems
                : [{
                  name: booking.serviceId?.title || booking.serviceName || booking.subCategoryId?.title || 'Basic Service',
                  price: booking.basePrice || 0,
                  quantity: 1
                }];

              // Bookings made before selectedVariants started surviving the save (see
              // userBookingController.createBooking) have no structured breakdown at all — the
              // only surviving record of what the customer actually picked is this free-text
              // dynamicFields entry the checkout page also sends. Shown as a fallback so those
              // older bookings aren't left with no detail whatsoever.
              const legacyVariantField = (booking.dynamicFields || []).find(
                (f) => f?.name === 'Selected Variants' || f?.label === 'Selected Variants'
              );

              return (
                <div className="divide-y divide-gray-100">
                  {renderItems.map((item, index) => {
                    const title = item.card?.title || item.name || item.title || 'Item';
                    const price = item.card?.price ?? item.price ?? 0;
                    const qty = item.quantity || 1;
                    // Checkout builds the card title as "<Service> - <Variant>" (see
                    // updateVariantQuantity in PremiumServiceDetailPage), so the chosen variant's
                    // name is already sitting right there in the title above. Re-listing it again
                    // in the sub-list below just repeated the same words ("Power switch (32 AMP)"
                    // shown twice) — only show a variant here if it ISN'T already named in the title.
                    const variants = (Array.isArray(item.selectedVariants) ? item.selectedVariants : [])
                      .filter((v) => !(v.title && title.includes(v.title)));
                    return (
                      <div key={index} className="py-2.5 text-xs">
                        <div className="flex justify-between items-center">
                          <div>
                            <p className="font-bold text-gray-700">{title}</p>
                            <p className="text-gray-400">Quantity: {qty}</p>
                            {getBookedDuration({ bookedItems: [item] }) && (
                              <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
                                ⏱ {getBookedDuration({ bookedItems: [item] }).label} booked
                              </span>
                            )}
                          </div>
                          <span className="font-bold text-gray-800">{formatCurrency(price * qty)}</span>
                        </div>
                        {variants.length > 0 && (
                          <ul className="mt-2 ml-3 space-y-1 border-l-2 border-indigo-100 pl-3">
                            {variants.map((v, vi) => (
                              <li key={vi} className="flex justify-between text-gray-600">
                                <span>{v.title || 'Selected option'}</span>
                                <span className="font-semibold">&times;{v.quantity || 1}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {variants.length === 0 && legacyVariantField && index === 0 && (
                          <p className="mt-2 ml-3 pl-3 border-l-2 border-amber-200 text-amber-700">
                            {legacyVariantField.value}
                            <span className="block text-[10px] text-amber-500 mt-0.5">
                              Recorded before itemised selections were saved — shown as originally submitted.
                            </span>
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          {/* Vendor-added extras from VendorBill */}
          {booking.vendorBill && (
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <h3 className="text-sm font-bold text-gray-800">Vendor Bill &amp; Extra Services</h3>
              </div>

              {(booking.vendorBill.services || []).filter((s) => !s.isOriginal).length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] uppercase font-bold text-gray-400">Extra Services</p>
                  <div className="divide-y divide-gray-100">
                    {(booking.vendorBill.services || []).filter((s) => !s.isOriginal).map((service, index) => (
                      <div key={service._id || index} className="py-2 flex justify-between items-center text-xs">
                        <div>
                          <p className="font-bold text-gray-700">{service.name}</p>
                          <p className="text-gray-400">Qty: {service.quantity || 1}</p>
                        </div>
                        {/* service.total is what this line actually added to the bill (base × qty
                            + its own GST — see createOrUpdateBill in vendorBillController.js).
                            service.price alone is only the pre-GST base, which under-showed every
                            add-on by its GST amount (e.g. a real ₹69 charge displaying as ₹56.58).
                            Falls back to price+gstAmount for any older bill saved before `total`
                            was recorded on each line. Already the full line — don't multiply by
                            quantity, or a 2+ qty add-on's shown price doubles/triples. */}
                        <span className="font-bold text-gray-800">
                          {formatCurrency(service.total ?? ((service.price || 0) + (service.gstAmount || 0)))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(booking.vendorBill.parts || []).length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] uppercase font-bold text-gray-400">Parts</p>
                  <div className="divide-y divide-gray-100">
                    {(booking.vendorBill.parts || []).map((part, index) => (
                      <div key={part._id || index} className="py-2 flex justify-between items-center text-xs">
                        <div>
                          <p className="font-bold text-gray-700">{part.name}</p>
                          <p className="text-gray-400">Qty: {part.quantity || 1}</p>
                        </div>
                        <span className="font-bold text-gray-800">{formatCurrency((part.price || 0) * (part.quantity || 1))}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-dashed border-gray-200 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-[9px] uppercase font-bold text-gray-400">Bill Total</p>
                  <p className="font-bold text-gray-900 mt-0.5">{formatCurrency(booking.vendorBill.grandTotal || booking.vendorBill.totalAmount || 0)}</p>
                </div>
                <div>
                  <p className="text-[9px] uppercase font-bold text-gray-400">Vendor Earning</p>
                  <p className="font-bold text-green-700 mt-0.5">{formatCurrency(booking.vendorBill.vendorTotalEarning || 0)}</p>
                </div>
              </div>
            </div>
          )}

          {/* Address & Geographic Details */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
            <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3 flex items-center gap-2">
              <FiMapPin className="text-blue-500" /> Location & Service Address
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <p className="text-[10px] uppercase font-bold text-gray-400">Full Address</p>
                <p className="text-sm font-semibold text-gray-700 mt-1">
                  {typeof booking.address === 'string' ? booking.address : (
                    booking.address ? `${booking.address.addressLine2 ? booking.address.addressLine2 + ', ' : ''}${booking.address.addressLine1 || ''}, ${booking.address.city || ''}` : 'Address not provided'
                  )}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-gray-400">Coordinates</p>
                <p className="text-xs text-gray-600 mt-1 font-mono">
                  Lat: {booking.address?.lat || 'N/A'}<br />
                  Lng: {booking.address?.lng || 'N/A'}
                </p>
              </div>
            </div>
            {booking.address?.lat && booking.address?.lng && (
              <div className="w-full h-48 rounded-lg overflow-hidden border border-gray-100 bg-gray-50">
                <iframe
                  width="100%"
                  height="100%"
                  frameBorder="0"
                  style={{ border: 0 }}
                  src={`https://maps.google.com/maps?q=${booking.address.lat},${booking.address.lng}&z=15&output=embed`}
                  allowFullScreen
                ></iframe>
              </div>
            )}
          </div>

          {/* Job Photos — what the vendor/worker actually uploaded on arrival and on completion */}
          {((booking.reachedPhotos?.length || 0) > 0 || (booking.workPhotos?.length || 0) > 0) && (
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
              <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3 flex items-center gap-2">
                <FiCamera className="text-purple-500" /> Job Photos
              </h3>

              {booking.reachedPhotos?.length > 0 && (
                <div>
                  <p className="text-[10px] uppercase font-bold text-gray-400 mb-2">Reached / Arrival Photos ({booking.reachedPhotos.length})</p>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {booking.reachedPhotos.map((url, idx) => (
                      <button
                        key={idx}
                        onClick={() => setLightboxImg(url)}
                        className="aspect-square rounded-lg overflow-hidden border border-gray-100 bg-gray-50 hover:opacity-80 transition-opacity"
                      >
                        <img src={url} alt={`Reached ${idx + 1}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {booking.workPhotos?.length > 0 && (
                <div>
                  <p className="text-[10px] uppercase font-bold text-gray-400 mb-2">Work Done Photos ({booking.workPhotos.length})</p>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {booking.workPhotos.map((url, idx) => (
                      <button
                        key={idx}
                        onClick={() => setLightboxImg(url)}
                        className="aspect-square rounded-lg overflow-hidden border border-gray-100 bg-gray-50 hover:opacity-80 transition-opacity"
                      >
                        <img src={url} alt={`Work done ${idx + 1}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right 1 Column: Roles & Billing */}
        <div className="space-y-6">
          {/* People Involved (Customer, Vendor, Worker) */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
            <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3">Parties Involved</h3>

            {/* Customer Details */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-gray-400 uppercase">
                <FiUser className="text-green-600" /> Customer
              </div>
              <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                <p className="text-sm font-bold text-gray-800">{booking.userId?.name || 'Guest'}</p>
                <p className="text-xs text-gray-600">{booking.userId?.phone || booking.customerPhone || 'Phone hidden'}</p>
                <p className="text-xs text-gray-500 truncate">{booking.userId?.email || 'No email'}</p>
              </div>
            </div>

            {/* Vendor Details */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-gray-400 uppercase">
                <FiBriefcase className="text-blue-600" /> Vendor
              </div>
              {booking.vendorId ? (
                <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <p className="text-sm font-bold text-gray-800">{booking.vendorId.name || 'Vendor'}</p>
                  {booking.vendorId.businessName && (
                    <p className="text-xs text-blue-700 font-semibold">{booking.vendorId.businessName}</p>
                  )}
                  <p className="text-xs text-gray-600">{booking.vendorId.phone || 'Phone hidden'}</p>
                  <p className="text-xs text-gray-500 truncate">{booking.vendorId.email || 'No email'}</p>
                </div>
              ) : (
                <p className="text-xs text-gray-500 italic px-2">No vendor accepted yet.</p>
              )}
            </div>

            {/* Worker / Self Details — "Worker Assigned" only ever really applies when a worker
                is genuinely doing the job. A self-job vendor (booking.isSelfJob, no workerId) was
                previously lumped into the same vague "Vendor doing self or worker not assigned."
                fallback as a booking with NEITHER assigned yet — no way to tell the two apart at
                a glance. Now shown explicitly as the vendor themselves, same as the vendor-side
                and Add Booking Services pages already label it ("You (Self)" / "Vendor (Self)"). */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-gray-400 uppercase">
                <FiUser className="text-indigo-600" /> {booking.isSelfJob ? 'Assigned To' : 'Worker Assigned'}
              </div>
              {booking.workerId ? (
                <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <p className="text-sm font-bold text-gray-800">{booking.workerId.name || 'Worker'}</p>
                  <p className="text-xs text-gray-600">{booking.workerId.phone || 'Phone hidden'}</p>
                </div>
              ) : (!booking.acceptedAt && booking.status === 'requested' && booking.vendorId) ? (
                <div className="bg-amber-50 p-3 rounded-lg border border-amber-100 flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-gray-800">{booking.vendorId.name || 'Vendor'}</p>
                  <span className="text-[9px] font-bold uppercase text-amber-700 bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded flex-shrink-0 animate-pulse">
                    Awaiting Acceptance
                  </span>
                </div>
              ) : (booking.acceptedAt || !['requested', 'pending_admin'].includes(booking.status)) && booking.vendorId ? (
                <div className="bg-emerald-50 p-3 rounded-lg border border-emerald-100 flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-gray-800">{booking.vendorId.name || 'Vendor'}</p>
                  <span className="text-[9px] font-bold uppercase text-emerald-700 bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded flex-shrink-0 font-semibold">
                    {booking.isSelfJob ? 'Self Assigned' : 'Accepted'}
                  </span>
                </div>
              ) : (
                <p className="text-xs text-gray-500 italic px-2">
                  {booking.vendorId ? 'Worker not assigned yet.' : 'Pending vendor acceptance.'}
                </p>
              )}
            </div>
          </div>

          {/* Billing & Settlement Details */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
            <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3 flex items-center gap-2">
              <FiCreditCard className="text-green-600" /> Pricing & Settlement
            </h3>

            <div className="space-y-2">
              <div className="flex justify-between text-xs text-gray-500">
                <span>Base Service Price{booking.vendorBill?.originalGST > 0 ? ' (incl. tax)' : ''}:</span>
                <span className="font-semibold text-gray-700">
                  {formatCurrency(booking.vendorBill?.originalGST > 0 ? ((booking.vendorBill.originalServiceBase || 0) + booking.vendorBill.originalGST) : (booking.basePrice || 0))}
                </span>
              </div>
              {/* Base Service Price breakdown: Base + GST */}
              {booking.vendorBill?.originalGST > 0 && (
                <div className="flex justify-between text-[10px] text-gray-400 pl-3 -mt-1">
                  <span>↳ Base: {formatCurrency(booking.vendorBill.originalServiceBase || 0)} + GST: {formatCurrency(booking.vendorBill.originalGST)}</span>
                </div>
              )}
              {parseFloat(booking.visitingCharges || booking.visitationFee || booking.serviceId?.visitingCharges || 0) > 0 && (
                <div className="flex justify-between text-xs text-gray-500">
                  <span>Visiting/Visitation Charges:</span>
                  <span className="font-semibold text-gray-700">
                    {formatCurrency(booking.visitingCharges || booking.visitationFee || booking.serviceId?.visitingCharges || 0)}
                  </span>
                </div>
              )}
              {((booking.minCartApplied && booking.minCartServiceCharge > 0) || (booking.minCartServiceCharge > 0)) && (
                <div className="flex justify-between text-xs text-gray-500">
                  <span>Minimum Cart Charge:</span>
                  <span className="font-semibold text-gray-700">
                    {formatCurrency(booking.minCartServiceCharge || 0)}
                  </span>
                </div>
              )}
              {booking.instantMarkupCharged > 0 && (
                <div className="flex justify-between text-xs text-amber-700 font-medium">
                  <span>⚡ Instant Booking Fee:</span>
                  <span className="font-semibold">{formatCurrency(booking.instantMarkupCharged || 0)}</span>
                </div>
              )}
              {/* Penalty the admin put on this customer earlier — added to this booking, 100% platform
                  revenue, GST-inclusive (pre-tax = amount x 100 / (100 + GST%)). */}
              {(() => {
                const pen = getPenaltySplit(booking);
                if (!pen) return null;
                return (
                  <>
                    <div className="flex justify-between text-xs text-red-600 font-medium">
                      <span>Previous Penalty (Admin):</span>
                      <span className="font-semibold">{formatCurrency(pen.gross)}</span>
                    </div>
                    <div className="flex justify-between text-[10px] text-gray-400 pl-3 -mt-1">
                      <span>↳ Pre-tax: {formatCurrency(pen.net)} + GST ({pen.ratePct}%): {formatCurrency(pen.gst)} — 100% platform</span>
                    </div>
                  </>
                );
              })()}
              {/* Vendor-added extras/add-ons — see addonChargeTotal above for why the bill wins. */}
              {addonChargeTotal > 0 && (
                <div className="flex justify-between text-xs text-indigo-700 font-medium">
                  <span>+ Extra/Add-on Services:</span>
                  <span className="font-semibold">{formatCurrency(addonChargeTotal)}</span>
                </div>
              )}
              {/* Addon GST-inclusive note */}
              {booking.vendorBill?.vendorServiceGST > 0 && (
                <div className="flex justify-between text-[10px] text-gray-400 pl-3 -mt-1">
                  <span>↳ GST included: {formatCurrency(booking.vendorBill.vendorServiceGST)}</span>
                </div>
              )}
              {/* Discounts sit last, directly above Grand Total — they're subtracted FROM the
                  price/fee lines above to arrive at Grand Total, so showing them right before it
                  reads as a running total (price + fee − discount = Grand Total) instead of
                  looking like Grand Total is what got discounted. */}
              {booking.discount > 0 && (
                <div className="flex justify-between text-xs text-red-500">
                  <span>Discounts Applied:</span>
                  <span className="font-semibold">-{formatCurrency(booking.discount || 0)}</span>
                </div>
              )}
              {booking.promoApplied && booking.promoDiscountAmount > 0 && (
                <div className="flex justify-between text-xs text-red-500">
                  <span>Promo Discount ({booking.promoCode}):</span>
                  <span className="font-semibold">-{formatCurrency(booking.promoDiscountAmount || 0)}</span>
                </div>
              )}
              {booking.voucherApplied && booking.voucherDiscountAmount > 0 && (
                <div className="flex justify-between text-xs text-red-500">
                  <span>🎁 Gift Voucher ({booking.voucherCode}):</span>
                  <span className="font-semibold">-{formatCurrency(booking.voucherDiscountAmount || 0)}</span>
                </div>
              )}
              {booking.loyaltyDiscountAmount > 0 && (
                <div className="flex justify-between text-xs text-red-500">
                  <span>Loyalty Points Redeemed ({booking.loyaltyPointsRedeemed} pts{booking.loyaltyRedemptionRateApplied ? ` @ ₹${booking.loyaltyRedemptionRateApplied}` : ''}):</span>
                  <span className="font-semibold">-{formatCurrency(booking.loyaltyDiscountAmount || 0)}</span>
                </div>
              )}
              <div className="border-t border-gray-100 my-2 pt-2 flex justify-between text-sm font-bold text-gray-800">
                <span>Grand Total:</span>
                {/* This is the booking's actual price — after promo/voucher/loyalty (shown as
                    discount lines above) but BEFORE wallet, since wallet is a payment source, not
                    a discount (see the Wallet/Payable split right below). booking.finalAmount is
                    already net of wallet, so add walletAmountApplied back to get this figure —
                    vendorBill.grandTotal is the GROSS figure before promo/voucher/loyalty too, so
                    it can't be used here either or Grand Total would ignore those discount lines. */}
                <span className="text-green-600">
                  {formatCurrency((booking.finalAmount || booking.vendorBill?.grandTotal || 0) + (booking.walletAmountApplied || 0))}
                </span>
              </div>

              {/* How the Grand Total above was actually paid — wallet and the selected payment
                  method (online/cash) shown as their own lines, so "promo minus X" and "wallet
                  paid Y" never get folded into a single confusing number. */}
              {booking.walletAmountApplied > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-xs text-purple-600 font-medium">
                    <span>Paid from Wallet:</span>
                    <span className="font-semibold">-{formatCurrency(booking.walletAmountApplied)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-blue-600 font-medium">
                    <span>{booking.paymentMethod === 'vendor_qr' || booking.vendorQrPayment?.status === 'verified' ? 'Paid to Vendor via QR:' : ['cash', 'cash collected'].includes(String(booking.paymentMethod || '').toLowerCase()) ? 'Paid in Cash:' : 'Paid Online:'}</span>
                    <span className="font-semibold">{formatCurrency(booking.finalAmount || 0)}</span>
                  </div>
                </div>
              )}

              {/* Settlement Summary */}
              {(booking.vendorShare > 0 || booking.vendorBill?.vendorTotalEarning > 0) && (
                <div className="pt-2 border-t border-dashed border-gray-200 mt-2 space-y-1">
                  <div className="flex justify-between text-xs text-amber-800 font-medium">
                    <span>Vendor Payout (Profit):</span>
                    <span className="font-bold">{formatCurrency(booking.vendorBill?.vendorTotalEarning || booking.vendorShare || 0)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-green-700 font-medium">
                    <span>Platform Revenue:</span>
                    <span className="font-bold">{formatCurrency(booking.vendorBill?.companyRevenue !== undefined ? (booking.vendorBill.companyRevenue + (getPenaltySplit(booking)?.gross || 0)) : (booking.adminCommission || 0))}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Payment Meta */}
            <div className="pt-2 grid grid-cols-2 gap-2 text-xs">
              <div className="bg-gray-50 p-2 rounded border border-gray-100">
                <p className="text-[9px] uppercase font-bold text-gray-400">Payment Method</p>
                <p className="font-semibold text-gray-700 capitalize mt-0.5">{booking.paymentMethod?.replace('_', ' ') || 'N/A'}</p>
              </div>
              <div className="bg-gray-50 p-2 rounded border border-gray-100">
                <p className="text-[9px] uppercase font-bold text-gray-400">Payment Status</p>
                <p className="font-semibold text-gray-700 capitalize mt-0.5">{booking.paymentStatus || 'PENDING'}</p>
              </div>
            </div>
            {booking.vendorQrPayment?.status && (
              <div className={`mt-3 rounded-lg border p-3 ${booking.vendorQrPayment.status === 'pending' ? 'bg-amber-50 border-amber-200' : booking.vendorQrPayment.status === 'verified' ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-gray-800">Vendor QR payment · {booking.vendorQrPayment.status}</p>
                  <p className="text-sm font-black">{money(booking.vendorQrPayment.amount)}</p>
                </div>
                <p className="mt-1 text-xs text-gray-600">UTR / reference: <span className="font-mono font-bold text-gray-900">{booking.vendorQrPayment.utr}</span></p>
                {booking.vendorQrPayment.status === 'pending' && canManage && (
                  <div className="flex gap-2 mt-3">
                    <button type="button" disabled={reviewingVendorQr} onClick={() => reviewVendorQrPayment('verify')} className="px-3 py-1.5 rounded-md bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">{reviewingVendorQr ? 'Saving…' : 'Verify payment'}</button>
                    <button type="button" disabled={reviewingVendorQr} onClick={() => reviewVendorQrPayment('reject')} className="px-3 py-1.5 rounded-md bg-white border border-red-300 text-red-700 text-xs font-bold disabled:opacity-50">Reject</button>
                  </div>
                )}
                {booking.vendorQrPayment.rejectionReason && <p className="mt-2 text-xs text-red-700">Reason: {booking.vendorQrPayment.rejectionReason}</p>}
              </div>
            )}
          </div>

          {/* Where the money actually went — online vs cash, what the vendor received, what admin
              still has to collect. Read from this booking's own ledger. */}
          <PaymentTrail booking={booking} />

          {/* Revenue Split — kept as its own card, separate from "Pricing & Settlement" above.
              That card is the customer-facing price (what was charged, how it adds up to Grand
              Total); this one is the internal admin-vs-vendor split of that money — mixing the
              two in one card made it read like the split was part of what the customer paid. */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
            <h3 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-3 flex items-center gap-2">
              <FiPieChart className="text-indigo-600" /> Revenue Split
            </h3>

            {/* Where each rupee of the Grand Total actually came from, before any tax/commission
                is deducted from either side — the direct answer to "how did admin's/vendor's
                gross figure happen", one row per revenue source. See deriveRevenueSources above. */}
            {(() => {
              const sources = deriveRevenueSources(booking);
              if (!sources) return null;
              return (
                <div className="rounded-xl border border-gray-100 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-100">
                          <th className="text-left font-bold text-gray-500 uppercase tracking-wide text-[10px] py-2.5 px-3">Source</th>
                          <th className="text-right font-bold text-gray-500 uppercase tracking-wide text-[10px] py-2.5 px-3">Total</th>
                          <th className="text-right font-bold text-emerald-600 uppercase tracking-wide text-[10px] py-2.5 px-3">Vendor Got</th>
                          <th className="text-right font-bold text-indigo-600 uppercase tracking-wide text-[10px] py-2.5 px-3">Admin Kept</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {sources.rows.map((row) => (
                          <tr key={row.label}>
                            <td className="py-2 px-3 font-semibold text-gray-700">{row.label}</td>
                            <td className="py-2 px-3 text-right text-gray-500 tabular-nums">{formatCurrency(row.total)}</td>
                            <td className="py-2 px-3 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(row.vendor)}</td>
                            <td className="py-2 px-3 text-right font-semibold text-indigo-700 tabular-nums">{formatCurrency(row.admin)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-gray-50/70 border-t-2 border-gray-100">
                          <td className="py-2.5 px-3 font-bold text-gray-900">Total</td>
                          <td className="py-2.5 px-3 text-right font-bold text-gray-900 tabular-nums">{formatCurrency(sources.totals.total)}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-700 tabular-nums">{formatCurrency(sources.totals.vendor)}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-indigo-700 tabular-nums">{formatCurrency(sources.totals.admin)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <p className="text-[10px] text-gray-400 leading-snug px-3 py-2 bg-white border-t border-gray-100">
                    How this booking's money originally split between vendor and admin — see the deduction cascade below for tax and the promo split, down to what each side actually keeps.
                  </p>
                </div>
              );
            })()}

            {/* A rough pre-completion estimate (flat 20/80%). Once the job is actually completed,
                booking.taxBreakdown holds the real, tax-cascaded split (TaxBreakdownPanel below),
                so this estimate is skipped entirely rather than shown alongside it disagreeing
                with the real numbers. */}
            {!booking.taxBreakdown?.vendor && (() => {
              const hasDiscount = booking.promoApplied || booking.voucherApplied || booking.loyaltyDiscountAmount > 0;
              return (
                <div className="space-y-2 bg-gray-50/70 p-3 rounded-xl text-xs">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Final Take-Home</p>
                  {hasDiscount && (
                    <div className="flex justify-between text-gray-600 items-center">
                      <span>Original Amount (pre-discount):</span>
                      <span className="font-bold text-gray-900">{formatCurrency(booking.originalAmount || 0)}</span>
                    </div>
                  )}
                  {(() => {
                    // getBookingById's own fallback (adminBookingController.js) anchors admin's
                    // estimate to whatever REAL vendorShare already exists (set at accept time),
                    // as the complement of it — not always a flat 20%/80% split. A hardcoded
                    // "(Est. 20%)" label here would misstate the real ratio whenever that's the
                    // branch that ran (e.g. a real ₹1250 vendor share on a ₹1599 booking is really
                    // ~78%/22%, not 80%/20%) — compute the actual percentages shown instead.
                    const adminAmt = booking.adminCommission || booking.commission || (booking.finalAmount ? Math.round(booking.finalAmount * 0.2) : 0);
                    const vendorAmt = booking.vendorEarnings || booking.vendorShare || (booking.finalAmount ? booking.finalAmount - Math.round(booking.finalAmount * 0.2) : 0);
                    const adminPct = booking.finalAmount > 0 ? Math.round((adminAmt / booking.finalAmount) * 100) : 0;
                    const vendorPct = booking.finalAmount > 0 ? Math.round((vendorAmt / booking.finalAmount) * 100) : 0;
                    return (
                      <>
                        <div className="flex justify-between text-gray-600 items-center">
                          <span>Admin Commission {booking.isEstimatedSplit ? `(Est. ${adminPct}%)` : ''}:</span>
                          <span className="font-bold text-gray-900">{formatCurrency(adminAmt)}</span>
                        </div>
                        <div className="flex justify-between text-gray-600 items-center">
                          <span>Vendor Earnings {booking.isEstimatedSplit ? `(Est. ${vendorPct}%)` : ''}:</span>
                          <span className="font-bold text-green-700">{formatCurrency(vendorAmt)}</span>
                        </div>
                      </>
                    );
                  })()}
                  {hasDiscount && (
                    <>
                      <div className="flex justify-between text-gray-600 items-center pt-2 border-t border-dashed border-gray-200">
                        <span>Platform Commission:</span>
                        <span className="font-bold text-gray-900">{formatCurrency(booking.platformCommission || booking.adminMarginNet || 0)}</span>
                      </div>
                      {booking.promoApplied && booking.promoDiscountAmount > 0 && (
                        <div className="flex justify-between text-red-500 items-center">
                          <span>− Promo Discount (Marketing Expense):</span>
                          <span className="font-semibold">-{formatCurrency(booking.promoDiscountAmount || 0)}</span>
                        </div>
                      )}
                      {booking.voucherApplied && booking.voucherDiscountAmount > 0 && (
                        <div className="flex justify-between text-red-500 items-center">
                          <span>− Gift Voucher (Marketing Expense):</span>
                          <span className="font-semibold">-{formatCurrency(booking.voucherDiscountAmount || 0)}</span>
                        </div>
                      )}
                      {booking.loyaltyDiscountAmount > 0 && (
                        <div className="flex justify-between text-red-500 items-center">
                          <span>− Loyalty Redemption (Marketing Expense):</span>
                          <span className="font-semibold">-{formatCurrency(booking.loyaltyDiscountAmount || 0)}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center font-bold">
                        <span className="text-gray-800">= Platform Profit:</span>
                        <span className={booking.platformProfit >= 0 ? 'text-green-700' : 'text-red-600'}>
                          {formatCurrency(booking.platformProfit || 0)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

            {/* Full tax & commission trail. Prefers booking.taxBreakdown, the exact snapshot
                commissionService.js writes at completion; falls back to deriving an equivalent
                breakdown from the VendorBill (see deriveBreakdownFromBill above) for bookings
                completed before that snapshot was wired into the self-job path — otherwise this
                panel silently showed nothing at all for most real completed bookings. */}
            {(() => {
              const pen = getPenaltySplit(booking);
              if (!pen) return null;
              return (
                <div className="rounded-xl border border-red-100 bg-red-50/50 p-3 space-y-1.5 text-xs">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-red-500">Penalty income (100% platform)</p>
                  <div className="flex justify-between text-gray-600">
                    <span>Penalty collected (GST incl.):</span>
                    <span className="font-bold text-gray-900">{formatCurrency(pen.gross)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Pre-tax (Net) = {formatCurrency(pen.gross)} × 100 ÷ (100 + {pen.ratePct}):</span>
                    <span className="font-bold text-gray-900">{formatCurrency(pen.net)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>GST ({pen.ratePct}%) payable:</span>
                    <span className="font-bold text-gray-900">{formatCurrency(pen.gst)}</span>
                  </div>
                </div>
              );
            })()}

            <TaxBreakdownPanel
              breakdown={getEffectiveBreakdown(booking)}
              promoVendorShare={round2(booking.promoVendorShare || 0)}
              promoAdminShare={round2(booking.promoAdminShare || 0)}
              promoCode={booking.promoCode}
            />
          </div>
        </div>
      </div>

      {/* Cancellation Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-800">Cancel Booking</h3>
            <p className="text-xs text-gray-500">Are you sure you want to cancel this booking? This action cannot be undone.</p>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Reason for cancellation</label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Explain the reason for cancellation..."
                className="w-full border border-gray-200 rounded-lg p-2.5 text-xs focus:ring-2 focus:ring-red-500/20 focus:border-red-500 outline-none min-h-[100px]"
              />
            </div>
            <div className="flex justify-end gap-2 text-xs font-semibold pt-2">
              <button
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors"
                disabled={cancelling}
              >
                No, Keep it
              </button>
              <button
                onClick={handleCancelBooking}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
                disabled={cancelling}
              >
                {cancelling ? 'Cancelling...' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {showRescheduleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-gray-800">Reschedule Booking</h3>
              <button onClick={() => setShowRescheduleModal(false)} className="text-gray-400 hover:text-gray-600">
                <FiX />
              </button>
            </div>
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Currently booked</p>
              <p className="text-sm font-bold text-gray-800">
                {booking.scheduledDate ? new Date(booking.scheduledDate).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                {' · '}
                {booking.scheduledTime || (booking.timeSlot?.start ? `${booking.timeSlot.start} - ${booking.timeSlot.end}` : '—')}
              </p>
            </div>
            <p className="text-xs text-gray-500 mb-3">
              The customer{booking.vendorId ? ' and the vendor' : ''} will be notified, and the vendor&apos;s Start Journey will unlock 1 hour before the new time.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">New date</label>
                <input
                  type="date"
                  value={reschedForm.date}
                  min={toLocalDateInput(new Date())}
                  onChange={(e) => {
                    const date = e.target.value;
                    setReschedForm(f => ({ ...f, date, slot: null }));
                    loadReschedSlots(date);
                  }}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Time slot</label>
                {reschedSlotsLoading ? (
                  <p className="text-xs text-gray-400 py-4 text-center">Loading slots…</p>
                ) : reschedSlots.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center border border-dashed border-gray-300 rounded-lg">
                    No slots available on this date. Pick another date.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                    {reschedSlots.map((slot) => {
                      const selected = reschedForm.slot?.start === slot.start;
                      const base = 'relative py-2.5 px-2 rounded-lg border-2 text-xs font-bold text-center transition-all';
                      const tone = slot.isCurrent
                        ? 'border-amber-400 bg-amber-50 text-amber-700 cursor-not-allowed'
                        : selected
                          ? 'border-sky-500 bg-sky-50 text-sky-700'
                          : slot.vendorBusy
                            ? 'border-orange-200 bg-orange-50 text-orange-700 hover:border-orange-300'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50';
                      return (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={slot.isCurrent}
                          onClick={() => setReschedForm(f => ({ ...f, slot }))}
                          className={`${base} ${tone}`}
                        >
                          {slot.display}
                          {slot.isCurrent && <span className="block text-[9px] font-bold uppercase">Currently booked</span>}
                          {!slot.isCurrent && slot.vendorBusy && <span className="block text-[9px] font-bold uppercase">Vendor busy</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Reason (shown to customer)</label>
                <textarea
                  rows={2}
                  value={reschedForm.reason}
                  onChange={(e) => setReschedForm(f => ({ ...f, reason: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  placeholder="e.g. Vendor unavailable at original time"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button
                onClick={() => setShowRescheduleModal(false)}
                className="px-4 py-2 text-xs font-bold text-gray-600 bg-gray-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={() => submitReschedule(false)}
                disabled={rescheduling}
                className="px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg"
              >
                {rescheduling ? 'Saving...' : 'Reschedule'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Revisit Modal */}
      {showCreateRevisitModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-start border-b pb-3">
              <div>
                <h3 className="text-base font-bold text-gray-900">Create Free Revisit</h3>
                <p className="text-xs text-gray-500 mt-1">Customer charge is always ₹0. Configure vendor and payout below.</p>
              </div>
              <button onClick={() => setShowCreateRevisitModal(false)} className="text-gray-400 hover:text-gray-700 text-xl">&times;</button>
            </div>

            {booking?.bookedItems?.length > 1 && (
              <label className="block text-xs font-bold text-gray-700">
                Particular booked service
                <select
                  value={revisitForm.bookedItemId}
                  onChange={(event) => changeRevisitItem(event.target.value)}
                  className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2.5 bg-white"
                >
                  {booking.bookedItems.map((item) => (
                    <option key={item._id} value={item._id}>{item.serviceName || item.card?.title || 'Service'}</option>
                  ))}
                </select>
              </label>
            )}

            {revisitEligibility && (
              <div className={`rounded-lg border px-3 py-2 text-xs ${revisitEligibility.eligible ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
                {revisitEligibility.message} {revisitEligibility.eligible && `Remaining: ${revisitEligibility.remaining}. Valid until ${new Date(revisitEligibility.expiresAt).toLocaleDateString('en-IN')}.`}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-700">
                Date
                <input
                  type="date"
                  min={toLocalDateInput(new Date())}
                  max={revisitEligibility?.expiresAt ? toLocalDateInput(revisitEligibility.expiresAt) : undefined}
                  value={revisitForm.date}
                  onChange={(event) => {
                    const date = event.target.value;
                    setRevisitForm((form) => ({ ...form, date, slot: null }));
                    loadCreateRevisitSlots(date, revisitForm.vendorId, revisitForm.bookedItemId);
                  }}
                  className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2.5"
                />
              </label>
              <label className="text-xs font-bold text-gray-700">
                Eligible vendor
                <select
                  value={revisitForm.vendorId}
                  onChange={(event) => {
                    const vendorId = event.target.value;
                    const sameVendor = vendorId === String(booking?.vendorId?._id || booking?.vendorId || '');
                    setRevisitForm((form) => ({
                      ...form,
                      vendorId,
                      payout: sameVendor
                        ? (revisitEligibility?.policy?.sameVendorPayout || 0)
                        : (revisitEligibility?.policy?.alternateVendorPayout || 0)
                    }));
                    loadCreateRevisitSlots(revisitForm.date, vendorId, revisitForm.bookedItemId);
                  }}
                  className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2.5 bg-white"
                >
                  <option value="">Select vendor</option>
                  {vendors.map((vendor) => (
                    <option key={vendor._id} value={vendor._id}>
                      {vendor.businessName || vendor.name}{String(vendor._id) === String(booking?.vendorId?._id || booking?.vendorId || '') ? ' (Original vendor)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <p className="text-xs font-bold text-gray-700 mb-2">Time slot</p>
              {reschedSlotsLoading ? (
                <p className="text-xs text-gray-400">Loading slots…</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-36 overflow-y-auto">
                  {reschedSlots.map((slot) => (
                    <button
                      key={`${slot.start}-${slot.end}`}
                      type="button"
                      onClick={() => setRevisitForm((form) => ({ ...form, slot }))}
                      className={`rounded-lg border px-2 py-2 text-xs font-semibold ${revisitForm.slot?.start === slot.start ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-gray-200 text-gray-700 hover:border-amber-300'}`}
                    >
                      {slot.display || `${slot.start} - ${slot.end}`}{slot.vendorBusy ? ' · busy' : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-700">
                Vendor payout override (₹)
                <input type="number" min="0" value={revisitForm.payout} onChange={(event) => setRevisitForm((form) => ({ ...form, payout: event.target.value }))} className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2.5" />
              </label>
              <label className="flex items-center gap-3 text-xs font-bold text-gray-700 sm:pt-6">
                <input type="checkbox" checked={revisitForm.vendorResponseRequired} onChange={(event) => setRevisitForm((form) => ({ ...form, vendorResponseRequired: event.target.checked }))} className="h-4 w-4" />
                Show Accept / Reject to vendor
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-700">Reason (optional)<input value={revisitForm.reason} maxLength={500} onChange={(event) => setRevisitForm((form) => ({ ...form, reason: event.target.value }))} className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2.5" /></label>
              <label className="text-xs font-bold text-gray-700">Description (optional)<input value={revisitForm.description} maxLength={2000} onChange={(event) => setRevisitForm((form) => ({ ...form, description: event.target.value }))} className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2.5" /></label>
            </div>

            <div>
              <label className="inline-flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold cursor-pointer hover:bg-gray-50">
                <FiUploadCloud /> {uploadingRevisitPhotos ? 'Uploading…' : `Add photos (${revisitForm.photos.length}/5)`}
                <input type="file" accept="image/*" multiple disabled={uploadingRevisitPhotos || revisitForm.photos.length >= 5} onChange={handleRevisitPhotos} className="hidden" />
              </label>
              {revisitForm.photos.length > 0 && (
                <div className="flex gap-2 mt-2 flex-wrap">
                  {revisitForm.photos.map((url, index) => (
                    <div key={url} className="relative">
                      <img src={url} alt={`Revisit ${index + 1}`} className="h-16 w-16 rounded-lg object-cover border" />
                      <button type="button" onClick={() => setRevisitForm((form) => ({ ...form, photos: form.photos.filter((_, i) => i !== index) }))} className="absolute -right-1 -top-1 bg-red-500 text-white rounded-full h-5 w-5 text-xs">×</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t pt-4">
              <button onClick={() => setShowCreateRevisitModal(false)} className="px-4 py-2 text-xs font-bold rounded-lg bg-gray-100 text-gray-700">Cancel</button>
              <button onClick={() => submitCreateRevisit(false)} disabled={creatingRevisit || uploadingRevisitPhotos || !revisitEligibility?.eligible} className="px-4 py-2 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-50">
                {creatingRevisit ? 'Creating…' : 'Create Revisit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Vendor Modal */}
      {showAssignModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-4xl w-full p-6 space-y-4 flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center border-b border-gray-150 pb-3">
              <div>
                <h3 className="text-base font-bold text-gray-800">{booking?.bookingKind === 'revisit' ? 'Assign Revisit Vendor' : (currentPartnerAccepted ? 'Replace Partner' : 'Assign Vendor Manually')}</h3>
                <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                  Booking Zone: 
                  <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    📍 {bookingZoneName || 'Zone not identified'}
                  </span>
                  {booking?.address?.addressLine1 && (
                    <span className="text-gray-400 text-[11px] truncate max-w-xs">
                      • {booking.address.addressLine1}
                    </span>
                  )}
                </p>
              </div>
              <button
                onClick={() => setShowAssignModal(false)}
                className="text-gray-400 hover:text-gray-600 text-lg font-bold"
              >
                &times;
              </button>
            </div>

            {booking?.vendorId && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Booking is currently with</p>
                  <p className="text-sm font-bold text-gray-900 truncate">
                    {booking.vendorId.businessName || booking.vendorId.name || 'Partner'}
                    {booking.vendorId.phone && <span className="text-xs font-medium text-gray-500"> · {booking.vendorId.phone}</span>}
                  </p>
                </div>
                <span className={`shrink-0 text-[10px] font-extrabold uppercase px-2 py-1 rounded-full border ${currentPartnerAccepted ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                  {currentPartnerAccepted ? 'Accepted' : 'Offered · awaiting response'}
                </span>
              </div>
            )}

            {currentPartnerAccepted && booking?.bookingKind !== 'revisit' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                <p className="text-xs text-amber-900">
                  <span className="font-bold">{currentPartnerName}</span> has already accepted this booking. Choosing another partner below
                  takes the job away from them and returns their frozen lead fee.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="sm:w-44">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-800 mb-1">Penalty (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={penaltyAmount}
                      onChange={(e) => setPenaltyAmount(e.target.value)}
                      placeholder="0 = no penalty"
                      className="w-full border border-amber-200 rounded-lg p-2 text-xs bg-white outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-800 mb-1">Reason (optional)</label>
                    <input
                      type="text"
                      value={penaltyReason}
                      onChange={(e) => setPenaltyReason(e.target.value)}
                      placeholder="e.g. Partner not reachable / late"
                      className="w-full border border-amber-200 rounded-lg p-2 text-xs bg-white outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-amber-700">The penalty is deducted from {currentPartnerName}'s wallet. Any part the wallet cannot cover is added to their dues.</p>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-amber-200">
                  <p className="text-[11px] text-amber-900">Or send it to <span className="font-bold">every eligible partner in {bookingZoneName || 'this zone'}</span> (only this booking's zone) — first to accept gets it.</p>
                  <button
                    onClick={handleBroadcastToZone}
                    disabled={broadcasting || assigning}
                    className="shrink-0 px-3 py-2 rounded-lg bg-[#B33A35] hover:bg-[#9E2E2A] text-white text-xs font-bold disabled:opacity-50"
                  >
                    {broadcasting ? 'Broadcasting...' : 'Broadcast to Zone'}
                  </button>
                </div>
              </div>
            )}

            {booking?.bookingKind === 'revisit' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <label className="text-xs font-bold text-amber-900">
                  Vendor payout (₹)
                  <input
                    type="number"
                    min="0"
                    value={revisitPayout}
                    onChange={(event) => setRevisitPayout(event.target.value)}
                    className="mt-1 w-full border border-amber-200 bg-white rounded-lg px-3 py-2 text-sm"
                  />
                </label>
                <label className="flex items-center gap-3 text-xs font-bold text-amber-900 sm:pt-5">
                  <input
                    type="checkbox"
                    checked={revisitResponseRequired}
                    onChange={(event) => setRevisitResponseRequired(event.target.checked)}
                    className="h-4 w-4"
                  />
                  Show Accept / Reject to vendor
                </label>
                <p className="sm:col-span-2 text-[11px] text-amber-700">Off means the selected vendor is assigned directly. The customer is never charged.</p>
                {currentHolderId && (
                  <button
                    type="button"
                    onClick={() => handleAssignVendor(currentHolderId, true)}
                    disabled={assigning}
                    className="sm:col-span-2 justify-self-start px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {assigning ? 'Saving…' : 'Apply payout / response setting to current vendor'}
                  </button>
                )}
              </div>
            )}

            {/* Search Input & Zone Filter */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 relative">
                <input
                  type="text"
                  value={vendorSearch}
                  onChange={(e) => setVendorSearch(e.target.value)}
                  placeholder="Search vendor by name, business or phone..."
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                />
              </div>
              <div className="sm:w-64">
                <select
                  value={selectedZoneFilter}
                  onChange={(e) => setSelectedZoneFilter(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-xs bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none font-semibold text-gray-700"
                >
                  {bookingZoneName && (
                    <option value="booking_zone">📍 Booking Zone: {bookingZoneName}</option>
                  )}
                  <option value="all">🌐 All Zones</option>
                  {availableZones
                    .filter(z => z.id !== bookingZoneId)
                    .map(z => (
                      <option key={z.id} value={z.id}>📍 {z.name}</option>
                    ))
                  }
                </select>
              </div>
            </div>

            {/* Split layout columns */}
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 min-h-[300px] overflow-hidden">

              {/* Column 1: Nearby Vendors */}
              <div className="flex flex-col h-full border border-gray-100 rounded-xl p-3 bg-gray-50/50">
                <div className="flex items-center justify-between pb-2 border-b border-gray-200 mb-2">
                  <span className="font-bold text-xs text-gray-700 uppercase tracking-wider flex items-center gap-1">
                    📍 Nearby Vendors ({activeFilterZoneName || bookingZoneName || 'Booking Zone'})
                  </span>
                  <span className="bg-blue-100 text-blue-700 text-[10px] font-black px-2 py-0.5 rounded-full">
                    {nearbyVendors.length}
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-gray-100 pr-1 max-h-[350px]">
                  {vendorsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500"></div>
                    </div>
                  ) : nearbyVendors.length === 0 ? (
                    <p className="text-xs text-gray-500 text-center py-12 italic px-4">
                      No vendors in {activeFilterZoneName || bookingZoneName || 'this zone'} cover every service in this booking.
                    </p>
                  ) : (
                    nearbyVendors.map((vendor) => (
                      <div key={vendor._id} className={`py-2.5 flex justify-between items-center text-xs ${currentHolderId && String(vendor._id) === currentHolderId ? 'bg-amber-50/70 -mx-1 px-1 rounded-md' : ''}`}>
                        <div>
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="font-bold text-gray-800">{vendor.name || 'Vendor'}</span>
                            <span className={`px-1.5 py-0.2 rounded text-[8px] font-bold capitalize ${vendor.approvalStatus === 'approved' ? 'bg-blue-50 text-blue-700' : 'bg-yellow-50 text-yellow-700'}`}>
                              {vendor.approvalStatus || 'pending'}
                            </span>
                            {currentHolderId && String(vendor._id) === currentHolderId && (
                              <span className="px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase bg-amber-100 text-amber-800 border border-amber-300">
                                {currentPartnerAccepted ? 'Has this booking' : 'Offered now'}
                              </span>
                            )}
                          </div>
                          {vendor.businessName && (
                            <p className="text-blue-600 font-medium text-[10px] mt-0.5">{vendor.businessName}</p>
                          )}
                          <p className="text-gray-500 text-[10px]">{vendor.phone}</p>
                          {getVendorZoneNames(vendor) && (
                            <p className="text-emerald-700 bg-emerald-50 border border-emerald-200/60 rounded px-1.5 py-0.5 text-[9px] font-medium mt-1 inline-flex items-center gap-1">
                              📍 {getVendorZoneNames(vendor)}
                            </p>
                          )}
                        </div>
                        {currentHolderId && String(vendor._id) === currentHolderId ? (
                          <span className="px-3 py-1 rounded font-bold text-[10px] bg-amber-100 text-amber-800 border border-amber-200">Current</span>
                        ) : (
                          <button
                            onClick={() => handleAssignVendor(vendor._id)}
                            disabled={assigning}
                            className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded font-bold transition-colors disabled:opacity-50 text-[10px]"
                          >
                            {assigning ? '...' : 'Assign'}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Column 2: All Vendors */}
              <div className="flex flex-col h-full border border-gray-100 rounded-xl p-3 bg-gray-50/50">
                <div className="flex items-center justify-between pb-2 border-b border-gray-200 mb-2">
                  <span className="font-bold text-xs text-gray-700 uppercase tracking-wider">
                    🌐 All Registered Vendors
                  </span>
                  <span className="bg-gray-200 text-gray-700 text-[10px] font-black px-2 py-0.5 rounded-full">
                    {filteredVendors.length}
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-gray-100 pr-1 max-h-[350px]">
                  {vendorsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500"></div>
                    </div>
                  ) : filteredVendors.length === 0 ? (
                    <p className="text-xs text-gray-500 text-center py-12 italic px-4">
                      No vendors cover every service in this booking. Only vendors assigned all of
                      its sub-services can be assigned.
                    </p>
                  ) : (
                    filteredVendors.map((vendor) => (
                      <div key={vendor._id} className={`py-2.5 flex justify-between items-center text-xs ${currentHolderId && String(vendor._id) === currentHolderId ? 'bg-amber-50/70 -mx-1 px-1 rounded-md' : ''}`}>
                        <div>
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="font-bold text-gray-800">{vendor.name || 'Vendor'}</span>
                            <span className={`px-1.5 py-0.2 rounded text-[8px] font-bold capitalize ${vendor.approvalStatus === 'approved' ? 'bg-blue-50 text-blue-700' : 'bg-yellow-50 text-yellow-700'}`}>
                              {vendor.approvalStatus || 'pending'}
                            </span>
                            {currentHolderId && String(vendor._id) === currentHolderId && (
                              <span className="px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase bg-amber-100 text-amber-800 border border-amber-300">
                                {currentPartnerAccepted ? 'Has this booking' : 'Offered now'}
                              </span>
                            )}
                          </div>
                          {vendor.businessName && (
                            <p className="text-blue-600 font-medium text-[10px] mt-0.5">{vendor.businessName}</p>
                          )}
                          <p className="text-gray-500 text-[10px]">{vendor.phone}</p>
                          {getVendorZoneNames(vendor) && (
                            <p className="text-emerald-700 bg-emerald-50 border border-emerald-200/60 rounded px-1.5 py-0.5 text-[9px] font-medium mt-1 inline-flex items-center gap-1">
                              📍 {getVendorZoneNames(vendor)}
                            </p>
                          )}
                        </div>
                        {currentHolderId && String(vendor._id) === currentHolderId ? (
                          <span className="px-3 py-1 rounded font-bold text-[10px] bg-amber-100 text-amber-800 border border-amber-200">Current</span>
                        ) : (
                          <button
                            onClick={() => handleAssignVendor(vendor._id)}
                            disabled={assigning}
                            className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded font-bold transition-colors disabled:opacity-50 text-[10px]"
                          >
                            {assigning ? '...' : 'Assign'}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>

            {/* Footer */}
            <div className="flex justify-end pt-3 border-t border-gray-100 text-xs font-semibold">
              <button
                onClick={() => setShowAssignModal(false)}
                className="px-4 py-2 border border-gray-200 rounded-lg text-gray-650 hover:bg-gray-50 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Job Photo Lightbox */}
      {lightboxImg && (
        <div
          className="fixed inset-0 bg-black/85 z-[9999] flex items-center justify-center p-4"
          onClick={() => setLightboxImg(null)}
        >
          <button
            onClick={() => setLightboxImg(null)}
            className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors"
          >
            <FiX className="w-5 h-5" />
          </button>
          <img
            src={lightboxImg}
            alt="Job photo"
            className="max-w-full max-h-full rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </motion.div>
  );
};

export default BookingDetails;
