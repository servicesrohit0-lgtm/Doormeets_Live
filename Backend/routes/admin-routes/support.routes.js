const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const {
  getAllTickets,
  getTicketDetails,
  replyToTicket,
  updateTicketStatus,
  searchTicketRecipients,
  createTicketForUser
} = require('../../controllers/adminControllers/adminSupportController');

// All routes require admin authentication
router.use(authenticate, isAdmin);

router.get('/tickets', getAllTickets);
// Recipient picker for the "open a ticket for a user" flow. Declared before /tickets/:id so the
// literal path is never swallowed by the id param.
router.get('/users/search', searchTicketRecipients);
router.post('/tickets', createTicketForUser);
router.get('/tickets/:id', getTicketDetails);
router.post('/tickets/:id/reply', replyToTicket);
router.put('/tickets/:id/status', updateTicketStatus);

module.exports = router;
