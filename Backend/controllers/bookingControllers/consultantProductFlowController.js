const mongoose = require('mongoose');
const Booking = require('../../models/Booking');
const Service = require('../../models/Service');
const ConsultantProduct = require('../../models/ConsultantProduct');
const ConsultantPage = require('../../models/ConsultantPage');
const Transaction = require('../../models/Transaction');
const { createOrder, verifyPayment } = require('../../services/razorpayService');
const { createNotification } = require('../notificationControllers/notificationController');

/**
 * IMAGE_CONSULTANT product flow
 * -----------------------------
 *  1. The customer chooses reference products/quantities and books ONLY the consultation fee.
 *  2. After reaching the home, the consultant can add/remove products and change quantities.
 *     Every price is recalculated from admin-managed zone pricing on the server.
 *  3. The consultant sends a final bill. During the same visit the customer either pays online,
 *     chooses cash, or completes the booking as consultation-only.
 *  4. Online payment verification or vendor cash confirmation completes the booking. Any later
 *     fulfilment is recorded manually by admin and is outside the normal service Work Done flow.
 */

const RECOMMEND_STATUSES = ['visited', 'in_progress', 'work_done', 'work_done_submitted', 'final_settlement', 'completed'];

const isConsultationBooking = async (booking) => {
  if (booking.isConsultation) return true;
  if (!booking.serviceId) return false;
  const svc = await Service.findById(booking.serviceId).select('serviceType').lean();
  return svc?.serviceType === 'image_base';
};

const zonePriceFor = (product, zoneId) => {
  const row = zoneId ? (product.zonePrices || []).find((r) => String(r.zoneId) === String(zoneId)) : null;
  if (row && row.isActive === false) return null; // hidden in this zone
  return row ? Number(row.price) || 0 : Number(product.price) || 0;
};

const setPriceFor = (page, zoneId) => {
  const row = zoneId ? (page?.setZonePrices || []).find((r) => String(r.zoneId) === String(zoneId)) : null;
  if (row?.isActive === false) return null;
  return row ? Number(row.price) || 0 : Number(page?.setPrice) || 0;
};

const completeImageConsultation = async (booking) => {
  booking.status = 'completed';
  booking.completedAt = booking.completedAt || new Date();
  await booking.save();
  if (booking.vendorId) {
    try {
      const Vendor = require('../../models/Vendor');
      await Vendor.findByIdAndUpdate(booking.vendorId, { availability: 'AVAILABLE' });
      await Vendor.updateWorkStatus(booking.vendorId);
    } catch (error) {
      console.error('[ConsultantProducts] vendor availability update failed:', error.message);
    }
  }
};

const emitBookingUpdated = (req, booking, message) => {
  try {
    const io = req.app.get('io');
    if (!io) return;
    const payload = { bookingId: booking._id.toString(), bookingNumber: booking.bookingNumber, status: booking.status, message };
    io.to(`user_${booking.userId.toString()}`).emit('booking_updated', payload);
    io.to(`booking_${booking._id.toString()}`).emit('booking_updated', payload);
    if (booking.vendorId) io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', payload);
  } catch (e) {
    console.error('[ConsultantProducts] socket emit failed:', e.message);
  }
};

