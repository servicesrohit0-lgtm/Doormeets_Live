const PaintingConsultation = require('../../models/PaintingConsultation');
const PaintingQuotation = require('../../models/PaintingQuotation');
const PaintingRateCard = require('../../models/PaintingRateCard');
const Settings = require('../../models/Settings');
const { addOnAreaOf, activeAddOns, selectAddOns, priceWithAddOns, buildAreaSummary } = require('../../utils/paintingAddOns');

// Number masking on: the partner's phone is never shown to the customer (calls go through the IVR).
const numberMaskingEnabled = async () => {
  const settings = await Settings.findOne({ type: 'global' }).select('numberMaskingEnabled').lean();
  return Boolean(settings?.numberMaskingEnabled);
};

const canRevealConsultationPhone = (status, maskingEnabled) =>
  !maskingEnabled && ['VENDOR_EN_ROUTE', 'INSPECTION_IN_PROGRESS'].includes(String(status || '').toUpperCase());

// The material a job needs (list, quantities, packs, product lines) is for the painter and admin only:
// it is removed from the customer's copy of a quotation. `versions` goes too, as its snapshots repeat it.
// So is `labourSummary`: that is what the vendor earns, which is nobody's business but ours and theirs
// (the customer still sees every amount on their bill, labour included, through the price breakdown).
const hideMaterials = (quotation) => {
  delete quotation.materialList;
  delete quotation.materials;
  delete quotation.products;
  delete quotation.versions;
  delete quotation.labourSummary;
  (quotation.rooms || []).forEach((room) => { delete room.materialList; });
};

exports.requestConsultation = async (req, res) => {
  try {
    const { propertyType, address, wizardData, bookingType, scheduledSlot } = req.body;
    const userId = req.user.id;

    // Validate scheduled slot when booking type is SCHEDULED
    if (bookingType === 'SCHEDULED') {
      if (!scheduledSlot?.date || !scheduledSlot?.timeSlot) {
        return res.status(400).json({
          success: false,
          message: 'Please select a date and time slot for scheduled booking'
        });
      }
    }

    // The painting wizard sends a placeholder address ("Address on file"), so use the customer's
    // saved default address when the request has no real one — otherwise the vendor gets a job with
    // no location and no zone.
    let finalAddress = address || {};
    let lat = Number(address?.lat);
    let lng = Number(address?.lng);
    const hasRealAddress = !!(finalAddress.city || finalAddress.street || (finalAddress.fullAddress && finalAddress.fullAddress !== 'Address on file'));
    if (!hasRealAddress || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      try {
        const User = require('../../models/User');
        const u = await User.findById(userId).select('addresses').lean();
        const saved = (u?.addresses || []).find((a) => a.isDefault) || (u?.addresses || [])[0];
        if (saved) {
          if (!hasRealAddress) {
            finalAddress = {
              street: saved.addressLine1 || '',
              city: saved.city || '',
              state: saved.state || '',
              pincode: saved.pincode || '',
              fullAddress: [saved.addressLine1, saved.addressLine2, saved.city, saved.state, saved.pincode].filter(Boolean).join(', ')
            };
          }
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) { lat = Number(saved.lat); lng = Number(saved.lng); }
        }
      } catch (addrErr) {
        console.error('[PaintingConsultation] Could not read saved address:', addrErr.message);
      }
    }

    let zoneId = null;
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      try {
        const { findZoneByLocation } = require('../../services/zoneService');
        const zone = await findZoneByLocation(lat, lng);
        zoneId = zone?._id || null;
      } catch (zoneErr) {
        console.error('[PaintingConsultation] Zone lookup failed:', zoneErr.message);
      }
    }

    const consultation = await PaintingConsultation.create({
      userId,
      userPhone: req.user.phone || '',          // denormalized for OTP sending
      propertyType,
      address: finalAddress,
      zoneId,
      location: { lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null },
      wizardData: wizardData || {},
      bookingType: bookingType || 'INSTANT',
      scheduledSlot: bookingType === 'SCHEDULED' ? scheduledSlot : { date: null, timeSlot: '' },
      status: 'PENDING'
    });

    // Populate user details for real-time notification detail rendering
    const populatedConsultation = await PaintingConsultation.findById(consultation._id).populate('userId', 'name phone email');

    // Broadcast real-time socket.io alert to all vendors
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        // Only partners who serve this job's zone (everyone when the zone could not be resolved).
        let target = io.to('all_vendors');
        if (zoneId) {
          const Vendor = require('../../models/Vendor');
          const zoneVendors = await Vendor.find({
            isActive: true,
            approvalStatus: 'approved',
            $or: [{ zoneId }, { zoneIds: zoneId }]
          }).select('_id').lean();
          target = zoneVendors.reduce((t, v) => t.to(`vendor_${v._id}`), io);
        }
        console.log(`[PaintingConsultation] Broadcasting new consultation request #${consultation._id} (${zoneId ? 'zone ' + zoneId : 'no zone — all vendors'})`);
        target.emit('new_painting_consultation', {
          consultationId: consultation._id,
          propertyType: consultation.propertyType,
          customerName: populatedConsultation.userId?.name || 'Customer',
          city: consultation.address?.city || 'Location shared',
          bookingType: consultation.bookingType,
          scheduledSlot: consultation.scheduledSlot,
          createdAt: consultation.createdAt
        });
      }
    } catch (socketErr) {
      console.error('[PaintingConsultation] Socket broadcast failed:', socketErr);
    }

    res.status(201).json({
      success: true,
      message: bookingType === 'SCHEDULED'
        ? `Inspection scheduled for ${scheduledSlot.timeSlot}. Vendors are being notified.`
        : 'Consultation requested successfully. Finding vendors near you.',
      data: consultation
    });
  } catch (error) {
    console.error('Error requesting consultation:', error);
    res.status(500).json({ success: false, message: 'Failed to request consultation', error: error.message });
  }
};

