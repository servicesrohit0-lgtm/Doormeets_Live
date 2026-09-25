const mongoose = require('mongoose');

/**
 * "Image box" — a home-screen tile that shows an admin-uploaded image and opens one assigned
 * category when tapped. Separate from the Combined Categories box (Category.isGroupCategory),
 * which groups several categories into one tile.
 */
const imageBoxSchema = new mongoose.Schema({
  title: {
    type: String,
    default: '',
    trim: true
  },
  imageUrl: {
    type: String,
    required: [true, 'Please provide an image URL']
  },
  // The category this box opens.
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    required: [true, 'Please assign a category']
  },
  // Zones this box is shown in. Empty = every zone (same convention as OfferBanner/Category
  // .zoneIds). A Zone Admin can only scope a box to their own zone(s).
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    index: true
  }],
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

module.exports = mongoose.model('ImageBox', imageBoxSchema);
