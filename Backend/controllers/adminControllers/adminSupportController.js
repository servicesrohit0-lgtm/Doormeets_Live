const Ticket = require('../../models/Ticket');
const cloudinaryService = require('../../services/cloudinaryService');
const Vendor = require('../../models/Vendor');
const Worker = require('../../models/Worker');
const User = require('../../models/User');
const Notification = require('../../models/Notification');
const Booking = require('../../models/Booking');
const { sendPushNotification } = require('../../services/firebaseAdmin');
const { getZoneMatchFilter, getCityOnlyFilter } = require('../../utils/adminFilterHelper');

const TICKET_CATEGORIES = [
  'general', 'payout', 'booking', 'account', 'technical', 'other', // legacy values, kept so old tickets still validate
  'service_issue', 'booking_issue', 'refund_issue', 'payment_issue', 'complaint',
  'worker_vendor_issue', 'cancellation_issue', 'technical_issue', 'account_profile_issue',
  'wallet_issue', 'pricing_charges', 'feedback_suggestion'
];
const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
// An admin-opened ticket is an outreach, so it starts waiting on the recipient. Letting an admin
// open something already `resolved` or `closed` would be a ticket nobody can reply to.
const ADMIN_INITIAL_STATUSES = ['open', 'in_progress', 'waiting_on_user'];

const INSERT_BATCH_SIZE = 500;
const FCM_BATCH_SIZE = 500;
// Emitting a socket event per recipient is fine for a handful of people and pointless flooding
// for a full broadcast — those clients pick the ticket up on their next fetch or push.
const SOCKET_EMIT_LIMIT = 200;
// Above this, resolving each recipient's zone with an $in of every id makes the query document
// itself the bottleneck; grouping the whole collection once and filtering in memory is cheaper.
const ZONE_LOOKUP_IN_LIMIT = 5000;

/**
 * Pre-generates unique ticket numbers for a bulk insert.
 *
 * The `TKT-U-<date>-<n>` number is normally produced by a pre('save') hook, and `insertMany`
 * does not run save middleware — so bulk-created tickets would come out with no number at all,
 * colliding on the unique index after the first one. The hook's own 4-digit random suffix also
 * only has 9000 values per day, which starts colliding well before a broadcast to a few hundred
 * users. This walks a base36 sequence from a random start and skips anything already taken today,
 * so a broadcast gets numbers in the same shape without playing the birthday odds.
 */
const generateTicketNumbers = async (count, prefix = 'U') => {
  const date = new Date();
  const dateStr = `${date.getFullYear()}${(date.getMonth() + 1).toString().padStart(2, '0')}${date.getDate().toString().padStart(2, '0')}`;

  const existing = await Ticket.find({ ticketNumber: new RegExp(`^TKT-${prefix}-${dateStr}-`) })
    .select('ticketNumber')
    .lean();
  const taken = new Set(existing.map((t) => t.ticketNumber));

  const SPACE = 36 ** 4;
  let cursor = Math.floor(Math.random() * SPACE);
  const numbers = [];

  while (numbers.length < count) {
    const suffix = (cursor % SPACE).toString(36).toUpperCase().padStart(4, '0');
    cursor += 1;
    const candidate = `TKT-${prefix}-${dateStr}-${suffix}`;
    if (taken.has(candidate)) continue;
    taken.add(candidate);
    numbers.push(candidate);
  }

  return numbers;
};

/**
 * Best-effort zone per recipient, matching how the Ticket model describes it: a user's zone is
 * resolved from their most recent booking. Done as one aggregation for the whole recipient set
 * rather than a query per user, which would be thousands of round trips on a broadcast.
 */
const resolveZonesForUsers = async (userIds) => {
  const match = { zoneId: { $ne: null } };
  if (userIds.length <= ZONE_LOOKUP_IN_LIMIT) {
    match.userId = { $in: userIds };
  }

  const rows = await Booking.aggregate([
    { $match: match },
    { $sort: { createdAt: -1 } },
    { $group: { _id: '$userId', zoneId: { $first: '$zoneId' } } }
  ]).allowDiskUse(true);

  return new Map(rows.map((r) => [String(r._id), r.zoneId]));
};

