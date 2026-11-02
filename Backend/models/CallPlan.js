const mongoose = require('mongoose');

/**
 * One planned call: this person (a user or a vendor), on this day.
 *
 * The admin uploads a sheet of who to ring and when, with a Type column saying whether the row is for
 * a user or a vendor. A row dated today lands on today's list, a row dated later waits for its day.
 * The day is kept as a plain 'YYYY-MM-DD' string as well as a date, so "today" means the same thing
 * however the server and the browser disagree about time zones.
 *
 * Who may see a call is decided by the row itself, not by where the person lives: the Super Admin
 * assigns calls to IVR numbers, and a zone admin sees the calls assigned to the numbers of their zone.
 * A call assigned to no number is seen by the Super Admin only.
 */
const callPlanSchema = new mongoose.Schema({
  subjectType: { type: String, enum: ['user', 'vendor'], required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, required: true },

  dayKey: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  callDate: { type: Date, required: true },

  // the IVR number this call is assigned to; it decides which zone admin sees the call
  ivrAgentId: { type: mongoose.Schema.Types.ObjectId, ref: 'IvrNumber', default: null },
  // set when a zone admin uploads the plan: their own zone, so they can see the calls they planned
  // themselves before the Super Admin has assigned them to a number
  zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', default: null },

  status: { type: String, enum: ['pending', 'done', 'skipped'], default: 'pending' },
  note: { type: String, trim: true, maxlength: 2000, default: '' },
  doneAt: { type: Date, default: null },
  doneBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },

  source: { type: String, enum: ['import', 'manual'], default: 'manual' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

// the same person is on one day's list once; uploading the sheet again updates that row
callPlanSchema.index({ subjectType: 1, subjectId: 1, dayKey: 1 }, { unique: true });
callPlanSchema.index({ dayKey: 1, subjectType: 1, status: 1 });
callPlanSchema.index({ ivrAgentId: 1, dayKey: 1 });
callPlanSchema.index({ zoneId: 1, dayKey: 1 });

const CallPlan = mongoose.model('CallPlan', callPlanSchema);

// This collection used to hold users only, keyed by `userId`, with a unique (userId, dayKey) index.
// Vendor rows have no userId, so that old index would reject the second vendor on any day. Syncing
// drops what the schema no longer declares and builds what it does. The collection is only ever
// written by this feature, so there is nothing else to protect.
const syncIndexes = () => CallPlan.syncIndexes().catch((err) => console.error('[CallPlan] index sync failed:', err.message));
if (mongoose.connection.readyState === 1) syncIndexes();
else mongoose.connection.once('open', syncIndexes);

module.exports = CallPlan;
