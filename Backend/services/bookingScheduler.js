/**
 * Booking Scheduler Service — Single Wave (All Vendors at Once)
 *
 * Wave Logic (Simplified):
 * - Wave 1: ALL vendors within radius are notified SIMULTANEOUSLY on booking creation
 * - 60 seconds later: if no vendor accepts → route to admin
 *
 * NO AUTO-CANCEL: once a booking lands in pending_admin it stays there indefinitely —
 * an admin can assign a vendor at any time, with no deadline. Do not reintroduce a
 * timeout that cancels/refunds unassigned bookings.
 *
 * OPTIMIZATIONS:
 * - All active bookings processed in PARALLEL (Promise.all)
 * - Circuit breaker: if no searching bookings exist, extend check interval to 30s
 */

const Booking = require('../models/Booking');
const Vendor = require('../models/Vendor');
const { BOOKING_STATUS } = require('../utils/constants');
const { createNotification } = require('../controllers/notificationControllers/notificationController');
const { calculateTotalAcceptanceFee, calculateVariantAcceptanceFee, calculateAcceptanceFeeForBookedVariants } = require('../utils/acceptanceFeeHelper');

const Settings = require('../models/Settings');

// SINGLE WAVE CONFIG: All vendors get notified simultaneously.
// After 1 wave duration (60s), if no accept → route to admin.
let WAVE_CONFIG = {
  1: { count: Infinity, duration: 60000 }, // All vendors, 1 minute
};

let MAX_SEARCH_TIME_MS = 1 * 60 * 1000; // 1 minute — after this, go to admin

const ACTIVE_INTERVAL_MS = 5000;  // Poll every 5s when bookings exist
const IDLE_INTERVAL_MS = 30000;   // Poll every 30s when no active bookings (circuit breaker)

// Helper not needed anymore for count-based logic
// We use booking.potentialVendors.filter(v => v.wave === currentWave)

/**
 * How many wallet credits a vendor needs to ACCEPT this booking — the acceptance fee, resolved
 * the same way vendorBookingController's accept handler checks it, divided into credits (₹10 =
 * 1 credit). A pure function of the booking, not tied to the scheduler instance, so it can be
 * shared by both places that need to show it to a vendor before they've accepted anything:
 * the live socket push (notifyVendors below) and the REST polling fallback
 * (vendorBookingController.getVendorBookings) that GlobalBookingAlert.jsx falls back to when a
 * socket event is missed. Those two used to build the alert payload differently — the REST path
 * never computed this at all — so the same request could show full details (address, required
 * credits) or a near-empty card depending on which path happened to deliver it.
 */
const getRequiredCreditsForBooking = async (populatedBooking) => {
  let requiredCredits = 0;
  try {
    const PricingConfig = require('../models/PricingConfig');
    if (!populatedBooking.serviceId) return 0;
    const serviceIdStr = populatedBooking.serviceId._id
      ? populatedBooking.serviceId._id.toString()
      : populatedBooking.serviceId.toString();
    const pricings = await PricingConfig.find({ serviceId: serviceIdStr });
    const { resolvePricingRow } = require('../utils/pricingResolver');
    const pricing = resolvePricingRow(pricings, populatedBooking);
    let acceptanceFee = 0;
    try {
      const Service = require('../models/Service');
      const serviceDoc = await Service.findById(serviceIdStr).select('serviceType packages serviceGroups variants').lean();
      acceptanceFee = calculateTotalAcceptanceFee(serviceDoc, populatedBooking.bookedItems);
      if (acceptanceFee === 0) {
        acceptanceFee = calculateVariantAcceptanceFee(serviceDoc, populatedBooking.dynamicFields, pricings, {
          zoneId: populatedBooking.zoneId,
          cityId: populatedBooking.cityId,
          brandId: populatedBooking.brandId
        });
      }

      // Several SEPARATE bookedItems, each its own variant-based service line (e.g. two
      // different services booked together) — sum each distinct variant's own fee once, rather
      // than falling through to a single arbitrary PricingConfig record below.
      if (acceptanceFee === 0) {
        acceptanceFee = calculateAcceptanceFeeForBookedVariants(populatedBooking, pricings, { zoneId: populatedBooking.zoneId });
      }
    } catch (err) {
      console.error('[BookingScheduler] Error checking sub-package acceptance fee:', err);
    }

    if (acceptanceFee === 0) {
      acceptanceFee = (pricing && pricing.vendorAcceptanceFee) ? Number(pricing.vendorAcceptanceFee) : 0;
    }
    // In Credits, at the admin-configurable ₹-per-Credit rate (Settings.walletCreditValue) — so
    // the fee previewed here before accept can never disagree with what acceptBooking's deduction
    // actually takes out of the vendor's wallet.
    if (acceptanceFee > 0) {
      const { rupeesToCredits } = require('../utils/walletCreditHelper');
      requiredCredits = await rupeesToCredits(acceptanceFee);
    }
  } catch (priceErr) {
    console.error('[BookingScheduler] Error calculating required credits:', priceErr);
  }
  return requiredCredits;
};

