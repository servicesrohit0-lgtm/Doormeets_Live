const Booking = require('../../models/Booking');
const BookingRequest = require('../../models/BookingRequest');
const Service = require('../../models/Service');
const Vendor = require('../../models/Vendor');
const Settings = require('../../models/Settings');
const { checkVendorEligibilityForBooking } = require('../../services/vendorMatchService');

const ACTIVE_REVISIT_STATUSES = [
  'accepted', 'confirmed', 'assigned', 'journey_started', 'visited',
  'in_progress', 'work_done', 'work_done_submitted', 'completed', 'final_settlement'
];
const OPEN_REVISIT_STATUSES = ['requested', 'pending_admin'];

const clampNumber = (value, min, max, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

const generateShortReference = async () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let code = '';
    for (let i = 0; i < 5; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    const candidate = `DM-${code}`;
    if (!(await Booking.exists({ shortReference: candidate }))) return candidate;
  }
  throw new Error('Could not generate a unique booking reference');
};

const isAdminRequest = (req) => [
  'ADMIN', 'admin', 'super_admin', 'ZONE_ADMIN', 'zone_admin', 'CITY_ADMIN', 'city_admin'
].includes(req.userRole || req.user?.role);

const findBookedItem = (booking, itemId) => {
  const items = Array.isArray(booking.bookedItems) ? booking.bookedItems : [];
  if (itemId) return items.find((item) => String(item._id) === String(itemId)) || null;
  return items.length === 1 ? items[0] : null;
};

const policyFor = (service) => ({
  enabled: service?.revisitPolicy?.enabled === true,
  windowDays: clampNumber(service?.revisitPolicy?.windowDays, 1, 365, 7),
  maxRevisits: clampNumber(service?.revisitPolicy?.maxRevisits, 1, 20, 1),
  sameVendorPayout: Math.max(0, Number(service?.revisitPolicy?.sameVendorPayout) || 0),
  alternateVendorPayout: Math.max(0, Number(service?.revisitPolicy?.alternateVendorPayout) || 0),
  vendorResponseRequired: service?.revisitPolicy?.vendorResponseRequired !== false
});

const resolveContext = async (originalBooking, itemId) => {
  if (originalBooking.status !== 'completed' || !originalBooking.completedAt) {
    const error = new Error('Revisit is available only after the original booking is completed.');
    error.status = 400;
    throw error;
  }

  const selectedItem = findBookedItem(originalBooking, itemId);
  if ((originalBooking.bookedItems || []).length > 1 && !selectedItem) {
    const error = new Error('Please select the particular booked service that needs a revisit.');
    error.status = 400;
    throw error;
  }

  const serviceId = selectedItem?.serviceId || originalBooking.serviceId;
  const service = await Service.findById(serviceId).lean();
  if (!service) {
    const error = new Error('The original service no longer exists.');
    error.status = 404;
    throw error;
  }

  const policy = policyFor(service);
  if (!policy.enabled) {
    const error = new Error('Revisit is not enabled for this service.');
    error.status = 400;
    throw error;
  }

  const expiresAt = new Date(originalBooking.completedAt);
  expiresAt.setDate(expiresAt.getDate() + policy.windowDays);
  if (Date.now() > expiresAt.getTime()) {
    const error = new Error(`The ${policy.windowDays}-day revisit window has expired.`);
    error.status = 400;
    throw error;
  }

  const itemKey = selectedItem?._id || null;
  const countQuery = {
    bookingKind: 'revisit',
    'revisit.originalBookingId': originalBooking._id,
    status: { $in: ACTIVE_REVISIT_STATUSES }
  };
  if (itemKey) countQuery['revisit.originalBookedItemId'] = itemKey;
  const openQuery = { ...countQuery, status: { $in: OPEN_REVISIT_STATUSES } };
  const [used, open] = await Promise.all([
    Booking.countDocuments(countQuery),
    Booking.countDocuments(openQuery)
  ]);

  return { selectedItem, service, policy, expiresAt, used, open, remaining: Math.max(0, policy.maxRevisits - used) };
};

