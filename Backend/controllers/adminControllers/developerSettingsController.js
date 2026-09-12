const Booking = require('../../models/Booking');
const BookingVisit = require('../../models/BookingVisit');
const BookingRequest = require('../../models/BookingRequest');
const Bid = require('../../models/Bid');
const ConsultantBooking = require('../../models/ConsultantBooking');
const PaintingConsultation = require('../../models/PaintingConsultation');
const PaintingQuotation = require('../../models/PaintingQuotation');
const VendorBill = require('../../models/VendorBill');
const Invoice = require('../../models/Invoice');
const Transaction = require('../../models/Transaction');
const CreditTransaction = require('../../models/CreditTransaction');
const SubscriptionTransaction = require('../../models/SubscriptionTransaction');
const Settlement = require('../../models/Settlement');
const Withdrawal = require('../../models/Withdrawal');
const PlatformEarning = require('../../models/PlatformEarning');
const Review = require('../../models/Review');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const Worker = require('../../models/Worker');
const ShopOwner = require('../../models/ShopOwner');

const RESET_CONFIRMATION = 'CLEAR';

/**
 * Clears data produced by booking and payment-flow testing while keeping accounts,
 * catalog/configuration data, and authentication records intact. This route is deliberately
 * super-admin-only and requires an explicit confirmation value from the client.
 */
exports.clearDevelopmentData = async (req, res) => {
  if (req.body?.confirmation?.trim()?.toUpperCase() !== RESET_CONFIRMATION) {
    return res.status(400).json({
      success: false,
      message: `Confirmation must be exactly "${RESET_CONFIRMATION}".`
    });
  }

  try {
    const [
      bookings,
      bookingVisits,
      bookingRequests,
      bids,
      consultantBookings,
      paintingConsultations,
      paintingQuotations,
      vendorBills,
      invoices,
      transactions,
      creditTransactions,
      subscriptionTransactions,
      settlements,
      withdrawals,
      platformEarnings,
      reviews,
      users,
      vendors,
      workers,
      shopOwners
    ] = await Promise.all([
      Booking.deleteMany({}),
      BookingVisit.deleteMany({}),
      BookingRequest.deleteMany({}),
      Bid.deleteMany({}),
      ConsultantBooking.deleteMany({}),
      PaintingConsultation.deleteMany({}),
      PaintingQuotation.deleteMany({}),
      VendorBill.deleteMany({}),
      Invoice.deleteMany({}),
      Transaction.deleteMany({}),
      CreditTransaction.deleteMany({}),
      SubscriptionTransaction.deleteMany({}),
      Settlement.deleteMany({}),
      Withdrawal.deleteMany({}),
      PlatformEarning.deleteMany({}),
      Review.deleteMany({}),
      User.updateMany({}, {
        $set: {
          'wallet.balance': 0,
          'wallet.penalty': 0,
          totalBookings: 0,
          completedBookings: 0,
          cancelledBookings: 0
        }
      }),
      Vendor.updateMany({}, {
        $set: {
          'wallet.credits': 0,
          'wallet.dues': 0,
          'wallet.earnings': 0,
          'wallet.totalCashCollected': 0,
          'wallet.totalWithdrawn': 0,
          'wallet.totalSettled': 0,
          'wallet.isBlocked': false,
          'wallet.blockedAt': null,
          'wallet.blockReason': null,
          totalJobs: 0,
          completedJobs: 0,
          cancelledJobs: 0
        }
      }),
      Worker.updateMany({}, {
        $set: {
          'wallet.balance': 0,
          'wallet.totalWithdrawn': 0
        }
      }),
      ShopOwner.updateMany({}, { $set: { 'wallet.balance': 0 } })
    ]);

    const deleted = {
      bookings: bookings.deletedCount,
      bookingVisits: bookingVisits.deletedCount,
      bookingRequests: bookingRequests.deletedCount,
      bids: bids.deletedCount,
      consultantBookings: consultantBookings.deletedCount,
      paintingConsultations: paintingConsultations.deletedCount,
      paintingQuotations: paintingQuotations.deletedCount,
      vendorBills: vendorBills.deletedCount,
      invoices: invoices.deletedCount,
      transactions: transactions.deletedCount,
      creditTransactions: creditTransactions.deletedCount,
      subscriptionTransactions: subscriptionTransactions.deletedCount,
      settlements: settlements.deletedCount,
      withdrawals: withdrawals.deletedCount,
      platformEarnings: platformEarnings.deletedCount,
      reviews: reviews.deletedCount
    };

    console.warn(`[DEV RESET] Super admin ${req.admin?.email || req.admin?._id || req.user?.id} cleared booking and finance test data.`);

    return res.status(200).json({
      success: true,
      message: 'Booking and payment-flow data has been cleared. Accounts, services, and settings were kept.',
      deleted,
      walletsReset: {
        users: users.modifiedCount,
        vendors: vendors.modifiedCount,
        workers: workers.modifiedCount,
        shopOwners: shopOwners.modifiedCount
      }
    });
  } catch (error) {
    console.error('Developer data reset failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to clear development data.' });
  }
};