exports.getMyConsultations = async (req, res) => {
  try {
    const userId = req.user.id;
    const consultations = await PaintingConsultation.find({ userId })
      .populate('vendorId', 'name phone email businessName profilePic rating yearsExperience')
      .populate('quotationId')
      .sort({ createdAt: -1 });
    const maskingEnabled = await numberMaskingEnabled();
    // the advance the customer pays right after confirming a quote (shown on the quote)
    const advancePercent = Number((await PaintingRateCard.getCard()).advancePercent) || 0;

    // Categorize for the frontend
    const pending = consultations.filter(c => c.status === 'PENDING');
    const active = consultations.filter(c =>
      ['ACCEPTED_BY_VENDOR', 'VENDOR_EN_ROUTE', 'INSPECTION_IN_PROGRESS'].includes(c.status)
    );
    const pendingQuotes = consultations.filter(c => c.status === 'QUOTE_GENERATED');
    const completed = consultations.filter(c =>
      ['QUOTE_ACCEPTED', 'QUOTE_DECLINED', 'COMPLETED', 'DECLINED_BY_VENDOR'].includes(c.status)
    );

    const data = consultations.map((c) => {
      const o = c.toObject();
      if (!canRevealConsultationPhone(o.status, maskingEnabled) && o.vendorId && typeof o.vendorId === 'object') {
        o.vendorId.phone = undefined;
        o.vendorId.email = undefined;
      }
      if (o.quotationId && typeof o.quotationId === 'object') {
        o.quotationId.areaSummary = buildAreaSummary(o.quotationId);
        hideMaterials(o.quotationId);
      }
      o.advancePercent = advancePercent;
      delete o.siteLocation; // the GPS check is between the platform and the vendor
      return o;
    });

    res.status(200).json({
      success: true,
      count: consultations.length,
      data,
      summary: { pending: pending.length, active: active.length, pendingQuotes: pendingQuotes.length, completed: completed.length }
    });
  } catch (error) {
    console.error('Error fetching consultations:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch consultations', error: error.message });
  }
};

