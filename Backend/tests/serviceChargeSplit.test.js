const test = require('node:test');
const assert = require('node:assert');

const { calculateServiceChargeSplit } = require('../utils/minCartPricing');

const settings = {
  serviceGstPercentage: 18,
  vendorTaxRatesByType: { unregistered: 5, registered: 5, composite: 5 }
};

test('worked example from the spec: ₹100 charge split ₹40 admin / ₹60 vendor reconciles exactly (with platform+level commission)', () => {
  const r = calculateServiceChargeSplit({
    adminShareConfigured: 40,
    vendorShareConfigured: 60,
    vendorType: 'unregistered',
    settings,
    platformCommPct: 10,
    levelCommPct: 20
  });
  assert.strictEqual(r.adminShareConfigured, 40);
  assert.strictEqual(r.vendorShareConfigured, 60);
  assert.strictEqual(r.adminGst, 6.1); // Extracted from Rs.40 inclusive of 18% GST
  assert.strictEqual(r.adminNet, 33.9);
  assert.strictEqual(r.vendorSgst, 1.43); // Extracted from Rs.60 inclusive of 5% GST
  assert.strictEqual(r.vendorCgst, 1.43);
  assert.strictEqual(r.vendorPlatformCommission, 6); // 10% of 60
  assert.strictEqual(r.vendorLevelCommission, 10.23); // 20% of (60 - 1.43 - 1.43 - 6)
  assert.strictEqual(r.vendorNet, 40.91);

  const reconciled = r.adminGst + r.adminNet + r.vendorSgst + r.vendorCgst
    + r.vendorPlatformCommission + r.vendorLevelCommission + r.vendorNet;
  assert.strictEqual(Math.round(reconciled * 100) / 100, 100);
});

test('zero shares produce a fully zeroed breakdown, no division errors', () => {
  const r = calculateServiceChargeSplit({
    adminShareConfigured: 0,
    vendorShareConfigured: 0,
    vendorType: 'unregistered',
    settings,
    platformCommPct: 10,
    levelCommPct: 20
  });
  assert.deepStrictEqual(r, {
    adminShareConfigured: 0,
    vendorShareConfigured: 0,
    adminGst: 0,
    adminNet: 0,
    vendorSgst: 0,
    vendorCgst: 0,
    vendorPlatformCommission: 0,
    vendorLevelCommission: 0,
    vendorNet: 0
  });
});

test('admin-only share (vendor gets nothing) still taxes correctly', () => {
  const r = calculateServiceChargeSplit({
    adminShareConfigured: 70,
    vendorShareConfigured: 0,
    vendorType: 'registered',
    settings,
    platformCommPct: 10,
    levelCommPct: 20
  });
  assert.strictEqual(r.vendorSgst, 0);
  assert.strictEqual(r.vendorCgst, 0);
  assert.strictEqual(r.vendorPlatformCommission, 0);
  assert.strictEqual(r.vendorLevelCommission, 0);
  assert.strictEqual(r.vendorNet, 0);
  assert.strictEqual(r.adminGst, 10.68);
  assert.strictEqual(r.adminNet, 59.32);
});

test('vendor-only share (admin gets nothing) runs the full cascade correctly', () => {
  const r = calculateServiceChargeSplit({
    adminShareConfigured: 0,
    vendorShareConfigured: 70,
    vendorType: 'composite',
    settings,
    platformCommPct: 10,
    levelCommPct: 20
  });
  assert.strictEqual(r.adminGst, 0);
  assert.strictEqual(r.adminNet, 0);
  assert.strictEqual(r.vendorSgst, 1.66);
  assert.strictEqual(r.vendorCgst, 1.67);
  assert.strictEqual(r.vendorPlatformCommission, 7); // 10% of 70
  assert.strictEqual(r.vendorLevelCommission, 11.93); // 20% of (70 - 1.66 - 1.67 - 7)
  assert.strictEqual(r.vendorNet, 47.74);
});

test('a registered vendor uses the registered tax rate, not the unregistered default', () => {
  const higherRateSettings = { serviceGstPercentage: 18, vendorTaxRatesByType: { unregistered: 5, registered: 12, composite: 5 } };
  const r = calculateServiceChargeSplit({
    adminShareConfigured: 0,
    vendorShareConfigured: 100,
    vendorType: 'registered',
    settings: higherRateSettings,
    platformCommPct: 15,
    levelCommPct: 10
  });
  assert.strictEqual(r.vendorSgst, 5.35);
  assert.strictEqual(r.vendorCgst, 5.36);
  assert.strictEqual(r.vendorPlatformCommission, 15); // 15% of 100
  assert.strictEqual(r.vendorLevelCommission, 7.43); // 10% of (100 - 5.35 - 5.36 - 15)
  assert.strictEqual(r.vendorNet, 66.86);
});

test('omitting platformCommPct/levelCommPct defaults both to 0 — vendor keeps everything after SGST/CGST', () => {
  const r = calculateServiceChargeSplit({
    adminShareConfigured: 0,
    vendorShareConfigured: 60,
    vendorType: 'unregistered',
    settings
  });
  assert.strictEqual(r.vendorPlatformCommission, 0);
  assert.strictEqual(r.vendorLevelCommission, 0);
  assert.strictEqual(r.vendorNet, 57.14); // Rs.60 ÷ 1.05, with GST extracted
});

test('a higher platform/level commission strictly reduces the vendor\'s net vs. a lower one, same base', () => {
  const low = calculateServiceChargeSplit({
    adminShareConfigured: 0, vendorShareConfigured: 100, vendorType: 'unregistered', settings,
    platformCommPct: 5, levelCommPct: 10
  });
  const high = calculateServiceChargeSplit({
    adminShareConfigured: 0, vendorShareConfigured: 100, vendorType: 'unregistered', settings,
    platformCommPct: 20, levelCommPct: 30
  });
  assert.ok(high.vendorNet < low.vendorNet);
  // SGST/CGST are unaffected by commission rates — only the commission-driven fields move.
  assert.strictEqual(low.vendorSgst, high.vendorSgst);
  assert.strictEqual(low.vendorCgst, high.vendorCgst);
});
