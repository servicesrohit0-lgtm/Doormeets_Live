const mongoose = require('mongoose');
const Ticket = require('../../models/Ticket');
const cloudinaryService = require('../../services/cloudinaryService');
const Vendor = require('../../models/Vendor');
const Worker = require('../../models/Worker');
const User = require('../../models/User');
const Admin = require('../../models/Admin');
const Notification = require('../../models/Notification');
const Booking = require('../../models/Booking');
const { sendPushNotification } = require('../../services/firebaseAdmin');
const { getZoneMatchFilter, getCityOnlyFilter, getVendorQueryFilter } = require('../../utils/adminFilterHelper');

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

  const map = new Map(rows.map((r) => [String(r._id), r.zoneId]));
  // users with no booking yet: the zone support set on them
  const missing = userIds.filter((id) => !map.has(String(id)));
  if (missing.length) {
    const crmUsers = await User.find({ _id: { $in: missing }, 'crm.zoneId': { $ne: null } }).select('crm.zoneId').lean();
    crmUsers.forEach((u) => map.set(String(u._id), u.crm.zoneId));
  }
  return map;
};

/**
 * "Customers" = users with at least one completed booking; "Users" = people who have not completed one yet.
 * Both raise tickets as creatorRole 'user'.
 */
const completedUserIds = async () => Booking.distinct('userId', { status: 'completed' });
const applyRole = async (query, role) => {
  if (role === 'customer') {
    query.creatorRole = 'user';
    query.creatorId = { $in: await completedUserIds() };
  } else if (role === 'user') {
    query.creatorRole = 'user';
    query.creatorId = { $nin: await completedUserIds() };
  } else if (role && role !== 'all') {
    query.creatorRole = role;
  }
};

/**
 * Ticket scope for a zone admin: tickets of their zones, plus tickets with no zone whose user is
 * in their scope (users who have not booked yet have no booking zone). Super Admin: no limit.
 */
const ticketScopeFilter = async (user) => {
  const zoneFilter = await getZoneMatchFilter(user, 'zoneId');
  if (!Object.keys(zoneFilter).length) return {}; // Super Admin: every ticket, public and internal

  // PUBLIC tickets of the admin's zones (plus users who have no booking zone yet)...
  let publicScope = zoneFilter;
  if (zoneFilter._id !== null) {
    const userScope = await getCityOnlyFilter(user);
    const ids = Object.keys(userScope).length
      ? (await User.find(userScope).select('_id').lean()).map((u) => u._id)
      : [];
    publicScope = { $or: [zoneFilter, ...(ids.length ? [{ zoneId: null, creatorRole: 'user', creatorId: { $in: ids } }] : [])] };
  }

  // ...but an INTERNAL ticket only reaches the admin it was assigned to (or who opened it), whatever
  // its zone; and any ticket assigned to this admin is theirs even outside their zones.
  const me = new mongoose.Types.ObjectId(String(user._id || user.id));
  return {
    $or: [
      { $and: [{ visibility: { $ne: 'internal' } }, publicScope] },
      { assignedTo: me },
      { createdByAdmin: me }
    ]
  };
};

/** Can this admin open this ticket? The single-ticket actions below all go through it. */
const canSeeTicket = async (req, id) => {
  const scope = await ticketScopeFilter(req.user);
  const filter = Object.keys(scope).length ? { _id: id, $and: [scope] } : { _id: id };
  return Boolean(await Ticket.exists(filter));
};
const hidden = (res) => res.status(404).json({ success: false, message: 'Ticket not found' });

