/**
 * What happened to the money of one completed booking, in five parts that ALWAYS add up to what the customer paid.
 * Everything comes from the VENDOR BILL (the single source of truth of a booking's money); the booking's own margin fields
 * are not used because older bookings carry figures that disagree with the bill.
 *
 *   amount          what the customer actually handed over: bill grand total + any admin penalty - promo / voucher / loyalty discounts
 *   vendorEarning   the vendor's profit after their SGST / CGST, commissions and TDS           (bill.vendorTotalEarning = booking.vendorShare)
 *   vendorTax       the vendor's SGST + CGST                                                     (bill.vendorServiceSgst + Cgst)
 *   tds             TDS withheld from the vendor's profit, held for the government              (bill.vendorTds)
 *   platformTax     the GST inside the platform's share                                          (bill.adminMarginGst)
 *   platformEarning the platform's profit after its own GST                                      (bill.adminMarginNet)
 *   platform share = the bill's admin margin + the penalty - the platform's half of a promo - voucher - loyalty
 *
 * `check` is "OK" when the bill's own figures add up to the amount. When they do not (a vendor bill with a wrong payout, an
 * old booking without a bill) the difference is put on the platform's earning so the five parts still add up, and `check`
 * says how much was adjusted, so a data problem is visible in the report instead of hiding in it.
 */
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const MAX_RATIO = 18 / 118;

const splitBookingMoney = (b, bill = null) => {
  const penalty = Math.max(0, Number(b.penalty) || 0);
  let base = Number(b.originalAmount || b.finalAmount || b.basePrice || 0);
  if (penalty > 0) base = Math.max(0, base - penalty);
  if (bill && Number(bill.grandTotal) > 0) base = Number(bill.grandTotal);
  const promo = Number(b.promoDiscountAmount) || 0;
  const voucher = Number(b.voucherDiscountAmount) || 0;
  const loyalty = Number(b.loyaltyDiscountAmount) || 0;
  const amount = r2(Math.max(0, base + penalty - promo - voucher - loyalty));

  const vendorEarning = r2(b.vendorShare ?? bill?.vendorTotalEarning ?? 0);
  const billTax = (Number(bill?.vendorServiceSgst) || 0) + (Number(bill?.vendorServiceCgst) || 0);
  const vendorTax = r2(bill && billTax > 0 ? billTax : (b.taxBreakdown?.vendor?.taxPaid ?? 0));
  const tds = r2(b.vendorTds || bill?.vendorTds || 0);

  // the platform's share, straight from the bill
  const billGross = Number(bill?.adminMarginGross) || 0;
  const billGst = Number(bill?.adminMarginGst) || 0;
  let platformShare;
  let check = 'OK';
  if (bill && billGross > 0) {
    platformShare = r2(billGross + penalty - (Number(b.promoAdminShare) || 0) - voucher - loyalty);
  } else {
    platformShare = r2(amount - vendorEarning - vendorTax - tds); // no bill margin: what is left
    check = bill ? 'No margin on the bill' : 'No bill';
  }
  const residual = r2(amount - vendorEarning - vendorTax - tds - platformShare);
  if (Math.abs(residual) > 0.05) {
    platformShare = r2(platformShare + residual);
    check = `Adjusted ₹${residual > 0 ? '+' : ''}${residual} (the bill does not add up)`;
  }

  let ratio = MAX_RATIO;
  if (billGross > 0) ratio = billGst / billGross;
  else if (Number(b.taxBreakdown?.admin?.marginGross) > 0) ratio = (Number(b.taxBreakdown.admin.gstOnMargin) || 0) / Number(b.taxBreakdown.admin.marginGross);
  ratio = Math.min(MAX_RATIO, Math.max(0, ratio));
  const platformTax = platformShare > 0 ? r2(platformShare * ratio) : 0;
  const platformEarning = r2(platformShare - platformTax);

  return { amount, platformEarning, platformTax, vendorEarning, vendorTax, tds, check };
};

module.exports = { splitBookingMoney };