// The bill the customer is looking at while they pick add-ons (putty, primer ...). Nothing is saved:
// every tick re-prices the quotation with the same engine that prices the final bill.
exports.previewQuote = async (req, res) => {
  try {
    const consultation = await PaintingConsultation.findOne({ _id: req.params.id, userId: req.user.id }).populate('quotationId');
    const quotation = consultation?.quotationId;
    if (!consultation || !quotation) {
      return res.status(404).json({ success: false, message: 'Quotation not found' });
    }
    if (consultation.status !== 'QUOTE_GENERATED') {
      return res.status(400).json({ success: false, message: 'No quote is waiting for your confirmation' });
    }

    const rateCard = await PaintingRateCard.getCard();
    const area = addOnAreaOf(quotation);
    const selected = selectAddOns(rateCard, req.body?.addOnIds, area);
    const calculations = await priceWithAddOns(quotation, selected);
    if (!calculations.success) {
      return res.status(400).json({ success: false, message: 'Could not price this quotation', errors: calculations.validationErrors });
    }

    res.status(200).json({
      success: true,
      data: {
        area,
        addOns: activeAddOns(rateCard, area),
        selectedIds: selected.map((a) => a.addOnId),
        selected,
        additionalCharges: calculations.additionalCharges,
        discount: calculations.discount,
        gst: calculations.gst,
        summary: calculations.summary,
        areaSummary: buildAreaSummary(quotation)
      }
    });
  } catch (error) {
    console.error('Error previewing quotation:', error);
    res.status(500).json({ success: false, message: 'Failed to load the bill', error: error.message });
  }
};

