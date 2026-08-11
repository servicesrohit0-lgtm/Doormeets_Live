require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);

  const User = require('../models/User');
  const Service = require('../models/Service');
  const Category = require('../models/Category');

  const user = await User.findOne({ phone: '7879363299' }).lean();
  if (!user) { console.log('User not found'); process.exit(1); }
  console.log('User found:', user._id, 'wallet:', user.wallet, 'plans:', user.plans);

  const svc = await Service.findOne({ title: /plug replacement/i }).lean();
  const cat = await Category.findById(svc.categoryId).lean();
  console.log('Service:', svc._id, svc.title, 'category minWalletBalance:', cat.minWalletBalance);

  // Build the same shape Checkout/index.jsx sends
  const reqBody = {
    bookingType: 'instant',
    serviceId: svc._id.toString(),
    address: {
      type: 'home',
      addressLine1: 'Corporate House, HO-406, RNT Marg, Near D.A.V.V',
      addressLine2: '',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      landmark: '',
      lat: 22.717622343505326,
      lng: 75.87198727308777
    },
    scheduledDate: new Date().toISOString(),
    scheduledTime: 'ASAP',
    timeSlot: { start: 'Now', end: '45 mins' },
    paymentMethod: 'online',
    amount: 99,
    redeemLoyaltyPoints: false,
    applyWallet: false,
    walletAmountRequested: 0,
    basePrice: 99,
    discount: 0,
    tax: 0,
    visitationFee: 0,
    promoCode: null,
    voucherCode: null,
    serviceCategory: 'Electrician',
    categoryIcon: null,
    brandName: '',
    brandIcon: null,
    isConsultation: false,
    bookedItems: [{
      brandName: '',
      brandIcon: null,
      card: { title: 'Plug Replacement', price: 0 },
      quantity: 1
    }],
    dynamicFields: []
  };

  const req = {
    body: reqBody,
    user: { ...user, id: user._id.toString() },
    userId: user._id.toString(),
    userRole: 'USER',
    headers: {}
  };

  let capturedStatus = null;
  let capturedJson = null;
  const res = {
    status(code) { capturedStatus = code; return this; },
    json(payload) { capturedJson = payload; return this; }
  };

  const origConsoleError = console.error;
  console.error = (...args) => { origConsoleError('[CAPTURED]', ...args); };

  const { createBooking } = require('../controllers/bookingControllers/userBookingController');
  try {
    await createBooking(req, res);
  } catch (e) {
    console.log('\n=== UNCAUGHT EXCEPTION (escaped controller\'s own try/catch) ===');
    console.log(e);
  }

  console.error = origConsoleError;

  console.log('\n=== RESPONSE ===');
  console.log('status:', capturedStatus);
  console.log('json:', JSON.stringify(capturedJson, null, 2));

  // give background setImmediate a moment to run/log before we exit
  await new Promise(r => setTimeout(r, 3000));
  process.exit(0);
}
run().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
