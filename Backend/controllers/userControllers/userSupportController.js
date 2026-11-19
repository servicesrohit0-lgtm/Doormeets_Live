const mongoose = require('mongoose');
const Ticket = require('../../models/Ticket');
const cloudinaryService = require('../../services/cloudinaryService');

const CATEGORIES = Ticket.schema.path('category').enumValues;
const PRIORITIES = Ticket.schema.path('priority').enumValues;
const MAX_SUBJECT = 150;
const MAX_MESSAGE = 3000;

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

const uploadAttachment = async (attachment) => {
  if (typeof attachment === 'string' && attachment.startsWith('data:')) {
    const uploadRes = await cloudinaryService.uploadFile(attachment, { folder: 'support/tickets' });
    if (uploadRes.success) return uploadRes.url;
  }
  return null;
};

/**
 * Create a new support ticket by a user
 */
const createTicket = async (req, res) => {
  try {
    const { subject, category, priority, message, attachment, relatedBookingId } = req.body;
    const userId = req.user.id;

    const cleanSubject = cleanText(subject);
    const cleanMessage = cleanText(message);

    if (!cleanSubject || !cleanMessage) {
      return res.status(400).json({ success: false, message: 'Subject and message are required' });
    }
    if (cleanSubject.length > MAX_SUBJECT) {
      return res.status(400).json({ success: false, message: `Subject must be at most ${MAX_SUBJECT} characters` });
    }
    if (cleanMessage.length > MAX_MESSAGE) {
      return res.status(400).json({ success: false, message: `Message must be at most ${MAX_MESSAGE} characters` });
    }
    if (category && !CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket category' });
    }
    if (priority && !PRIORITIES.includes(priority)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket priority' });
    }
    if (relatedBookingId && !mongoose.Types.ObjectId.isValid(relatedBookingId)) {
      return res.status(400).json({ success: false, message: 'Invalid booking reference' });
    }

    const attachmentUrl = await uploadAttachment(attachment);

    // Best-effort zone: derive from the related booking when this ticket is about one.
    let ticketZoneId = null;
    if (relatedBookingId) {
      const Booking = require('../../models/Booking');
      const relatedBooking = await Booking.findById(relatedBookingId).select('zoneId').lean();
      ticketZoneId = relatedBooking?.zoneId || null;
    }
    // A user who has not booked yet has no booking zone: use the zone support set on them, so the
    // zone admin still sees their ticket.
    if (!ticketZoneId) {
      const User = require('../../models/User');
      const Booking = require('../../models/Booking');
      const last = await Booking.findOne({ userId, zoneId: { $ne: null } }).sort({ createdAt: -1 }).select('zoneId').lean();
      ticketZoneId = last?.zoneId || (await User.findById(userId).select('crm.zoneId').lean())?.crm?.zoneId || null;
    }

    const ticket = new Ticket({
      creatorRole: 'user',
      creatorId: userId,
      creatorModel: 'User',
      zoneId: ticketZoneId,
      subject: cleanSubject,
      category: category || 'general',
      priority: priority || 'medium',
      relatedBookingId: relatedBookingId || null,
      messages: [{
        sender: 'user',
        senderId: userId,
        senderModel: 'User',
        message: cleanMessage,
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
 * Get all tickets for current user
 */
const getMyTickets = async (req, res) => {
  try {
    const userId = req.user.id;
    const { status, page = 1, limit = 50 } = req.query;

    // internal tickets are staff-only: never listed to the user they are about
    const query = { creatorId: userId, creatorRole: 'user', visibility: { $ne: 'internal' } };
    if (status) query.status = status;

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const skip = (pageNum - 1) * limitNum;

    const [tickets, total] = await Promise.all([
      Ticket.find(query).sort({ updatedAt: -1 }).skip(skip).limit(limitNum),
      Ticket.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      data: tickets,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum)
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
    const userId = req.user.id;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const ticket = await Ticket.findOne({ _id: id, creatorId: userId, creatorRole: 'user', visibility: { $ne: 'internal' } });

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
    const userId = req.user.id;

    const cleanMessage = cleanText(message);
    if (!cleanMessage) {
      return res.status(400).json({ success: false, message: 'Message is required' });
    }
    if (cleanMessage.length > MAX_MESSAGE) {
      return res.status(400).json({ success: false, message: `Message must be at most ${MAX_MESSAGE} characters` });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const ticket = await Ticket.findOne({ _id: id, creatorId: userId, creatorRole: 'user', visibility: { $ne: 'internal' } });
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    if (ticket.status === 'closed') {
      return res.status(400).json({ success: false, message: 'Cannot reply to a closed ticket' });
    }

    const attachmentUrl = await uploadAttachment(attachment);

    ticket.messages.push({
      sender: 'user',
      senderId: userId,
      senderModel: 'User',
      message: cleanMessage,
      attachment: attachmentUrl
    });

    // A user reply on a ticket that was waiting on them (or already resolved) reopens it.
    if (ticket.status === 'waiting_on_user' || ticket.status === 'resolved') {
      ticket.status = 'open';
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
