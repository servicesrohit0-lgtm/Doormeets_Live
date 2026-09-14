import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowUp, FiArrowDown, FiClock, FiCheckCircle, FiXCircle, FiSend, FiX, FiChevronDown, FiChevronUp, FiBriefcase, FiTrendingUp, FiInbox } from 'react-icons/fi';
import { FaRupeeSign } from 'react-icons/fa';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import api from '../../../../services/api';
import { toast } from 'react-hot-toast';

const TXN_META = {
  earnings_credit: { icon: FiArrowUp, color: '#16A34A', bg: '#DCFCE7', label: 'Job Earning', sign: '+' },
  worker_payment: { icon: FiArrowUp, color: '#16A34A', bg: '#DCFCE7', label: 'Payment Credited', sign: '+' },
  withdrawal: { icon: FiArrowDown, color: '#7C3AED', bg: '#EDE9FE', label: 'Withdrawal Payout', sign: '-' },
  default: { icon: FaRupeeSign, color: '#64748B', bg: '#F1F5F9', label: 'Transaction', sign: '' }
};

const getTxnMeta = (txn) => TXN_META[txn.type] || TXN_META.default;

const STATUS_META = {
  approved: { color: '#16A34A', bg: '#F0FDF4', border: '#BBF7D0', icon: FiCheckCircle },
  completed: { color: '#16A34A', bg: '#F0FDF4', border: '#BBF7D0', icon: FiCheckCircle },
  rejected: { color: '#DC2626', bg: '#FEF2F2', border: '#FECACA', icon: FiXCircle },
  pending: { color: '#D97706', bg: '#FFFBEB', border: '#FDE68A', icon: FiClock }
};

