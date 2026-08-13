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
const { calculateTotalAcceptanceFee, calculateVariantAcceptanceFee } = require('../utils/acceptanceFeeHelper');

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

      // --- CIRCUIT BREAKER: Fast query to detect if any work is needed ---
      const activeBookings = await Booking.find(
        {
          status: BOOKING_STATUS.SEARCHING,
          waveStartedAt: { $ne: null },
          potentialVendors: { $exists: true, $not: { $size: 0 } }
        },
        '_id currentWave waveStartedAt potentialVendors notifiedVendors bookingNumber createdAt userId expiresAt loyaltyPointsRedeemed' // Added createdAt, userId, expiresAt, loyaltyPointsRedeemed
      ).lean();

      if (activeBookings.length === 0) {
        return false; // Idle — caller will use longer interval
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
            if (totalElapsed > MAX_SEARCH_TIME_MS) {
              // Try atomic update to pending_admin
              const updateResult = await Booking.updateOne(
                { _id: booking._id, status: BOOKING_STATUS.SEARCHING },
                {
                  $set: {
                    status: 'pending_admin',
                    cancellationReason: 'No vendor accepted within time limit. Awaiting admin review.'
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
                  booking.notifiedVendors.forEach(vId => {
                    this.io.to(`vendor_${vId}`).emit('removeVendorBooking', { id: booking._id });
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
            if (activeRequestsCount === 0) {
              console.log(`[BookingScheduler] Booking ${booking.bookingNumber}: Wave expired with no acceptance. Routing to admin.`);
              const updateResult = await Booking.updateOne(
                { _id: booking._id, status: BOOKING_STATUS.SEARCHING },
                {
                  $set: {
                    status: 'pending_admin',
                    cancellationReason: 'No vendor accepted within time limit. Awaiting admin review.'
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
                    booking.notifiedVendors.forEach(vId => {
                      this.io.to(`vendor_${vId}`).emit('removeVendorBooking', { id: booking._id });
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

  async notifyVendors(booking, vendors) {
    try {
      // Fetch booking details for notification (single query for the whole wave)
      const populatedBooking = await Booking.findById(booking._id)
        .populate('serviceId', 'title')
        .populate('userId', 'name phone')
        .lean();

      if (!populatedBooking) return;

      const serviceName = populatedBooking.serviceId?.title || populatedBooking.serviceName;
      const customerName = populatedBooking.userId?.name || 'Customer';

      // Calculate required credits based on PricingConfig
      let requiredCredits = 0;
      try {
        const PricingConfig = require('../models/PricingConfig');
        if (populatedBooking.serviceId) {
          const serviceIdStr = populatedBooking.serviceId._id ? populatedBooking.serviceId._id.toString() : populatedBooking.serviceId.toString();
          const pricings = await PricingConfig.find({ serviceId: serviceIdStr });
          let pricing = null;
          if (pricings.length > 0) {
            if (populatedBooking.zoneId) {
              pricing = pricings.find(p => p.zoneId && String(p.zoneId) === String(populatedBooking.zoneId));
            }
            if (!pricing && populatedBooking.cityId) {
              pricing = pricings.find(p => p.cityId && String(p.cityId) === String(populatedBooking.cityId));
            }
            if (!pricing && populatedBooking.brandId) {
              pricing = pricings.find(p => p.brandId && String(p.brandId) === String(populatedBooking.brandId));
            }
            if (!pricing) {
              pricing = pricings.find(p => !p.zoneId && !p.cityId && !p.brandId) || pricings[0];
            }
          }
          // Summed across every booked item — must match what acceptBooking actually charges.
          let acceptanceFee = 0;
          try {
            const Service = require('../models/Service');
            const serviceDoc = await Service.findById(serviceIdStr).select('serviceType packages serviceGroups variants').lean();
            acceptanceFee = calculateTotalAcceptanceFee(serviceDoc, populatedBooking.bookedItems);

            // A booking can also bundle several free-form "variant" add-ons picked together
            // (e.g. "AC Switchboard Installation" + "1 Switch") instead of fixed packages —
            // each has its own vendorAcceptanceFee on a per-variant PricingConfig row, so it
            // must be summed too rather than falling through to a single arbitrary record below.
            if (acceptanceFee === 0) {
              acceptanceFee = calculateVariantAcceptanceFee(serviceDoc, populatedBooking.dynamicFields, pricings, {
                zoneId: populatedBooking.zoneId,
                cityId: populatedBooking.cityId,
                brandId: populatedBooking.brandId
              });
            }
          } catch (err) {
            console.error('[BookingScheduler] Error checking sub-package acceptance fee:', err);
          }

          if (acceptanceFee === 0) {
            acceptanceFee = (pricing && pricing.vendorAcceptanceFee) ? Number(pricing.vendorAcceptanceFee) : 0;
          }
          if (acceptanceFee === 0 && populatedBooking.categoryId) {
            const Category = require('../models/Category');
            const cat = await Category.findById(populatedBooking.categoryId).select('minWalletBalance').lean();
            if (cat && cat.minWalletBalance > 0) {
              acceptanceFee = cat.minWalletBalance;
            }
          }
          requiredCredits = acceptanceFee > 0 ? (acceptanceFee / 10) : 0;
        }
      } catch (priceErr) {
        console.error('[BookingScheduler] Error calculating required credits:', priceErr);
      }

      // Send all vendor notifications in parallel
      await Promise.all(
        vendors.map(async (v) => {
          // Fire socket immediately (synchronous, non-blocking)
          if (this.io) {
            this.io.to(`vendor_${v.vendorId}`).emit('new_booking_request', {
              bookingId: booking._id,
              serviceName,
              customerName,
              scheduledDate: populatedBooking.scheduledDate,
              scheduledTime: populatedBooking.scheduledTime,
              price: populatedBooking.finalAmount,
              address: populatedBooking.address,
              distance: v.distance,
              serviceCategory: populatedBooking.serviceCategory,
              brandName: populatedBooking.brandName,
              brandIcon: populatedBooking.brandIcon,
              // Full list of everything booked together — a booking can bundle several
              // packages/items in one go, and the pop-up needs to show all of them, not just
              // the parent service name.
              bookedItems: populatedBooking.bookedItems || [],
              expiresAt: new Date(Date.now() + (WAVE_CONFIG[booking.currentWave]?.duration || 60000)).toISOString(),
              status: populatedBooking.status,
              serviceType: populatedBooking.serviceType || 'service',
              requiredCredits,
              playSound: true,
              message: `New booking request within ${v.distance?.toFixed(1) || '?'}km!`
            });
          }

          // Create DB notification + FCM push
          await createNotification({
            vendorId: v.vendorId,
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
              link: `/vendor/bookings/${booking._id}`
            }
          });
        })
      );

      console.log(`[BookingScheduler] Notified ${vendors.length} vendors for booking ${booking.bookingNumber}`);
    } catch (error) {
      console.error('[BookingScheduler] Error notifying vendors:', error);
    }
  }

  async broadcastBookingSearch(bookingId) {
    try {
      const Booking = require('../models/Booking');
      const Vendor = require('../models/Vendor');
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

      const vendorQuery = {};
      if (finalCategory) {
        // Vendors might have category ObjectIds or Titles in their categories array
        const searchArray = [finalCategory._id.toString(), finalCategory.title];
        
        // Include any Group Categories that map to this category
        const groupCategories = await Category.find({
          isGroupCategory: true,
          mappedCategories: finalCategory._id
        }).select('_id title');
        
        groupCategories.forEach(gc => {
          searchArray.push(gc._id.toString());
          if (gc.title) searchArray.push(gc.title);
        });

        // Some vendors have it in 'categories', some in 'service' depending on how they saved their profile
        vendorQuery.$or = [
          { categories: { $in: searchArray } },
          { service: { $in: searchArray } }
        ];
      } else {
        // Fallback to impossible match so we don't broadcast to EVERYONE if category is missing
        vendorQuery._id = null;
      }
      
      if (booking.isConsultation) {
        vendorQuery.isConsultant = true;
      }

      if (service.subCategoryId) {
        const subCategoryIdStr = service.subCategoryId.toString();
        const SubCategory = require('../models/SubCategory');
        const subCatDoc = await SubCategory.findById(service.subCategoryId).select('title').lean();
        const subCatSearch = [subCategoryIdStr];
        if (subCatDoc && subCatDoc.title) {
          subCatSearch.push(subCatDoc.title);
        }
        vendorQuery.subCategories = { $in: subCatSearch };
      }

      if (booking.brandName) {
        const brandNames = booking.brandName.split(',').map(b => b.trim()).filter(Boolean);
        if (brandNames.length > 0) {
          const Brand = require('../models/Brand');
          const brandDocs = await Brand.find({ title: { $in: brandNames.map(b => new RegExp(`^${b}$`, 'i')) } }).select('_id title').lean();
          const brandSearch = [];
          brandDocs.forEach(b => {
            brandSearch.push(b._id.toString());
            brandSearch.push(b.title);
          });
          if (brandSearch.length > 0) {
            vendorQuery.brands = { $in: brandSearch };
          }
        }
      }

      const matchingVendors = await Vendor.find(vendorQuery).select('_id').lean();
      const qualifiedVendorIds = Array.from(new Set(matchingVendors.map(v => v._id.toString())));

      let nearbyVendors = [];
      if (qualifiedVendorIds.length > 0) {
        const bookingLocation = {
          lat: booking.address?.lat,
          lng: booking.address?.lng
        };
        const vendorFilters = {
          _id: { $in: qualifiedVendorIds },
          checkCashLimit: booking.paymentMethod === 'cash',
          city: booking.address?.city,
          scheduledDate: booking.scheduledDate,
          timeSlot: booking.timeSlot,
          scheduledTime: booking.scheduledTime,
          minWalletBalance: finalCategory?.minWalletBalance || 0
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

module.exports = { BookingScheduler, initializeScheduler, getScheduler };