const chunk = (items, size) => {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Get dashboard KPIs, metrics, distributions, and analytics
 */
const getDashboardStats = async (req, res) => {
  try {
    const { timeRange = 'all', startDate, endDate, role, visibility } = req.query;
    const query = {};
    if (visibility === 'internal') query.visibility = 'internal';
    else if (visibility === 'public') query.visibility = { $ne: 'internal' };

    await applyRole(query, role);

    // Time filter
    const now = new Date();
    if (timeRange === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      query.createdAt = { $gte: startOfDay };
    } else if (timeRange === 'week') {
      const lastWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      query.createdAt = { $gte: lastWeek };
    } else if (timeRange === 'month') {
      const lastMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      query.createdAt = { $gte: lastMonth };
    } else if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const d = new Date(endDate);
        if (String(endDate).length <= 10) d.setHours(23, 59, 59, 999);
        query.createdAt.$lte = d;
      }
    }

    // Zone scoping
    const zoneFilter = await ticketScopeFilter(req.user);
    if (Object.keys(zoneFilter).length > 0) {
      Object.assign(query, zoneFilter.$or ? { $and: [zoneFilter] } : zoneFilter);
    }

    const tickets = await Ticket.find(query)
      .select('status priority creatorRole creatorId visibility origin assignedTo rating createdAt updatedAt category createdByAdmin')
      .lean();

    const customerIds = new Set((await completedUserIds()).map(String));
    const stats = {
      totalTickets: tickets.length,
      openTickets: 0,
      inProgressTickets: 0,
      waitingTickets: 0,
      resolvedTickets: 0,
      closedTickets: 0,
      assignedTickets: 0,
      unassignedTickets: 0,
      urgentTickets: 0,
      byRole: { user: 0, customer: 0, vendor: 0, worker: 0 },
      byPriority: { urgent: 0, high: 0, medium: 0, low: 0 },
      byOrigin: { app: 0, web: 0, admin: 0, phone: 0, booking: 0, email: 0, other: 0 },
      bySource: { userRaised: 0, adminOutreach: 0 },
      byVisibility: { public: 0, internal: 0 },
      byCategory: {},
      ratingStats: {
        totalRated: 0,
        sumScore: 0,
        average: 0,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
      },
      timestamp: new Date().toISOString()
    };

    for (const t of tickets) {
      // Status
      if (t.status === 'open') stats.openTickets++;
      else if (t.status === 'in_progress') stats.inProgressTickets++;
      else if (t.status === 'waiting_on_user') stats.waitingTickets++;
      else if (t.status === 'resolved') stats.resolvedTickets++;
      else if (t.status === 'closed') stats.closedTickets++;

      // Assigned
      if (t.assignedTo) stats.assignedTickets++;
      else stats.unassignedTickets++;

      // Priority
      if (t.priority === 'urgent') {
        stats.byPriority.urgent++;
        if (t.status !== 'closed' && t.status !== 'resolved') stats.urgentTickets++;
      } else if (t.priority === 'high') stats.byPriority.high++;
      else if (t.priority === 'medium') stats.byPriority.medium++;
      else if (t.priority === 'low') stats.byPriority.low++;

      // Role
      if (t.creatorRole === 'user') { stats.byRole[customerIds.has(String(t.creatorId)) ? 'customer' : 'user']++; }
      else if (t.creatorRole === 'vendor') stats.byRole.vendor++;
      else if (t.creatorRole === 'worker') stats.byRole.worker++;

      if (t.visibility === 'internal') stats.byVisibility.internal++; else stats.byVisibility.public++;

      // Source: user-raised vs admin-outreach
      if (t.createdByAdmin) stats.bySource.adminOutreach++;
      else stats.bySource.userRaised++;

      // Origin
      const orig = t.origin || 'app';
      if (stats.byOrigin[orig] !== undefined) stats.byOrigin[orig]++;
      else stats.byOrigin.other++;

      // Category
      const cat = t.category || 'general';
      stats.byCategory[cat] = (stats.byCategory[cat] || 0) + 1;

      // Rating
      if (t.rating && t.rating.score) {
        stats.ratingStats.totalRated++;
        stats.ratingStats.sumScore += t.rating.score;
        if (stats.ratingStats.distribution[t.rating.score] !== undefined) {
          stats.ratingStats.distribution[t.rating.score]++;
        }
      }
    }

    if (stats.ratingStats.totalRated > 0) {
      stats.ratingStats.average = Number((stats.ratingStats.sumScore / stats.ratingStats.totalRated).toFixed(1));
    }
    stats.ratingStats.avgRating = stats.ratingStats.average;

    const resolvedOrClosed = stats.resolvedTickets + stats.closedTickets;
    stats.resolutionRate = stats.totalTickets > 0 ? Math.round((resolvedOrClosed / stats.totalTickets) * 100) : 0;

    stats.categoriesList = Object.entries(stats.byCategory)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    res.status(200).json({ success: true, stats });
  } catch (error) {
    console.error('Get dashboard stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch dashboard stats' });
  }
};

/**
 * Get all tickets (with rich filters, search, and pagination)
 */
