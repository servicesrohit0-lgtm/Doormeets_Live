const mongoose = require('mongoose');
const Booking = require('../../models/Booking');
const Service = require('../../models/Service');
const ConsultantProduct = require('../../models/ConsultantProduct');
const { createNotification } = require('../notificationControllers/notificationController');

/**
 * IMAGE_CONSULTANT product flow
 * -----------------------------
 *  1. The customer books ONLY the consultation (fee). Catalog products are shown to them as
 *     price references - nothing is selected or charged at this point.
 *  2. The consultant visits the home and, once there, confirms which products actually suit it
 *     (recommendProducts). Prices are the zone prices from the catalog at that moment.
 *  3. The customer sees that list on the booking and can order exactly it (orderRecommendedProducts).
 *  4. The consultant confirms and delivers the order (updateProductOrderStatus).
 *
 * Payment for the products is collected in cash by the consultant on delivery; it is NOT run through
 * the platform wallet / commission engine.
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
    const { items, note } = req.body;

    const booking = await Booking.findOne({ _id: req.params.id, vendorId });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (!(await isConsultationBooking(booking))) {
      return res.status(400).json({ success: false, message: 'Product recommendations are only for consultation bookings.' });
    }
    if (!RECOMMEND_STATUSES.includes(booking.status)) {
      return res.status(400).json({ success: false, message: 'Mark that you have reached the customer home before recommending products.' });
    }
    const existingOrder = booking.consultantRecommendation?.order?.status;
    if (existingOrder && !['none', 'cancelled'].includes(existingOrder)) {
      return res.status(400).json({ success: false, message: 'The customer has already ordered products. The list can no longer be changed.' });
    }

    const wanted = (Array.isArray(items) ? items : [])
      .filter((i) => i && mongoose.Types.ObjectId.isValid(i.productId))
      .map((i) => ({ productId: String(i.productId), quantity: Math.min(Math.max(parseInt(i.quantity, 10) || 1, 1), 99) }));
    if (wanted.length === 0) {
      return res.status(400).json({ success: false, message: 'Choose at least one product.' });
    }

    const products = await ConsultantProduct.find({
      _id: { $in: wanted.map((w) => w.productId) },
      categoryId: booking.categoryId,
      isActive: true,
      isDeleted: false
    }).lean();
    const byId = new Map(products.map((p) => [String(p._id), p]));

    const lines = [];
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
      order: { status: 'none', paymentMethod: 'cod', total: itemsTotal }
    };
    await booking.save();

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
exports.orderRecommendedProducts = async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, userId: req.user.id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    const rec = booking.consultantRecommendation;
    if (!rec || !rec.items || rec.items.length === 0) {
      return res.status(400).json({ success: false, message: 'Your consultant has not recommended any products yet.' });
    }
    const current = rec.order && rec.order.status;
    if (current && !['none', 'cancelled'].includes(current)) {
      return res.status(400).json({ success: false, message: 'You have already ordered these products.' });
    }

    booking.consultantRecommendation.order = {
      status: 'placed',
      placedAt: new Date(),
      paymentMethod: 'cod',
      total: rec.itemsTotal
    };
    await booking.save();

    if (booking.vendorId) {
      try {
        await createNotification({
          vendorId: booking.vendorId,
          type: 'product_order_update',
          title: 'Customer ordered the recommended products',
          message: `Booking #${booking.bookingNumber}: the customer ordered ${rec.items.length} product${rec.items.length > 1 ? 's' : ''} (Rs ${rec.itemsTotal}). Please confirm the order.`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: { type: 'product_order_update', bookingId: booking._id.toString(), link: `/vendor/booking/${booking._id}` }
        });
      } catch (e) {
        console.error('[ConsultantProducts] vendor notification failed:', e.message);
      }
    }
    emitBookingUpdated(req, booking, 'Product order placed.');

    return res.status(200).json({ success: true, message: 'Order placed. Your consultant will confirm it shortly.', data: booking.consultantRecommendation });
  } catch (error) {
    console.error('[ConsultantProducts] orderRecommendedProducts error:', error);
    return res.status(500).json({ success: false, message: 'Failed to place order' });
  }
};

// PUT /api/vendors/bookings/:id/product-order/status   body: { status: 'confirmed' | 'delivered' | 'cancelled' }
exports.updateProductOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['confirmed', 'delivered', 'cancelled'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status must be confirmed, delivered or cancelled.' });
    }
    const booking = await Booking.findOne({ _id: req.params.id, vendorId: req.user.id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    const order = booking.consultantRecommendation && booking.consultantRecommendation.order;
    const flow = { placed: ['confirmed', 'cancelled'], confirmed: ['delivered', 'cancelled'] };
    if (!order || !(flow[order.status] || []).includes(status)) {
      return res.status(400).json({ success: false, message: `An order that is "${(order && order.status) || 'not placed'}" cannot be marked ${status}.` });
    }

    order.status = status;
    if (status === 'confirmed') order.confirmedAt = new Date();
    if (status === 'delivered') order.deliveredAt = new Date();
    if (status === 'cancelled') order.cancelledAt = new Date();
    booking.markModified('consultantRecommendation');
    await booking.save();

    const text = {
      confirmed: 'Your product order is confirmed.',
      delivered: 'Your products have been delivered.',
      cancelled: 'Your product order was cancelled by the consultant.'
    }[status];
    try {
      await createNotification({
        userId: booking.userId,
        type: 'product_order_update',
        title: 'Product order update',
        message: `Booking #${booking.bookingNumber}: ${text}`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'product_order_update', bookingId: booking._id.toString(), link: `/user/booking/${booking._id}` }
      });
    } catch (e) {
      console.error('[ConsultantProducts] user notification failed:', e.message);
    }
    emitBookingUpdated(req, booking, text);

    return res.status(200).json({ success: true, message: text, data: booking.consultantRecommendation });
  } catch (error) {
    console.error('[ConsultantProducts] updateProductOrderStatus error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update order' });
  }
};
