import React from 'react';

const rs = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

/** One line for the Adjust wallet forms: "Your wallet limit: ₹110 left of ₹1,000 (overall)". */
const WalletLimitNote = ({ limit }) => {
  if (!limit) return null;
  return (
    <p className={`text-xs rounded-lg px-3 py-2 border ${limit.left > 0 ? 'bg-amber-50 border-amber-100 text-amber-800' : 'bg-red-50 border-red-100 text-red-700'}`}>
      Your wallet limit: <b>{rs(limit.left)}</b> left of {rs(limit.limit)} ({limit.periodLabel}). A bigger change goes to the Super Admin for approval.
    </p>
  );
};

export default WalletLimitNote;
