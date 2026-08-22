const ServiceWorkflow = require('../models/ServiceWorkflow');
const ServiceWorkflowStep = require('../models/ServiceWorkflowStep');
const BookingVisit = require('../models/BookingVisit');
const Booking = require('../models/Booking');
const { resolveVisitCountFromBooking } = require('./visitLifecycleService');

const scheduleVisitsForBooking = async (booking) => {
  try {
    // Idempotency — never duplicate visits on retry/background re-run
    if (booking.visits?.length) {
      const existing = await BookingVisit.find({ bookingId: booking._id }).sort({ visitNumber: 1 }).lean();
      if (existing.length) {
        console.log(`[WorkflowScheduler] Visits already exist for booking ${booking.bookingNumber} (${existing.length})`);
        return existing;
      }
    }

    const duplicateCheck = await BookingVisit.countDocuments({ bookingId: booking._id });
    if (duplicateCheck > 0) {
      const existing = await BookingVisit.find({ bookingId: booking._id }).sort({ visitNumber: 1 }).lean();
      booking.visits = existing.map(v => v._id);
      await booking.save();
      return existing;
    }

    const scheduledDate = new Date(booking.scheduledDate);
    const { totalVisits, workflowType, frequency } = await resolveVisitCountFromBooking(booking);

    booking.totalVisits = Math.max(1, totalVisits);
    booking.completedVisitCount = 0;
    booking.currentVisitNumber = 1;
    booking.workflowType = workflowType;

    const workflow = await ServiceWorkflow.findOne({ serviceId: booking.serviceId }).lean();
    const visitsToCreate = [];

    if (workflowType === 'single_visit' || totalVisits <= 1) {
      visitsToCreate.push({
        bookingId: booking._id,
        visitNumber: 1,
        title: `${booking.serviceName || 'Service'} - Main Visit`,
        scheduledDate,
        status: 'pending'
      });
    } else if (workflowType === 'multi_visit') {
      const steps = workflow
        ? await ServiceWorkflowStep.find({ workflowId: workflow._id }).sort({ sequence: 1 }).lean()
        : [];

      let lastDate = new Date(scheduledDate);

      for (let i = 0; i < totalVisits; i++) {
        const step = steps[i];
        const title = step?.title || `${booking.serviceName || 'Service'} - Visit ${i + 1}`;
        const daysOffset = step?.daysAfterPreviousVisit || 0;

        const visitDate = new Date(lastDate);
        if (i > 0) visitDate.setDate(visitDate.getDate() + daysOffset);

        visitsToCreate.push({
          bookingId: booking._id,
          visitNumber: i + 1,
          title,
          scheduledDate: visitDate,
          status: 'pending'
        });

        lastDate = visitDate;
      }
    } else {
      const freq = frequency || workflow?.frequency || 'monthly';
      let lastDate = new Date(scheduledDate);

      for (let i = 0; i < totalVisits; i++) {
        const visitDate = new Date(lastDate);
        if (i > 0) {
          if (freq === 'daily') visitDate.setDate(visitDate.getDate() + 1);
          else if (freq === 'weekly') visitDate.setDate(visitDate.getDate() + 7);
          else if (freq === 'bi-weekly') visitDate.setDate(visitDate.getDate() + 14);
          else if (freq === 'monthly') visitDate.setMonth(visitDate.getMonth() + 1);
          else if (freq === 'quarterly') visitDate.setMonth(visitDate.getMonth() + 3);
        }

        visitsToCreate.push({
          bookingId: booking._id,
          visitNumber: i + 1,
          title: `${booking.serviceName || 'Service'} - Visit ${i + 1}`,
          scheduledDate: visitDate,
          status: 'pending'
        });

        lastDate = visitDate;
      }
    }

    const createdVisits = await BookingVisit.insertMany(visitsToCreate);
    const visitIds = createdVisits.map(v => v._id);

    await Booking.findByIdAndUpdate(booking._id, {
      visits: visitIds,
      totalVisits: Math.max(1, totalVisits),
      completedVisitCount: 0,
      currentVisitNumber: 1,
      workflowType
    });

    booking.visits = visitIds;
    booking.totalVisits = Math.max(1, totalVisits);
    booking.completedVisitCount = 0;
    booking.currentVisitNumber = 1;
    booking.workflowType = workflowType;

    console.log(`[WorkflowScheduler] Scheduled ${createdVisits.length} visits for booking ${booking.bookingNumber}`);
    return createdVisits;
  } catch (error) {
    console.error('[WorkflowScheduler] Error scheduling visits:', error);
    throw error;
  }
};

module.exports = {
  scheduleVisitsForBooking
};
