const mongoose = require('mongoose');
const Booking = require('../../models/Booking');
const Service = require('../../models/Service');
const ConsultantProduct = require('../../models/ConsultantProduct');
const ConsultantPage = require('../../models/ConsultantPage');
const Transaction = require('../../models/Transaction');
const { createOrder, verifyPayment } = require('../../services/razorpayService');
const { createNotification } = require('../notificationControllers/notificationController');
const InteriorMasterProduct = require('../../models/InteriorMasterProduct');
const InteriorProduct = require('../../models/InteriorProduct');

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

  // Same settlement every other completed booking goes through: platform commission + GST/tax
  // breakdown, the vendor's earning credited to their wallet, and the ledger entries. It settles the
  // consultation fee the customer paid (products are billed separately and not collected here).
  // Without this a completed consultation showed no platform tax and never reached the wallet.
  try {
    const { processBookingCompletion } = require('../../services/commissionService');
    await processBookingCompletion(booking._id);
  } catch (error) {
    console.error('[ConsultantProducts] settlement failed:', error.message);
  }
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

// Final-bill lines for catalog elements. Price, names and quantity limits all come from the DB; the
// client only says WHICH element (picked from which master product / product) and how many.
const buildCatalogBillLines = async (billItems) => {
  const wanted = (Array.isArray(billItems) ? billItems : [])
    .filter((i) => i && mongoose.Types.ObjectId.isValid(i.elementId) && mongoose.Types.ObjectId.isValid(i.productId) && mongoose.Types.ObjectId.isValid(i.masterProductId))
    .map((i) => ({
      elementId: String(i.elementId),
      productId: String(i.productId),
      masterProductId: String(i.masterProductId),
      quantity: Math.min(Math.max(parseInt(i.quantity, 10) || 1, 1), 999)
    }))
    .slice(0, 150);
  if (wanted.length === 0) return [];

  const [products, masters, elements] = await Promise.all([
    InteriorProduct.find({ _id: { $in: wanted.map((w) => w.productId) }, isActive: true, isDeleted: false }).select('title images masterProductIds elements.elementId').lean(),
    InteriorMasterProduct.find({ _id: { $in: wanted.map((w) => w.masterProductId) }, isDeleted: false }).select('title imageUrl').lean(),
    ConsultantProduct.find({ _id: { $in: wanted.map((w) => w.elementId) }, isInteriorElement: true, isActive: true, isDeleted: false }).lean()
  ]);
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const masterById = new Map(masters.map((m) => [String(m._id), m]));
  const elementById = new Map(elements.map((e) => [String(e._id), e]));

  const lines = [];
  for (const w of wanted) {
    const product = productById.get(w.productId);
    const master = masterById.get(w.masterProductId);
    const element = elementById.get(w.elementId);
    if (!product || !master || !element) continue;
    // The element must really belong to that product, and the product to that master product.
    if (!(product.elements || []).some((l) => String(l.elementId) === w.elementId)) continue;
    if (!(product.masterProductIds || []).some((id) => String(id) === w.masterProductId)) continue;
    lines.push({
      productId: element._id,
      masterProductId: master._id,
      masterTitle: master.title,
      interiorProductId: product._id,
      productTitle: product.title,
      name: element.name,
      // The element's own photo; an element without one shows its product's cover, then the master
      // product's image, so a bill line is never a blank box.
      image: (element.images && element.images[0] && element.images[0].url)
        || (product.images && product.images[0])
        || master.imageUrl
        || '',
      priceUnit: element.priceUnit || '',
      price: Number(element.price) || 0,
      quantity: w.quantity
    });
  }
  return lines;
};