const chunk = (items, size) => {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

/**
 * Get all tickets (with filters)
 */
const getAllTickets = async (req, res) => {
  try {
    const { status, role, page = 1, limit = 20 } = req.query;

    const query = {};
    if (status) query.status = status;
    if (role) query.creatorRole = role;

    // Zone scoping — this list had no zone filtering at all before.
    const zoneFilter = await getZoneMatchFilter(req.user, 'zoneId');
    if (Object.keys(zoneFilter).length > 0) {
      Object.assign(query, zoneFilter.$or ? { $and: [zoneFilter] } : zoneFilter);
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get tickets
    let tickets = await Ticket.find(query)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    // Populate creator details manually since we use dynamic refPath
    for (let ticket of tickets) {
      if (ticket.creatorRole === 'vendor') {
        const vendor = await Vendor.findById(ticket.creatorId).select('name businessName phone').lean();
        ticket.creator = vendor || { name: 'Unknown Vendor' };
      } else if (ticket.creatorRole === 'worker') {
        const worker = await Worker.findById(ticket.creatorId).select('name phone').lean();
        ticket.creator = worker || { name: 'Unknown Worker' };
      } else if (ticket.creatorRole === 'user') {
        const user = await User.findById(ticket.creatorId).select('name phone').lean();
        ticket.creator = user || { name: 'Unknown User' };
      }
    }

    const total = await Ticket.countDocuments(query);

    res.status(200).json({
      success: true,
      data: tickets,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get all tickets error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch tickets' });
  }
};

/**
 * Get ticket details
 */
const getTicketDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const ticket = await Ticket.findById(id).lean();
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    // Populate creator
    if (ticket.creatorRole === 'vendor') {
      const vendor = await Vendor.findById(ticket.creatorId).select('name businessName phone email').lean();
      ticket.creator = vendor || { name: 'Unknown Vendor' };
    } else if (ticket.creatorRole === 'worker') {
      const worker = await Worker.findById(ticket.creatorId).select('name phone email').lean();
      ticket.creator = worker || { name: 'Unknown Worker' };
    } else if (ticket.creatorRole === 'user') {
      const user = await User.findById(ticket.creatorId).select('name phone email').lean();
      ticket.creator = user || { name: 'Unknown User' };
    }

    res.status(200).json({
      success: true,
      ticket
    });
  } catch (error) {
    console.error('Get ticket details error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch ticket details' });
  }
};

/**
 * Reply to a ticket
 */
const replyToTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const { message, attachment, status } = req.body;
    const adminId = req.user.id;

    if (!message && !status) {
      return res.status(400).json({ success: false, message: 'Message or status update is required' });
    }

    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    let attachmentUrl = null;
    if (attachment && attachment.startsWith('data:')) {
      const uploadRes = await cloudinaryService.uploadFile(attachment, { folder: 'support/tickets' });
      if (uploadRes.success) {
        attachmentUrl = uploadRes.url;
      }
    }

    if (message) {
      ticket.messages.push({
        sender: 'admin',
        senderId: adminId,
        senderModel: 'Admin',
        message: message,
        attachment: attachmentUrl
      });
    }

    if (status) {
      const STATUS_ORDER = ['open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'];
      const currentIndex = STATUS_ORDER.indexOf(ticket.status);
      const newIndex = STATUS_ORDER.indexOf(status);

      if (currentIndex !== -1 && newIndex !== -1 && newIndex < currentIndex) {
        return res.status(400).json({
          success: false,
          message: `Ticket status cannot be reverted from "${ticket.status.replace(/_/g, ' ').toUpperCase()}" back to "${status.replace(/_/g, ' ').toUpperCase()}"`
        });
      }
      ticket.status = status;
    } else if (message && ticket.status === 'open') {
      ticket.status = 'in_progress';
    }

    ticket.updatedAt = new Date();
    await ticket.save();

    res.status(200).json({
      success: true,
      message: 'Ticket updated successfully',
      ticket
    });
  } catch (error) {
    console.error('Reply to ticket error:', error);
    res.status(500).json({ success: false, message: 'Failed to update ticket' });
  }
};

/**
 * Update ticket status
 */
const updateTicketStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ success: false, message: 'Status is required' });
    }

    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const STATUS_ORDER = ['open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'];
    const currentIndex = STATUS_ORDER.indexOf(ticket.status);
    const newIndex = STATUS_ORDER.indexOf(status);

    if (currentIndex !== -1 && newIndex !== -1 && newIndex < currentIndex) {
      return res.status(400).json({
        success: false,
        message: `Ticket status cannot be reverted from "${ticket.status.replace(/_/g, ' ').toUpperCase()}" back to "${status.replace(/_/g, ' ').toUpperCase()}"`
      });
    }

    ticket.status = status;
    ticket.updatedAt = new Date();
    await ticket.save();

    res.status(200).json({
      success: true,
      message: 'Ticket status updated',
      ticket
    });
  } catch (error) {
    console.error('Update ticket status error:', error);
    res.status(500).json({ success: false, message: 'Failed to update status' });
  }
};

