const test = require('node:test');
const assert = require('node:assert');
const { splitBookingMoney } = require('../utils/bookingMoneySplit');

const sum = (r) => Math.round((r.platformEarning + r.platformTax + r.vendorEarning + r.vendorTax + r.tds) * 100) / 100;

test('a normal bill: the four parts are the bill\'s own figures and add up to the amount', () => {
  const bill = { grandTotal: 796, vendorTotalEarning: 533.34, vendorServiceSgst: 13.33, vendorServiceCgst: 13.33, adminMarginGross: 236, adminMarginGst: 36 };
  const r = splitBookingMoney({ finalAmount: 796, vendorShare: 533.34 }, bill);
  assert.deepStrictEqual(r, { amount: 796, platformEarning: 200, platformTax: 36, vendorEarning: 533.34, vendorTax: 26.66, tds: 0, check: 'OK' });
});

test('stored margin figures that disagree with the money (older bookings) cannot make the platform tax exceed its earning', () => {
  // DM-NK7UP: the booking says margin gross 2169 / gst 330.86 (wrong); the money says the platform kept 2569 - 1950.48 - 97.52 = 521
  const bill = { grandTotal: 2569, vendorTotalEarning: 1950.48, vendorServiceSgst: 48.76, vendorServiceCgst: 48.76, adminMarginGross: 521, adminMarginGst: 79.48 };
  const r = splitBookingMoney({ finalAmount: 2569, vendorShare: 1950.48, adminMarginGross: 2169, adminMarginGst: 330.86, adminMarginNet: 1838.14, taxBreakdown: { vendor: { taxPaid: 97.52 } } }, bill);
  assert.strictEqual(r.amount, 2569);
  assert.ok(r.platformTax < r.platformEarning, 'tax is smaller than the earning');
  assert.ok(Math.abs(r.platformTax - 79.48) < 0.05 && Math.abs(r.platformEarning - 441.52) < 0.05);
  assert.strictEqual(sum(r), 2569);
});

test('the vendor tax comes from the bill (it includes the minimum-cart charge share the old breakdown missed)', () => {
  const bill = { grandTotal: 148, vendorTotalEarning: 102.86, vendorServiceSgst: 2.57, vendorServiceCgst: 2.57, adminMarginGross: 40, adminMarginGst: 6.1 };
  const r = splitBookingMoney({ finalAmount: 148, vendorShare: 102.86, taxBreakdown: { vendor: { taxPaid: 1.86 } } }, bill);
  assert.strictEqual(r.vendorTax, 5.14);
  assert.strictEqual(r.platformEarning, 33.9); assert.strictEqual(r.platformTax, 6.1);
  assert.strictEqual(sum(r), 148);
});

test('what the customer actually paid: penalty added, promo / loyalty / voucher taken off, TDS kept apart', () => {
  // bill 50 + admin penalty 50 = 100 paid; the penalty is 100% platform money
  const pen = splitBookingMoney({ finalAmount: 100, penalty: 50, vendorShare: 31.63, taxBreakdown: { vendor: { taxPaid: 1.76 } } }, { grandTotal: 50, vendorTotalEarning: 31.63, vendorServiceSgst: 0.88, vendorServiceCgst: 0.88 });
  assert.strictEqual(pen.amount, 100); assert.strictEqual(sum(pen), 100);
  // bill 249, promo 45: the customer paid 204
  const promo = splitBookingMoney({ finalAmount: 102, originalAmount: 249, promoDiscountAmount: 45, vendorShare: 139.4 }, { grandTotal: 249, vendorTotalEarning: 139.4, vendorServiceSgst: 4.05, vendorServiceCgst: 4.05 });
  assert.strictEqual(promo.amount, 204); assert.strictEqual(sum(promo), 204);
  // with TDS: 1% of 533.34 = 5.33 withheld, the vendor payout is 528.01, the total still adds up
  const tds = splitBookingMoney({ finalAmount: 796, vendorShare: 528.01, vendorTds: 5.33 }, { grandTotal: 796, vendorTotalEarning: 528.01, vendorServiceSgst: 13.33, vendorServiceCgst: 13.33, adminMarginGross: 236, adminMarginGst: 36 });
  assert.strictEqual(tds.tds, 5.33); assert.strictEqual(sum(tds), 796);
  assert.strictEqual(tds.platformEarning + tds.platformTax, 236, 'the platform keeps its 236 whatever the TDS');
});

test('a booking where the platform paid the vendor more than the customer paid: negative earning, no tax, still adds up', () => {
  const r = splitBookingMoney({ finalAmount: 378, vendorShare: 575.24, taxBreakdown: { vendor: { taxPaid: 28.76 } } }, { grandTotal: 378, vendorTotalEarning: 575.24 });
  assert.strictEqual(r.platformEarning, -226); assert.strictEqual(r.platformTax, 0); assert.strictEqual(sum(r), 378);
});

test('no bill at all: booking figures only, still adds up', () => {
  const r = splitBookingMoney({ finalAmount: 1180, vendorShare: 1180 }, null);
  assert.strictEqual(r.amount, 1180); assert.strictEqual(sum(r), 1180); assert.strictEqual(r.platformEarning, 0);
});

test('promo: the bill figures plus the platform half of the promo reconcile exactly (check OK); a bad bill is flagged, not hidden', () => {
  // bill 249, margin 79, vendor payout already reduced by his half (22.5): the customer paid 249 - 45 = 204
  const ok = splitBookingMoney({ finalAmount: 102, originalAmount: 249, promoDiscountAmount: 45, promoVendorShare: 22.5, promoAdminShare: 22.5, vendorShare: 139.4 },
    { grandTotal: 249, vendorTotalEarning: 139.4, vendorServiceSgst: 4.05, vendorServiceCgst: 4.05, adminMarginGross: 79, adminMarginGst: 12.06 });
  assert.strictEqual(ok.amount, 204); assert.strictEqual(ok.check, 'OK'); assert.strictEqual(sum(ok), 204);
  // a vendor payout bigger than the whole bill (DM-ZW45R): shown as a negative platform earning with a visible note
  const bad = splitBookingMoney({ finalAmount: 378, vendorShare: 575.24, taxBreakdown: { vendor: { taxPaid: 28.76 } } }, { grandTotal: 378, vendorTotalEarning: 575.24, adminMarginGross: 0 });
  assert.match(bad.check, /margin|Adjusted/); assert.strictEqual(sum(bad), 378);
});