const getAllTickets = async (req, res) => {
  try {
    const {
      status,
      role,
      priority,
      category,
      origin,
      assignedTo,
      search,
      startDate,
      endDate,
      timeRange,
      page = 1,
      limit = 20,
      source,
      visibility
    } = req.query;

    const query = {};
    if (visibility === 'internal') query.visibility = 'internal';
    else if (visibility === 'public') query.visibility = { $ne: 'internal' };

    if (status && status !== 'all') query.status = status;
    await applyRole(query, role);
    if (priority && priority !== 'all') query.priority = priority;
    if (category && category !== 'all') query.category = category;
    if (origin && origin !== 'all') query.origin = origin;

    // Source filter: user_raised = createdByAdmin is null; admin_outreach = createdByAdmin is set
    if (source === 'user_raised') {
      query.createdByAdmin = null;
    } else if (source === 'admin_outreach') {
      query.createdByAdmin = { $ne: null };
    }

    // Assignment filter
    if (assignedTo === 'unassigned') {
      query.assignedTo = null;
    } else if (assignedTo === 'me') {
      query.assignedTo = req.user.id;
    } else if (assignedTo && assignedTo !== 'all') {
      query.assignedTo = assignedTo;
    }

    // Time filter
    const now = new Date();
    if (timeRange === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      query.createdAt = { $gte: startOfDay };
    } else if (timeRange === 'week') {
      const lastWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      query.createdAt = { $gte: lastWeek };
    } else if (timeRange === 'month') {
      const lastMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      query.createdAt = { $gte: lastMonth };
    } else if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const d = new Date(endDate);
        if (String(endDate).length <= 10) d.setHours(23, 59, 59, 999);
        query.createdAt.$lte = d;
      }
    }

    // Search filter
    if (search && search.trim()) {
      const s = search.trim();
      const sRegex = new RegExp(escapeRegex(s), 'i');

      const [matchedUsers, matchedVendors, matchedBookings] = await Promise.all([
        User.find({ $or: [{ name: sRegex }, { phone: sRegex }, { email: sRegex }] }).select('_id').limit(50).lean(),
        Vendor.find({ $or: [{ name: sRegex }, { businessName: sRegex }, { phone: sRegex }] }).select('_id').limit(50).lean(),
        Booking.find({ $or: [{ bookingNumber: sRegex }, { shortReference: sRegex }] }).select('_id').limit(50).lean()
      ]);

      const userIds = matchedUsers.map(u => u._id);
      const vendorIds = matchedVendors.map(v => v._id);
      const bookingIds = matchedBookings.map(b => b._id);

      const searchConditions = [
        { ticketNumber: sRegex },
        { subject: sRegex }
      ];

      if (userIds.length > 0) searchConditions.push({ creatorId: { $in: userIds } });
      if (vendorIds.length > 0) searchConditions.push({ creatorId: { $in: vendorIds } });
      if (bookingIds.length > 0) searchConditions.push({ relatedBookingId: { $in: bookingIds } });

      query.$or = searchConditions;
    }

    // Zone scoping
    const zoneFilter = await ticketScopeFilter(req.user);
    if (Object.keys(zoneFilter).length > 0) {
      if (query.$or) {
        query.$and = [{ $or: query.$or }, zoneFilter];
        delete query.$or;
      } else {
        Object.assign(query, zoneFilter.$or ? { $and: [zoneFilter] } : zoneFilter);
      }
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    let tickets = await Ticket.find(query)
      .populate('assignedTo', 'name email role profilePhoto')
      .populate('createdByAdmin', 'name email')
      .populate('relatedBookingId', 'bookingNumber shortReference status totalAmount serviceName serviceDetails scheduledDate timeSlot')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(parseInt(limit, 10))
      .lean();

    // Batch populate creator details manually since we use dynamic refPath
    const userIds = [];
    const vendorIds = [];
    const workerIds = [];
    for (const t of tickets) {
      if (t.relatedBookingId) t.relatedBooking = t.relatedBookingId;
      if (!t.creatorId) continue;
      if (t.creatorRole === 'vendor') vendorIds.push(t.creatorId);
      else if (t.creatorRole === 'worker') workerIds.push(t.creatorId);
      else if (t.creatorRole === 'user') userIds.push(t.creatorId);
    }

    const [users, vendors, workers] = await Promise.all([
      userIds.length > 0 ? User.find({ _id: { $in: userIds } }).select('name phone email profilePhoto addresses').lean() : [],
      vendorIds.length > 0 ? Vendor.find({ _id: { $in: vendorIds } }).select('name businessName phone email profilePhoto').lean() : [],
      workerIds.length > 0 ? Worker.find({ _id: { $in: workerIds } }).select('name phone email profilePhoto').lean() : []
    ]);

    const userMap = new Map(users.map(u => [String(u._id), u]));
    const vendorMap = new Map(vendors.map(v => [String(v._id), v]));
    const workerMap = new Map(workers.map(w => [String(w._id), w]));

    for (const ticket of tickets) {
      const cId = String(ticket.creatorId);
      if (ticket.creatorRole === 'vendor') {
        ticket.creator = vendorMap.get(cId) || { name: 'Unknown Vendor' };
      } else if (ticket.creatorRole === 'worker') {
        ticket.creator = workerMap.get(cId) || { name: 'Unknown Worker' };
      } else {
        ticket.creator = userMap.get(cId) || { name: 'Unknown User' };
      }
    }

    const total = await Ticket.countDocuments(query);

    res.status(200).json({
      success: true,
      data: tickets,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / parseInt(limit, 10))
      }
    });
  } catch (error) {
    console.error('Get all tickets error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch tickets' });
  }
};

/**
 * Get ticket details with timeline, internal notes, linked booking, and rating
 */
