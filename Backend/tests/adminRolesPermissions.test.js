/**
 * Roles & Permissions: API guard, role sanitising, legacy key sync and zone scope.
 *   node tests/adminRolesPermissions.test.js
 * Uses an in-memory MongoDB; never touches the real database.
 */
const path = require('path');
const assert = require('assert');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const mongoose = require('mongoose');
const express = require('express');
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
  const mem = await MongoMemoryServer.create();
  await mongoose.connect(mem.getUri());
  const Admin = require('../models/Admin');
  const Role = require('../models/Role');
  const { generateAccessToken } = require('../utils/tokenService');
  const { adminAccessGuard, invalidateRoleCache } = require('../utils/adminAccess/guard');
  const { sanitizePermissions, applyRoleToAdmin, legacyKeysFor } = require('../utils/adminAccess/roleService');
  const { getAdminZoneScope } = require('../utils/adminFilterHelper');

  let passed = 0;
  const ok = (cond, msg) => { assert.ok(cond, msg); passed += 1; console.log('  PASS', msg); };

  // ── sanitising ──
  const clean = sanitizePermissions([
    { page: 'users_all', actions: ['edit', 'fly'] },       // view added, unknown action dropped
    { page: 'zones', actions: ['view'] },                   // Super-only page dropped
    { page: 'nope', actions: ['view'] },                     // unknown page dropped
    { page: 'commission', actions: ['delete'] }             // action the page does not have -> page dropped
  ]);
  ok(JSON.stringify(clean) === JSON.stringify([{ page: 'users_all', actions: ['view', 'edit'] }]), 'sanitize keeps only real page/actions and adds view');

  // ── app with the guard in front of stub handlers ──
  const app = express();
  app.use(express.json());
  app.use(require('../utils/adminAccess/activityLog').activityLogger);
  app.use(adminAccessGuard);
  app.all(/.*/, (req, res) => res.json({ reached: true }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (token, method, url, body, extra = {}) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...extra, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return r.status;
  };
  const tokenFor = (admin) => generateAccessToken({ userId: String(admin._id), role: 'ADMIN' });

  const role = await Role.create({
    name: 'Support', code: 'SUPPORT', zoneScope: 'assigned',
    permissions: sanitizePermissions([
      { page: 'users_all', actions: ['view'] },
      { page: 'users_bookings', actions: ['view'] },
      { page: 'financial_info', actions: ['configure'] },
      { page: 'bookings_instant', actions: ['configure'] },
      { page: 'bookings_all', actions: ['view', 'assign'] }
    ])
  });
  const roleAdmin = applyRoleToAdmin(new Admin({ name: 'Ramesh', email: 'r@x.com', password: 'secret123' }), role);
  await roleAdmin.save();
  const superAdmin = await Admin.create({ name: 'Boss', email: 's@x.com', password: 'secret123', role: 'SUPER_ADMIN' });
  const legacyAdmin = await Admin.create({ name: 'Old', email: 'o@x.com', password: 'secret123', role: 'ZONE_ADMIN' });
  const T = tokenFor(roleAdmin);

  ok(await call(T, 'GET', '/api/admin/users') === 200, 'role admin can view users');
  ok(await call(T, 'GET', '/api/admin/users/abc?x=1') === 200, 'role admin can open a user (query string ignored)');
  ok(await call(T, 'DELETE', '/api/admin/users/abc') === 403, 'role admin cannot delete a user');
  ok(await call(T, 'PUT', '/api/admin/users/abc/status') === 403, 'role admin cannot suspend a user');
  ok(await call(T, 'GET', '/api/admin/users/bookings') === 200, 'exact path beats /users/:id');
  ok(await call(T, 'POST', '/api/admin/bookings/b1/assign') === 200, 'assign allowed via bookings_all');
  ok(await call(T, 'POST', '/api/admin/bookings/b1/cancel') === 403, 'cancel (refund) not granted');
  ok(await call(T, 'GET', '/api/admin/vendors') === 200, 'vendor list allowed for booking assignment (bookings_all)');
  ok(await call(T, 'POST', '/api/admin/vendors/v1/approve') === 403, 'vendor approval not granted');
  ok(await call(T, 'GET', '/api/admin/settlements/pending') === 403, 'settlements not granted');
  ok(await call(T, 'GET', '/api/admin/categories') === 200, 'shared reference data allowed');
  ok(await call(T, 'GET', '/api/admin/some/unknown/thing') === 403, 'unmapped admin API refused (fail closed)');
  ok(await call(T, 'GET', '/api/admin/admins') === 200, 'Super-only route left to its own isSuperAdmin check');
  ok(await call(T, 'PUT', '/api/admin/settings', { serviceGstPercentage: 18 }) === 200, 'financial setting allowed with financial_info configure');
  ok(await call(T, 'PUT', '/api/admin/settings', { instantBookingZoneSettings: [] }) === 200, 'zone-wise instant booking setting allowed with bookings_instant configure');
  ok(await call(T, 'PUT', '/api/admin/settings', { serviceGstPercentage: 18, razorpayKeySecret: 'x' }) === 403, 'other settings in the same request refused');
  ok(await call(T, 'GET', '/api/public/home') === 200, 'non-admin paths untouched');
  ok(await call(null, 'DELETE', '/api/admin/users/abc') === 200, 'no token: left to the route authenticate (401 there)');
  ok(await call(tokenFor(superAdmin), 'DELETE', '/api/admin/users/abc') === 200, 'Super Admin passes everything');
  ok(await call(tokenFor(legacyAdmin), 'DELETE', '/api/admin/users/abc') === 200, 'admin without a role keeps older per-route checks');

  role.isActive = false; await role.save(); invalidateRoleCache(role._id);
  ok(await call(T, 'GET', '/api/admin/users') === 403, 'inactive role grants nothing');
  ok(await call(T, 'GET', '/api/admin/auth/profile') === 200, 'inactive role can still reach own profile');
  role.isActive = true; await role.save(); invalidateRoleCache(role._id);

  // ── legacy keys for the sidebar ──
  const keys = legacyKeysFor(role);
  ok(keys.includes('view_users') && keys.includes('view_users_all') && keys.includes('view_users_bookings'), 'sidebar keys derived from the role');
  ok(!keys.includes('view_users_analytics') && !keys.includes('view_vendors'), 'no keys for pages the role lacks');
  ok(roleAdmin.permissions.find((p) => p.key === 'view_users_all').enabled === true, 'admin permissions synced from role');

  // ── zones come from the role ──
  const Zone = require('../models/Zone');
  const square = { type: 'Polygon', coordinates: [[[75, 22], [76, 22], [76, 23], [75, 23], [75, 22]]] };
  const zoneId = (await Zone.create({ name: 'Test Zone A', coordinates: square }))._id;
  const zone2 = (await Zone.create({ name: 'Test Zone B', coordinates: square }))._id;
  role.zones = [zoneId, zone2]; await role.save();
  roleAdmin.assignedVendors = [new mongoose.Types.ObjectId()];
  applyRoleToAdmin(roleAdmin, role);
  ok(roleAdmin.assignedZones.map(String).join() === [zoneId, zone2].map(String).join() && String(roleAdmin.zoneId) === String(zoneId), 'role zones copied onto the admin');
  ok(roleAdmin.assignedVendors.length === 0, 'old per-admin vendor picks cleared by the role');
  ok(roleAdmin.approvalControlEnabled === false, 'approval control OFF by default from the role');
  role.approvalControlEnabled = true;
  applyRoleToAdmin(roleAdmin, role);
  ok(roleAdmin.approvalControlEnabled === true, 'approval control comes from the role');
  role.approvalControlEnabled = false;
  await roleAdmin.save();
  const { syncAdminsForRole } = require('../utils/adminAccess/roleService');
  role.zones = [zone2]; await role.save();
  await syncAdminsForRole(role);
  const synced = await Admin.findById(roleAdmin._id);
  ok(synced.assignedZones.map(String).join() === String(zone2), 'editing role zones updates its admins');
  let scope = await getAdminZoneScope(synced.toObject());
  ok(!scope.isSuperAdmin && scope.zoneIds.length === 1 && scope.zoneIds[0] === String(zone2), 'assigned: admin limited to the role zones');
  roleAdmin.assignedZones = [zoneId];
  roleAdmin.zoneScopeMode = 'all';
  scope = await getAdminZoneScope(roleAdmin.toObject());
  ok(scope.isSuperAdmin === true, 'all: admin sees every zone');
  roleAdmin.zoneScopeMode = 'none';
  scope = await getAdminZoneScope(roleAdmin.toObject());
  ok(!scope.isSuperAdmin && scope.zoneIds.length === 0, 'none: admin sees no zone data');

  // ── Phase 2: maker-checker ──
  const ApprovalRequest = require('../models/ApprovalRequest');
  const AdminActivity = require('../models/AdminActivity');
  const svc = require('../utils/adminAccess/approvalService');
  process.env.PORT = String(server.address().port); // approvals replay against this test server

  const managerRole = await Role.create({
    name: 'Zone Manager', code: 'ZONE_MANAGER', zoneScope: 'assigned', zones: [zoneId],
    permissions: sanitizePermissions([{ page: 'vendors_wallets', actions: ['view', 'process'] }]),
    approvalEnabled: true, financialLimit: 5000, approvalActions: ['wallet'], approverRoleId: null
  });
  const makerRole = await Role.create({
    name: 'Zone Support 2', code: 'ZONE_SUPPORT_2', zoneScope: 'assigned', zones: [zoneId],
    permissions: sanitizePermissions([{ page: 'vendors_wallets', actions: ['view', 'process'] }, { page: 'users_all', actions: ['view', 'delete'] }, { page: 'plans', actions: ['view', 'edit'] }]),
    approvalEnabled: true, financialLimit: 1000, approvalActions: ['wallet', 'delete'], approverRoleId: managerRole._id
  });
  await makerRole.populate('zones', 'name'); await managerRole.populate('zones', 'name');
  const maker = applyRoleToAdmin(new Admin({ name: 'Maker', email: 'maker@x.com', password: 'secret123' }), makerRole); await maker.save();
  const manager = applyRoleToAdmin(new Admin({ name: 'Manager', email: 'mgr@x.com', password: 'secret123' }), managerRole); await manager.save();
  const otherZoneMgr = applyRoleToAdmin(new Admin({ name: 'Far Manager', email: 'far@x.com', password: 'secret123' }), { ...managerRole.toObject(), zones: [{ _id: zone2, name: 'B' }] }); await otherZoneMgr.save();
  const MT = tokenFor(maker);
  const vendorId = new mongoose.Types.ObjectId();
  const adjust = (amount, confirm = true) => call(MT, 'POST', `/api/admin/vendors/${vendorId}/wallet/adjust`, { amount, type: 'credit', reason: 'test' }, confirm ? { 'x-confirm-approval': '1' } : {});

  ok(svc.needsApproval(makerRole, 'wallet', 1500) && !svc.needsApproval(makerRole, 'wallet', 1000), 'money action needs approval only above the limit');
  ok(svc.needsApproval(makerRole, 'delete', null) && !svc.needsApproval(makerRole, 'rates', null), 'non-money types: only the ticked ones');
  ok(await adjust(800) === 200, 'within the limit: runs at once');
  ok(await adjust(1500, false) === 409, 'above what is left of the wallet limit: asks first (409)');
  ok(await adjust(1500) === 202, 'above the limit: held for approval (202)');
  ok(await adjust(1500) === 202 && await ApprovalRequest.countDocuments({ requestedBy: maker._id }) === 1, 'sending it again does not make a second request');
  ok(await call(MT, 'PUT', '/api/admin/plans/64b000000000000000000001', { name: 'x' }) === 200, 'type not ticked (rates): runs at once');
  ok(await call(MT, 'DELETE', `/api/admin/users/${new mongoose.Types.ObjectId()}`) === 202, 'permanent delete always held when ticked');

  const del = await ApprovalRequest.findOne({ requestedBy: maker._id, type: 'delete' });
  ok(del.approverRoleId === null && del.approverRoleName === 'Super Admin', 'approver role without that right itself: request goes to Super Admin');
  ok(!(await svc.canDecide(manager, del)).ok, 'approver role without the right cannot decide it');
  const pending = await ApprovalRequest.findOne({ requestedBy: maker._id, type: 'wallet' });
  ok(pending.amount === 1500 && pending.approverRoleName === 'Zone Manager' && pending.status === 'pending', 'request keeps amount, approver role and status');
  const forged = await fetch(`${base}/api/admin/vendors/${vendorId}/wallet/adjust`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${MT}`, 'X-Approval-Id': String(pending._id), 'X-Approval-Sig': 'nope' }, body: JSON.stringify({ amount: 1500 }) });
  ok(forged.status === 403, 'forged approval header refused');

  ok(!(await svc.canDecide(maker, pending)).ok, 'maker cannot approve own request');
  ok(!(await svc.canDecide(otherZoneMgr, pending)).ok, 'approver of another zone cannot decide');
  ok((await svc.canDecide(manager, pending)).ok, 'approver role admin of the same zone can decide');
  ok((await svc.canDecide(superAdmin, pending)).ok, 'Super Admin can always decide');

  const done = await svc.approve(pending._id, manager, 'ok');
  ok(done.status === 'approved' && done.result.statusCode === 200, 'approve runs the original call (replayed for the maker)');
  const replayLog = await new Promise((r) => setTimeout(async () => r(await AdminActivity.findOne({ approvalRequestId: pending._id }).lean()), 300));

  ok(replayLog && replayLog.outcome === 'done' && replayLog.adminName === 'Maker', 'activity log records the approved run for the maker');

  // above the manager's own limit -> escalates to Super Admin
  ok(await adjust(9000) === 202, 'big amount held');
  const big = await ApprovalRequest.findOne({ requestedBy: maker._id, amount: 9000 });
  const esc = await svc.approve(big._id, manager, '');
  ok(esc.status === 'pending' && esc.approverRoleId === null && esc.approverRoleName === 'Super Admin', 'above the approver\'s own limit: sent up to Super Admin');
  ok(!(await svc.canDecide(manager, esc)).ok, 'after escalation the manager cannot decide it');
  const rej = await svc.reject(big._id, superAdmin, 'too much');
  ok(rej.status === 'rejected', 'Super Admin can reject');
  let threw = false; try { await svc.approve(big._id, superAdmin, ''); } catch { threw = true; }
  ok(threw, 'a decided request cannot be approved again');

  const heldLog = await new Promise((r) => setTimeout(async () => r(await AdminActivity.findOne({ outcome: 'sent_for_approval' }).lean()), 200));
  ok(!!heldLog, 'activity log records "sent for approval"');

  server.close();
  await mongoose.disconnect();
  await mem.stop();
  console.log(`\nALL ${passed} CHECKS PASSED`);
  process.exit(0);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