const assertScheduledWithinWindow = (scheduledDate, expiresAt) => {
  const scheduled = new Date(scheduledDate);
  if (Number.isNaN(scheduled.getTime())) {
    const error = new Error('A valid revisit date is required.');
    error.status = 400;
    throw error;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (scheduled < today) {
    const error = new Error('Revisit date cannot be in the past.');
    error.status = 400;
    throw error;
  }
  const lastDay = new Date(expiresAt);
  lastDay.setHours(23, 59, 59, 999);
  if (scheduled > lastDay) {
    const error = new Error('The selected date must be inside the revisit window.');
    error.status = 400;
    throw error;
  }
  return scheduled;
};

const assertAdminZone = (req, booking) => {
  const scope = req.zoneScope;
  if (scope && !scope.isSuperAdmin && (!booking.zoneId || !scope.zoneIds.includes(String(booking.zoneId)))) {
    const error = new Error('This booking does not belong to your assigned zone.');
    error.status = 403;
    throw error;
  }
};

const notifyAssignment = async (req, booking, vendor, responseRequired) => {
  try {
    const { createNotification } = require('../notificationControllers/notificationController');
    await Promise.all([
      createNotification({
        userId: booking.userId,
        type: 'booking_update',
        title: 'Revisit Scheduled',
        message: `Your free revisit #${booking.bookingNumber} is scheduled for ${booking.scheduledTime}.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'booking_update', bookingId: String(booking._id), link: `/user/booking/${booking._id}` }
      }),
      createNotification({
        vendorId: vendor._id,
        type: 'new_booking',
        title: responseRequired ? 'New Revisit Request' : 'Revisit Assigned',
        message: responseRequired
          ? `Please accept or reject revisit #${booking.bookingNumber}.`
          : `Revisit #${booking.bookingNumber} has been assigned to you.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'new_booking_request', bookingId: String(booking._id), link: `/vendor/booking/${booking._id}` }
      })
    ]);
  } catch (error) {
    console.error('[Revisit] Notification creation failed:', error);
  }

  const io = req.app.get('io');
  if (!io) return;
  const payload = {
    bookingId: booking._id,
    bookingNumber: booking.bookingNumber,
    serviceName: booking.serviceName,
    scheduledDate: booking.scheduledDate,
    scheduledTime: booking.scheduledTime,
    price: 0,
    vendorEarnings: booking.revisit.vendorPayout || 0,
    address: booking.address,
    status: booking.status,
    bookingKind: 'revisit',
    isRevisit: true,
    responseRequired,
    expiresAt: booking.adminAssignExpiresAt,
    playSound: true,
    message: responseRequired ? 'New revisit request' : 'A revisit has been assigned to you'
  };
  if (responseRequired) io.to(`vendor_${vendor._id}`).emit('new_booking_request', payload);
  else io.to(`vendor_${vendor._id}`).emit('booking_updated', payload);
  io.to(`user_${booking.userId}`).emit('booking_updated', { bookingId: booking._id, status: booking.status, bookingKind: 'revisit' });
};

const configureAssignment = async ({ req, booking, vendor, payout, responseRequired, payoutOverridden }) => {
  const previousVendorId = booking.vendorId ? String(booking.vendorId) : null;
  const originalVendorId = String(booking.revisit.originalVendorId || '');
  const requiresNewResponse = responseRequired && !(previousVendorId === String(vendor._id) && booking.acceptedAt);
  const eligibility = originalVendorId === String(vendor._id)
    ? { eligible: true }
    : await checkVendorEligibilityForBooking(vendor._id, booking);
  if (!eligibility.eligible) {
    const error = new Error(`${vendor.businessName || vendor.name} is not eligible for this service and zone.`);
    error.status = 400;
    throw error;
  }


  if (req.body.forceSlot !== true) {
    const { getFreeVendorsForSlot } = require('../../services/slotAvailabilityService');
    const freeVendors = await getFreeVendorsForSlot(
      [String(vendor._id)],
      booking.scheduledDate,
      booking.timeSlot,
      booking.scheduledTime,
      booking._id
    );
    if (!freeVendors.some((id) => String(id) === String(vendor._id))) {
      const error = new Error('The selected vendor is busy in this time slot. Choose another vendor or confirm the override.');
      error.status = 409;
      error.code = 'VENDOR_SLOT_CONFLICT';
      throw error;
    }
  }

  let hasEligibleWorkers = true;
  try {
    const { hasEligibleWorkerForBooking } = require('../../utils/workerMatchHelper');
    hasEligibleWorkers = await hasEligibleWorkerForBooking(vendor._id, booking);
  } catch (workerError) {
    console.error('[Revisit] Worker availability check failed:', workerError);
  }
  booking.vendorId = vendor._id;
  booking.workerId = null;
  booking.isSelfJob = !hasEligibleWorkers;
  booking.acceptedAt = requiresNewResponse
    ? null
    : (previousVendorId === String(vendor._id) ? (booking.acceptedAt || new Date()) : new Date());
  booking.assignedAt = new Date();
  booking.assignedByAdmin = requiresNewResponse;
  booking.notifiedVendors = [vendor._id];
  booking.status = requiresNewResponse ? 'requested' : 'accepted';
  booking.adminAssignExpiresAt = null;
  booking.revisit.isAlternateVendor = originalVendorId !== String(vendor._id);
  booking.revisit.vendorPayout = Math.max(0, Number(payout) || 0);
  booking.revisit.payoutOverridden = payoutOverridden === true;
  booking.revisit.vendorResponseRequired = responseRequired;
  booking.revisit.payoutStatus = booking.revisit.vendorPayout > 0 ? 'unpaid' : 'not_applicable';

  if (requiresNewResponse) {
    const settings = await Settings.findOne({ type: 'global' }).select('waveDuration').lean();
    const responseSeconds = Math.max(30, Number(settings?.waveDuration) || 60);
    booking.adminAssignExpiresAt = new Date(Date.now() + responseSeconds * 1000);
  }
  await booking.save();

  if (previousVendorId && previousVendorId !== String(vendor._id)) {
    try {
      await Vendor.updateWorkStatus(previousVendorId);
      const { createNotification } = require('../notificationControllers/notificationController');
      await createNotification({
        vendorId: previousVendorId,
        type: 'booking_update',
        title: 'Revisit Reassigned',
        message: `Revisit #${booking.bookingNumber} was reassigned by admin.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'booking_update', bookingId: String(booking._id), link: `/vendor/booking/${booking._id}` }
      });
      const io = req.app.get('io');
      if (io) io.to(`vendor_${previousVendorId}`).emit('booking_cancelled', {
        bookingId: booking._id,
        bookingNumber: booking.bookingNumber,
        message: 'This revisit was reassigned by admin.'
      });
    } catch (previousVendorError) {
      console.error('[Revisit] Previous vendor cleanup failed:', previousVendorError);
    }
  }
  Vendor.updateWorkStatus(vendor._id).catch((statusError) => console.error('[Revisit] Vendor status refresh failed:', statusError));

  try {
    await BookingRequest.deleteMany({ bookingId: booking._id });
    if (requiresNewResponse) {
      await BookingRequest.create({
        bookingId: booking._id,
        vendorId: vendor._id,
        status: 'PENDING',
        wave: 1,
        sentAt: new Date(),
        expiresAt: booking.adminAssignExpiresAt
      });
    }
  } catch (requestError) {
    // The booking itself is authoritative and vendor inbox queries also use vendorId/status.
    // Do not report creation as failed after it has already been persisted.
    console.error('[Revisit] BookingRequest sync failed:', requestError);
  }
  await notifyAssignment(req, booking, vendor, requiresNewResponse);
};

const getRevisitEligibility = async (req, res) => {
  try {
    const query = { _id: req.params.id };
    if (!isAdminRequest(req)) query.userId = req.user.id;
    const booking = await Booking.findOne(query).lean();
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (isAdminRequest(req)) assertAdminZone(req, booking);

    try {
      const context = await resolveContext(booking, req.query.bookedItemId);
      return res.json({
        success: true,
        eligible: context.remaining > 0 && context.open === 0,
        policy: context.policy,
        expiresAt: context.expiresAt,
        used: context.used,
        open: context.open,
        remaining: context.remaining,
        requiresItemSelection: (booking.bookedItems || []).length > 1,
        items: (booking.bookedItems || []).map((item) => ({
          id: item._id,
          serviceId: item.serviceId,
          title: item.serviceName || item.card?.title || booking.serviceName,
          image: item.card?.imageUrl || booking.categoryIcon
        })),
        message: context.open > 0
          ? 'A revisit request for this service is already awaiting vendor/admin action.'
          : (context.remaining > 0 ? 'Revisit is available.' : 'The revisit limit has been used.')
      });
    } catch (error) {
      return res.status(error.status || 400).json({ success: true, eligible: false, message: error.message });
    }
  } catch (error) {
    console.error('[Revisit] Eligibility failed:', error);
    return res.status(500).json({ success: false, message: 'Failed to check revisit eligibility.' });
  }
};

const getRevisitSlots = async (req, res) => {
  try {
    const adminRequest = isAdminRequest(req);
    const query = { _id: req.params.id };
    if (!adminRequest) query.userId = req.user.id;
    const original = await Booking.findOne(query).lean();
    if (!original) return res.status(404).json({ success: false, message: 'Original booking not found.' });
    if (adminRequest) assertAdminZone(req, original);

    const context = await resolveContext(original, req.query.bookedItemId);
    const date = assertScheduledWithinWindow(req.query.date, context.expiresAt);
    const vendorId = adminRequest && req.query.vendorId ? req.query.vendorId : original.vendorId;
    if (!vendorId) return res.status(400).json({ success: false, message: 'No vendor is available for this revisit.' });

    const selectedSubCategoryId = context.selectedItem?.subCategoryId || context.service.subCategoryId || original.subCategoryId;
    const vendorEligibility = String(vendorId) === String(original.vendorId)
      ? { eligible: true }
      : await checkVendorEligibilityForBooking(vendorId, {
      categoryId: context.selectedItem?.categoryId || context.service.categoryId || original.categoryId,
      serviceCategory: original.serviceCategory,
      requiredSubCategoryIds: [selectedSubCategoryId].filter(Boolean)
      });
    if (!vendorEligibility.eligible) {
      return res.status(400).json({ success: false, message: 'This vendor is not eligible for the selected revisit service.' });
    }

    const { buildBookingSlots } = require('../../utils/slotUtils');
    const { getDaySlotAvailability } = require('../../services/slotAvailabilityService');
    const slots = await buildBookingSlots(date, { minuteBased: context.service.serviceType === 'minute_base' });
    const availability = await getDaySlotAvailability([String(vendorId)], date, slots);
    return res.json({ success: true, data: { slots: availability, expiresAt: context.expiresAt } });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message || 'Failed to load revisit slots.' });
  }
};

