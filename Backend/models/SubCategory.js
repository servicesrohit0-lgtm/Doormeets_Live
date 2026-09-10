const mongoose = require('mongoose');
const { SERVICE_STATUS } = require('../utils/constants');

const subCategorySchema = new mongoose.Schema({
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    required: [true, 'Please provide a parent category'],
    index: true
  },
  title: {
    type: String,
    required: [true, 'Please provide a subcategory title'],
    trim: true,
    index: true
  },
  slug: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    index: true
  },
  description: {
    type: String,
    trim: true
  },
  iconUrl: {
    type: String,
    default: null
  },
  imageUrl: {
    type: String,
    default: null
  },
  videoUrl: {
    type: String,
    default: null
  },
  status: {
    type: String,
    enum: Object.values(SERVICE_STATUS),
    default: SERVICE_STATUS.ACTIVE,
    index: true
  },
  hasBrand: {
    type: Boolean,
    default: false
  },
  // Display order among siblings under the same parent category — lower shows first. New
  // subcategories default to 0 (created via the admin form, so they'd all tie at 0 and fall back
  // to insertion order) and are then dragged into place from the admin's reorder controls.
  sortOrder: {
    type: Number,
    default: 0,
    index: true
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  }
}, {
  timestamps: true
});

// Generate slug from title before validation, ensuring uniqueness if same title exists
subCategorySchema.pre('validate', async function (next) {
  if (this.isModified('title') && (!this.slug || this.isNew)) {
    const baseSlug = this.title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/(^-|-$)/g, '');

    let candidateSlug = baseSlug;
    let counter = 1;
    const SubCategoryModel = this.constructor;
    while (await SubCategoryModel.findOne({ _id: { $ne: this._id }, slug: candidateSlug })) {
      candidateSlug = `${baseSlug}-${counter}`;
      counter++;
    }
    this.slug = candidateSlug;
  }
  next();
});

module.exports = mongoose.model('SubCategory', subCategorySchema);
