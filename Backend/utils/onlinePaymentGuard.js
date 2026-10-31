const User = require('../models/User');
const Vendor = require('../models/Vendor');

// Some accounts (e.g. the App Store review login) must never use Razorpay / online payment. The flag
// `onlinePaymentDisabled` lives on the User and Vendor documents; this is the server-side hard stop
// behind the UI that hides the online-payment options for those accounts.

const MESSAGE = 'Online payment is not available for this account.';

const flagged = async (Model, id) => {
  if (!id) return false;
  try {
    const doc = await Model.findById(id).select('onlinePaymentDisabled').lean();
    return !!(doc && doc.onlinePaymentDisabled);
  } catch {
    return false; // malformed id etc. -> not a flagged account
  }
};

// True when the logged-in account (or, on the one unauthenticated vendor route, the vendorId in the body)
// is flagged.
const isOnlinePaymentDisabledFor = async (req) => {
  const role = String(req.userRole || '').toUpperCase();
  if (req.user && req.user.id) {
    if (role === 'VENDOR' && await flagged(Vendor, req.user.id)) return true;
    if (role === 'USER' && await flagged(User, req.user.id)) return true;
  }
  if (req.body && req.body.vendorId && await flagged(Vendor, req.body.vendorId)) return true;
  return false;
};

// Express middleware: put it on every route that creates a Razorpay order.
const blockIfOnlinePaymentDisabled = async (req, res, next) => {
  try {
    if (await isOnlinePaymentDisabledFor(req)) {
      return res.status(403).json({ success: false, code: 'ONLINE_PAYMENT_DISABLED', message: MESSAGE });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = { isOnlinePaymentDisabledFor, blockIfOnlinePaymentDisabled };