// GET /api/vendors/bookings/:id/final-bill/catalog
// Everything the consultant can bill: every master product visible in the customer's zone, its
// products and their elements, with prices.
exports.getFinalBillCatalog = async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, vendorId: req.user.id }).select('serviceId isConsultation zoneId status consultantRecommendation').lean();
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (!(await isConsultationBooking(booking))) {
      return res.status(400).json({ success: false, message: 'The final bill catalog is only for image-based consultations.' });
    }
    const zoneId = booking.zoneId ? new mongoose.Types.ObjectId(String(booking.zoneId)) : null;
    const masters = await InteriorMasterProduct.find({
      isActive: true,
      isDeleted: false,
      $or: [...(zoneId ? [{ zoneIds: zoneId }] : []), { zoneIds: { $exists: false } }, { zoneIds: { $size: 0 } }]
    }).sort({ displayOrder: 1, createdAt: 1 }).select('title imageUrl description').lean();

    const products = await InteriorProduct.find({ masterProductIds: { $in: masters.map((m) => m._id) }, isActive: true, isDeleted: false })
      .sort({ displayOrder: 1, createdAt: 1 }).lean();
    const elementIds = Array.from(new Set(products.flatMap((p) => (p.elements || []).map((l) => String(l.elementId)))));
    const elements = await ConsultantProduct.find({ _id: { $in: elementIds }, isInteriorElement: true, isActive: true, isDeleted: false })
      .select('name price priceUnit images').lean();
    const elementById = new Map(elements.map((e) => [String(e._id), e]));

    const productCard = (p) => ({
      id: String(p._id),
      title: p.title,
      image: (p.images && p.images[0]) || '',
      elements: (p.elements || [])
        .map((l) => {
          const e = elementById.get(String(l.elementId));
          if (!e) return null;
          return {
            elementId: String(e._id),
            name: e.name,
            image: (e.images && e.images[0] && e.images[0].url) || (p.images && p.images[0]) || '',
            price: Number(e.price) || 0,
            priceUnit: e.priceUnit || 'piece',
            quantity: Math.max(1, Number(l.quantity) || 1),
            isOptional: !!l.isOptional
          };
        })
        .filter(Boolean)
    });

    const out = masters
      .map((m) => ({
        id: String(m._id),
        title: m.title,
        image: m.imageUrl || '',
        products: products
          .filter((p) => (p.masterProductIds || []).some((id) => String(id) === String(m._id)))
          .map(productCard)
          .filter((p) => p.elements.length > 0)
      }))
      .filter((m) => m.products.length > 0);

    const rec = booking.consultantRecommendation;
    return res.status(200).json({ success: true, data: { masters: out, bill: rec && rec.mode === 'final_bill' ? rec : null, status: booking.status } });
  } catch (error) {
    console.error('[ConsultantProducts] getFinalBillCatalog error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load the catalog' });
  }
};

// POST /api/vendors/bookings/:id/final-bill/work-done
// The consultant's last step: the final bill is made, so mark the job done. Nothing else is tracked.
exports.completeFinalBill = async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, vendorId: req.user.id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    const rec = booking.consultantRecommendation;
    if (!rec || rec.mode !== 'final_bill' || !rec.items || !rec.items.length) {
      return res.status(400).json({ success: false, message: 'Generate the final bill first.' });
    }
    if (booking.status === 'completed') {
      return res.status(200).json({ success: true, message: 'Already completed.' });
    }
    if (!RECOMMEND_STATUSES.includes(booking.status)) {
      return res.status(400).json({ success: false, message: 'Mark that you have reached the customer home first.' });
    }
    await completeImageConsultation(booking);
    emitBookingUpdated(req, booking, 'Your consultation is complete.');
    try {
      await createNotification({
        userId: booking.userId,
        type: 'consultation_completed',
        title: 'Consultation completed',
        message: 'Your consultation is complete. Your final bill is saved in your booking.',
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'consultation_completed', bookingId: booking._id.toString(), link: `/user/booking/${booking._id}` }
      });
    } catch (e) {
      console.error('[ConsultantProducts] notification failed:', e.message);
    }
    return res.status(200).json({ success: true, message: 'Work done. Booking completed.' });
  } catch (error) {
    console.error('[ConsultantProducts] completeFinalBill error:', error);
    return res.status(500).json({ success: false, message: 'Failed to complete the booking' });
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
    if (existingOrder && !['none', 'cancelled', 'declined', 'awaiting_customer', 'awaiting_payment', 'billed'].includes(existingOrder)) {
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

    // ── Final bill from the interior catalog (Master Product -> Product -> Element) ──
    if (Array.isArray(req.body.billItems)) {
      if (booking.status === 'completed') {
        return res.status(400).json({ success: false, message: 'This booking is already completed.' });
      }
      const lines = await buildCatalogBillLines(req.body.billItems);
      if (lines.length === 0) {
        return res.status(400).json({ success: false, message: 'Choose at least one element for the bill.' });
      }
      const itemsTotal = parseFloat(lines.reduce((sum, l) => sum + l.price * l.quantity, 0).toFixed(2));
      booking.consultantRecommendation = {
        mode: 'final_bill',
        items: lines,
        itemsTotal,
        note: String(note || '').trim().slice(0, 500),
        submittedAt: new Date(),
        order: { status: 'billed', paymentMethod: '', paymentStatus: 'not_applicable', total: itemsTotal }
      };
      await booking.save();
      try {
        await createNotification({
          userId: booking.userId,
          type: 'consultant_final_bill',
          title: 'Your final bill is ready',
          message: `Your consultant prepared your final bill: ${lines.length} item${lines.length > 1 ? 's' : ''}, total Rs ${itemsTotal}. See it in your booking.`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: { type: 'consultant_final_bill', bookingId: booking._id.toString(), link: `/user/booking/${booking._id}` }
        });
      } catch (e) {
        console.error('[ConsultantProducts] notification failed:', e.message);
      }
      emitBookingUpdated(req, booking, 'Your consultant prepared your final bill.');
      return res.status(200).json({ success: true, message: 'Final bill saved. Mark Work Done to finish.', data: booking.consultantRecommendation });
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
exports._buildCatalogBillLines = buildCatalogBillLines; // exported for tests
