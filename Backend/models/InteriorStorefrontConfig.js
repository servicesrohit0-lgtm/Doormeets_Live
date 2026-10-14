const mongoose = require('mongoose');

/**
 * Admin-managed texts of the customer Interior page (/user/interior) that are not tied to one
 * hero banner: the 4-item highlights strip, the two section headings and the consultation card.
 * One document (key 'default'). When it does not exist yet the API serves DEFAULTS below, so the
 * page looks exactly as before until an admin saves their own.
 */
const DEFAULTS = {
  highlights: [
    { icon: 'leaf', title: 'Premium Materials' },
    { icon: 'drop', title: 'Waterproof & Termite Proof' },
    { icon: 'diamond', title: 'Real Textures' },
    { icon: 'home', title: 'Transform in Just 8 Hours' }
  ],
  roomsTitle: 'Explore by Room',
  inspiredTitle: 'Inspired Spaces',
  offerTitle: 'Not sure what will look best?',
  offerSubtitle: 'Talk to our design expert for personalised recommendations.',
  offerCta: 'Book at Home Consultation',
  pageSections: []
};

const interiorStorefrontConfigSchema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true, index: true },
  highlights: {
    type: [{
      icon: { type: String, default: 'leaf', trim: true },
      title: { type: String, default: '', trim: true }
    }],
    default: DEFAULTS.highlights
  },
  roomsTitle: { type: String, default: DEFAULTS.roomsTitle, trim: true },
  inspiredTitle: { type: String, default: DEFAULTS.inspiredTitle, trim: true },
  offerTitle: { type: String, default: DEFAULTS.offerTitle, trim: true },
  offerSubtitle: { type: String, default: DEFAULTS.offerSubtitle, trim: true },
  offerCta: { type: String, default: DEFAULTS.offerCta, trim: true },
  // Ordered custom sections shown on /user/interior (including reels).
  pageSections: { type: [mongoose.Schema.Types.Mixed], default: [] },
  // Admin-only groups used to filter the Step 2 product library (e.g. TV, Wardrobe).
  productFilters: {
    type: [{
      _id: false,
      id: { type: String, required: true, trim: true },
      name: { type: String, required: true, trim: true }
    }],
    default: []
  },
  // The image-based Category whose consultation Service every interior catalog booking uses
  // (fee, vendors, zones). Interior elements carry this categoryId so vendor recommendations find them.
  consultationCategoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

const Model = mongoose.model('InteriorStorefrontConfig', interiorStorefrontConfigSchema);
module.exports = Model;
module.exports.DEFAULTS = DEFAULTS;

/** The config the customer app should use: the saved one, or the defaults. */
module.exports.getEffectiveConfig = async () => {
  const doc = await Model.findOne({ key: 'default' }).lean();
  if (!doc) return { ...DEFAULTS, isCustom: false };
  return {
    highlights: (doc.highlights || []).map((h) => ({ icon: h.icon, title: h.title })),
    roomsTitle: doc.roomsTitle || DEFAULTS.roomsTitle,
    inspiredTitle: doc.inspiredTitle || DEFAULTS.inspiredTitle,
    offerTitle: doc.offerTitle || DEFAULTS.offerTitle,
    offerSubtitle: doc.offerSubtitle || '',
    offerCta: doc.offerCta || DEFAULTS.offerCta,
    pageSections: Array.isArray(doc.pageSections) ? doc.pageSections : [],
    isCustom: true
  };
};