class BookingScheduler {
  constructor(io) {
    this.io = io;
    this.intervalId = null;
    this.isRunning = false;
    this.isIdle = false; // Circuit breaker state
  }

  start() {
    if (this.isRunning) {
      console.log('[BookingScheduler] Already running.');
      return;
    }
    this.isRunning = true;
    console.log('[BookingScheduler] Started — active interval: 5s, idle interval: 30s');
    this.scheduleNext(ACTIVE_INTERVAL_MS);
  }

  scheduleNext(intervalMs) {
    if (this.intervalId) clearTimeout(this.intervalId);
    this.intervalId = setTimeout(async () => {
      const hadWork = await this.processWaves();
      // Adaptive interval: if idle, slow down; if active, stay fast
      this.scheduleNext(hadWork ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS);
    }, intervalMs);
  }

  stop() {
    if (this.intervalId) {
      clearTimeout(this.intervalId);
      this.intervalId = null;
      this.isRunning = false;
      console.log('[BookingScheduler] Stopped.');
    }
  }

  /**
   * Process all active searching bookings in PARALLEL.
   * @returns {boolean} true if any booking was processed, false if idle
   */
  async processWaves() {
    try {
      const BookingRequest = require('../models/BookingRequest');

      // --- REFRESH SETTINGS ---
      try {
        const globalSettings = await Settings.findOne({ type: 'global' }).lean();
        if (globalSettings) {
          // Always use single-wave (all vendors at once) for 1 minute
          const waveDur = (globalSettings.waveDuration || 60) * 1000;
          WAVE_CONFIG = {
            1: { count: Infinity, duration: waveDur }, // ALL vendors, single wave
          };
          MAX_SEARCH_TIME_MS = waveDur; // Search = 1 wave duration = 1 minute
        }
      } catch (sErr) {
        console.error('[BookingScheduler] Settings fetch error:', sErr);
      }

      // --- PAY-FIRST BOOKINGS NOBODY PAID FOR: cancel them after a while ---
      try {
        const unpaidBefore = new Date(Date.now() - 20 * 60 * 1000);
        const abandoned = await Booking.updateMany(
          { status: BOOKING_STATUS.AWAITING_PAYMENT, vendorId: null, paymentStatus: 'pending', createdAt: { $lte: unpaidBefore } },
          { $set: { status: BOOKING_STATUS.CANCELLED, cancellationReason: 'Payment was not completed', cancelledAt: new Date() } }
        );
        if (abandoned.modifiedCount) console.log(`[BookingScheduler] Cancelled ${abandoned.modifiedCount} unpaid pay-first booking(s).`);
      } catch (unpaidErr) {
        console.error('[BookingScheduler] Unpaid booking cleanup error:', unpaidErr);
      }

      // --- CHECK AND REVERT EXPIRED ADMIN ASSIGNMENTS ---
      let adminAssignmentsProcessed = false;
      try {
        const expiredAdminBookings = await Booking.find({
          status: BOOKING_STATUS.REQUESTED,
          $or: [
            { assignedByAdmin: true, adminAssignExpiresAt: { $lte: new Date() } },
            { assignedByAdmin: true, assignedAt: { $lte: new Date(Date.now() - 65 * 1000) } }
          ]
        });

        if (expiredAdminBookings.length > 0) {
          adminAssignmentsProcessed = true;
          for (const bk of expiredAdminBookings) {
            console.log(`[BookingScheduler] Booking #${bk.bookingNumber}: Admin assignment expired. Reverting to pending_admin.`);
            const oldVendorId = bk.vendorId;
            bk.status = 'pending_admin';
            bk.vendorId = null;
            bk.assignedByAdmin = false;
            bk.isSelfJob = false;
            bk.adminAssignExpiresAt = null;
            bk.notifiedVendors = [];
            bk.cancellationReason = 'Assigned vendor did not respond within time limit. Awaiting admin re-assignment.';
            await bk.save();

            if (oldVendorId) {
              await BookingRequest.updateMany(
                { bookingId: bk._id, vendorId: oldVendorId, status: 'PENDING' },
                { status: 'EXPIRED', respondedAt: new Date() }
              );

              if (this.io) {
                this.io.to(`vendor_${oldVendorId.toString()}`).emit('booking_taken', {
                  bookingId: bk._id.toString(),
                  message: 'Admin assignment expired. You did not respond in time.'
                });
              }
            }

            if (this.io) {
              const payload = {
                bookingId: bk._id.toString(),
                bookingNumber: bk.bookingNumber,
                status: 'pending_admin',
                message: `Vendor did not respond in time for booking #${bk.bookingNumber}. Please reassign.`
              };
              this.io.to('all_admins').emit('admin_booking_requested', payload);
              this.io.to(`booking_${bk._id.toString()}`).emit('booking_updated', payload);
              this.io.to(`user_${bk.userId.toString()}`).emit('booking_updated', payload);
            }
          }
        }
      } catch (adminExpErr) {
        console.error('[BookingScheduler] Error checking expired admin assignments:', adminExpErr);
      }

      // --- CIRCUIT BREAKER: Fast query to detect if any work is needed ---
      const activeBookings = await Booking.find(
        {
          status: BOOKING_STATUS.SEARCHING,
          waveStartedAt: { $ne: null },
          potentialVendors: { $exists: true, $not: { $size: 0 } }
        },
        '_id currentWave waveStartedAt potentialVendors notifiedVendors bookingNumber createdAt userId expiresAt loyaltyPointsRedeemed zoneId adminBroadcastAt' // Added createdAt, userId, expiresAt, loyaltyPointsRedeemed
      ).lean();

      if (activeBookings.length === 0) {
        return adminAssignmentsProcessed; // Return true if admin assignments were processed to stay active
      }

      const now = Date.now();

      // --- PARALLEL PROCESSING: All ready bookings processed simultaneously ---
      await Promise.all(
        activeBookings.map(async (booking) => {
          try {
            const currentWave = booking.currentWave || 1;
            const waveConfig = WAVE_CONFIG[currentWave] || WAVE_CONFIG[1]; // Only wave 1 exists now
            const startTime = new Date(booking.createdAt || booking.waveStartedAt).getTime();
            const totalElapsed = now - startTime;

            // --- PERSISTENCE: Save expiresAt to DB if missing ---
            if (!booking.expiresAt) {
              const expiresAtDate = new Date(startTime + MAX_SEARCH_TIME_MS);
              await Booking.findByIdAndUpdate(booking._id, { $set: { expiresAt: expiresAtDate } });
            }

            // --- EXPIRY CHECK ---
            // An admin zone broadcast carries its own (longer) deadline in expiresAt; counting
            // from createdAt would expire it instantly for any booking older than the wave.
            const isAdminBroadcast = !!booking.adminBroadcastAt;
            // The deadline the vendor popup counts down to IS booking.expiresAt (stamped at
            // dispatch). Measuring from createdAt instead closed the search — and sent
            // removeVendorBooking, killing the popup and ring — several seconds BEFORE the
            // vendor's own countdown reached 0, because creation precedes dispatch by however
            // long vendor matching took. createdAt is only the fallback when expiresAt is missing.
            const searchExpired = booking.expiresAt
              ? now > new Date(booking.expiresAt).getTime()
              : totalElapsed > MAX_SEARCH_TIME_MS;
            if (searchExpired) {
              // Try atomic update to pending_admin
              const updateResult = await Booking.updateOne(
                { _id: booking._id, status: BOOKING_STATUS.SEARCHING },
                {
                  $set: {
                    status: 'pending_admin',
                    adminBroadcastAt: null,
                    cancellationReason: isAdminBroadcast
                      ? 'No vendor in the zone accepted the admin broadcast. Awaiting admin review.'
                      : 'No vendor accepted within time limit. Awaiting admin review.'
                  }
                }
              );

              if (updateResult.modifiedCount > 0) {
                console.log(`[BookingScheduler] ${booking.bookingNumber}: Search timed out. Routed to admin.`);

                // Notify the Zone Admin(s) responsible for this booking's zone (+ Super Admin
                // for oversight) — see utils/adminNotifyHelper.js.
                try {
                  const { notifyBookingAdmins } = require('../utils/adminNotifyHelper');
                  await notifyBookingAdmins(booking, {
                    title: 'Manual Assignment Needed',
                    message: `Booking #${booking.bookingNumber} search timed out. Manual assignment needed.`
                  });
                } catch (dbNotifErr) {
                  console.error('[BookingScheduler] Failed to save admin timeout notification:', dbNotifErr);
                }

                // Notify User
                if (this.io) {
                  this.io.to(`user_${booking.userId}`).emit('booking_updated', {
                    bookingId: booking._id,
                    status: 'pending_admin',
                    message: 'Booking request sent to admin for manual assignment.'
                  });
                }

                // Remove from all notified vendors
                if (booking.notifiedVendors && booking.notifiedVendors.length > 0) {
                  const { dismissVendorBookingAlert } = require('./firebaseAdmin');
                  booking.notifiedVendors.forEach(vId => {
                    this.io.to(`vendor_${vId}`).emit('removeVendorBooking', { id: booking._id });
                    dismissVendorBookingAlert(vId, booking._id).catch(() => {});
                  });
                }
              }
              return;
            }

            // After single wave expires → route to admin immediately
            // (No more waves, all vendors already notified)
            const activeRequestsCount = await BookingRequest.countDocuments({
              bookingId: booking._id,
              status: { $in: ['PENDING', 'VIEWED'] }
            });

            // Only escalate if no active pending requests
            if (activeRequestsCount === 0 && !isAdminBroadcast) {
              console.log(`[BookingScheduler] Booking ${booking.bookingNumber}: Wave expired with no acceptance. Routing to admin.`);
              const updateResult = await Booking.updateOne(
                { _id: booking._id, status: BOOKING_STATUS.SEARCHING },
                {
                  $set: {
                    status: 'pending_admin',
                    adminBroadcastAt: null,
                    cancellationReason: isAdminBroadcast
                      ? 'No vendor in the zone accepted the admin broadcast. Awaiting admin review.'
                      : 'No vendor accepted within time limit. Awaiting admin review.'
                  }
                }
              );

              if (updateResult.modifiedCount > 0) {
                // Notify the Zone Admin(s) responsible for this booking's zone (+ Super Admin).
                try {
                  const { notifyBookingAdmins } = require('../utils/adminNotifyHelper');
                  await notifyBookingAdmins(booking, {
                    title: 'Manual Assignment Needed',
                    message: `Booking #${booking.bookingNumber} search timed out. Manual assignment needed.`
                  });
                } catch (dbNotifErr) {
                  console.error('[BookingScheduler] Failed to save admin notification:', dbNotifErr);
                }

                // Socket: notify user + free up vendors who were notified
                if (this.io) {
                  this.io.to(`user_${booking.userId}`).emit('booking_updated', {
                    bookingId: booking._id,
                    status: 'pending_admin',
                    message: 'Booking request sent to admin for manual assignment.'
                  });
                  // Remove from all notified vendors
                  if (booking.notifiedVendors?.length > 0) {
                    const { dismissVendorBookingAlert } = require('./firebaseAdmin');
                    booking.notifiedVendors.forEach(vId => {
                      this.io.to(`vendor_${vId}`).emit('removeVendorBooking', { id: booking._id });
                      dismissVendorBookingAlert(vId, booking._id).catch(() => {});
                    });
                  }
                }
              }
            }
            return;
          } catch (bookingErr) {
            console.error(`[BookingScheduler] Error processing booking ${booking._id}:`, bookingErr);
          }
        })
      );

      return true; // Had work to do
    } catch (error) {
      console.error('[BookingScheduler] Error processing waves:', error);
      return false;
    }
  }