// POST /api/vendors/bookings/:id/consultant-products   body: { items: [{ productId, quantity }], note }
exports.recommendProducts = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { items, note, completeWithoutProducts } = req.body;

    const booking = await Booking.findOne({ _id: req.params.id, vendorId });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (!(await isConsultationBooking(booking))) {
      return res.status(400).json({ success: false, message: 'Product recommendations are only for consultation bookings.' });
    }
    if (!RECOMMEND_STATUSES.includes(booking.status)) {
      return res.status(400).json({ success: false, message: 'Mark that you have reached the customer home before recommending products.' });
    }
    const existingOrder = booking.consultantRecommendation?.order?.status;
    if (existingOrder && !['none', 'cancelled', 'declined', 'awaiting_customer'].includes(existingOrder)) {
      return res.status(400).json({ success: false, message: 'The customer has already ordered products. The list can no longer be changed.' });
    }

    if (completeWithoutProducts === true) {
      booking.consultantRecommendation = {
        items: [],
        itemsTotal: 0,
        note: String(note || '').trim().slice(0, 500),
        submittedAt: new Date(),
        order: {
          status: 'declined',
          declinedAt: new Date(),
          paymentMethod: '',
          paymentStatus: 'not_applicable',
          total: 0
        }
      };
      await completeImageConsultation(booking);
      emitBookingUpdated(req, booking, 'Consultation completed without a product order.');
      return res.status(200).json({
        success: true,
        message: 'Consultation completed. No products were booked.',
        data: booking.consultantRecommendation
      });
    }

    const rawItems = Array.isArray(items) ? items : [];
    const wantsSet = rawItems.find((i) => i?.isSet === true);
    const wanted = rawItems
      .filter((i) => i && mongoose.Types.ObjectId.isValid(i.productId))
      .map((i) => ({ productId: String(i.productId), quantity: Math.min(Math.max(parseInt(i.quantity, 10) || 1, 1), 99) }));
    if (wanted.length === 0 && !wantsSet) {
      return res.status(400).json({ success: false, message: 'Choose at least one product.' });
    }

    const [products, page] = await Promise.all([
      ConsultantProduct.find({
        _id: { $in: wanted.map((w) => w.productId) },
        categoryId: booking.categoryId,
        isActive: true,
        isDeleted: false
      }).lean(),
      wantsSet ? ConsultantPage.findOne({ categoryId: booking.categoryId }).lean() : null
    ]);
    const byId = new Map(products.map((p) => [String(p._id), p]));

    const lines = [];
    if (wantsSet && page) {
      const price = setPriceFor(page, booking.zoneId);
      if (price !== null) {
        lines.push({
          isSet: true,
          name: page.setTitle || 'Complete set',
          image: page.setImages?.[0] || '',
          price,
          quantity: Math.min(Math.max(parseInt(wantsSet.quantity, 10) || 1, 1), 99)
        });
      }
    }
    for (const w of wanted) {
      const p = byId.get(w.productId);
      if (!p) continue;
      const price = zonePriceFor(p, booking.zoneId);
      if (price === null) continue; // switched off in this customer zone
      lines.push({ productId: p._id, name: p.name, image: (p.images && p.images[0] && p.images[0].url) || '', price, quantity: w.quantity });
    }
    if (lines.length === 0) {
      return res.status(400).json({ success: false, message: 'None of the chosen products are available for this customer zone.' });
    }

    const itemsTotal = parseFloat(lines.reduce((s, l) => s + l.price * l.quantity, 0).toFixed(2));
    booking.consultantRecommendation = {
      items: lines,
      itemsTotal,
      note: String(note || '').trim().slice(0, 500),
      submittedAt: new Date(),
      order: { status: 'awaiting_customer', paymentMethod: '', paymentStatus: 'pending', total: itemsTotal }
    };
    await booking.save();

    // The final bill is the vendor's last step: they are no longer busy with this job.
    try {
      const Vendor = require('../../models/Vendor');
      await Vendor.updateWorkStatus(booking.vendorId);
    } catch (e) {
      console.error('[ConsultantProducts] vendor availability refresh failed:', e.message);
    }

    try {
      await createNotification({
        userId: booking.userId,
        type: 'consultant_products_recommended',
        title: 'Your consultant recommended products',
        message: `Your consultant has confirmed ${lines.length} product${lines.length > 1 ? 's' : ''} for your home (total Rs ${itemsTotal}). Review and order from your booking.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'consultant_products_recommended', bookingId: booking._id.toString(), link: `/user/booking/${booking._id}` }
      });
    } catch (e) {
      console.error('[ConsultantProducts] notification failed:', e.message);
    }
    emitBookingUpdated(req, booking, 'Your consultant recommended products for your home.');

    return res.status(200).json({ success: true, message: 'Recommendation sent to the customer.', data: booking.consultantRecommendation });
  } catch (error) {
    console.error('[ConsultantProducts] recommendProducts error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send recommendation' });
  }
};

// POST /api/users/bookings/:id/order-recommended-products
// body: { action: 'confirm' | 'decline', paymentMethod: 'cash' | 'online' }
exports.orderRecommendedProducts = async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, userId: req.user.id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (!(await isConsultationBooking(booking))) {
      return res.status(400).json({ success: false, message: 'This action is only available for image-based consultations.' });
    }

    const rec = booking.consultantRecommendation;
    const action = req.body.action || 'confirm';
    const paymentMethod = req.body.paymentMethod || 'cash';
    if (!rec || !rec.submittedAt) {
      return res.status(400).json({ success: false, message: 'Your consultant has not sent a final bill yet.' });
    }

    if (action === 'decline') {
      if (!['awaiting_customer', 'awaiting_payment'].includes(rec.order?.status)) {
        return res.status(400).json({ success: false, message: 'This final bill can no longer be declined.' });
      }
      rec.order.status = 'declined';
      rec.order.declinedAt = new Date();
      rec.order.paymentMethod = '';
      rec.order.paymentStatus = 'not_applicable';
      booking.markModified('consultantRecommendation');
      await completeImageConsultation(booking);
      emitBookingUpdated(req, booking, 'Customer completed the consultation without booking products.');
      return res.status(200).json({ success: true, message: 'No products booked. Consultation completed.', data: rec });
    }

    if (!rec.items?.length) {
      return res.status(400).json({ success: false, message: 'The final bill has no products.' });
    }
    if (!['cash', 'online'].includes(paymentMethod)) {
      return res.status(400).json({ success: false, message: 'Choose cash or online payment.' });
    }
    if (!['awaiting_customer', 'awaiting_payment'].includes(rec.order?.status)) {
      return res.status(400).json({ success: false, message: 'This product bill has already been confirmed.' });
    }

    if (paymentMethod === 'cash') {
      rec.order.status = 'cash_pending';
      rec.order.placedAt = rec.order.placedAt || new Date();
      rec.order.confirmedAt = new Date();
      rec.order.paymentMethod = 'cash';
      rec.order.paymentStatus = 'cash_pending';
      rec.order.total = rec.itemsTotal;
      rec.order.razorpayOrderId = null;
      booking.markModified('consultantRecommendation');
      await booking.save();
      emitBookingUpdated(req, booking, 'Customer confirmed the products and selected cash payment.');
      return res.status(200).json({
        success: true,
        message: 'Products confirmed. Please pay the consultant in cash during this visit.',
        data: rec
      });
    }

    if (rec.order.status === 'awaiting_payment' && rec.order.razorpayOrderId) {
      return res.status(200).json({
        success: true,
        message: 'Payment order ready.',
        data: {
          orderId: rec.order.razorpayOrderId,
          amount: rec.itemsTotal,
          currency: 'INR',
          key: process.env.RAZORPAY_KEY_ID
        }
      });
    }

    const orderResult = await createOrder(
      rec.itemsTotal,
      'INR',
      `IMG-${booking.bookingNumber}`,
      { bookingId: booking._id.toString(), type: 'image_consultant_products', userId: booking.userId.toString() }
    );
    if (!orderResult.success) {
      return res.status(500).json({ success: false, message: orderResult.error || 'Failed to create payment order.' });
    }

    rec.order.status = 'awaiting_payment';
    rec.order.placedAt = rec.order.placedAt || new Date();
    rec.order.paymentMethod = 'online';
    rec.order.paymentStatus = 'pending';
    rec.order.total = rec.itemsTotal;
    rec.order.razorpayOrderId = orderResult.orderId;
    booking.markModified('consultantRecommendation');
    await booking.save();

    return res.status(200).json({
      success: true,
      message: 'Payment order created.',
      data: {
        orderId: orderResult.orderId,
        amount: orderResult.amount / 100,
        currency: orderResult.currency,
        key: process.env.RAZORPAY_KEY_ID
      }
    });
  } catch (error) {
    console.error('[ConsultantProducts] orderRecommendedProducts error:', error);
    return res.status(500).json({ success: false, message: 'Failed to confirm the product bill.' });
  }
};

// POST /api/users/bookings/:id/order-recommended-products/verify
exports.verifyRecommendedProductsPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const booking = await Booking.findOne({ _id: req.params.id, userId: req.user.id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    const rec = booking.consultantRecommendation;
    if (!rec?.order || rec.order.razorpayOrderId !== razorpay_order_id || rec.order.status !== 'awaiting_payment') {
      return res.status(400).json({ success: false, message: 'Payment order does not match this product bill.' });
    }
    if (!verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      return res.status(400).json({ success: false, message: 'Invalid payment signature.' });
    }

    rec.order.status = 'paid';
    rec.order.paymentStatus = 'paid';
    rec.order.confirmedAt = new Date();
    rec.order.razorpayPaymentId = razorpay_payment_id;
    booking.markModified('consultantRecommendation');
    await completeImageConsultation(booking);

    try {
      await Transaction.findOneAndUpdate(
        { bookingId: booking._id, referenceId: razorpay_payment_id, referenceType: 'image_consultant_products' },
        {
          userId: booking.userId,
          vendorId: booking.vendorId || null,
          bookingId: booking._id,
          zoneId: booking.zoneId || null,
          amount: rec.itemsTotal,
          type: 'payment',
          paymentMethod: 'razorpay',
          status: 'completed',
          description: `Image consultation product payment for booking ${booking.bookingNumber}`,
          referenceId: razorpay_payment_id,
          referenceType: 'image_consultant_products',
          metadata: { razorpayOrderId: razorpay_order_id }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } catch (transactionError) {
      // Payment is already verified and the booking is completed; do not report it as failed
      // merely because the auxiliary finance ledger write needs manual reconciliation.
      console.error('[ConsultantProducts] online transaction ledger failed:', transactionError.message);
    }
    emitBookingUpdated(req, booking, 'Product bill paid online.');
    return res.status(200).json({ success: true, message: 'Payment successful. Products booked.', data: rec });
  } catch (error) {
    console.error('[ConsultantProducts] verify payment error:', error);
    return res.status(500).json({ success: false, message: 'Failed to verify product payment.' });
  }
};

// PUT /api/vendors/bookings/:id/product-order/status body: { status: 'cash_collected' | 'cancelled' }
exports.updateProductOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['cash_collected', 'cancelled'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status must be cash_collected or cancelled.' });
    }
    const booking = await Booking.findOne({ _id: req.params.id, vendorId: req.user.id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    const order = booking.consultantRecommendation?.order;
    if (!order) return res.status(400).json({ success: false, message: 'No product bill exists.' });

    if (status === 'cash_collected') {
      if (order.status !== 'cash_pending') {
        return res.status(400).json({ success: false, message: 'Customer has not selected cash payment.' });
      }
      order.status = 'cash_collected';
      order.paymentStatus = 'cash_collected';
      order.cashCollectedAt = new Date();
      booking.markModified('consultantRecommendation');
      await completeImageConsultation(booking);
      try {
        await Transaction.create({
          userId: booking.userId,
          vendorId: booking.vendorId,
          bookingId: booking._id,
          zoneId: booking.zoneId || null,
          amount: order.total,
          type: 'cash_collection',
          paymentMethod: 'cash',
          status: 'completed',
          description: `Image consultation product cash payment for booking ${booking.bookingNumber}`,
          referenceType: 'image_consultant_products'
        });
      } catch (transactionError) {
        console.error('[ConsultantProducts] cash transaction ledger failed:', transactionError.message);
      }
    } else {
      if (!['awaiting_customer', 'awaiting_payment', 'cash_pending'].includes(order.status)) {
        return res.status(400).json({ success: false, message: 'This product order can no longer be cancelled.' });
      }
      order.status = 'cancelled';
      order.cancelledAt = new Date();
      order.paymentStatus = 'not_applicable';
      booking.markModified('consultantRecommendation');
      await completeImageConsultation(booking);
    }

    const text = status === 'cash_collected'
      ? 'Cash received. Product booking completed.'
      : 'Product order cancelled. Consultation completed without products.';
    emitBookingUpdated(req, booking, text);
    return res.status(200).json({ success: true, message: text, data: booking.consultantRecommendation });
  } catch (error) {
    console.error('[ConsultantProducts] updateProductOrderStatus error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update the product order.' });
  }
};