const getTicketDetails = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    if (!(await canSeeTicket(req, id))) return hidden(res);

    const ticket = await Ticket.findById(id)
      .populate('assignedTo', 'name email role profilePhoto')
      .populate('createdByAdmin', 'name email')
      .populate({
        path: 'relatedBookingId',
        select: 'bookingNumber shortReference status totalAmount serviceName serviceDetails scheduledDate timeSlot address city pricing userId vendorId',
        populate: [
          { path: 'userId', select: 'name phone email' },
          { path: 'vendorId', select: 'name businessName phone' }
        ]
      })
      .lean();

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    if (ticket.relatedBookingId) {
      ticket.relatedBooking = ticket.relatedBookingId;
    }

    // Populate creator
    if (ticket.creatorRole === 'vendor') {
      const vendor = await Vendor.findById(ticket.creatorId).select('name businessName phone email profilePhoto').lean();
      ticket.creator = vendor || { name: 'Unknown Vendor' };
    } else if (ticket.creatorRole === 'worker') {
      const worker = await Worker.findById(ticket.creatorId).select('name phone email profilePhoto').lean();
      ticket.creator = worker || { name: 'Unknown Worker' };
    } else if (ticket.creatorRole === 'user') {
      const user = await User.findById(ticket.creatorId).select('name phone email profilePhoto addresses').lean();
      ticket.creator = user || { name: 'Unknown User' };
    }

    // Populate admin names on internal notes if missing
    if (ticket.internalNotes && ticket.internalNotes.length > 0) {
      for (const note of ticket.internalNotes) {
        if (!note.adminName && note.adminId) {
          const adm = await Admin.findById(note.adminId).select('name').lean();
          if (adm) note.adminName = adm.name;
        }
      }
    }

    // Build fallback timeline if empty
    if (!ticket.timeline || ticket.timeline.length === 0) {
      const synTimeline = [];
      const creatorName = ticket.creator?.businessName || ticket.creator?.name || 'Customer';

      synTimeline.push({
        action: 'created',
        performedBy: ticket.createdByAdmin ? 'Admin (Outreach)' : creatorName,
        details: `Ticket #${ticket.ticketNumber} opened with subject: "${ticket.subject}" via ${ticket.origin || 'app'}`,
        createdAt: ticket.createdAt
      });

      if (ticket.assignedTo) {
        synTimeline.push({
          action: 'assigned',
          performedBy: 'System / Admin',
          details: `Assigned to ${ticket.assignedTo.name}`,
          createdAt: ticket.assignedAt || ticket.createdAt
        });
      }

      if (ticket.messages && ticket.messages.length > 0) {
        ticket.messages.forEach(m => {
          synTimeline.push({
            action: m.sender === 'admin' ? 'reply_sent' : 'customer_message',
            performedBy: m.sender === 'admin' ? 'Admin Support' : creatorName,
            details: m.message.length > 80 ? m.message.substring(0, 80) + '...' : m.message,
            createdAt: m.createdAt
          });
        });
      }

      if (ticket.rating && ticket.rating.score) {
        synTimeline.push({
          action: 'rating_given',
          performedBy: creatorName,
          details: `Rated ${ticket.rating.score} / 5 stars${ticket.rating.feedback ? `: "${ticket.rating.feedback}"` : ''}`,
          createdAt: ticket.rating.ratedAt || ticket.updatedAt
        });
      }

      if (ticket.status === 'resolved' || ticket.status === 'closed') {
        synTimeline.push({
          action: ticket.status,
          performedBy: 'Admin Support',
          details: `Ticket marked as ${ticket.status.replace(/_/g, ' ')}`,
          createdAt: ticket.updatedAt
        });
      }

      ticket.timeline = synTimeline.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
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
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    const { message, attachment, status } = req.body;
    const adminId = req.user.id;
    const adminName = req.user.name || 'Admin Support';

    if (!message && !status && !attachment) {
      return res.status(400).json({ success: false, message: 'Message, status update, or attachment is required' });
    }

    if (!(await canSeeTicket(req, id))) return hidden(res);
    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    let attachmentUrl = null;
    if (attachment && (attachment.startsWith('data:') || attachment.startsWith('http'))) {
      if (attachment.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(attachment, { folder: 'support/tickets' });
        if (uploadRes.success) attachmentUrl = uploadRes.url;
      } else {
        attachmentUrl = attachment;
      }
    }

    if (message || attachmentUrl) {
      ticket.messages.push({
        sender: 'admin',
        senderId: adminId,
        senderModel: 'Admin',
        message: message || (attachmentUrl ? 'Sent an attachment' : ''),
        attachment: attachmentUrl,
        createdAt: new Date()
      });

      ticket.timeline.push({
        action: 'reply_sent',
        performedBy: adminName,
        performedById: adminId,
        performedByModel: 'Admin',
        details: message ? (message.length > 80 ? message.substring(0, 80) + '...' : message) : 'Sent an attachment',
        createdAt: new Date()
      });
    }

    if (status) {
      const validStatuses = ['open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status: "${status}"`
        });
      }

      if (ticket.status !== status) {
        ticket.timeline.push({
          action: 'status_changed',
          performedBy: adminName,
          performedById: adminId,
          performedByModel: 'Admin',
          details: `Status updated from "${ticket.status.replace(/_/g, ' ')}" to "${status.replace(/_/g, ' ')}"`,
          createdAt: new Date()
        });
        ticket.status = status;
      }
    } else if (ticket.status === 'open') {
      ticket.status = 'in_progress';
      ticket.timeline.push({
        action: 'status_changed',
        performedBy: adminName,
        performedById: adminId,
        performedByModel: 'Admin',
        details: 'Status updated to in progress',
        createdAt: new Date()
      });
    }

    ticket.updatedAt = new Date();
    await ticket.save();

    const updated = await Ticket.findById(id)
      .populate('assignedTo', 'name email role profilePhoto')
      .populate('createdByAdmin', 'name email')
      .populate({
        path: 'relatedBookingId',
        select: 'bookingNumber shortReference status totalAmount serviceName serviceDetails scheduledDate timeSlot'
      })
      .lean();

    if (updated && updated.relatedBookingId) {
      updated.relatedBooking = updated.relatedBookingId;
    }

    // Socket notification
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      // an internal ticket is staff-only: the user / vendor it is about is never pinged
      if (io && ticket.creatorId && ticket.visibility !== 'internal') {
        const room = `${ticket.creatorRole || 'user'}_${ticket.creatorId.toString()}`;
        io.to(room).emit('ticket_reply', {
          ticketId: ticket._id,
          ticketNumber: ticket.ticketNumber,
          message: message || 'New reply from support'
        });
      }
    } catch (sockErr) {
      console.log('[AdminSupport] Socket notification error:', sockErr.message);
    }

    res.status(200).json({
      success: true,
      message: 'Reply sent successfully',
      ticket: updated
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
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    const { status } = req.body;
    const adminName = req.user?.name || 'Admin';

    if (!status) {
      return res.status(400).json({ success: false, message: 'Status is required' });
    }

    if (!(await canSeeTicket(req, id))) return hidden(res);
    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const validStatuses = ['open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status: "${status}"`
      });
    }

    const oldStatus = ticket.status;
    ticket.status = status;
    ticket.timeline.push({
      action: 'status_changed',
      performedBy: adminName,
      performedById: req.user?.id,
      performedByModel: 'Admin',
      details: `Status changed from "${oldStatus.replace(/_/g, ' ')}" to "${status.replace(/_/g, ' ')}"`,
      createdAt: new Date()
    });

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
 * Update ticket priority
 */
