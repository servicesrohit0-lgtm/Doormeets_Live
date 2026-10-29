const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const {
  login,
  logout,
  updateProfile,
  getProfile
} = require('../../controllers/adminControllers/adminAuthController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');

// Validation rules
const loginValidation = [
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('password').notEmpty().withMessage('Password is required')
];

// Routes
router.post('/login', loginValidation, login);
router.post('/logout', authenticate, isAdmin, logout);
router.put('/profile', authenticate, isAdmin, updateProfile);
router.get('/profile', authenticate, isAdmin, getProfile);
router.get('/wallet-limit', authenticate, isAdmin, async (req, res) => {
  try {
    const Admin = require('../../models/Admin');
    const Role = require('../../models/Role');
    const { budgetFor } = require('../../utils/adminAccess/walletBudget');
    const me = await Admin.findById(req.user._id || req.user.id).select('role roleId').lean();
    const role = me?.roleId && me.role !== 'SUPER_ADMIN' ? await Role.findById(me.roleId).select('approvalEnabled approvalActions financialLimit walletLimitPeriod').lean() : null;
    res.json({ success: true, data: role ? await budgetFor(me._id, role) : null });
  } catch (err) {
    console.error('wallet-limit error:', err);
    res.status(500).json({ success: false, message: 'Failed to load the wallet limit' });
  }
});

module.exports = router;