exports.quoteAction = async (req, res) => {
  try {
    const { id } = req.params;
    const { action, couponCode, loyaltyDiscount } = req.body; // 'ACCEPT' or 'DECLINE'
    const userId = req.user.id;

    const consultation = await PaintingConsultation.findOne({ _id: id, userId });
    
    if (!consultation) {
      return res.status(404).json({ success: false, message: 'Consultation not found' });
    }

    if (consultation.status !== 'QUOTE_GENERATED') {
      return res.status(400).json({ success: false, message: 'No quote available to accept or decline' });
    }

    if (action === 'ACCEPT') {
      // When the customer wants the work to start (shown to admin, who plans the visits from it)
      const { toDayKey, todayKey, dateOfKey, openJobForAcceptedQuote } = require('../../services/paintingJobService');
      const startKey = toDayKey(req.body.expectedStartDate);
      if (!startKey) {
        return res.status(400).json({ success: false, message: 'Choose the date you want the painting work to start.' });
      }
      if (startKey < todayKey()) {
        return res.status(400).json({ success: false, message: 'The start date cannot be in the past.' });
      }
      const expectedStartDate = dateOfKey(startKey);
      const customerNote = String(req.body.note || '').trim().slice(0, 500);
      const User = require('../../models/User');
      const me = await User.findById(userId).select('name phone').lean();
      const openJob = async (quotationDoc) => {
        try {
          if (quotationDoc) await openJobForAcceptedQuote({ consultation, quotation: quotationDoc, expectedStartDate, note: customerNote, userName: me?.name, userPhone: me?.phone });
        } catch (jobErr) {
          console.error('[PaintingJob] could not open the job:', jobErr.message);
        }
      };

      // A quote the vendor just sent: the customer picks add-ons and confirms the final bill, and the
      // confirmed bill then goes to admin. (A quote admin already approved, from before this order
      // existed, falls through to the original accept below.)
      const waiting = consultation.quotationId ? await PaintingQuotation.findById(consultation.quotationId) : null;
      if (waiting && waiting.status === 'SENT_TO_CUSTOMER') {
        const rateCard = await PaintingRateCard.getCard();
        const area = addOnAreaOf(waiting);
        const selected = selectAddOns(rateCard, req.body.addOnIds, area);
        const calculations = await priceWithAddOns(waiting, selected);
        if (!calculations.success) {
          return res.status(400).json({ success: false, message: 'Could not price this quotation', errors: calculations.validationErrors });
        }

        waiting.addOns = selected;
        waiting.additionalCharges = calculations.additionalCharges;
        waiting.discount = calculations.discount;
        waiting.gst = calculations.gst;
        waiting.summary = calculations.summary;
        waiting.calculation = {
          ...(waiting.calculation?.toObject ? waiting.calculation.toObject() : waiting.calculation),
          additionalServicesCost: calculations.summary.additionalCharges,
          discount: calculations.summary.discount,
          gst: calculations.summary.gst,
          grandTotal: calculations.summary.grandTotal
        };
        waiting.customerConfirmedAt = new Date();
        waiting.status = 'SUBMITTED_TO_ADMIN';
        waiting.review = waiting.review || {};
        waiting.review.status = 'SUBMITTED_TO_ADMIN';
        waiting.currentVersion = (waiting.currentVersion || 1) + 1;
        waiting.versions.push({
          version: waiting.currentVersion,
          changedBy: userId,
          changedByName: 'Customer',
          changedByType: 'SYSTEM',
          changeSummary: selected.length
            ? `Customer confirmed the bill with add-ons: ${selected.map((a) => a.name).join(', ')}`
            : 'Customer confirmed the bill (no add-ons)',
          createdAt: new Date(),
          snapshot: {
            property: waiting.property,
            products: waiting.products,
            labour: waiting.labour,
            additionalCharges: waiting.additionalCharges,
            discount: waiting.discount,
            gst: waiting.gst,
            summary: waiting.summary,
            remarks: waiting.remarks,
            attachments: waiting.attachments
          }
        });
        await waiting.save();

        consultation.status = 'QUOTE_ACCEPTED';
        await consultation.save();
        await openJob(waiting);

        // Tell the admins the final bill is waiting (non-blocking)
        (async () => {
          try {
            const { createNotification } = require('../notificationControllers/notificationController');
            const Admin = require('../../models/Admin');
            const admins = await Admin.find({ role: { $in: ['SUPER_ADMIN', 'CITY_ADMIN', 'super_admin', 'city_admin', 'admin'] } });
            await Promise.all(admins.map((admin) => createNotification({
              adminId: admin._id,
              type: 'general',
              title: 'Painting Final Bill Confirmed',
              message: `The customer confirmed a painting bill of ₹${waiting.summary?.grandTotal}. It is waiting for your approval.`,
              relatedId: waiting._id,
              relatedType: 'booking'
            })));
          } catch (e) {
            console.error('Non-blocking admin notification error:', e);
          }
        })();

        return res.status(200).json({ success: true, message: 'Final bill sent to admin for approval', data: consultation });
      }

      consultation.status = 'QUOTE_ACCEPTED';
      await consultation.save();
      
      if (consultation.quotationId) {
        const { computeQuotationDetails } = require('../../utils/paintingCalculator');
        const quotationObj = await PaintingQuotation.findById(consultation.quotationId);
        
        if (quotationObj) {
          // Calculate dynamic coupon codes
          const getCouponDiscountPercent = (code) => {
            const c = (code || '').trim().toUpperCase();
            if (c === 'SUCCESS20') return 20;
            if (c === 'WELCOME50' || c === 'FLAT50') return 10;
            return 0;
          };

          const couponPercent = getCouponDiscountPercent(couponCode);
          const extraPercent = Number(couponPercent) + (Number(loyaltyDiscount) || 0);

          // The price the customer was shown already carries the vendor's / admin's discount.
          // Re-pricing here must keep it: start from that discount amount and only ADD the
          // coupon / loyalty percentage on top (of the pre-discount total).
          const prevSummary = quotationObj.summary || {};
          const preDiscountTotal = (Number(prevSummary.materialCost) || 0) + (Number(prevSummary.labourCost) || 0) + (Number(prevSummary.additionalCharges) || 0);
          const existingDiscount = Number(prevSummary.discount) || 0;
          const extraDiscount = parseFloat((preDiscountTotal * (extraPercent / 100)).toFixed(2));

          let discountInput = { type: 'NONE', value: 0, reason: quotationObj.discount?.reason || '' };
          if (existingDiscount + extraDiscount > 0) {
            discountInput = {
              type: 'FLAT',
              value: parseFloat((existingDiscount + extraDiscount).toFixed(2)),
              reason: [quotationObj.discount?.reason, extraPercent > 0 ? `Coupon: ${couponCode || 'None'}, Loyalty: ${loyaltyDiscount || 0}%` : ''].filter(Boolean).join(' | ')
            };
          }

          // Recalculate quotation with engine
          const calculations = await computeQuotationDetails(
            quotationObj.property,
            quotationObj.products,
            quotationObj.labour,
            quotationObj.additionalCharges,
            discountInput,
            quotationObj.gst?.gstPercentage,
            quotationObj.settingsSnapshot,
            quotationObj.calculationVersion || '1.1.0'
          );

          if (calculations.success) {
            quotationObj.status = 'CUSTOMER_ACCEPTED';
            quotationObj.couponCode = couponCode || '';
            quotationObj.loyaltyDiscount = Number(loyaltyDiscount) || 0;
            quotationObj.discount = calculations.discount;
            quotationObj.gst = calculations.gst;
            quotationObj.summary = calculations.summary;
            
            // Legacy calculation backup update
            quotationObj.calculation = {
              paintCost: calculations.summary.materialCost,
              puttyCost: calculations.puttyQuantity * 15,
              primerCost: calculations.primerQuantity * 20,
              labourCost: calculations.summary.labourCost,
              additionalServicesCost: calculations.summary.additionalCharges,
              discount: calculations.summary.discount,
              gst: calculations.summary.gst,
              grandTotal: calculations.summary.grandTotal
            };

            // Version parameters
            quotationObj.currentVersion = (quotationObj.currentVersion || 1) + 1;
            quotationObj.calculationTimestamp = calculations.audit.calculationTimestamp;
            quotationObj.engineVersion = calculations.audit.engineVersion;
            quotationObj.calculationDurationMs = calculations.audit.durationMs;

            await quotationObj.save();
          } else {
            console.error('Failed to recalculate quote on customer acceptance:', calculations.validationErrors);
          }
          await openJob(quotationObj);
        }
      }

      res.status(200).json({ success: true, message: 'Quote accepted successfully', data: consultation });
    } else if (action === 'DECLINE') {
      consultation.status = 'QUOTE_DECLINED';
      await consultation.save();

      if (consultation.quotationId) {
        await PaintingQuotation.findByIdAndUpdate(consultation.quotationId, { status: 'CUSTOMER_REJECTED' });
      }
      // a job opened for an earlier accepted version that has not started is closed with it
      try {
        const PaintingJob = require('../../models/PaintingJob');
        await PaintingJob.updateOne(
          { consultationId: consultation._id, status: { $in: ['AWAITING_APPROVAL', 'ADVANCE_PENDING'] } },
          { $set: { status: 'CANCELLED' }, $push: { timeline: { at: new Date(), byType: 'USER', action: 'Customer declined the quotation' } } }
        );
      } catch (jobErr) {
        console.error('[PaintingJob] could not close the job:', jobErr.message);
      }
      
      res.status(200).json({ success: true, message: 'Quote declined', data: consultation });
    } else {
      res.status(400).json({ success: false, message: 'Invalid action' });
    }
  } catch (error) {
    console.error('Error updating quote status:', error);
    res.status(500).json({ success: false, message: 'Failed to update quote status', error: error.message });
  }
};