const updateTicketPriority = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    if (!(await canSeeTicket(req, id))) return hidden(res);

    const { priority } = req.body;
    const adminName = req.user?.name || 'Admin';

    if (!priority || !TICKET_PRIORITIES.includes(priority)) {
      return res.status(400).json({ success: false, message: `Priority must be one of: ${TICKET_PRIORITIES.join(', ')}` });
    }

    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const oldPriority = ticket.priority;
    ticket.priority = priority;
    ticket.timeline.push({
      action: 'priority_changed',
      performedBy: adminName,
      performedById: req.user?.id,
      performedByModel: 'Admin',
      details: `Priority changed from ${oldPriority} to ${priority}`,
      createdAt: new Date()
    });

    ticket.updatedAt = new Date();
    await ticket.save();

    res.status(200).json({ success: true, message: `Priority updated to ${priority}`, ticket });
  } catch (error) {
    console.error('Update priority error:', error);
    res.status(500).json({ success: false, message: 'Failed to update priority' });
  }
};

/**
 * Assign ticket to admin agent
 */
const assignTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    const { adminId } = req.body;
    const adminName = req.user?.name || 'Admin';

    if (!(await canSeeTicket(req, id))) return hidden(res);
    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    let agentName = 'Unassigned';
    const isAssigning = adminId && adminId !== 'unassign' && adminId !== 'null' && mongoose.Types.ObjectId.isValid(adminId);
    if (isAssigning) {
      const agent = await Admin.findById(adminId).select('name email role');
      if (!agent) {
        return res.status(404).json({ success: false, message: 'Selected agent not found' });
      }
      ticket.assignedTo = agent._id;
      ticket.assignedAt = new Date();
      agentName = agent.name;
    } else {
      ticket.assignedTo = null;
      ticket.assignedAt = null;
    }

    ticket.timeline.push({
      action: isAssigning ? 'assigned' : 'unassigned',
      performedBy: adminName,
      performedById: req.user?.id,
      performedByModel: 'Admin',
      details: isAssigning ? `Assigned to ${agentName}` : 'Ticket marked as unassigned',
      createdAt: new Date()
    });

    ticket.updatedAt = new Date();
    await ticket.save();

    const populated = await Ticket.findById(id)
      .populate('assignedTo', 'name email role profilePhoto')
      .lean();

    res.status(200).json({
      success: true,
      message: isAssigning ? `Assigned to ${agentName}` : 'Ticket unassigned',
      ticket: populated
    });
  } catch (error) {
    console.error('Assign ticket error:', error);
    res.status(500).json({ success: false, message: 'Failed to assign ticket' });
  }
};

/**
 * Add internal personal note
 */
const addInternalNote = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    if (!(await canSeeTicket(req, id))) return hidden(res);

    const { note } = req.body;
    const adminName = req.user?.name || 'Admin';

    if (!note || !note.trim()) {
      return res.status(400).json({ success: false, message: 'Note text is required' });
    }

    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    ticket.internalNotes.push({
      adminId: req.user.id,
      adminName,
      note: note.trim(),
      createdAt: new Date()
    });

    ticket.timeline.push({
      action: 'note_added',
      performedBy: adminName,
      performedById: req.user.id,
      performedByModel: 'Admin',
      details: 'Added a personal internal note',
      createdAt: new Date()
    });

    ticket.updatedAt = new Date();
    await ticket.save();

    res.status(200).json({
      success: true,
      message: 'Internal note added successfully',
      internalNotes: ticket.internalNotes,
      timeline: ticket.timeline
    });
  } catch (error) {
    console.error('Add internal note error:', error);
    res.status(500).json({ success: false, message: 'Failed to add internal note' });
  }
};

/**
 * Link or unlink booking with ticket
 */
