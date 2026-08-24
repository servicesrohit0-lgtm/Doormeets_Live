const test = require('node:test');
const assert = require('node:assert');

const { calculateServiceChargeSplit } = require('../utils/minCartPricing');

const settings = {
  serviceGstPercentage: 18,
  vendorTaxRatesByType: { unregistered: 5, registered: 5, composite: 5 }
};

test('worked example from the spec: ₹100 charge split ₹40 admin / ₹60 vendor reconciles exactly', () => {
  const r = calculateServiceChargeSplit({
    adminShareConfigured: 40,
    vendorShareConfigured: 60,
    vendorType: 'unregistered',
    settings
  });
  assert.strictEqual(r.adminShareConfigured, 40);
  assert.strictEqual(r.vendorShareConfigured, 60);
  assert.strictEqual(r.adminGst, 7.2); // 18% of 40, GST-inclusive extraction
  assert.strictEqual(r.adminNet, 32.8);
  assert.strictEqual(r.vendorSgst, 1.5); // 2.5% of 60 (5% total, split 50/50)
  assert.strictEqual(r.vendorCgst, 1.5);
  assert.strictEqual(r.vendorNet, 57);

  const reconciled = r.adminGst + r.adminNet + r.vendorSgst + r.vendorCgst + r.vendorNet;
  assert.strictEqual(Math.round(reconciled * 100) / 100, 100);
});

test('zero shares produce a fully zeroed breakdown, no division errors', () => {
  const r = calculateServiceChargeSplit({ adminShareConfigured: 0, vendorShareConfigured: 0, vendorType: 'unregistered', settings });
  assert.deepStrictEqual(r, {
    adminShareConfigured: 0,
    vendorShareConfigured: 0,
    adminGst: 0,
    adminNet: 0,
    vendorSgst: 0,
    vendorCgst: 0,
    vendorNet: 0
  });
});

test('admin-only share (vendor gets nothing) still taxes correctly', () => {
  const r = calculateServiceChargeSplit({ adminShareConfigured: 70, vendorShareConfigured: 0, vendorType: 'registered', settings });
  assert.strictEqual(r.vendorSgst, 0);
  assert.strictEqual(r.vendorCgst, 0);
  assert.strictEqual(r.vendorNet, 0);
  assert.strictEqual(r.adminGst, 12.6);
  assert.strictEqual(r.adminNet, 57.4);
});

test('vendor-only share (admin gets nothing) still taxes correctly', () => {
  const r = calculateServiceChargeSplit({ adminShareConfigured: 0, vendorShareConfigured: 70, vendorType: 'composite', settings });
  assert.strictEqual(r.adminGst, 0);
  assert.strictEqual(r.adminNet, 0);
  assert.strictEqual(r.vendorSgst, 1.75);
  assert.strictEqual(r.vendorCgst, 1.75);
  assert.strictEqual(r.vendorNet, 66.5);
});

test('a registered vendor uses the registered tax rate, not the unregistered default', () => {
  const higherRateSettings = { serviceGstPercentage: 18, vendorTaxRatesByType: { unregistered: 5, registered: 12, composite: 5 } };
  const r = calculateServiceChargeSplit({ adminShareConfigured: 0, vendorShareConfigured: 100, vendorType: 'registered', settings: higherRateSettings });
  assert.strictEqual(r.vendorSgst, 6);
  assert.strictEqual(r.vendorCgst, 6);
  assert.strictEqual(r.vendorNet, 88);
});