  _vendorRoom(vendorId) {
    return `vendor_${(vendorId && vendorId._id ? vendorId._id : vendorId).toString()}`;
  }

  _buildNewBookingPayload(populatedBooking, vendorMeta, requiredCredits) {
    const { sanitizeCustomerNameForVendor } = require('../utils/customerPrivacy');
    const serviceName = populatedBooking.serviceId?.title || populatedBooking.serviceName;
    const customerName = sanitizeCustomerNameForVendor(populatedBooking.userId?.name);
    const expiresAt = populatedBooking.expiresAt
      ? new Date(populatedBooking.expiresAt).toISOString()
      : new Date(Date.now() + (WAVE_CONFIG[populatedBooking.currentWave]?.duration || 60000)).toISOString();

    return {
      bookingId: populatedBooking._id,
      serviceName,
      customerName,
      scheduledDate: populatedBooking.scheduledDate,
      scheduledTime: populatedBooking.scheduledTime,
      price: populatedBooking.finalAmount,
      address: populatedBooking.address,
      distance: vendorMeta?.distance,
      serviceCategory: populatedBooking.serviceCategory,
      brandName: populatedBooking.brandName,
      brandIcon: populatedBooking.brandIcon,
      bookedItems: populatedBooking.bookedItems || [],
      expiresAt,
      status: populatedBooking.status,
      serviceType: populatedBooking.serviceType || 'service',
      requiredCredits,
      playSound: true,
      message: populatedBooking.adminBroadcastAt
        ? 'Admin has sent this booking request to all vendors in your zone. First to accept gets it!'
        : `New booking request within ${vendorMeta?.distance?.toFixed?.(1) || vendorMeta?.distance || '?'}km!`
    };
  }

