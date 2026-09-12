const Settings = require('../models/Settings');

/**
 * ₹ value of 1 vendor wallet Credit (wallet.credits) — admin-editable via
 * Settings.walletCreditValue (Admin Settings page). Every place that converts between ₹ and
 * Credits (job commission, admin incentives, credit-package purchase display, booking-acceptance
 * fees, min-wallet-balance checks) must go through this instead of hardcoding "10", so changing
 * the rate in one place takes effect everywhere consistently.
 */
const getWalletCreditValue = async () => {
  const settings = await Settings.findOne({ type: 'global' }).select('walletCreditValue').lean();
  return (settings && settings.walletCreditValue > 0) ? settings.walletCreditValue : 10;
};

const rupeesToCredits = async (rupees) => {
  const rate = await getWalletCreditValue();
  return rupees / rate;
};

const creditsToRupees = async (credits) => {
  const rate = await getWalletCreditValue();
  return credits * rate;
};

module.exports = { getWalletCreditValue, rupeesToCredits, creditsToRupees };
