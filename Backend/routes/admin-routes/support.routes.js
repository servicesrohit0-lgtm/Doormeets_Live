const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const {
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
} = require('../../controllers/adminControllers/adminSupportController');

// All routes require admin authentication
router.use(authenticate, isAdmin);

// Dashboard KPIs & Analytics
router.get('/dashboard-stats', getDashboardStats);

// Helper endpoints before :id
router.get('/agents', getAvailableAgents);
router.get('/bookings/search', searchBookingsForTicket);
router.post('/upload', uploadAttachment);
router.get('/users/search', searchTicketRecipients);

// Ticket list & create
router.get('/tickets', getAllTickets);
router.post('/tickets', createTicketForUser);

// Ticket actions on :id
router.get('/tickets/:id', getTicketDetails);
router.post('/tickets/:id/reply', replyToTicket);
router.put('/tickets/:id/status', updateTicketStatus);
router.put('/tickets/:id/priority', updateTicketPriority);
router.put('/tickets/:id/assign', assignTicket);
router.post('/tickets/:id/internal-notes', addInternalNote);
router.put('/tickets/:id/link-booking', linkBooking);
router.post('/tickets/:id/rate', rateTicket);

module.exports = router;