const createRevisit = async (req, res) => {
  try {
    const adminRequest = isAdminRequest(req);
    const query = { _id: req.params.id };
    if (!adminRequest) query.userId = req.user.id;
    const original = await Booking.findOne(query);
    if (!original) return res.status(404).json({ success: false, message: 'Original booking not found.' });
    if (original.bookingKind === 'revisit') return res.status(400).json({ success: false, message: 'A revisit cannot create another revisit.' });
    if (adminRequest) assertAdminZone(req, original);

    const context = await resolveContext(original, req.body.bookedItemId);
    if (context.remaining <= 0) return res.status(409).json({ success: false, message: 'The revisit limit for this service has been used.' });
    if (context.open > 0) return res.status(409).json({ success: false, message: 'A revisit request for this service is already awaiting vendor/admin action.' });
    const scheduledDate = assertScheduledWithinWindow(req.body.scheduledDate, context.expiresAt);
    if (!req.body.timeSlot?.start || !req.body.timeSlot?.end) {
      return res.status(400).json({ success: false, message: 'A valid revisit time slot is required.' });
    }
    const { resolveWindow } = require('../../services/slotAvailabilityService');
    const scheduledWindow = resolveWindow(scheduledDate, req.body.timeSlot, req.body.scheduledTime || req.body.timeSlot.start);
    if (scheduledWindow.start.getTime() <= Date.now()) {
      return res.status(400).json({ success: false, message: 'Revisit date and time must be in the future.' });
    }

    const originalVendorId = original.vendorId;
    const targetVendorId = adminRequest && req.body.vendorId ? req.body.vendorId : originalVendorId;
    if (!targetVendorId) return res.status(400).json({ success: false, message: 'The original booking has no vendor to receive this revisit.' });
    const vendor = await Vendor.findById(targetVendorId);
    if (!vendor) return res.status(404).json({ success: false, message: 'Selected vendor not found.' });

    const selectedSubCategoryId = context.selectedItem?.subCategoryId || context.service.subCategoryId || original.subCategoryId;
    const eligibility = String(vendor._id) === String(originalVendorId)
      ? { eligible: true }
      : await checkVendorEligibilityForBooking(vendor._id, {
      categoryId: context.selectedItem?.categoryId || context.service.categoryId || original.categoryId,
      serviceCategory: original.serviceCategory,
      requiredSubCategoryIds: [selectedSubCategoryId].filter(Boolean)
      });
    if (!eligibility.eligible) {
      return res.status(400).json({ success: false, message: `${vendor.businessName || vendor.name} is not eligible for this revisit service.` });
    }
    if (req.body.forceSlot !== true || !adminRequest) {
      const { getFreeVendorsForSlot } = require('../../services/slotAvailabilityService');
      const freeVendors = await getFreeVendorsForSlot(
        [String(vendor._id)],
        scheduledDate,
        { start: req.body.timeSlot.start, end: req.body.timeSlot.end },
        req.body.scheduledTime || req.body.timeSlot.start
      );
      if (!freeVendors.some((id) => String(id) === String(vendor._id))) {
        return res.status(409).json({ success: false, code: 'VENDOR_SLOT_CONFLICT', message: 'The selected vendor is busy in this time slot. Please choose another slot.' });
      }
    }

    const isAlternate = String(targetVendorId) !== String(originalVendorId);
    const configuredPayout = isAlternate ? context.policy.alternateVendorPayout : context.policy.sameVendorPayout;
    const payoutOverridden = adminRequest && req.body.vendorPayout !== undefined;
    const payout = payoutOverridden ? Math.max(0, Number(req.body.vendorPayout) || 0) : configuredPayout;
    const responseRequired = adminRequest && req.body.vendorResponseRequired !== undefined
      ? req.body.vendorResponseRequired === true
      : context.policy.vendorResponseRequired;

    const reference = await generateShortReference();
    const item = context.selectedItem;
    const itemSnapshot = item ? item.toObject ? item.toObject() : { ...item } : {
      serviceId: context.service._id,
      categoryId: context.service.categoryId || original.categoryId,
      subCategoryId: context.service.subCategoryId || original.subCategoryId,
      serviceName: context.service.title,
      card: { title: context.service.title, description: context.service.description || '', imageUrl: context.service.iconUrl || '' },
      quantity: 1
    };
    itemSnapshot.card = { ...(itemSnapshot.card || {}), price: 0, originalPrice: 0 };
    itemSnapshot.quantity = 1;

    const booking = await Booking.create({
      bookingNumber: reference,
      shortReference: reference,
      bookingKind: 'revisit',
      userId: original.userId,
      vendorId: targetVendorId,
      zoneId: original.zoneId,
      serviceId: context.service._id,
      categoryId: item?.categoryId || context.service.categoryId || original.categoryId,
      subCategoryId: selectedSubCategoryId,
      requiredSubCategoryIds: [selectedSubCategoryId].filter(Boolean),
      serviceName: item?.serviceName || item?.card?.title || context.service.title,
      serviceCategory: original.serviceCategory,
      allServiceCategories: original.allServiceCategories,
      categoryIcon: item?.card?.imageUrl || original.categoryIcon,
      brandName: item?.brandName || original.brandName,
      brandIcon: item?.brandIcon || original.brandIcon,
      description: context.service.description || original.description,
      serviceImages: [],
      bookedItems: [itemSnapshot],
      basePrice: 0,
      discount: 0,
      tax: 0,
      visitingCharges: 0,
      finalAmount: 0,
      userPayableAmount: 0,
      originalAmount: 0,
      totalAmount: 0,
      vendorShare: payout,
      address: original.address,
      scheduledDate,
      scheduledTime: req.body.scheduledTime || req.body.timeSlot.start,
      timeSlot: { start: req.body.timeSlot.start, end: req.body.timeSlot.end },
      bookingType: 'scheduled',
      serviceType: original.serviceType || 'service',
      paymentMethod: 'revisit',
      paymentStatus: 'pending',
      status: responseRequired ? 'requested' : 'accepted',
      assignedByAdmin: responseRequired,
      notifiedVendors: [targetVendorId],
      acceptedAt: responseRequired ? null : new Date(),
      assignedAt: new Date(),
      revisit: {
        originalBookingId: original._id,
        originalBookedItemId: item?._id || null,
        originalVendorId,
        requestedBy: adminRequest ? 'admin' : 'user',
        reason: String(req.body.reason || '').trim().slice(0, 500),
        description: String(req.body.description || '').trim().slice(0, 2000),
        photos: Array.isArray(req.body.photos) ? req.body.photos.filter((url) => typeof url === 'string' && url).slice(0, 5) : [],
        windowDays: context.policy.windowDays,
        expiresAt: context.expiresAt,
        maxRevisits: context.policy.maxRevisits,
        isAlternateVendor: isAlternate,
        vendorResponseRequired: responseRequired,
        vendorPayout: payout,
        payoutOverridden,
        payoutStatus: payout > 0 ? 'unpaid' : 'not_applicable'
      }
    });

    // Availability and eligibility were checked above before creation. Avoid a second check after
    // insert, which could otherwise leave an orphan revisit if the vendor state changes mid-call.
    await configureAssignment({ req: { ...req, body: { ...req.body, forceSlot: true } }, booking, vendor, payout, responseRequired, payoutOverridden });
    return res.status(201).json({ success: true, message: 'Revisit created successfully.', data: booking });
  } catch (error) {
    console.error('[Revisit] Creation failed:', error);
    return res.status(error.status || 500).json({ success: false, code: error.code, message: error.message || 'Failed to create revisit.' });
  }
};

