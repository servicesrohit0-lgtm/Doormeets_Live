const mongoose = require('mongoose');
const { SERVICE_STATUS } = require('../utils/constants');

/**
 * Vendor Parts Catalog Model
 * Represents parts that vendors can add to their bill
 */
const vendorPartsCatalogSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a part name'],
    trim: true,
    index: true
  },
  hsnCode: {
    type: String,
    trim: true,
    index: true
  },
  price: {
    type: Number,
    required: [true, 'Please provide a price'],
    min: 0
  },
  gstApplicable: {
    type: Boolean,
    default: true
  },
  gstPercentage: {
    type: Number,
    default: 18,
    min: 0
  },
  status: {
    type: String,
    enum: Object.values(SERVICE_STATUS),
    default: SERVICE_STATUS.ACTIVE,
    index: true
  },
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    required: [true, 'Please select a category'],
    index: true
  },
  serviceIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    index: true
  }],
  // Optional photo shown to the vendor/admin when they pick this item in the add-on list.
  imageUrl: { type: String, default: '', trim: true },
  customerPrice: {
    type: Number,
    default: 0,
    min: 0
  },
  vendorPayoutBase: {
    type: Number,
    default: 0,
    min: 0
  },
  description: {
    type: String,
    trim: true
  },
  // Zones this add-on is available in (empty = every zone — same "no restriction" convention as
  // Category.zoneIds). A vendor's add-on picker only ever shows entries whose zoneIds is empty or
  // includes one of that vendor's own assigned zones.
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    index: true
  }]
}, {
  timestamps: true
});

module.exports = mongoose.model('VendorPartsCatalog', vendorPartsCatalogSchema);
