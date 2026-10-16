const mongoose = require('mongoose');

/**
 * CategoryInterest — one row per (category, user) "I'm Interested!" click on a coming-soon
 * category (Home page). Kept as its own collection rather than growing Category.interestedUsers
 * into subdocuments, so existing data/logic reading that array (interestedCount, isInterested)
 * never has to change shape — this is purely additive, richer tracking for the admin view:
 * WHICH service, WHICH user, and WHICH zone/area they were browsing from when they registered.
 */
const categoryInterestSchema = new mongoose.Schema({
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    required: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // The user's resolved zone/area at the moment they registered interest — the whole point of
  // this collection over the old flat interestedUsers array. Zone-less browsing (outside any
  // service zone) still gets recorded, just with zoneId null and whatever city text is available.
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },
  city: {
    type: String,
    default: null
  },
  // The user's device coordinates when they tapped "I'm Interested!" (when they allowed
  // location), shown to admin as the requester's location. Older rows don't have these.
  lat: { type: Number, default: null },
  lng: { type: Number, default: null },
  address: { type: String, default: null }
}, {
  timestamps: true
});

// One interest record per user per category per zone — a repeat click is a no-op, not a duplicate row.
categoryInterestSchema.index({ categoryId: 1, userId: 1, zoneId: 1 }, { unique: true });

// The old (categoryId, userId) unique index blocked one user from registering in two zones. Drop it once
// the connection is up; harmless if it is already gone.
const dropOldInterestIndex = () => mongoose.connection.collection('categoryinterests').dropIndex('categoryId_1_userId_1').catch(() => {});
if (mongoose.connection.readyState === 1) dropOldInterestIndex();
else mongoose.connection.once('open', dropOldInterestIndex);

module.exports = mongoose.model('CategoryInterest', categoryInterestSchema);