  async _getRequiredCredits(populatedBooking) {
    return getRequiredCreditsForBooking(populatedBooking);
  }

  async notifyVendors(booking, vendors) {
    try {
      const populatedBooking = await Booking.findById(booking._id)
        .populate('serviceId', 'title')
        .populate('userId', 'name phone')
        .lean();

      if (!populatedBooking) return;

      const { sanitizeCustomerNameForVendor } = require('../utils/customerPrivacy');
      const serviceName = populatedBooking.serviceId?.title || populatedBooking.serviceName;
      const customerName = sanitizeCustomerNameForVendor(populatedBooking.userId?.name);
      const requiredCredits = await this._getRequiredCredits(populatedBooking);

      await Promise.all(
        vendors.map(async (v) => {
          const vendorId = v.vendorId?._id || v.vendorId;
          const payload = this._buildNewBookingPayload(populatedBooking, v, requiredCredits);
          if (this.io && vendorId) {
            this.io.to(this._vendorRoom(vendorId)).emit('new_booking_request', payload);
          }

          await createNotification({
            vendorId,
            type: 'booking_request',
            title: 'New Booking Request',
            message: `New service request for ${serviceName} from ${customerName}`,
            relatedId: booking._id,
            relatedType: 'booking',
            data: {
              bookingId: booking._id,
              serviceName,
              customerName,
              scheduledDate: populatedBooking.scheduledDate,
              scheduledTime: populatedBooking.scheduledTime,
              location: populatedBooking.address,
              price: populatedBooking.finalAmount,
              distance: v.distance,
              bookedItems: populatedBooking.bookedItems || [],
              requiredCredits
            },
            pushData: {
              type: 'new_booking',
              dataOnly: false,
              link: `/vendor/booking/${booking._id}`
            }
          });
        })
      );

      console.log(`[BookingScheduler] Notified ${vendors.length} vendors for booking ${booking.bookingNumber}`);
    } catch (error) {
      console.error('[BookingScheduler] Error notifying vendors:', error);
    }
  }

