const test = require('node:test');
const assert = require('node:assert');

/**
 * Admin "Commission Earnings" reporting for a booking that has a VendorBill.
 *
 * Mirrors the bill branch of adminTransactionController.getEarningsBreakdown. The bug this
 * pins: Admin Gross used to read bill.adminMarginGross, which covers only the SERVICE lines,
 * while Customer Pay read bill.grandTotal, which also includes parts, visiting charges,
 * transport and the instant fee. A parts-heavy booking therefore showed a large Customer Pay
 * next to ₹0 admin margin.
 */
const reportRowFromBill = (bill) => {
  const adminGrossShare = bill.companyRevenue !== undefined && bill.companyRevenue !== null
    ? bill.companyRevenue
    : (bill.adminMarginGross || 0);

  return {
    customerPay: bill.grandTotal,
    adminGrossShare,
    adminTaxableEarning: parseFloat((adminGrossShare - (bill.adminMarginGst || 0)).toFixed(2))
  };
};

/** A bill where the service margin clamps to 0 but parts/charges still earn the platform money. */
const partsHeavyBill = () => ({
  grandTotal: 2099,
  // Service line: customer-side portion (base + GST) is below the vendor's configured payout
  // base, so max(0, itemTotal - base) clamps to 0.
  adminMarginGross: 0,
  adminMarginGst: 0,
  adminMarginNet: 0,
  totalPartsBase: 1200,
  vendorPartsEarning: 120,      // partsPayoutPercentage = 10%
  vendorServiceEarning: 614,
  vendorTotalEarning: 734,
  companyRevenue: 2099 - 734    // 1365
});

test('THE BUG: a parts-heavy booking no longer reports 0 admin gross', () => {
  const row = reportRowFromBill(partsHeavyBill());

  assert.strictEqual(row.customerPay, 2099);
  assert.strictEqual(row.adminGrossShare, 1365, 'must reflect the real platform take, not 0');
  assert.notStrictEqual(row.adminGrossShare, 0);
});

test('admin gross + vendor payout always reconcile to what the customer paid', () => {
  const bill = partsHeavyBill();
  const row = reportRowFromBill(bill);
  assert.strictEqual(
    parseFloat((row.adminGrossShare + bill.vendorTotalEarning).toFixed(2)),
    bill.grandTotal
  );
});

test('the platform GST on the service margin is deducted for net, and only once', () => {
  const bill = { ...partsHeavyBill(), adminMarginGross: 400, adminMarginGst: 72 };
  const row = reportRowFromBill(bill);
  assert.strictEqual(row.adminGrossShare, 1365);
  assert.strictEqual(row.adminTaxableEarning, 1365 - 72);
});

test('a service-only bill is unchanged by the fix', () => {
  // No parts, no extra charges: companyRevenue equals the service margin, so the reported
  // figure is identical to what the old code produced.
  const bill = {
    grandTotal: 1000,
    adminMarginGross: 300,
    adminMarginGst: 54,
    adminMarginNet: 246,
    totalPartsBase: 0,
    vendorPartsEarning: 0,
    vendorTotalEarning: 700,
    companyRevenue: 300
  };
  const row = reportRowFromBill(bill);
  assert.strictEqual(row.adminGrossShare, 300, 'must match the old adminMarginGross exactly');
  assert.strictEqual(row.adminTaxableEarning, 246);
});

test('an older bill with no companyRevenue falls back to the service margin', () => {
  const bill = { grandTotal: 900, adminMarginGross: 250, adminMarginGst: 45 };
  const row = reportRowFromBill(bill);
  assert.strictEqual(row.adminGrossShare, 250);
  assert.strictEqual(row.adminTaxableEarning, 205);
});

test('companyRevenue of 0 is honoured, not treated as missing', () => {
  // A genuinely zero-margin booking must report 0 — not fall through to adminMarginGross.
  const bill = { grandTotal: 500, companyRevenue: 0, adminMarginGross: 999, adminMarginGst: 0 };
  const row = reportRowFromBill(bill);
  assert.strictEqual(row.adminGrossShare, 0);
});