const WorkerWallet = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState({
    balance: 0,
    totalWithdrawn: 0,
    name: '',
    creditRate: 10
  });
  const [transactions, setTransactions] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [expandedTxn, setExpandedTxn] = useState(null);
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [upiId, setUpiId] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const bgStyle = themeColors.backgroundGradient;

    if (html) html.style.background = bgStyle;
    if (body) body.style.background = bgStyle;
    if (root) root.style.background = bgStyle;

    return () => {
      if (html) html.style.background = '';
      if (body) body.style.background = '';
      if (root) root.style.background = '';
    };
  }, []);

  useEffect(() => {
    loadWalletData();
  }, []);

  const loadWalletData = async () => {
    try {
      setLoading(true);
      const [walletRes, txnRes, withdrawRes] = await Promise.all([
        api.get('/workers/wallet'),
        api.get('/workers/wallet/transactions'),
        api.get('/workers/wallet/withdrawals')
      ]);

      if (walletRes.data?.success) {
        setWallet(walletRes.data.data);
      }

      if (txnRes.data?.success) {
        setTransactions(txnRes.data.data || []);
      }

      if (withdrawRes.data?.success) {
        setWithdrawals(withdrawRes.data.data || []);
      }
    } catch (error) {
      console.error('Error loading worker wallet:', error);
      toast.error('Failed to load wallet data');
    } finally {
      setLoading(false);
    }
  };

  const handleWithdrawSubmit = async (e) => {
    e.preventDefault();
    if (!withdrawAmount || isNaN(withdrawAmount) || parseFloat(withdrawAmount) <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }

    if (parseFloat(withdrawAmount) > wallet.balance) {
      toast.error('Insufficient balance');
      return;
    }

    if (!upiId) {
      toast.error('UPI ID is required');
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await api.post('/workers/wallet/withdraw', {
        amount: parseFloat(withdrawAmount),
        bankDetails: { upiId },
        notes
      });

      if (response.data.success) {
        toast.success('Payout request submitted successfully!');
        setIsWithdrawModalOpen(false);
        setWithdrawAmount('');
        setUpiId('');
        setNotes('');
        loadWalletData();
      }
    } catch (error) {
      console.error('Withdrawal error:', error);
      toast.error(error.response?.data?.message || 'Failed to submit withdrawal request');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatDate = (dateStr) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  // Lifetime earned = whatever's currently sitting in the wallet plus whatever's already been
  // paid out — a simple, always-consistent derivation instead of tracking a third counter.
  const totalEarned = (Number(wallet.balance) || 0) + (Number(wallet.totalWithdrawn) || 0);
  const pendingWithdrawals = withdrawals.filter(w => w.status === 'pending');

  // Every ₹ figure on this page reads in Credits instead, matching the vendor Wallet page — a
  // worker has no separate credits ledger, just a plain ₹ wallet.balance, so this is purely a
  // display conversion using the same admin-configurable ₹-per-Credit rate. The actual Withdrawal
  // Payout form below is left in ₹ deliberately: it's a real bank/UPI transfer amount the worker
  // types in and the backend validates/pays out in rupees, not a spendable Credits balance.
  const creditRate = wallet.creditRate || 10;
  const toCredits = (rupees) => {
    const c = (Number(rupees) || 0) / creditRate;
    return Number.isInteger(c) ? c : parseFloat(c.toFixed(2));
  };

  if (loading) {
    return (
      <div className="min-h-screen pb-24" style={{ background: themeColors.backgroundGradient }}>
        <Header title="My Wallet" />
        <main className="px-4 py-6 space-y-5 animate-pulse">
          <div className="rounded-[1.75rem] h-44 bg-white/40" />
          <div className="grid grid-cols-2 gap-3">
            <div className="h-16 bg-white/60 rounded-2xl" />
            <div className="h-16 bg-white/60 rounded-2xl" />
          </div>
          <div className="h-4 w-32 bg-white/60 rounded" />
          {[1, 2, 3].map(i => <div key={i} className="h-16 bg-white/60 rounded-2xl" />)}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24" style={{ background: themeColors.backgroundGradient }}>
      <Header title="My Wallet" />

      <main className="px-4 py-6">
        {/* Balance Hero Card */}
        <div
          className="rounded-[1.75rem] p-6 shadow-xl relative overflow-hidden mb-5 text-white border border-white/10"
          style={{
            background: 'linear-gradient(135deg, #4338CA 0%, #7C3AED 55%, #A855F7 100%)',
            boxShadow: '0 18px 36px rgba(79, 70, 229, 0.28)',
          }}
        >
          <div className="absolute -top-8 -right-8 w-40 h-40 bg-white/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-28 h-28 bg-white/5 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10">
            <div className="flex justify-between items-start mb-5">
              <div>
                <p className="text-indigo-200 text-[11px] font-bold uppercase tracking-wider mb-1.5">Available Balance</p>
                <div className="flex items-baseline gap-1.5">
                  <p className="text-4xl font-black tracking-tight">{toCredits(wallet.balance).toLocaleString('en-IN')}</p>
                  <span className="text-sm font-bold text-indigo-200">Credits</span>
                </div>
              </div>
              <div className="bg-white/15 p-2.5 rounded-2xl border border-white/15 backdrop-blur-sm">
                <FaRupeeSign className="w-5 h-5 text-white" />
              </div>
            </div>

            {/* Quick stats strip */}
            <div className="grid grid-cols-2 gap-2.5 mb-5">
              <div className="bg-white/10 rounded-2xl px-3.5 py-2.5 border border-white/10 backdrop-blur-sm">
                <div className="flex items-center gap-1.5 text-indigo-200 mb-0.5">
                  <FiTrendingUp className="w-3 h-3" />
                  <span className="text-[9px] font-bold uppercase tracking-wide">Total Earned</span>
                </div>
                <p className="text-sm font-bold text-white">{toCredits(totalEarned).toLocaleString('en-IN')} Credits</p>
              </div>
              <div className="bg-white/10 rounded-2xl px-3.5 py-2.5 border border-white/10 backdrop-blur-sm">
                <div className="flex items-center gap-1.5 text-indigo-200 mb-0.5">
                  <FiSend className="w-3 h-3" />
                  <span className="text-[9px] font-bold uppercase tracking-wide">Withdrawn</span>
                </div>
                <p className="text-sm font-bold text-white">{toCredits(wallet.totalWithdrawn).toLocaleString('en-IN')} Credits</p>
              </div>
            </div>

            {wallet.balance > 0 ? (
              <button
                onClick={() => setIsWithdrawModalOpen(true)}
                className="w-full bg-white text-indigo-700 py-3.5 rounded-xl font-bold text-sm active:scale-95 transition-all shadow-md flex items-center justify-center gap-2"
              >
                <FiSend className="w-4 h-4" />
                Request Withdrawal Payout
              </button>
            ) : (
              <div className="w-full bg-white/10 text-white/80 py-3.5 rounded-xl font-bold text-sm text-center border border-white/10">
                No Balance Available Yet
              </div>
            )}

            {pendingWithdrawals.length > 0 && (
              <p className="text-[10px] text-indigo-200 text-center mt-2.5 font-medium">
                {pendingWithdrawals.length} withdrawal request{pendingWithdrawals.length > 1 ? 's' : ''} pending review
              </p>
            )}
          </div>
        </div>

        {/* Cash-vs-online note — quietly explains why some jobs never show up here */}
        <div className="flex items-start gap-2.5 bg-blue-50 border border-blue-100 rounded-2xl px-3.5 py-3 mb-6">
          <FiBriefcase className="w-4 h-4 text-blue-500 flex-shrink-0 mt-0.5" />
          <p className="text-[11px] text-blue-700 leading-snug font-medium">
            Cash you collect from a customer is credited here automatically. Online-paid jobs go straight to your vendor — ask them for those earnings.
          </p>
        </div>

        {/* Withdrawal Requests */}
        <div className="mb-6">
          <h3 className="font-bold text-gray-800 mb-3 px-1 text-sm">Withdrawal Requests</h3>
          {withdrawals.length === 0 ? (
            <div className="bg-white rounded-2xl p-6 text-center shadow-sm border border-gray-100/50">
              <p className="text-xs text-gray-500 font-semibold">No payout requests submitted yet.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {withdrawals.map((req) => {
                const meta = STATUS_META[req.status] || STATUS_META.pending;
                const StatusIcon = meta.icon;
                return (
                  <div key={req._id} className="bg-white rounded-2xl p-3.5 shadow-sm border border-gray-100 flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                      style={{ background: meta.bg, color: meta.color }}
                    >
                      <StatusIcon className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 text-sm">{toCredits(req.amount).toLocaleString('en-IN')} Credits</p>
                      <p className="text-[10px] text-gray-500 font-medium mt-0.5">Requested on {formatDate(req.createdAt)}</p>
                    </div>
                    <span
                      className="text-[10px] font-bold px-2.5 py-1 rounded-full border flex-shrink-0"
                      style={{ color: meta.color, background: meta.bg, borderColor: meta.border }}
                    >
                      {req.status?.toUpperCase()}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Transaction History */}
        <div>
          <h3 className="font-bold text-gray-800 mb-3 px-1 text-sm">Transaction History</h3>
          {transactions.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 text-center shadow-sm border border-gray-100/50">
              <FiInbox className="w-10 h-10 mx-auto mb-3 text-gray-300" />
              <p className="text-gray-600 font-bold text-sm mb-1">No transactions yet</p>
              <p className="text-xs text-gray-500">Cash earnings from completed jobs will show up here.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {transactions.map((txn) => {
                const meta = getTxnMeta(txn);
                const Icon = meta.icon;
                const isExpanded = expandedTxn === txn._id;
                const booking = txn.bookingId;
                return (
                  <div
                    key={txn._id}
                    onClick={() => setExpandedTxn(isExpanded ? null : txn._id)}
                    className="bg-white rounded-2xl p-3.5 shadow-sm border border-gray-100 cursor-pointer active:scale-[0.99] transition-transform"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                        style={{ background: meta.bg, color: meta.color }}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-bold text-gray-900 text-sm truncate">{meta.label}</p>
                          <p className="font-bold text-sm flex-shrink-0" style={{ color: meta.color }}>
                            {meta.sign}{toCredits(Math.abs(txn.amount)).toLocaleString('en-IN')} Credits
                          </p>
                        </div>
                        <p className="text-[11px] text-gray-500 truncate mt-0.5">{txn.description}</p>
                        <p className="text-[10px] text-gray-400 font-medium mt-1">{formatDate(txn.createdAt)}</p>
                      </div>
                      <div className="text-gray-300 flex-shrink-0">
                        {isExpanded ? <FiChevronUp className="w-4 h-4" /> : <FiChevronDown className="w-4 h-4" />}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-gray-100 bg-gray-50 -mx-3.5 -mb-3.5 px-3.5 py-3 rounded-b-2xl space-y-1.5">
                        {booking ? (
                          <>
                            <p className="text-xs"><span className="text-gray-500">Booking:</span> <span className="font-semibold text-gray-900">{booking.bookingNumber}</span></p>
                            {booking.serviceName && (
                              <p className="text-xs"><span className="text-gray-500">Service:</span> <span className="font-semibold text-gray-900">{booking.serviceName}</span></p>
                            )}
                            {booking.paymentMethod && (
                              <p className="text-xs"><span className="text-gray-500">Payment:</span> <span className="font-semibold text-gray-900 capitalize">{booking.paymentMethod}</span></p>
                            )}
                          </>
                        ) : (
                          <p className="text-xs text-gray-500">No linked booking for this entry.</p>
                        )}
                        <p className="text-xs"><span className="text-gray-500">Status:</span> <span className="font-semibold text-green-600 capitalize">{txn.status}</span></p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Payout Withdrawal Form Modal */}
      {isWithdrawModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setIsWithdrawModalOpen(false)} />
          <div className="bg-white w-full max-w-sm rounded-[24px] shadow-2xl relative z-10 overflow-hidden p-6 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-gray-900">Request Payout</h3>
              <button onClick={() => setIsWithdrawModalOpen(false)} className="p-1 rounded-full hover:bg-gray-100 text-gray-400">
                <FiX className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase block mb-1">Available Balance: ₹{wallet.balance}</label>
                <input
                  type="number"
                  placeholder="Enter payout amount"
                  required
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-indigo-500 font-bold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-500 uppercase block mb-1">UPI ID (Google Pay / PhonePe / Paytm)</label>
                <input
                  type="text"
                  placeholder="e.g. name@upi"
                  required
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-indigo-500 font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-500 uppercase block mb-1">Notes (Optional)</label>
                <textarea
                  placeholder="Add any request notes here..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-indigo-500 text-sm"
                  rows={2}
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 rounded-xl shadow-lg active:scale-95 transition-all disabled:opacity-50"
              >
                {isSubmitting ? 'Submitting Request...' : 'Submit Request'}
              </button>
            </form>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  );
};

export default WorkerWallet;