/**
 * Search users to target with a ticket, and report how many would be reached by "all users".
 *
 * Scoped with getCityOnlyFilter so a City Admin can only open tickets for their own users — the
 * "all users" option must not become a platform-wide blast from a scoped account. `total` is the
 * full count of matching recipients, not the page, so the confirm step can state the real reach
 * before anything is created.
 */
const searchTicketRecipients = async (req, res) => {
  try {
    const { q, limit = 20 } = req.query;
    const scope = await getCityOnlyFilter(req.user);

    const query = { isActive: true, isDeleted: { $ne: true }, ...scope };
    if (q && q.trim()) {
      const term = q.trim();
      query.$or = [
        { name: { $regex: term, $options: 'i' } },
        { phone: { $regex: term, $options: 'i' } },
        { email: { $regex: term, $options: 'i' } }
      ];
    }

    const [users, total] = await Promise.all([
      User.find(query).select('name phone email profilePhoto').limit(Math.min(parseInt(limit, 10) || 20, 50)).lean(),
      User.countDocuments(query)
    ]);

    // Reach of the "all users" option, which ignores the search term but keeps the admin's scope.
    const totalReachable = q && q.trim()
      ? await User.countDocuments({ isActive: true, isDeleted: { $ne: true }, ...scope })
      : total;

    res.status(200).json({ success: true, data: users, total, totalReachable });
  } catch (error) {
    console.error('Search ticket recipients error:', error);
    res.status(500).json({ success: false, message: 'Failed to search users' });
  }
};

/**
 * Open a support ticket on a user's behalf — for one/several named users, or every user in the
 * admin's scope.
 *
 * The ticket is created AS the recipient (creatorRole/creatorId point at them) so it lands in
 * their "My Support Requests" and they can reply to it through the normal user endpoints; the
 * opening message is attributed to the admin, and `createdByAdmin` records who started it.
 */
