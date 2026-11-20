/**
 * What happened to the money of one completed booking, in five parts that ALWAYS add up to what the customer paid:
 *
 *   amount          what the customer actually handed over (the same rule the settlement uses: the bill's grand total
 *                   or the booking total, plus any admin penalty, minus promo / voucher / loyalty discounts)
 *   vendorEarning   the vendor's profit, after their SGST / CGST, the commissions and TDS      (booking.vendorShare)
 *   vendorTax       the SGST + CGST charged to the vendor                                       (the vendor bill)
 *   tds             TDS withheld from the vendor's profit, held for the government              (booking.vendorTds)
 *   platformTax     the GST inside the platform's share
 *   platformEarning the platform's profit, after its own GST
 *
 * The platform's share is what is LEFT of the amount after the vendor's parts and the TDS. (The margin figures stored on
 * some older bookings do not agree with the money that really moved, so they are only used for the GST *rate*, never for
 * the amount.) The platform GST is that share times the bill's own GST / margin ratio (18/118 at the usual 18% inclusive),
 * so it can never be larger than the earning. A booking where the platform paid the vendor more than the customer paid
 * shows a negative platform earning and no platform tax.
 */
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const MAX_RATIO = 18 / 118;

const splitBookingMoney = (b, bill = null) => {
  const penalty = Math.max(0, Number(b.penalty) || 0);
  let base = Number(b.originalAmount || b.finalAmount || b.basePrice || 0);
  if (penalty > 0) base = Math.max(0, base - penalty);
  if (bill && Number(bill.grandTotal) > 0) base = Number(bill.grandTotal);
  const discounts = (Number(b.promoDiscountAmount) || 0) + (Number(b.voucherDiscountAmount) || 0) + (Number(b.loyaltyDiscountAmount) || 0);
  const amount = r2(Math.max(0, base + penalty - discounts));

  const vendorEarning = r2(b.vendorShare ?? bill?.vendorTotalEarning ?? 0);
  const billTax = (Number(bill?.vendorServiceSgst) || 0) + (Number(bill?.vendorServiceCgst) || 0);
  const vendorTax = r2(bill && billTax > 0 ? billTax : (b.taxBreakdown?.vendor?.taxPaid ?? 0));
  const tds = r2(b.vendorTds || bill?.vendorTds || 0);

  const platformShare = r2(amount - vendorEarning - vendorTax - tds);
  let ratio = MAX_RATIO;
  const billGross = Number(bill?.adminMarginGross) || 0;
  const tbGross = Number(b.taxBreakdown?.admin?.marginGross) || 0;
  if (billGross > 0) ratio = (Number(bill.adminMarginGst) || 0) / billGross;
  else if (tbGross > 0) ratio = (Number(b.taxBreakdown.admin.gstOnMargin) || 0) / tbGross;
  ratio = Math.min(MAX_RATIO, Math.max(0, ratio));
  const platformTax = platformShare > 0 ? r2(platformShare * ratio) : 0;
  const platformEarning = r2(platformShare - platformTax);

  return { amount, platformEarning, platformTax, vendorEarning, vendorTax, tds };
};

module.exports = { splitBookingMoney };
