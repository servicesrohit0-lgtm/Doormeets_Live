const CallPlan = require('../models/CallPlan');

const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * A call was made to this person (from any page: Today's Calls, All Users, the vendor lists), so the
 * calls still waiting for them today, or missed on earlier days, are done. Later days are left alone.
 * Never throws: the call itself has already been saved.
 */
const closeOpenCalls = async (subjectType, subjectId, admin, when = new Date()) => {
  try {
    await CallPlan.updateMany(
      { subjectType, subjectId, status: 'pending', dayKey: { $lte: IST_DAY.format(new Date()) } },
      { $set: { status: 'done', doneAt: when, doneBy: admin?._id || admin?.id || null } }
    );
  } catch (err) {
    console.error('[CallPlan] could not close the open calls:', err.message);
  }
};

module.exports = { closeOpenCalls };
