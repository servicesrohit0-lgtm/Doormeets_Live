const mongoose = require('mongoose');

/**
 * Interior Storefront Hero Banner Model
 * Managed by Admin to display dynamic hero slides on the Interior Storefront (/user/interior)
 */
const interiorBannerSchema = new mongoose.Schema({
  tag: {
    type: String,
    default: 'PREMIUM INTERIORS',
    trim: true
  },
  headline: {
    type: String,
    required: [true, 'Please provide a headline'],
    trim: true
  },
  subheadline: {
    type: String,
    default: '',
    trim: true
  },
  imageUrl: {
    type: String,
    required: [true, 'Please provide a banner image']
  },
  ctaText: {
    type: String,
    default: 'Book a Consultation',
    trim: true
  },
  targetCategoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    default: null
  },
  consultationPrice: {
    type: Number,
    default: 49
  },
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    index: true
  }],
  features: {
    type: [{
      icon: {
        type: String,
        default: 'shield',
        trim: true
      },
      iconUrl: {
        type: String,
        default: '',
        trim: true
      },
      title: {
        type: String,
        default: '',
        trim: true
      }
    }],
    default: [
      { icon: 'shield', title: '1-Year Warranty' },
      { icon: 'truck', title: '2-Day Delivery' },
      { icon: 'tool', title: 'Professional Installation' }
    ]
  },
  priority: {
    type: Number,
    default: 0
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('InteriorBanner', interiorBannerSchema);
