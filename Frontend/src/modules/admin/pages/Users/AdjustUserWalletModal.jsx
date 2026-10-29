import React, { useState } from 'react';
import { FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { adminUserService } from '../../../../services/adminUserService';
import useWalletLimit from '../../hooks/useWalletLimit';
import WalletLimitNote from '../../components/WalletLimitNote';

const rupees = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Credit or debit one customer's wallet (Admin > All Users > Adjust wallet).
 * Above the admin's money limit the server sends it for approval instead; api.js shows that toast.
 */
const AdjustUserWalletModal = ({ user, onClose, onDone }) => {
  const [type, setType] = useState('credit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const walletLimit = useWalletLimit(user._id);

  const balance = Number(user.wallet?.balance || 0);
  const num = Math.round((Number.parseFloat(amount) || 0) * 100) / 100;
  const after = type === 'debit' ? balance - num : balance + num;

  const submit = async (e) => {
    e.preventDefault();
    if (num <= 0) return toast.error('Enter an amount above ₹0.');
    if (type === 'debit' && num > balance) return toast.error(`The customer has only ${rupees(balance)} in the wallet.`);
    if (!reason.trim()) return toast.error('Please add a reason.');
    try {
      setSaving(true);
      const res = await adminUserService.adjustWallet(user._id, { type, amount: num, reason: reason.trim() });
      if (res.success) {
        toast.success(res.message || 'Wallet updated');
        onDone(res.data);
      }
    } catch (err) {
      // "sent for approval" is already shown by api.js; close the form so it is not sent twice
      if (err?.pendingApproval) { onClose(); return; }
      if (err?.limitReached) return; // the admin chose Cancel in the "limit reached" pop-up
      toast.error(err?.message || 'Failed to adjust the wallet');
    } finally {
      setSaving(false);
    }
  };

  const tab = (id, label) => (
    <button type="button" onClick={() => setType(id)}
      className={`flex-1 py-2 text-sm font-bold rounded-lg border ${type === id ? (id === 'credit' ? 'bg-green-600 border-green-600 text-white' : 'bg-red-600 border-red-600 text-white') : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50">
      <form onSubmit={submit} className="bg-white rounded-2xl w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
          <div>
            <h3 className="text-base font-bold text-gray-900">Adjust customer wallet</h3>
            <p className="text-xs text-gray-500">{user.name || 'Customer'} · {user.phone}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          <WalletLimitNote limit={walletLimit} />
          <div className="flex items-center justify-between rounded-lg bg-gray-50 border border-gray-100 px-3 py-2">
            <span className="text-sm text-gray-600">Current balance</span>
            <span className="text-base font-bold text-gray-900">{rupees(balance)}</span>
          </div>
          <div className="flex gap-2">{tab('credit', '+ Credit (add)')}{tab('debit', '− Debit (remove)')}</div>
          <label className="block">
            <span className="block text-sm font-semibold text-gray-700 mb-1">Amount (₹)</span>
            <input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-green-500/30" />
          </label>
          <label className="block">
            <span className="block text-sm font-semibold text-gray-700 mb-1">Reason (shown in the customer's history)</span>
            <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Refund for failed payment"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-green-500/30" />
          </label>
          {num > 0 && (
            <p className={`text-sm ${after < 0 ? 'text-red-600' : 'text-gray-600'}`}>
              Balance after: <b>{rupees(after)}</b>
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-60">{saving ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
};

export default AdjustUserWalletModal;