const linkBooking = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    if (!(await canSeeTicket(req, id))) return hidden(res);

    const { bookingId, bookingNumber } = req.body;
    const adminName = req.user?.name || 'Admin';

    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    if (!bookingId && !bookingNumber) {
      ticket.relatedBookingId = null;
      ticket.timeline.push({
        action: 'booking_unlinked',
        performedBy: adminName,
        performedById: req.user?.id,
        performedByModel: 'Admin',
        details: 'Unlinked from booking',
        createdAt: new Date()
      });
      ticket.updatedAt = new Date();
      await ticket.save();
      return res.status(200).json({ success: true, message: 'Booking unlinked', ticket });
    }

    let query;
    if (bookingId && mongoose.Types.ObjectId.isValid(bookingId)) {
      query = { _id: bookingId };
    } else {
      const bRef = bookingNumber || bookingId;
      query = { $or: [{ bookingNumber: bRef }, { shortReference: bRef }] };
    }

    const booking = await Booking.findOne(query).select('bookingNumber shortReference status totalAmount serviceName serviceDetails scheduledDate timeSlot address city pricing');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    ticket.relatedBookingId = booking._id;
    ticket.timeline.push({
      action: 'booking_linked',
      performedBy: adminName,
      performedById: req.user?.id,
      performedByModel: 'Admin',
      details: `Linked with booking #${booking.bookingNumber || booking.shortReference}`,
      createdAt: new Date()
    });

    ticket.updatedAt = new Date();
    await ticket.save();

    const ticketObj = ticket.toObject ? ticket.toObject() : ticket;
    ticketObj.relatedBooking = booking;

    res.status(200).json({
      success: true,
      message: `Linked with booking #${booking.bookingNumber || booking.shortReference}`,
      booking,
      ticket: ticketObj
    });
  } catch (error) {
    console.error('Link booking error:', error);
    res.status(500).json({ success: false, message: 'Failed to link booking' });
  }
};

/**
 * Rate ticket (score 1-5 and optional feedback)
 */
const rateTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket ID' });
    }

    if (!(await canSeeTicket(req, id))) return hidden(res);

    const { score, feedback } = req.body;
    const adminName = req.user?.name || 'Customer / Admin';

    const numScore = parseInt(score, 10);
    if (!numScore || numScore < 1 || numScore > 5) {
      return res.status(400).json({ success: false, message: 'Score must be between 1 and 5' });
    }

    const ticket = await Ticket.findById(id);
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    ticket.rating = {
      score: numScore,
      feedback: feedback ? feedback.trim() : null,
      ratedAt: new Date()
    };

    ticket.timeline.push({
      action: 'rating_given',
      performedBy: adminName,
      performedById: req.user?.id,
      performedByModel: 'Admin',
      details: `Rated ${numScore} / 5 stars${feedback ? `: "${feedback}"` : ''}`,
      createdAt: new Date()
    });

    ticket.updatedAt = new Date();
    await ticket.save();

    res.status(200).json({ success: true, message: 'Ticket rating recorded', rating: ticket.rating });
  } catch (error) {
    console.error('Rate ticket error:', error);
    res.status(500).json({ success: false, message: 'Failed to record rating' });
  }
};

/**
 * Get available admin agents for ticket assignment
 */
const getAvailableAgents = async (req, res) => {
  try {
    const query = { isActive: { $ne: false } };
    // ?zoneId= — the admins who work in that zone (plus every Super Admin)
    if (req.query.zoneId && mongoose.Types.ObjectId.isValid(req.query.zoneId)) {
      query.$or = [
        { assignedZones: new mongoose.Types.ObjectId(req.query.zoneId) },
        { role: { $in: ['SUPER_ADMIN', 'super_admin'] } },
        { zoneScopeMode: 'all' }
      ];
    }
    const agents = await Admin.find(query)
      .select('_id name email role profilePhoto phone assignedZones zoneScopeMode')
      .populate('assignedZones', 'name')
      .sort({ name: 1 })
      .lean();

    res.status(200).json({ success: true, agents });
  } catch (error) {
    console.error('Get available agents error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch agents' });
  }
};

/**
 * Search bookings by booking number or phone/name for easy ticket linkage
 */
const searchBookingsForTicket = async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || !q.trim()) {
      return res.status(200).json({ success: true, bookings: [] });
    }

    const term = q.trim();
    const regex = new RegExp(escapeRegex(term), 'i');

    const [matchedUsers, matchedVendors] = await Promise.all([
      User.find({ $or: [{ name: regex }, { phone: regex }] }).select('_id').limit(20).lean(),
      Vendor.find({ $or: [{ name: regex }, { businessName: regex }, { phone: regex }] }).select('_id').limit(20).lean()
    ]);

    const orConditions = [
      { bookingNumber: regex },
      { shortReference: regex }
    ];
    if (matchedUsers.length > 0) orConditions.push({ userId: { $in: matchedUsers.map(u => u._id) } });
    if (matchedVendors.length > 0) orConditions.push({ vendorId: { $in: matchedVendors.map(v => v._id) } });

    const bookings = await Booking.find({ $or: orConditions })
      .select('bookingNumber shortReference status totalAmount serviceName serviceDetails scheduledDate timeSlot userId vendorId address city')
      .populate('userId', 'name phone')
      .populate('vendorId', 'name businessName phone')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    res.status(200).json({ success: true, bookings });
  } catch (error) {
    console.error('Search bookings error:', error);
    res.status(500).json({ success: false, message: 'Failed to search bookings' });
  }
};

/**
 * Upload file/image attachment to Cloudinary
 */