  /**
   * Re-emit still-open booking offers to a vendor who just (re)connected.
   * Socket-only — does not create another DB notification / FCM.
   */
  async replayPendingAlertsForVendor(vendorId, socket) {
    if (!vendorId || !socket) return;
    try {
      const BookingRequest = require('../models/BookingRequest');
      const pending = await BookingRequest.find({
        vendorId,
        status: { $in: ['PENDING', 'VIEWED'] }
      }).select('bookingId distance').lean();

      if (!pending.length) return;

      const bookings = await Booking.find({
        _id: { $in: pending.map((p) => p.bookingId) },
        status: { $in: [BOOKING_STATUS.SEARCHING, BOOKING_STATUS.REQUESTED] }
      })
        .populate('serviceId', 'title')
        .populate('userId', 'name phone')
        .lean();

      if (!bookings.length) return;

      const vendorIdStr = vendorId.toString();
      for (const populatedBooking of bookings) {
        if (populatedBooking.expiresAt && new Date(populatedBooking.expiresAt) <= new Date()) continue;
        const req = pending.find((p) => String(p.bookingId) === String(populatedBooking._id));
        const pv = (populatedBooking.potentialVendors || []).find(
          (p) => String(p.vendorId?._id || p.vendorId) === vendorIdStr
        );
        const requiredCredits = await this._getRequiredCredits(populatedBooking);
        socket.emit(
          'new_booking_request',
          this._buildNewBookingPayload(
            populatedBooking,
            { distance: req?.distance ?? pv?.distance },
            requiredCredits
          )
        );
      }
      console.log(`[BookingScheduler] Replayed ${bookings.length} pending alert(s) to vendor ${vendorIdStr}`);
    } catch (error) {
      console.error('[BookingScheduler] Error replaying pending alerts:', error);
    }
  }