const assignRevisitVendor = async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, bookingKind: 'revisit' });
    if (!booking) return res.status(404).json({ success: false, message: 'Revisit booking not found.' });
    assertAdminZone(req, booking);
    if (['journey_started', 'visited', 'in_progress', 'work_done', 'work_done_submitted', 'completed'].includes(booking.status)) {
      return res.status(400).json({ success: false, message: 'Vendor cannot be changed after the revisit has started.' });
    }
    const vendor = await Vendor.findById(req.body.vendorId);
    if (!vendor) return res.status(404).json({ success: false, message: 'Selected vendor not found.' });

    const service = await Service.findById(booking.serviceId).lean();
    const policy = policyFor(service);
    const isAlternate = String(vendor._id) !== String(booking.revisit.originalVendorId);
    const configuredPayout = isAlternate ? policy.alternateVendorPayout : policy.sameVendorPayout;
    const payoutOverridden = req.body.vendorPayout !== undefined;
    const payout = payoutOverridden ? Math.max(0, Number(req.body.vendorPayout) || 0) : configuredPayout;
    const responseRequired = req.body.vendorResponseRequired !== undefined
      ? req.body.vendorResponseRequired === true
      : policy.vendorResponseRequired;

    await configureAssignment({ req, booking, vendor, payout, responseRequired, payoutOverridden });
    return res.json({ success: true, message: 'Revisit vendor updated successfully.', data: booking });
  } catch (error) {
    console.error('[Revisit] Vendor assignment failed:', error);
    return res.status(error.status || 500).json({ success: false, code: error.code, message: error.message || 'Failed to update revisit vendor.' });
  }
};

module.exports = { getRevisitEligibility, getRevisitSlots, createRevisit, assignRevisitVendor };
