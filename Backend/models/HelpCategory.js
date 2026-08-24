const mongoose = require('mongoose');

/**
 * HelpCategory Model
 * Admin-managed "Browse by Category" sections on the user Help & Support page —
 * each category is an icon-labeled card that expands into a list of Q&A pairs.
 */
const helpQuestionSchema = new mongoose.Schema({
  q: { type: String, required: true, trim: true },
  a: { type: String, required: true, trim: true }
}, { _id: false });

const helpCategorySchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  // Restricted to a fixed icon set the frontend already imports from react-icons/fi —
  // stored as the icon's export name so the client can map it back to a component.
  icon: {
    type: String,
    required: true,
    enum: ['FiBook', 'FiClock', 'FiAlertCircle', 'FiHelpCircle', 'FiCreditCard', 'FiUser', 'FiShield', 'FiTool', 'FiPackage', 'FiSettings'],
    default: 'FiHelpCircle'
  },
  color: { type: String, required: true, trim: true, default: '#3B82F6' },
  questions: { type: [helpQuestionSchema], default: [] },
  order: { type: Number, default: 0, index: true },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true });

module.exports = mongoose.model('HelpCategory', helpCategorySchema);