  async broadcastBookingSearch(bookingId) {
    try {
      const Booking = require('../models/Booking');
      const Service = require('../models/Service');
      const Category = require('../models/Category');
      const BookingRequest = require('../models/BookingRequest');
      const { findNearbyVendors } = require('./locationService');

      const booking = await Booking.findById(bookingId)
        .populate('userId')
        .populate('serviceId');

      if (!booking) {
        console.error(`[broadcastBookingSearch] Booking ${bookingId} not found`);
        return false;
      }

      console.log(`[broadcastBookingSearch] Starting broadcast search for Booking #${booking.bookingNumber}`);

      // Clear any existing PENDING or VIEWED booking requests for this booking
      await BookingRequest.deleteMany({
        bookingId: booking._id,
        status: { $in: ['PENDING', 'VIEWED'] }
      });

      const service = booking.serviceId;
      if (!service) {
        console.error(`[broadcastBookingSearch] Service not found for booking ${booking.bookingNumber}`);
        return false;
      }

      let finalCategory = null;
      const targetCategoryId = booking.categoryId || service.categoryId;
      if (targetCategoryId) {
        finalCategory = await Category.findById(targetCategoryId).select('title minWalletBalance').lean();
      }

      // Eligibility (category / zone / sub-category / brand) comes from the shared
      // vendorMatchService — the same resolver createBooking and the slot-availability check
      // use. This used to be a second, hand-maintained copy of the query and had already
      // drifted (it matched category titles as exact strings where createBooking used a
      // case-insensitive regex), so the wave re-dispatch could reach a different vendor set
      // than the original booking did.
      const { findQualifiedVendorIds } = require('./vendorMatchService');

      let bookingZone = null;
      if (booking.zoneId) {
        bookingZone = { _id: booking.zoneId };
      } else if (booking.address?.lat && booking.address?.lng) {
        const { findZoneByLocation } = require('./zoneService');
        bookingZone = await findZoneByLocation(booking.address.lat, booking.address.lng);
      }

      const qualifiedVendorIds = await findQualifiedVendorIds({
        service,
        category: finalCategory,
        categoryTitle: finalCategory ? finalCategory.title : null,
        zone: bookingZone,
        brandName: booking.brandName,
        // Re-dispatch has to demand the same full sub-category coverage the original search did,
        // or a vendor who covers only part of the booking could pick it up on the second pass.
        requiredSubCategoryIds: booking.requiredSubCategoryIds,
        isConsultation: booking.isConsultation
      });

      let nearbyVendors = [];
      if (qualifiedVendorIds.length > 0) {
        const bookingLocation = {
          lat: booking.address?.lat,
          lng: booking.address?.lng
        };
        // NO `city` filter. Eligibility is zone-wise, end to end: the booking's zone selects
        // the vendors and nothing else may narrow them geographically. This path used to also
        // pass `city: booking.address?.city`, which _buildVendorQuery turned into an
        // `address.city` regex — a second, city-based gate that createBooking never applied.
        // A vendor correctly assigned to the zone but whose profile city was blank or spelled
        // differently was therefore reachable on the first dispatch and unreachable on the
        // re-broadcast, for the same booking. Initial dispatch and re-broadcast now run the
        // identical zone-based filter set.
        const vendorFilters = {
          _id: { $in: qualifiedVendorIds },
          checkCashLimit: booking.paymentMethod === 'cash',
          bookingType: booking.bookingType,
          scheduledDate: booking.scheduledDate,
          timeSlot: booking.timeSlot,
          scheduledTime: booking.scheduledTime
        };
        nearbyVendors = await findNearbyVendors(bookingLocation, 10, vendorFilters);
      }

      if (nearbyVendors.length === 0) {
        console.warn(`[broadcastBookingSearch] No nearby vendors found for booking ${booking.bookingNumber}`);
        booking.status = 'pending_admin';
        booking.cancellationReason = 'No vendor accepted within time limit. Awaiting admin review.';
        await booking.save();

        // Notify the Zone Admin(s) responsible for this booking's zone (+ Super Admin).
        try {
          const { notifyBookingAdmins } = require('../utils/adminNotifyHelper');
          await notifyBookingAdmins(booking, {
            title: 'Manual Assignment Needed',
            message: `Booking #${booking.bookingNumber} has no available vendors. Manual assignment needed.`
          });
        } catch (dbNotifErr) {
          console.error('[broadcastBookingSearch] Failed to save admin notification:', dbNotifErr);
        }

        // Emit socket notification to user
        if (this.io) {
          this.io.to(`user_${booking.userId?._id || booking.userId}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: 'pending_admin',
            message: 'No online vendors available. Booking request sent to admin for manual assignment.'
          });
        }
        return false;
      }

      // Group qualified vendors by level/distance (similar wave 1 assignment)
      const getPriority = (v) => {
        const cLevel = String(v.currentLevel || '').toUpperCase();
        if (cLevel === 'L1' || v.level === 1) return 1;
        if (cLevel === 'L2' || v.level === 2) return 2;
        return 3;
      };

      const sortedVendors = nearbyVendors.sort((a, b) => {
        const pA = getPriority(a);
        const pB = getPriority(b);
        if (pA !== pB) return pA - pB;
        return (a.distance || 0) - (b.distance || 0);
      });

      const potentialVendorsWithWaves = sortedVendors.map((v) => {
        return {
          vendorId: v._id,
          distance: v.distance || 0,
          wave: 1
        };
      });

      const initialWave = 1;
      const initialWaveVendorsDetails = potentialVendorsWithWaves.filter(v => v.wave === initialWave);
      const initialWaveVendorsIds = initialWaveVendorsDetails.map(v => v.vendorId);
      const initialWaveVendors = sortedVendors.filter(v => initialWaveVendorsIds.some(id => id.toString() === v._id.toString()));

      booking.potentialVendors = potentialVendorsWithWaves.map(v => ({
        vendorId: v.vendorId,
        distance: v.distance,
        wave: v.wave
      }));
      booking.currentWave = initialWave;
      booking.waveStartedAt = new Date();
      booking.notifiedVendors = initialWaveVendors.map(v => v._id);
      booking.status = 'searching';
      booking.expiresAt = new Date(Date.now() + 60 * 1000); // 1 minute search limit
      await booking.save();

      // Create BookingRequests
      const bookingRequests = initialWaveVendors.map(vendor => ({
        bookingId: booking._id,
        vendorId: vendor._id,
        status: 'PENDING',
        wave: initialWave,
        distance: vendor.distance || null,
        sentAt: new Date(),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000)
      }));

      await BookingRequest.insertMany(bookingRequests, { ordered: false });

      // Notify vendors via socket and FCM/Push
      await this.notifyVendors(booking, potentialVendorsWithWaves);

      // Notify user about status change
      if (this.io) {
        this.io.to(`user_${booking.userId?._id || booking.userId}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: 'searching',
          message: 'Finding new service providers for your rescheduled slot.'
        });
      }

      return true;
    } catch (err) {
      console.error('[broadcastBookingSearch] Error:', err);
      return false;
    }
  }
}

// Singleton instance
let schedulerInstance = null;

const initializeScheduler = (io) => {
  if (!schedulerInstance) {
    schedulerInstance = new BookingScheduler(io);
    schedulerInstance.start();
  }
  return schedulerInstance;
};

const getScheduler = () => schedulerInstance;

module.exports = { BookingScheduler, initializeScheduler, getScheduler, getRequiredCreditsForBooking };
