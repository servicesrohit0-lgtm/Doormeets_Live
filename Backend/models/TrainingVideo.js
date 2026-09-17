const mongoose = require('mongoose');

/**
 * TrainingVideo — Admin-managed video content for vendor onboarding.
 * Videos can be YouTube embeds or any direct URL (Cloudinary, Vimeo, etc.).
 */
const trainingVideoSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Video title is required'],
    trim: true
  },
  description: {
    type: String,
    trim: true,
    default: ''
  },
  // YouTube video ID (e.g. "dQw4w9WgXcQ") OR full URL
  videoUrl: {
    type: String,
    required: [true, 'Video URL or YouTube ID is required'],
    trim: true
  },
  // Source type determines how the frontend renders it
  videoSource: {
    type: String,
    enum: ['youtube', 'cloudinary', 'external'],
    default: 'youtube'
  },
  thumbnailUrl: {
    type: String,
    default: null
  },
  // Estimated duration in seconds (used for watch-time validation)
  durationSeconds: {
    type: Number,
    default: 300 // 5 minutes default
  },
  // Minimum seconds the vendor must actually watch before this video counts as complete.
  // null/unset = require the full durationSeconds (no shortcut). Admin can set this lower than
  // durationSeconds for a long video where only part of it is mandatory. Enforced server-side in
  // markVideoWatched — the client's watchedSeconds is checked against this, not trusted as-is.
  minWatchSeconds: {
    type: Number,
    default: null
  },
  // If true, vendor must watch this video before taking the test
  isRequired: {
    type: Boolean,
    default: true
  },
  // Display order (lower = shown first)
  order: {
    type: Number,
    default: 0
  },
  // Professions this video applies to (empty = every profession — same "no restriction"
  // convention as zoneIds below). References the same Profession list admin manages under
  // Manage Professions (Category is a finer-grained catalog concept — sub-services, painting
  // packages, etc. — and has far more entries than a vendor's actual profession, so scoping
  // training by Profession directly, and matching against Vendor.professions, is what
  // "profession-wise" means here). A video can target several professions at once, e.g. a
  // shared safety-training video for both Electrician and Plumber.
  professionIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Profession',
    index: true
  }],
  // Zones this video is available in (empty = every zone — same "no restriction" convention as
  // Category.zoneIds and the vendor add-on catalogs). A vendor only ever sees a video whose
  // zoneIds is empty or includes one of their own assigned zones.
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    index: true
  }],
  isActive: {
    type: Boolean,
    default: true
  },
  // Stats
  totalViews: {
    type: Number,
    default: 0
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  }
}, {
  timestamps: true
});

trainingVideoSchema.index({ isActive: 1, order: 1 });
trainingVideoSchema.index({ professionIds: 1, isActive: 1 });

module.exports = mongoose.model('TrainingVideo', trainingVideoSchema);