const createTicketForUser = async (req, res) => {
  try {
    const {
      target = 'user',
      userId,
      userIds,
      subject,
      message,
      category,
      priority,
      status,
      attachment,
      relatedBookingId
    } = req.body;
    const adminId = req.user.id;

    if (!subject || !String(subject).trim()) {
      return res.status(400).json({ success: false, message: 'Subject is required' });
    }
    if (!message || !String(message).trim()) {
      return res.status(400).json({ success: false, message: 'Message is required' });
    }
    if (category && !TICKET_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: `Category must be one of: ${TICKET_CATEGORIES.join(', ')}` });
    }
    if (priority && !TICKET_PRIORITIES.includes(priority)) {
      return res.status(400).json({ success: false, message: `Priority must be one of: ${TICKET_PRIORITIES.join(', ')}` });
    }
    if (status && !ADMIN_INITIAL_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: `A new ticket can only start as: ${ADMIN_INITIAL_STATUSES.join(', ')}` });
    }

    const scope = await getCityOnlyFilter(req.user);
    const baseRecipientQuery = { isActive: true, isDeleted: { $ne: true }, ...scope };

    // Resolve recipients. Named ids are still run through the admin's scope, so a scoped admin
    // cannot reach a user outside their cities by passing the id directly.
    let recipients;
    if (target === 'all') {
      recipients = await User.find(baseRecipientQuery).select('_id name fcmTokens fcmTokenMobile').lean();
    } else {
      const requested = [...new Set([...(userIds || []), ...(userId ? [userId] : [])].map(String))];
      if (requested.length === 0) {
        return res.status(400).json({ success: false, message: 'Select at least one user' });
      }
      recipients = await User.find({ ...baseRecipientQuery, _id: { $in: requested } })
        .select('_id name fcmTokens fcmTokenMobile')
        .lean();

      if (recipients.length === 0) {
        return res.status(404).json({ success: false, message: 'No matching user found in your scope' });
      }
    }

    if (recipients.length === 0) {
      return res.status(400).json({ success: false, message: 'No active users to send this ticket to' });
    }

    // Upload once and reuse the URL — uploading per recipient would mean N identical uploads.
    let attachmentUrl = null;
    if (attachment && attachment.startsWith('data:')) {
      const uploadRes = await cloudinaryService.uploadFile(attachment, { folder: 'support/tickets' });
      if (uploadRes.success) attachmentUrl = uploadRes.url;
    }

    const recipientIds = recipients.map((u) => u._id);
    const [zoneByUser, ticketNumbers] = await Promise.all([
      resolveZonesForUsers(recipientIds),
      generateTicketNumbers(recipients.length, 'U')
    ]);

    const isBroadcast = recipients.length > 1;
    const broadcastId = isBroadcast ? `BC-${Date.now().toString(36).toUpperCase()}` : null;
    // A booking reference only means something for a single recipient.
    const bookingRef = !isBroadcast && relatedBookingId ? relatedBookingId : null;
    const now = new Date();

    const docs = recipients.map((user, index) => ({
      ticketNumber: ticketNumbers[index],
      creatorRole: 'user',
      creatorId: user._id,
      creatorModel: 'User',
      createdByAdmin: adminId,
      broadcastId,
      zoneId: zoneByUser.get(String(user._id)) || null,
      subject: String(subject).trim(),
      category: category || 'general',
      priority: priority || 'medium',
      status: status || 'waiting_on_user',
      relatedBookingId: bookingRef,
      messages: [{
        sender: 'admin',
        senderId: adminId,
        senderModel: 'Admin',
        message: String(message).trim(),
        attachment: attachmentUrl,
        createdAt: now
      }],
      createdAt: now,
      updatedAt: now
    }));

    // `ordered: false` so one duplicate ticket number (a concurrent create racing the same
    // second) cannot discard the rest of the batch.
    let created = 0;
    const insertErrors = [];
    for (const batch of chunk(docs, INSERT_BATCH_SIZE)) {
      try {
        const inserted = await Ticket.insertMany(batch, { ordered: false });
        created += inserted.length;
      } catch (err) {
        created += err?.result?.insertedCount ?? err?.insertedDocs?.length ?? 0;
        insertErrors.push(err.message);
      }
    }

    if (created === 0) {
      return res.status(500).json({ success: false, message: 'Failed to create tickets', errors: insertErrors });
    }

    // ── Tell the recipients ───────────────────────────────────────────────────
    const notificationTitle = 'Support ticket opened';
    const notificationBody = String(subject).trim();

    try {
      const notificationDocs = recipients.map((user) => ({
        userId: user._id,
        type: 'admin_broadcast',
        title: notificationTitle,
        message: notificationBody,
        relatedType: 'ticket',
        data: { sentBy: adminId, targetType: target === 'all' ? 'all_users' : 'specific_user', broadcastId }
      }));
      for (const batch of chunk(notificationDocs, INSERT_BATCH_SIZE)) {
        await Notification.insertMany(batch, { ordered: false });
      }
    } catch (notifyErr) {
      console.error('[AdminSupport] Failed to record ticket notifications:', notifyErr.message);
    }

    // Push only to the recipients we actually targeted — the shared broadcast helper blasts every
    // active user on the platform, which would be wrong for a named list or a scoped admin.
    try {
      const tokens = [...new Set(
        recipients.flatMap((u) => [...(u.fcmTokens || []), ...(u.fcmTokenMobile || [])]).filter((t) => t && t.trim())
      )];
      for (const batch of chunk(tokens, FCM_BATCH_SIZE)) {
        await sendPushNotification(batch, {
          title: notificationTitle,
          body: notificationBody,
          highPriority: true,
          data: { type: 'support_ticket', ...(broadcastId && { broadcastId }) }
        });
      }
    } catch (pushErr) {
      console.error('[AdminSupport] Push delivery failed:', pushErr.message);
    }

    if (recipients.length <= SOCKET_EMIT_LIMIT) {
      try {
        const { getIO } = require('../../sockets');
        const io = getIO();
        if (io) {
          recipients.forEach((user) => {
            io.to(`user_${user._id.toString()}`).emit('notification', {
              type: 'support_ticket',
              title: notificationTitle,
              message: notificationBody
            });
          });
        }
      } catch (sockErr) {
        console.log('[AdminSupport] Socket emit error:', sockErr.message);
      }
    }

    const skipped = recipients.length - created;
    res.status(201).json({
      success: true,
      message: target === 'all'
        ? `Ticket opened for ${created} user${created === 1 ? '' : 's'}`
        : `Ticket opened for ${created} selected user${created === 1 ? '' : 's'}`,
      created,
      skipped,
      broadcastId,
      ...(insertErrors.length > 0 && { warnings: insertErrors })
    });
  } catch (error) {
    console.error('Create ticket for user error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to create ticket' });
  }
};

module.exports = {
  getAllTickets,
  getTicketDetails,
  replyToTicket,
  updateTicketStatus,
  searchTicketRecipients,
  createTicketForUser
};
