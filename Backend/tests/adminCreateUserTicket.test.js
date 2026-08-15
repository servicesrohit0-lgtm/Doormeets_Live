const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Admin opening a support ticket on a user's behalf — for named users or for everyone.
 *
 * The load-bearing detail is WHO OWNS the resulting ticket. It has to be created as the recipient
 * (creatorRole 'user', creatorId = them) or it never appears under their "My Support Requests"
 * and they can never reply, since the user endpoints all scope on `creatorId`. Only the opening
 * message is the admin's.
 *
 * The other trap is bulk creation: `insertMany` skips save middleware, so the pre('save') hook
 * that mints ticket numbers never runs, and the hook's own 4-digit suffix has just 9000 values
 * per day. Both would surface as unique-index collisions only once a broadcast got big enough,
 * so the numbering is pinned here at a size where the birthday odds would bite.
 */

const {
  createTicketForUser,
  searchTicketRecipients
} = require('../controllers/adminControllers/adminSupportController');
const Ticket = require('../models/Ticket');
const User = require('../models/User');
const Notification = require('../models/Notification');

let mongod;
const ADMIN_ID = new mongoose.Types.ObjectId();

const makeUser = (overrides = {}) => ({
  name: 'Test User',
  phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`,
  isActive: true,
  ...overrides
});

const captureResponse = () => {
  const out = {};
  out.status = (code) => {
    out.statusCode = code;
    return out;
  };
  out.json = (body) => {
    out.body = body;
    return out;
  };
  return out;
};

const runCreate = async (body, { expect = 201 } = {}) => {
  const res = captureResponse();
  await createTicketForUser({ body, user: { id: ADMIN_ID, role: 'SUPER_ADMIN' } }, res);
  assert.strictEqual(res.statusCode, expect, `expected ${expect}, got ${res.statusCode}: ${JSON.stringify(res.body)}`);
  return res.body;
};

const runSearch = async (query = {}) => {
  const res = captureResponse();
  await searchTicketRecipients({ query, user: { role: 'SUPER_ADMIN' } }, res);
  assert.strictEqual(res.statusCode, 200);
  return res.body;
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'admin-ticket-test' });
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test.beforeEach(async () => {
  await Promise.all([Ticket.deleteMany({}), User.deleteMany({}), Notification.deleteMany({})]);
});

test('a ticket opened for a user belongs to that user, with the admin as the first message', async () => {
  const user = await User.create(makeUser({ name: 'Asha' }));

  const body = await runCreate({
    target: 'user',
    userIds: [String(user._id)],
    subject: 'About your recent booking',
    message: 'We noticed an issue with your last visit.'
  });

  assert.strictEqual(body.created, 1);

  const ticket = await Ticket.findOne({ creatorId: user._id }).lean();
  assert.ok(ticket, 'ticket exists');
  // Ownership: the user endpoints query on creatorId/creatorRole, so anything else makes the
  // ticket invisible and unanswerable to the person it is addressed to.
  assert.strictEqual(ticket.creatorRole, 'user');
  assert.strictEqual(String(ticket.creatorId), String(user._id));
  assert.strictEqual(ticket.creatorModel, 'User');
  // Provenance: recorded, but it does not change who owns the ticket.
  assert.strictEqual(String(ticket.createdByAdmin), String(ADMIN_ID));
  assert.strictEqual(ticket.broadcastId, null, 'a single ticket is not a broadcast');

  assert.strictEqual(ticket.messages.length, 1);
  assert.strictEqual(ticket.messages[0].sender, 'admin');
  assert.strictEqual(ticket.messages[0].senderModel, 'Admin');
  assert.strictEqual(ticket.status, 'waiting_on_user', 'an outreach starts waiting on the recipient');
  assert.ok(/^TKT-U-\d{8}-/.test(ticket.ticketNumber), `unexpected number ${ticket.ticketNumber}`);
});

test('the user can find and reply to an admin-opened ticket through their own endpoints', async () => {
  const { getMyTickets, replyToTicket } = require('../controllers/userControllers/userSupportController');
  const user = await User.create(makeUser());

  await runCreate({
    target: 'user',
    userIds: [String(user._id)],
    subject: 'Please confirm your address',
    message: 'Could you confirm the flat number?'
  });

  const listRes = captureResponse();
  await getMyTickets({ user: { id: user._id }, query: {} }, listRes);
  assert.strictEqual(listRes.body.data.length, 1, 'it shows under My Support Requests');

  const ticketId = listRes.body.data[0]._id;
  const replyRes = captureResponse();
  await replyToTicket({ params: { id: ticketId }, body: { message: 'Flat 402' }, user: { id: user._id } }, replyRes);
  assert.strictEqual(replyRes.statusCode, 200, JSON.stringify(replyRes.body));

  const updated = await Ticket.findById(ticketId).lean();
  assert.strictEqual(updated.messages.length, 2);
  assert.strictEqual(updated.messages[1].sender, 'user');
  assert.strictEqual(updated.status, 'open', 'the reply pulls it out of waiting_on_user');
});

test('broadcasting creates one ticket per active user, sharing a broadcast id', async () => {
  await User.create([makeUser({ name: 'A' }), makeUser({ name: 'B' }), makeUser({ name: 'C' })]);
  await User.create(makeUser({ name: 'Inactive', isActive: false }));

  const body = await runCreate({
    target: 'all',
    subject: 'Scheduled maintenance',
    message: 'The app will be down on Sunday.'
  });

  assert.strictEqual(body.created, 3, 'inactive users are not reachable');

  const tickets = await Ticket.find({}).lean();
  assert.strictEqual(tickets.length, 3);

  const broadcastIds = new Set(tickets.map((t) => t.broadcastId));
  assert.strictEqual(broadcastIds.size, 1, 'all share one broadcast id');
  assert.ok([...broadcastIds][0], 'and it is set');

  // One ticket each, to three different people — not three tickets on one person.
  assert.strictEqual(new Set(tickets.map((t) => String(t.creatorId))).size, 3);
});

test('bulk ticket numbers stay unique past the 9000-value space of the single-ticket hook', async () => {
  // insertMany skips the pre('save') hook entirely, so without explicit numbering every one of
  // these would insert with no ticketNumber and collide on the unique index after the first.
  const users = Array.from({ length: 250 }, (_, i) => makeUser({ name: `User ${i}` }));
  await User.create(users);

  const body = await runCreate({ target: 'all', subject: 'Notice', message: 'Hello' });
  assert.strictEqual(body.created, 250);

  const tickets = await Ticket.find({}).select('ticketNumber').lean();
  const numbers = tickets.map((t) => t.ticketNumber);
  assert.strictEqual(numbers.length, 250);
  assert.ok(numbers.every(Boolean), 'every ticket got a number');
  assert.strictEqual(new Set(numbers).size, 250, 'and they are all distinct');
});

test('a second broadcast on the same day does not reuse the first one numbers', async () => {
  await User.create(Array.from({ length: 40 }, (_, i) => makeUser({ name: `U${i}` })));

  await runCreate({ target: 'all', subject: 'First', message: 'one' });
  await runCreate({ target: 'all', subject: 'Second', message: 'two' });

  const numbers = (await Ticket.find({}).select('ticketNumber').lean()).map((t) => t.ticketNumber);
  assert.strictEqual(numbers.length, 80);
  assert.strictEqual(new Set(numbers).size, 80, 'the second run skips numbers already taken today');
});

test('every recipient is notified', async () => {
  const users = await User.create([makeUser(), makeUser()]);

  await runCreate({ target: 'all', subject: 'Heads up', message: 'Something happened' });

  const notifications = await Notification.find({}).lean();
  assert.strictEqual(notifications.length, 2);
  assert.strictEqual(notifications[0].relatedType, 'ticket');
  const notifiedIds = new Set(notifications.map((n) => String(n.userId)));
  users.forEach((u) => assert.ok(notifiedIds.has(String(u._id)), `${u._id} was notified`));
});

test('bad input is rejected before anything is written', async () => {
  const user = await User.create(makeUser());
  const id = String(user._id);

  await runCreate({ target: 'user', userIds: [id], message: 'no subject' }, { expect: 400 });
  await runCreate({ target: 'user', userIds: [id], subject: 'no message' }, { expect: 400 });
  await runCreate({ target: 'user', userIds: [], subject: 's', message: 'm' }, { expect: 400 });
  await runCreate({ target: 'user', userIds: [id], subject: 's', message: 'm', category: 'nonsense' }, { expect: 400 });
  // A ticket that starts resolved is one the recipient can never usefully reply to.
  await runCreate({ target: 'user', userIds: [id], subject: 's', message: 'm', status: 'resolved' }, { expect: 400 });

  assert.strictEqual(await Ticket.countDocuments({}), 0, 'nothing was created');
});

test('unknown or inactive recipients are rejected rather than silently skipped', async () => {
  const inactive = await User.create(makeUser({ isActive: false }));

  await runCreate(
    { target: 'user', userIds: [String(new mongoose.Types.ObjectId())], subject: 's', message: 'm' },
    { expect: 404 }
  );
  await runCreate({ target: 'user', userIds: [String(inactive._id)], subject: 's', message: 'm' }, { expect: 404 });

  assert.strictEqual(await Ticket.countDocuments({}), 0);
});

test('recipient search reports the true reach of the all-users option', async () => {
  await User.create([
    makeUser({ name: 'Ramesh', phone: '9000000001' }),
    makeUser({ name: 'Suresh', phone: '9000000002' }),
    makeUser({ name: 'Mahesh', phone: '9000000003' }),
    makeUser({ name: 'Hidden', isActive: false })
  ]);

  const all = await runSearch({});
  assert.strictEqual(all.total, 3, 'inactive users are not reachable');
  assert.strictEqual(all.totalReachable, 3);

  const filtered = await runSearch({ q: 'Ramesh' });
  assert.strictEqual(filtered.data.length, 1);
  // The search narrows the picker, but "all users" still means all users — the confirm step
  // must not quote the filtered number.
  assert.strictEqual(filtered.totalReachable, 3);
});