const uploadAttachment = async (req, res) => {
  try {
    const { file, folder = 'support/tickets' } = req.body;
    if (!file) {
      return res.status(400).json({ success: false, message: 'File is required' });
    }

    const uploadRes = await cloudinaryService.uploadFile(file, { folder });
    if (!uploadRes.success) {
      return res.status(500).json({ success: false, message: uploadRes.message || 'Upload failed' });
    }

    res.status(200).json({ success: true, url: uploadRes.url });
  } catch (error) {
    console.error('Upload attachment error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload attachment' });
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
    const { q, limit = 20, type } = req.query;

    // Vendors: only the ones this admin may reach (their zones), by name / business / phone.
    if (type === 'vendor') {
      const vendorScope = await getVendorQueryFilter(req.user);
      const vq = { isDeleted: { $ne: true }, ...(Object.keys(vendorScope).length ? { $and: [vendorScope] } : {}) };
      if (q && q.trim()) {
        const term = escapeRegex(q.trim());
        vq.$or = [
          { name: { $regex: term, $options: 'i' } },
          { businessName: { $regex: term, $options: 'i' } },
          { phone: { $regex: term, $options: 'i' } },
          { email: { $regex: term, $options: 'i' } }
        ];
      }
      const vendors = await Vendor.find(vq).select('name businessName phone email profilePhoto').sort({ name: 1 }).limit(Math.min(parseInt(limit, 10) || 20, 50)).lean();
      // what the "all vendors" option would reach: active, approved vendors in this admin's scope
      const totalReachable = await Vendor.countDocuments({ isDeleted: { $ne: true }, isActive: true, approvalStatus: 'approved', ...(Object.keys(vendorScope).length ? { $and: [vendorScope] } : {}) });
      return res.status(200).json({ success: true, data: vendors, total: vendors.length, totalReachable });
    }

    const scope = await getCityOnlyFilter(req.user);

    const query = { isActive: true, isDeleted: { $ne: true }, ...scope };
    if (q && q.trim()) {
      const term = escapeRegex(q.trim());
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
      recipientType = 'user', // 'user' | 'vendor' — who the ticket is about
      userId,
      userIds,
      vendorIds,
      visibility = 'public', // 'public' = they see it too; 'internal' = staff only
      assignedTo,            // the admin (zone admin) it is assigned to
      subject,
      message,
      category,
      priority,
      status,
      attachment,
      relatedBookingId
    } = req.body;
    const adminId = req.user.id;
    const isVendor = recipientType === 'vendor';
    const internal = visibility === 'internal';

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
    if (!['public', 'internal'].includes(visibility)) {
      return res.status(400).json({ success: false, message: 'Ticket type must be public or internal' });
    }
    if (internal && target === 'all') {
      return res.status(400).json({ success: false, message: 'An internal ticket is about named users / vendors — it cannot be sent to everyone.' });
    }

    // Who it is assigned to. An internal ticket must have one: nobody else would ever see it.
    let assignee = null;
    if (assignedTo) {
      assignee = mongoose.Types.ObjectId.isValid(assignedTo)
        ? await Admin.findOne({ _id: assignedTo, isActive: { $ne: false } }).select('_id name').lean()
        : null;
      if (!assignee) return res.status(400).json({ success: false, message: 'The admin you picked is not available.' });
    }
    if (internal && !assignee) {
      return res.status(400).json({ success: false, message: 'Pick the zone admin this internal ticket is assigned to.' });
    }

    // ── recipients (named ids are always run through this admin's scope) ───────
    let recipients;
    if (isVendor) {
      const vendorScope = await getVendorQueryFilter(req.user);
      const scoped = Object.keys(vendorScope).length ? { $and: [vendorScope] } : {};
      if (target === 'all') {
        // every active, approved vendor this admin may reach
        recipients = await Vendor.find({ isDeleted: { $ne: true }, isActive: true, approvalStatus: 'approved', ...scoped })
          .select('_id name businessName zoneId zoneIds fcmTokens fcmTokenMobile')
          .lean();
        if (recipients.length === 0) return res.status(400).json({ success: false, message: 'No active vendors to send this ticket to' });
      } else {
        const requested = [...new Set([...(vendorIds || [])].map(String))].filter((v) => mongoose.Types.ObjectId.isValid(v));
        if (requested.length === 0) return res.status(400).json({ success: false, message: 'Select at least one vendor' });
        recipients = await Vendor.find({ _id: { $in: requested }, isDeleted: { $ne: true }, ...scoped })
          .select('_id name businessName zoneId zoneIds fcmTokens fcmTokenMobile')
          .lean();
        if (recipients.length === 0) return res.status(404).json({ success: false, message: 'No matching vendor found in your scope' });
      }
    } else {
      const scope = await getCityOnlyFilter(req.user);
      const baseRecipientQuery = { isActive: true, isDeleted: { $ne: true }, ...scope };
      if (target === 'all') {
        recipients = await User.find(baseRecipientQuery).select('_id name fcmTokens fcmTokenMobile').lean();
      } else {
        const requested = [...new Set([...(userIds || []), ...(userId ? [userId] : [])].map(String))];
        if (requested.length === 0) return res.status(400).json({ success: false, message: 'Select at least one user' });
        recipients = await User.find({ ...baseRecipientQuery, _id: { $in: requested } })
          .select('_id name fcmTokens fcmTokenMobile')
          .lean();
        if (recipients.length === 0) return res.status(404).json({ success: false, message: 'No matching user found in your scope' });
      }
      if (recipients.length === 0) return res.status(400).json({ success: false, message: 'No active users to send this ticket to' });
    }

    // Upload once and reuse the URL — uploading per recipient would mean N identical uploads.
    let attachmentUrl = null;
    if (attachment && attachment.startsWith('data:')) {
      const uploadRes = await cloudinaryService.uploadFile(attachment, { folder: 'support/tickets' });
      if (uploadRes.success) attachmentUrl = uploadRes.url;
    }

    const recipientIds = recipients.map((u) => u._id);
    const [zoneByUser, ticketNumbers] = await Promise.all([
      isVendor ? Promise.resolve(new Map()) : resolveZonesForUsers(recipientIds),
      generateTicketNumbers(recipients.length, isVendor ? 'V' : 'U')
    ]);
    const zoneOf = (r) => (isVendor ? (r.zoneId || (r.zoneIds || [])[0] || null) : (zoneByUser.get(String(r._id)) || null));

    const isBroadcast = recipients.length > 1;
    const broadcastId = isBroadcast ? `BC-${Date.now().toString(36).toUpperCase()}` : null;
    // A booking reference only means something for a single recipient.
    const bookingRef = !isBroadcast && relatedBookingId ? relatedBookingId : null;
    const now = new Date();
    const who = req.user?.name || 'Admin';

    const docs = recipients.map((r, index) => ({
      ticketNumber: ticketNumbers[index],
      creatorRole: isVendor ? 'vendor' : 'user',
      creatorId: r._id,
      creatorModel: isVendor ? 'Vendor' : 'User',
      createdByAdmin: adminId,
      visibility,
      assignedTo: assignee?._id || null,
      assignedAt: assignee ? now : null,
      broadcastId,
      zoneId: zoneOf(r),
      subject: String(subject).trim(),
      category: category || 'general',
      priority: priority || 'medium',
      // an internal ticket is not waiting on anyone outside the team
      status: internal ? (status === 'in_progress' ? 'in_progress' : 'open') : (status || 'waiting_on_user'),
      origin: 'admin',
      relatedBookingId: bookingRef,
      messages: [{
        sender: 'admin',
        senderId: adminId,
        senderModel: 'Admin',
        message: String(message).trim(),
        attachment: attachmentUrl,
        createdAt: now
      }],
      timeline: [
        {
          action: 'created',
          performedBy: `${who} (${internal ? 'Internal' : 'Outreach'})`,
          performedById: adminId,
          performedByModel: 'Admin',
          details: `${internal ? 'Internal' : 'Public'} ticket opened about the ${isVendor ? 'vendor' : 'user'}: "${String(subject).trim()}"`,
          createdAt: now
        },
        ...(assignee ? [{ action: 'assigned', performedBy: who, performedById: adminId, performedByModel: 'Admin', details: `Assigned to ${assignee.name}`, createdAt: now }] : [])
      ],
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

    // ── the admin it is assigned to hears about it, whatever the type ────────────
    if (assignee) {
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        await createNotification({
          adminId: assignee._id,
          type: 'general',
          title: internal ? 'Internal ticket assigned to you' : 'Support ticket assigned to you',
          message: `${String(subject).trim()} — ${recipients.length === 1 ? (recipients[0].businessName || recipients[0].name || (isVendor ? 'vendor' : 'user')) : `${recipients.length} ${isVendor ? 'vendors' : 'users'}`}`,
          relatedType: 'ticket'
        });
      } catch (e) {
        console.error('[AdminSupport] assignee notification failed:', e.message);
      }
    }

    // ── an INTERNAL ticket is never announced to the user / vendor it is about ───
    if (!internal) {
      const notificationTitle = 'Support ticket opened';
      const notificationBody = String(subject).trim();

      try {
        const notificationDocs = recipients.map((r) => ({
          ...(isVendor ? { vendorId: r._id } : { userId: r._id }),
          type: 'admin_broadcast',
          title: notificationTitle,
          message: notificationBody,
          relatedType: 'ticket',
          data: { sentBy: adminId, targetType: target === 'all' ? (isVendor ? 'all_vendors' : 'all_users') : (isVendor ? 'specific_vendor' : 'specific_user'), broadcastId }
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
            recipients.forEach((r) => {
              io.to(`${isVendor ? 'vendor' : 'user'}_${r._id.toString()}`).emit('notification', {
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
    }

    const noun = isVendor ? 'vendor' : 'user';
    res.status(201).json({
      success: true,
      message: internal
        ? `Internal ticket opened for ${created} ${noun}${created === 1 ? '' : 's'} and assigned to ${assignee.name}. They are not told.`
        : (target === 'all'
          ? `Ticket opened for ${created} ${noun}${created === 1 ? '' : 's'}`
          : `Ticket opened for ${created} selected ${noun}${created === 1 ? '' : 's'}${assignee ? `, assigned to ${assignee.name}` : ''}`),
      created,
      skipped: recipients.length - created,
      broadcastId,
      ...(insertErrors.length > 0 && { warnings: insertErrors })
    });
  } catch (error) {
    console.error('Create ticket for user error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to create ticket' });
  }
};

module.exports = {
  ticketScopeFilter,
  getDashboardStats,
  getAllTickets,
  getTicketDetails,
  replyToTicket,
  updateTicketStatus,
  updateTicketPriority,
  assignTicket,
  addInternalNote,
  linkBooking,
  rateTicket,
  getAvailableAgents,
  searchBookingsForTicket,
  uploadAttachment,
  searchTicketRecipients,
  createTicketForUser
};
