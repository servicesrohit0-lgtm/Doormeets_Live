const Ticket = require('../../models/Ticket');
const cloudinaryService = require('../../services/cloudinaryService');
const { USER_ROLES } = require('../../utils/constants');

// This controller is shared by both vendor and worker accounts — isVendor middleware
// (roleMiddleware.js) already accepts both roles on these routes. The Ticket model has full
// 'worker'/'Worker' support (see Ticket.js's creatorRole/creatorModel/sender/senderModel enums
// and its ticket-number prefix logic), but this controller used to hardcode 'vendor'/'Vendor'
// regardless of who was actually calling it — a worker's ticket got mislabeled as a vendor's,
// which broke admin's ticket list (its creator-populate branch only handles 'vendor'/'user',
// so a Worker id looked up against the Vendor collection just came back empty).
const getActorRole = (req) => (req.userRole === USER_ROLES.WORKER ? 'worker' : 'vendor');
const getActorModel = (role) => (role === 'worker' ? 'Worker' : 'Vendor');

/**
 * Create a new support ticket
 */
const createTicket = async (req, res) => {
  try {
    const { subject, category, priority, message, attachment, relatedBookingId } = req.body;
    const actorId = req.user.id;
    const actorRole = getActorRole(req);
    const actorModel = getActorModel(actorRole);

    if (!subject || !message) {
      return res.status(400).json({ success: false, message: 'Subject and message are required' });
    }

    let attachmentUrl = null;
    if (attachment && attachment.startsWith('data:')) {
      const uploadRes = await cloudinaryService.uploadFile(attachment, { folder: 'support/tickets' });
      if (uploadRes.success) {
        attachmentUrl = uploadRes.url;
      }
    }

    const ticket = new Ticket({
      creatorRole: actorRole,
      creatorId: actorId,
      creatorModel: actorModel,
      zoneId: req.user?.zoneId || (req.user?.zoneIds && req.user.zoneIds[0]) || null,
      subject,
      category: category || 'general',
      priority: priority || 'medium',
      relatedBookingId: relatedBookingId || null,
      messages: [{
        sender: actorRole,
        senderId: actorId,
        senderModel: actorModel,
        message: message,
        attachment: attachmentUrl
      }]
    });

    await ticket.save();

    res.status(201).json({
      success: true,
      message: 'Support ticket created successfully',
      ticket
    });
  } catch (error) {
    console.error('Create ticket error:', error);
    res.status(500).json({ success: false, message: 'Failed to create ticket' });
  }
};

/**
 * Get all tickets for current vendor
 */
const getMyTickets = async (req, res) => {
  try {
    const actorId = req.user.id;
    const { status, page = 1, limit = 10 } = req.query;

    // internal tickets are staff-only: never listed to the vendor they are about
    const query = { creatorId: actorId, creatorRole: getActorRole(req), visibility: { $ne: 'internal' } };
    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const tickets = await Ticket.find(query)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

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
    console.error('Get my tickets error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch tickets' });
  }
};

/**
 * Get single ticket details
 */
const getTicketDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const actorId = req.user.id;

    const ticket = await Ticket.findOne({ _id: id, creatorId: actorId, visibility: { $ne: 'internal' } });
    
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    res.status(200).json({
      success: true,
      ticket
    });
  } catch (error) {
    console.error('Get ticket details error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch ticket' });
  }
};

/**
 * Reply to a ticket
 */
const replyToTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const { message, attachment } = req.body;
    const actorId = req.user.id;
    const actorRole = getActorRole(req);
    const actorModel = getActorModel(actorRole);

    if (!message) {
      return res.status(400).json({ success: false, message: 'Message is required' });
    }

    const ticket = await Ticket.findOne({ _id: id, creatorId: actorId, visibility: { $ne: 'internal' } });
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    if (ticket.status === 'closed') {
      return res.status(400).json({ success: false, message: 'Cannot reply to a closed ticket' });
    }

    let attachmentUrl = null;
    if (attachment && attachment.startsWith('data:')) {
      const uploadRes = await cloudinaryService.uploadFile(attachment, { folder: 'support/tickets' });
      if (uploadRes.success) {
        attachmentUrl = uploadRes.url;
      }
    }

    // Add message
    ticket.messages.push({
      sender: actorRole,
      senderId: actorId,
      senderModel: actorModel,
      message: message,
      attachment: attachmentUrl
    });

    // Update status if it was waiting on user
    if (ticket.status === 'waiting_on_user') {
      ticket.status = 'open'; // or in_progress
    }

    ticket.updatedAt = new Date();
    await ticket.save();

    res.status(200).json({
      success: true,
      message: 'Reply sent successfully',
      ticket
    });
  } catch (error) {
    console.error('Reply to ticket error:', error);
    res.status(500).json({ success: false, message: 'Failed to send reply' });
  }
};

module.exports = {
  createTicket,
  getMyTickets,
  getTicketDetails,
  replyToTicket
};
