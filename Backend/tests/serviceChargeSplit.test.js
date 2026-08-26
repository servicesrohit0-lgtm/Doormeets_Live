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
  assert.strictEqual(r.adminGst, 7.2); // 18% of 40, GST-inclusive extraction
  assert.strictEqual(r.adminNet, 32.8);
  assert.strictEqual(r.vendorSgst, 1.5); // 2.5% of 60 (5% total, split 50/50)
  assert.strictEqual(r.vendorCgst, 1.5);
  assert.strictEqual(r.vendorPlatformCommission, 6); // 10% of 60
  assert.strictEqual(r.vendorLevelCommission, 10.2); // 20% of (60 - 1.5 - 1.5 - 6)
  assert.strictEqual(r.vendorNet, 40.8);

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
  assert.strictEqual(r.adminGst, 12.6);
  assert.strictEqual(r.adminNet, 57.4);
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
  assert.strictEqual(r.vendorSgst, 1.75);
  assert.strictEqual(r.vendorCgst, 1.75);
  assert.strictEqual(r.vendorPlatformCommission, 7); // 10% of 70
  assert.strictEqual(r.vendorLevelCommission, 11.9); // 20% of (70 - 1.75 - 1.75 - 7)
  assert.strictEqual(r.vendorNet, 47.6);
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
  assert.strictEqual(r.vendorSgst, 6);
  assert.strictEqual(r.vendorCgst, 6);
  assert.strictEqual(r.vendorPlatformCommission, 15); // 15% of 100
  assert.strictEqual(r.vendorLevelCommission, 7.3); // 10% of (100 - 6 - 6 - 15)
  assert.strictEqual(r.vendorNet, 65.7);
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
  assert.strictEqual(r.vendorNet, 57); // matches the pre-commission-cascade behavior exactly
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
