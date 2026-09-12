const Booking = require('../models/Booking');
const Vendor = require('../models/Vendor');

// Delegates to the single implementation in slotAvailabilityService — see the note there on
// why "Now" / "45 mins" must not be coerced into clock times. Callers here want only the start.
function parseScheduledStartTime(scheduledDate, timeStr) {
  const { resolveWindow } = require('./slotAvailabilityService');
  return resolveWindow(scheduledDate, { start: timeStr }, timeStr).start;
}

class BookingAvailabilityScheduler {
  constructor(io) {
    this.io = io;
    this.intervalId = null;
    this.isRunning = false;
  }

  start() {
    if (this.isRunning) {
      console.log('[BookingAvailabilityScheduler] Already running.');
      return;
    }
    this.isRunning = true;
    console.log('[BookingAvailabilityScheduler] Started — running every 60s');

    this.intervalId = setInterval(async () => {
      await this.runTasks();
    }, 60000);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.isRunning = false;
      console.log('[BookingAvailabilityScheduler] Stopped.');
    }
  }

  async runTasks() {
    try {
      await this.processAutoReservations();
      await this.processUpcomingReconfirmations();
      await this.processReconfirmationTimeouts();
      await this.processRescheduleTimeouts();
      await this.processBookingReminders();
      await this.processVisitReminders();
      await this.processVendorOfflineWindows();
      await this.processExpiredSubscriptions();
    } catch (error) {
      console.error('[BookingAvailabilityScheduler] Error in runTasks:', error);
    }
  }

  /**
   * Task 1: Auto-Reservation Transitions
   * Finds all vendors whose reservedFrom time has reached and marks them as RESERVED.
   */
  async processAutoReservations() {
    try {
      const now = new Date();
      const vendorsToReserve = await Vendor.find({
        reservedFrom: { $ne: null, $lte: now },
        availabilityStatus: 'ONLINE'
      });

      for (const vendor of vendorsToReserve) {
        vendor.availabilityStatus = 'RESERVED';
        vendor.availability = 'ON_JOB';
        vendor.workStatus = 'busy';
        await vendor.save();
        console.log(`[BookingAvailabilityScheduler] Vendor ${vendor.name} (${vendor._id}) is now RESERVED for upcoming booking ${vendor.reservedBookingId}`);
      }
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processAutoReservations:', err);
    }
  }

  /**
   * Task 2: Send Reconfirmations (30 minutes before slot start)
   */
  async processUpcomingReconfirmations() {
    try {
      const now = Date.now();
      const bookings = await Booking.find({
        status: { $in: ['accepted', 'confirmed', 'assigned'] },
        bookingType: 'scheduled',
        reconfirmationStatus: null,
        vendorId: { $ne: null }
      }).populate('userId', 'name');

      for (const booking of bookings) {
        const slotStart = parseScheduledStartTime(booking.scheduledDate, booking.timeSlot?.start || booking.scheduledTime);
        const reconfirmTriggerTime = slotStart.getTime() - 30 * 60 * 1000;

        if (now >= reconfirmTriggerTime) {
          booking.reconfirmationStatus = 'PENDING';
          booking.reconfirmationSentAt = new Date();
          booking.reconfirmationRequired = true;
          await booking.save();

          // Emit real-time Socket event to vendor
          if (this.io) {
            this.io.to(`vendor_${booking.vendorId.toString()}`).emit('upcoming_reconfirmation_request', {
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              customerName: booking.userId?.name || 'Customer',
              scheduledTime: booking.scheduledTime || `${booking.timeSlot?.start} - ${booking.timeSlot?.end}`,
              serviceName: booking.serviceName,
              address: booking.address,
              timeoutMs: 10 * 60 * 1000
            });

            // Also emit real-time Socket event to worker if assigned
            if (booking.workerId) {
              this.io.to(`worker_${booking.workerId.toString()}`).emit('upcoming_reconfirmation_request', {
                bookingId: booking._id,
                bookingNumber: booking.bookingNumber,
                customerName: booking.userId?.name || 'Customer',
                scheduledTime: booking.scheduledTime || `${booking.timeSlot?.start} - ${booking.timeSlot?.end}`,
                serviceName: booking.serviceName,
                address: booking.address,
                timeoutMs: 10 * 60 * 1000
              });
            }
          }

          // Create DB notification and push alert for vendor
          const { createNotification } = require('../controllers/notificationControllers/notificationController');
          await createNotification({
            vendorId: booking.vendorId,
            type: 'booking_reconfirmation_request',
            title: 'Confirm Upcoming Booking',
            message: `Please confirm you are ready for scheduled booking ${booking.bookingNumber} at ${booking.scheduledTime || booking.timeSlot?.start}`,
            relatedId: booking._id,
            relatedType: 'booking',
            pushData: {
              type: 'booking_reconfirmation_request',
              bookingId: booking._id.toString(),
              link: `/vendor/booking/${booking._id}`
            }
          });

          // Create DB notification and push alert for worker if assigned
          if (booking.workerId) {
            await createNotification({
              workerId: booking.workerId,
              type: 'booking_reconfirmation_request',
              title: 'Confirm Upcoming Booking',
              message: `Please confirm you are ready for scheduled booking ${booking.bookingNumber} at ${booking.scheduledTime || booking.timeSlot?.start}`,
              relatedId: booking._id,
              relatedType: 'booking',
              pushData: {
                type: 'booking_reconfirmation_request',
                bookingId: booking._id.toString(),
                link: `/worker/booking/${booking._id}`
              }
            });
          }

          console.log(`[BookingAvailabilityScheduler] Reconfirmation request sent to Vendor ${booking.vendorId} for booking ${booking.bookingNumber}`);
        }
      }
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processUpcomingReconfirmations:', err);
    }
  }

  /**
   * Task 3: Reconfirmation Timeouts (10 minutes after request is sent)
   */
  async processReconfirmationTimeouts() {
    try {
      const timeoutThreshold = new Date(Date.now() - 10 * 60 * 1000);
      const missedBookings = await Booking.find({
        reconfirmationStatus: 'PENDING',
        reconfirmationSentAt: { $lte: timeoutThreshold }
      }).populate('vendorId', 'name businessName');

      for (const booking of missedBookings) {
        booking.reconfirmationStatus = 'MISSED';
        booking.bookingRiskStatus = 'HIGH';
        await booking.save();

        const vendorName = booking.vendorId?.businessName || booking.vendorId?.name || 'Vendor';
        const city = booking.address?.city || '';
        const message = `Vendor ${vendorName} has not reconfirmed scheduled booking #${booking.bookingNumber}. Slot: ${booking.scheduledTime || `${booking.timeSlot?.start} - ${booking.timeSlot?.end}`}. Customer may be impacted.`;

        // Retrieve Admin accounts
        const Admin = require('../models/Admin');
        const City = require('../models/City');

        const cityDoc = await City.findOne({ name: new RegExp(`^${city}$`, 'i') });
        let adminQuery = { role: 'admin' };
        if (cityDoc) {
          adminQuery = {
            $or: [
              { role: 'admin' },
              { role: 'CITY_ADMIN', assignedCities: cityDoc._id }
            ]
          };
        }

        const admins = await Admin.find(adminQuery);
        const { createNotification } = require('../controllers/notificationControllers/notificationController');

        for (const admin of admins) {
          // DB Alert
          await createNotification({
            adminId: admin._id,
            type: 'booking_escalation',
            title: 'Reconfirmation Missed (High Risk)',
            message,
            relatedId: booking._id,
            relatedType: 'booking',
            pushData: {
              type: 'booking_escalation',
              bookingId: booking._id.toString(),
              link: `/admin/bookings/${booking._id}`
            }
          });

          // Real-time socket event
          if (this.io) {
            this.io.to(`admin_${admin._id.toString()}`).emit('booking_escalation', {
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              message,
              severity: 'HIGH'
            });
          }
        }

        console.log(`[BookingAvailabilityScheduler] Escalated missed booking ${booking.bookingNumber} to ${admins.length} admins`);
      }
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processReconfirmationTimeouts:', err);
    }
  }

  /**
   * Task 4: Reschedule Response Timeouts
   * If the currently assigned vendor never accepts/rejects a pending reschedule request
   * within Settings.rescheduleResponseTimeoutMinutes, auto-treat it as a rejection: unassign
   * the vendor, apply the newly-requested time, and re-broadcast to all eligible vendors
   * (including the previous one — no exclusion list, matching the manual Reject path exactly).
   */
  async processRescheduleTimeouts() {
    try {
      const now = new Date();
      const expiredBookings = await Booking.find({
        'rescheduleRequest.status': 'pending',
        'rescheduleRequest.expiresAt': { $ne: null, $lte: now }
      });

      if (expiredBookings.length === 0) return;

      const { unassignVendorForPendingReschedule } = require('../controllers/bookingControllers/vendorBookingController');

      for (const booking of expiredBookings) {
        try {
          await unassignVendorForPendingReschedule(booking);
          console.log(`[BookingAvailabilityScheduler] Reschedule request for booking ${booking.bookingNumber} timed out — vendor unassigned and re-broadcast triggered.`);
        } catch (err) {
          console.error(`[BookingAvailabilityScheduler] Failed to process reschedule timeout for booking ${booking._id}:`, err);
        }
      }
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processRescheduleTimeouts:', err);
    }
  }

  /**
   * Task 5: Vendor Booking Reminders
   * Admin-configured "Reminder Before Booking" (Settings.bookingReminderMinutes, default 60).
   * Once a scheduled, vendor-assigned booking's start time falls within that window, sends a
   * one-time push + socket + in-app notification to the vendor (and worker, if assigned).
   */
  async processBookingReminders() {
    try {
      const Settings = require('../models/Settings');
      const globalSettings = await Settings.findOne({ type: 'global' }).lean();
      const reminderMinutes = (globalSettings && globalSettings.bookingReminderMinutes !== undefined)
        ? globalSettings.bookingReminderMinutes
        : 60;

      const bookings = await Booking.find({
        status: { $in: ['accepted', 'assigned', 'confirmed'] },
        bookingType: 'scheduled',
        vendorId: { $ne: null },
        reminderSent: false
      });

      if (bookings.length === 0) return;

      const now = Date.now();
      const { createNotification } = require('../controllers/notificationControllers/notificationController');

      for (const booking of bookings) {
        const slotStart = parseScheduledStartTime(booking.scheduledDate, booking.timeSlot?.start || booking.scheduledTime);
        const reminderTriggerTime = slotStart.getTime() - reminderMinutes * 60 * 1000;

        if (now < reminderTriggerTime) continue;

        const displayTime = booking.scheduledTime || booking.timeSlot?.start || '';
        const message = `You have a booking scheduled at ${displayTime}.`;

        // Mark sent first so a slow notification call can't cause the next tick to duplicate it.
        booking.reminderSent = true;
        await booking.save();

        if (this.io) {
          this.io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_reminder', {
            bookingId: booking._id,
            bookingNumber: booking.bookingNumber,
            scheduledTime: displayTime,
            message
          });
          if (booking.workerId) {
            this.io.to(`worker_${booking.workerId.toString()}`).emit('booking_reminder', {
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              scheduledTime: displayTime,
              message
            });
          }
        }

        await createNotification({
          vendorId: booking.vendorId,
          type: 'booking_reminder',
          title: 'Upcoming Booking Reminder',
          message,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_reminder',
            bookingId: booking._id.toString(),
            link: `/vendor/booking/${booking._id}`
          }
        });

        if (booking.workerId) {
          await createNotification({
            workerId: booking.workerId,
            type: 'booking_reminder',
            title: 'Upcoming Booking Reminder',
            message,
            relatedId: booking._id,
            relatedType: 'booking',
            pushData: {
              type: 'booking_reminder',
              bookingId: booking._id.toString(),
              link: `/worker/booking/${booking._id}`
            }
          });
        }

        console.log(`[BookingAvailabilityScheduler] Reminder sent to Vendor ${booking.vendorId} for booking ${booking.bookingNumber} (${reminderMinutes}min before ${displayTime})`);
      }
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processBookingReminders:', err);
    }
  }

  /**
   * Task 6: Multi-visit "your visit is today" reminders.
   *
   * processBookingReminders() above only ever reads Booking.scheduledDate/reminderSent, which
   * describe the FIRST visit. A multi-visit booking's later visits sit in 'awaiting_next_visit'
   * between completions with no equivalent reminder — nothing told the vendor "your next visit
   * is today" once visit 1 was done, so the "Start Journey" button had nothing to gate itself
   * against either (see the matching frontend fix in BookingDetails' isStartJourneyDisabled()).
   * Each BookingVisit carries its own scheduledDate, so this reads those directly instead.
   */
  async processVisitReminders() {
    try {
      const BookingVisit = require('../models/BookingVisit');
      const { createNotification } = require('../controllers/notificationControllers/notificationController');

      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);

      const visits = await BookingVisit.find({
        scheduledDate: { $gte: startOfDay, $lte: endOfDay },
        status: { $in: ['pending', 'assigned'] },
        visitReminderSent: { $ne: true }
      });

      if (visits.length === 0) return;

      for (const visit of visits) {
        try {
          const booking = await Booking.findById(visit.bookingId).select('vendorId workerId bookingNumber currentVisitNumber totalVisits');
          // Only remind for the visit that is actually next up — a booking can carry BookingVisit
          // docs for visits further out that happen to share today's date with nothing due yet.
          if (!booking || !booking.vendorId || Number(booking.currentVisitNumber) !== Number(visit.visitNumber)) {
            continue;
          }

          // Mark sent first so a slow notification call can't cause the next tick to duplicate it.
          visit.visitReminderSent = true;
          await visit.save();

          const message = `You have Visit ${visit.visitNumber} of ${booking.totalVisits} scheduled today for booking #${booking.bookingNumber}.`;

          if (this.io) {
            this.io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_reminder', {
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              visitNumber: visit.visitNumber,
              message
            });
            if (booking.workerId) {
              this.io.to(`worker_${booking.workerId.toString()}`).emit('booking_reminder', {
                bookingId: booking._id,
                bookingNumber: booking.bookingNumber,
                visitNumber: visit.visitNumber,
                message
              });
            }
          }

          await createNotification({
            vendorId: booking.vendorId,
            type: 'booking_reminder',
            title: `Today: Visit ${visit.visitNumber} of ${booking.totalVisits}`,
            message,
            relatedId: booking._id,
            relatedType: 'booking',
            priority: 'high',
            pushData: {
              type: 'visit_reminder',
              bookingId: booking._id.toString(),
              visitNumber: visit.visitNumber,
              link: `/vendor/booking/${booking._id}`
            }
          });

          if (booking.workerId) {
            await createNotification({
              workerId: booking.workerId,
              type: 'booking_reminder',
              title: `Today: Visit ${visit.visitNumber} of ${booking.totalVisits}`,
              message,
              relatedId: booking._id,
              relatedType: 'booking',
              priority: 'high',
              pushData: {
                type: 'visit_reminder',
                bookingId: booking._id.toString(),
                visitNumber: visit.visitNumber,
                link: `/worker/booking/${booking._id}`
              }
            });
          }

          console.log(`[BookingAvailabilityScheduler] Visit reminder sent to Vendor ${booking.vendorId} for booking ${booking.bookingNumber} visit ${visit.visitNumber}`);
        } catch (innerErr) {
          console.error('[BookingAvailabilityScheduler] Failed to send visit reminder for visit', visit._id, innerErr);
        }
      }
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processVisitReminders:', err);
    }
  }

  /**
   * Task 7: Apply / release admin-approved vendor offline windows
   */
  async processVendorOfflineWindows() {
    try {
      const { processScheduledOfflineWindows } = require('./vendorOfflineService');
      await processScheduledOfflineWindows();
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processVendorOfflineWindows:', err);
    }
  }

  /**
   * Task 8: Expire lapsed vendor subscriptions and force those vendors offline.
   * Runs on the same 60s tick so a vendor doesn't stay "online" (or dispatch-eligible)
   * past subscription.endDate just because they haven't logged in since it lapsed.
   */
  async processExpiredSubscriptions() {
    try {
      const { expireLapsedSubscriptions } = require('./vendorOfflineService');
      const count = await expireLapsedSubscriptions();
      if (count) {
        console.log(`[BookingAvailabilityScheduler] Subscription expired — forced ${count} vendor(s) offline`);
      }
    } catch (err) {
      console.error('[BookingAvailabilityScheduler] Error in processExpiredSubscriptions:', err);
    }
  }
}

let schedulerInstance = null;

const initializeAvailabilityScheduler = (io) => {
  if (!schedulerInstance) {
    schedulerInstance = new BookingAvailabilityScheduler(io);
    schedulerInstance.start();
  }
  return schedulerInstance;
};

const getAvailabilityScheduler = () => schedulerInstance;

module.exports = {
  BookingAvailabilityScheduler,
  initializeAvailabilityScheduler,
  getAvailabilityScheduler
};
