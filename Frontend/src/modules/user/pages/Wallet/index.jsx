import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiLoader, FiX, FiGift, FiPlus, FiMinus, FiRotateCcw, FiArrowDownLeft, FiArrowUpRight, FiAlertTriangle, FiInbox } from 'react-icons/fi';
import { MdAccountBalanceWallet } from 'react-icons/md';
import { toast } from 'react-hot-toast';
import { walletService } from '../../../../services/walletService';
import { voucherService } from '../../../../services/voucherService';
import { bookingService } from '../../../../services/bookingService';
import LogoLoader from '../../../../components/common/LogoLoader';
import NotificationBell from '../../components/common/NotificationBell';
import { themeColors } from '../../../../theme';
import { apiCache } from '../../../../utils/apiCache';

const TX_CACHE_KEY = 'user:wallet:transactions';

/**
 * Frontend safety-net: strips any leftover internal accounting jargon from
 * transaction descriptions so the customer never sees vendor/admin terms.
 */
const sanitizeDescription = (desc) => {
  if (!desc) return 'Transaction';
  let s = desc;
  // Remove parenthesized internal breakdowns like "(Cash collected: ₹500, Vendor Profit: ₹400)"
  s = s.replace(/\s*\((?:Cash collected|Vendor Profit|Admin Due|Admin|Vendor)[^)]*\)/gi, '');
  // Rewrite COD / collection jargon
  s = s.replace(/COD\s*Admin\s*Due\s*of\s*₹[\d,.]+\s*(recorded\s*)?/gi, 'Payment ');
  s = s.replace(/Online payment collection of ₹[\d,.]+\s*(recorded\s*)?/gi, 'Payment ');
  // Strip standalone internal terms
  s = s.replace(/\b(Vendor\s*Profit|Admin\s*Due|Vendor\s*Share|Admin\s*Commission|Company\s*Revenue|Platform\s*Fee|Admin\s*Incentive|Admin\s*Credit|Admin\s*Debit|Admin\s*adjustment)[:\s]*/gi, '');
  // Friendlier status suffixes
  s = s.replace(/\(cancelled\)/gi, '(Booking cancelled)');
  s = s.replace(/\(no_vendors\)/gi, '(No service provider found)');
  return s.replace(/\s{2,}/g, ' ').trim() || 'Transaction';
};

/** Customer-friendly type labels */
const friendlyTypeLabel = (type) => {
  const map = {
    credit: 'Credit',
    debit: 'Debit',
    refund: 'Refunded',
    payment: 'Payment',
    penalty: 'Penalty',
    topup: 'Top-up',
    referral: 'Referral',
    cashback: 'Cashback',
    cash_collected: 'Payment',
    online_collection: 'Payment',
    earnings_credit: 'Credit',
    commission: 'Payment',
    settlement: 'Payment',
  };
  return map[type] || type;
};

const CREDIT_TYPES = ['credit', 'refund', 'topup', 'referral', 'cashback', 'cash_collected', 'online_collection'];
const PENALTY_TYPES = ['penalty', 'fine', 'cancellation_fee'];

const getTxStyle = (type) => {
  if (PENALTY_TYPES.includes(type)) {
    return { Icon: FiAlertTriangle, sign: '-', text: 'text-amber-600', bg: 'bg-amber-50', ring: 'border-amber-100' };
  }
  if (CREDIT_TYPES.includes(type)) {
    return { Icon: FiArrowDownLeft, sign: '+', text: 'text-emerald-600', bg: 'bg-emerald-50', ring: 'border-emerald-100' };
  }
  return { Icon: FiArrowUpRight, sign: '-', text: 'text-rose-600', bg: 'bg-rose-50', ring: 'border-rose-100' };
};

const dayLabel = (d) => {
  const date = new Date(d);
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(new Date()) - startOf(date)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};

const Wallet = () => {
  const navigate = useNavigate();
  const [walletBalance, setWalletBalance] = useState(0);
  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);

  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [fetchingMore, setFetchingMore] = useState(false);
  const [showLoyaltyModal, setShowLoyaltyModal] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);
  const [loyaltyHistory, setLoyaltyHistory] = useState([]);
  const [bookings, setBookings] = useState([]);

  // Voucher Redemption states
  const [voucherCode, setVoucherCode] = useState('');
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    const loadWalletData = async () => {
      try {
        setLoading(true);
        const [balanceResponse, transactionsResponse, bookingsResponse] = await Promise.all([
          walletService.getBalance(),
          walletService.getTransactions(),
          bookingService.getUserBookings()
        ]);

        if (balanceResponse.success) {
          setWalletBalance(balanceResponse.data.balance || 0);
          setLoyaltyPoints(balanceResponse.data.loyaltyPoints || 0);

          // Update profile cache with fresh wallet values
          const profile = apiCache.getStale('user:profile');
          if (profile) {
            profile.walletBalance = balanceResponse.data.balance || 0;
            profile.loyaltyPoints = balanceResponse.data.loyaltyPoints || 0;
            apiCache.set('user:profile', profile, 60);
          }
        }

        if (transactionsResponse.success) {
          const freshTx = transactionsResponse.data || [];
          setTransactions(freshTx);
          setHasMore(freshTx.length === 10);
          setPage(1); // reset to page 1 on fresh load
          apiCache.set(TX_CACHE_KEY, freshTx, 30); // Cache transactions 30s
        }

        if (bookingsResponse && bookingsResponse.success) {
          const userBookings = bookingsResponse.data || [];
          setBookings(userBookings);

          // Construct Loyalty History Ledger
          const history = [];
          userBookings.forEach(booking => {
            // 1. Earned Loyalty Points upon booking completion
            if (booking.loyaltyPointsEarned > 0) {
              history.push({
                id: `earn-${booking._id || booking.id}`,
                type: 'earn',
                amount: booking.loyaltyPointsEarned,
                description: `Earned from completing booking #${booking.bookingNumber}`,
                date: booking.completedAt || booking.updatedAt || booking.createdAt,
                bookingNumber: booking.bookingNumber,
                serviceName: booking.serviceName
              });
            }

            // 2. Redeemed Loyalty Points during checkout
            if (booking.loyaltyPointsRedeemed > 0) {
              history.push({
                id: `redeem-${booking._id || booking.id}`,
                type: 'redeem',
                amount: booking.loyaltyPointsRedeemed,
                description: `Redeemed at checkout for booking #${booking.bookingNumber}`,
                date: booking.createdAt,
                bookingNumber: booking.bookingNumber,
                serviceName: booking.serviceName
              });
            }

            // 3. Refunded Loyalty Points on cancellation
            if (booking.loyaltyPointsRefunded && booking.loyaltyPointsRedeemed > 0) {
              history.push({
                id: `refund-${booking._id || booking.id}`,
                type: 'refund',
                amount: booking.loyaltyPointsRedeemed,
                description: `Refunded for cancelled booking #${booking.bookingNumber}`,
                date: booking.updatedAt || booking.createdAt,
                bookingNumber: booking.bookingNumber,
                serviceName: booking.serviceName
              });
            }
          });

          // Sort by date descending
          history.sort((a, b) => new Date(b.date) - new Date(a.date));
          setLoyaltyHistory(history);
        }
      } catch (error) {
        toast.error('Failed to load wallet and loyalty details');
      } finally {
        setLoading(false);
      }
    };

    loadWalletData();
  }, []);

  const loadMoreTransactions = async () => {
    if (fetchingMore || !hasMore) return;
    setFetchingMore(true);
    try {
      const nextPage = page + 1;
      const response = await walletService.getTransactions({ page: nextPage, limit: 10 });
      if (response.success) {
        const nextTx = response.data || [];
        setTransactions(prev => [...prev, ...nextTx]);
        setPage(nextPage);
        setHasMore(nextTx.length === 10);
      } else {
        toast.error('Failed to load more transactions');
      }
    } catch (err) {
      toast.error('Failed to load more transactions');
    } finally {
      setFetchingMore(false);
    }
  };

  const handleRedeemVoucher = async (e) => {
    e.preventDefault();
    if (!voucherCode.trim()) {
      toast.error('Please enter a voucher code');
      return;
    }

    setClaiming(true);
    try {
      const response = await voucherService.redeemVoucher(
        voucherCode.trim().toUpperCase()
      );

      if (response.success && response.data?.type === 'wallet') {
        toast.success(response.message || `₹${response.data.value} added to your wallet balance!`);
        setVoucherCode('');

        // Reload wallet balance and transactions
        const [balanceResponse, transactionsResponse] = await Promise.all([
          walletService.getBalance(),
          walletService.getTransactions()
        ]);
        if (balanceResponse.success) {
          setWalletBalance(balanceResponse.data.balance || 0);
          setLoyaltyPoints(balanceResponse.data.loyaltyPoints || 0);
        }
        if (transactionsResponse.success) {
          setTransactions(transactionsResponse.data || []);
        }
      } else if (response.success) {
        toast.success('Discount voucher claimed successfully! You can use it at checkout.');
        setVoucherCode('');
      } else {
        toast.error(response.message || 'Failed to redeem voucher');
      }
    } catch (error) {
      toast.error(error.message || 'Invalid or expired gift voucher code');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="min-h-screen pb-20 relative" style={{ backgroundColor: 'var(--background)' }}>
      {/* Refined Premium Background */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        {/* Elegant Dot Grid Pattern */}
        <div className="absolute inset-0 opacity-[0.02]"
          style={{
            backgroundImage: `radial-gradient(${themeColors?.brand?.teal || '#B33A35'} 0.8px, transparent 0.8px)`,
            backgroundSize: '32px 32px'
          }}
        />
      </div>

      <div className="relative z-10">
        {/* Modern Glassmorphism Header */}
        <header className="sticky top-0 z-40 backdrop-blur-xl border-b px-4 py-4 w-full" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
          <div className="max-w-[1360px] mx-auto px-0 md:px-4 lg:px-8 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="w-9 h-9 md:w-10 md:h-10 rounded-md flex items-center justify-center shadow-sm border cursor-pointer transition-colors"
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              >
                <FiArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-xl md:text-2xl font-extrabold tracking-tight" style={{ color: 'var(--text-primary)' }}>Wallet</h1>
            </div>
            <div className="flex items-center gap-3">
              {/* Wallet Balance Quick Display */}
              <div className="flex items-center gap-1.5 px-3 h-9 bg-[#01245d]/10 border border-[#01245d]/20 rounded-md text-[#01245d] font-extrabold text-xs">
                <MdAccountBalanceWallet className="w-4 h-4" />
                <span>₹{walletBalance.toLocaleString('en-IN')}</span>
              </div>
              <NotificationBell />
            </div>
          </div>
        </header>

        <main className="max-w-[1360px] mx-auto px-3 md:px-8 lg:px-12 py-3 md:py-6">

          {/* Main Cards Block */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            {/* Wallet Balance Card */}
            <div
              className="rounded-xl p-3.5 text-white shadow-sm relative overflow-hidden flex items-center justify-between"
              style={{ background: 'linear-gradient(135deg, #0f766e 0%, #115e59 100%)' }}
            >
              <div className="relative z-10 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-xl shrink-0">
                  <MdAccountBalanceWallet className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="text-teal-200 text-[10px] font-extrabold uppercase tracking-widest mb-0.5">
                    Wallet Balance
                  </p>
                  <h2 className="text-xl font-black text-white flex items-baseline gap-1">
                    ₹{walletBalance.toLocaleString('en-IN')}
                  </h2>
                  <p className="text-[9px] text-teal-200 font-semibold mt-0.5">
                    Apply at checkout on your next booking
                  </p>
                </div>
              </div>
              <span className="text-[9px] bg-white/15 px-2.5 py-1 rounded-lg text-teal-100 font-extrabold uppercase tracking-wider shrink-0">
                Active
              </span>
            </div>

            {/* Compact Loyalty Points Card */}
            <div
              onClick={() => setShowLoyaltyModal(true)}
              className="rounded-xl p-3.5 text-white shadow-sm relative overflow-hidden cursor-pointer hover:scale-[1.01] active:scale-[0.99] transition-all group flex items-center justify-between"
              style={{ backgroundColor: '#01245d' }}
            >
              <div className="relative z-10 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-lg shrink-0">
                  🎁
                </div>
                <div>
                  <p className="text-blue-200 text-[10px] font-extrabold uppercase tracking-widest mb-0.5">Loyalty Points</p>
                  <h2 className="text-xl font-black text-white flex items-baseline gap-1">
                    {loyaltyPoints.toLocaleString('en-IN')} <span className="text-[10px] font-medium text-blue-200">pts</span>
                  </h2>
                  <p className="text-[9px] text-blue-300 font-semibold mt-0.5">1 point = ₹1 discount at checkout</p>
                </div>
              </div>
              <span className="text-[9px] bg-white/15 px-2.5 py-1 rounded-lg text-blue-100 font-extrabold uppercase tracking-wider group-hover:bg-white/25 transition-colors shrink-0">History →</span>
            </div>
          </div>

          {/* Redeem Gift Card / Voucher Card */}
          <div className="rounded-xl p-3 mb-4 border shadow-xs relative overflow-hidden" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <h3 className="text-[10px] font-extrabold uppercase tracking-widest mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
              <span>🎁</span> Redeem Voucher
            </h3>
            <form onSubmit={handleRedeemVoucher} className="flex gap-2">
               <input
                type="text"
                placeholder="Enter Voucher Code"
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                disabled={claiming}
                className="flex-1 min-w-0 h-11 px-3 border rounded-lg text-xs font-bold placeholder:text-gray-400 focus:outline-hidden transition-all uppercase"
                style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              />
              <button
                type="submit"
                disabled={claiming || !voucherCode.trim()}
                className="px-5 h-11 text-white font-extrabold text-xs uppercase tracking-wider rounded-lg transition-all shadow-xs shrink-0 cursor-pointer active:scale-95 flex items-center justify-center"
                style={{ backgroundColor: '#01245d' }}
              >
                {claiming ? 'Claiming...' : 'Claim'}
              </button>
            </form>
          </div>

          {/* Recent Transactions List */}
          <div>
            <div className="flex items-baseline justify-between mb-3">
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Wallet Transactions</h3>
              <span className="text-[10px] font-semibold" style={{ color: 'var(--text-secondary)' }}>Money in &amp; out of your wallet</span>
            </div>
            <div className="space-y-2">
              {loading ? (
                <div className="text-center py-20">
                  <LogoLoader fullScreen={false} />
                  <p className="text-sm mt-4" style={{ color: 'var(--text-secondary)' }}>Loading transactions...</p>
                </div>
              ) : transactions.length === 0 ? (
                <div className="text-center py-12 rounded-xl border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                  <div className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center" style={{ backgroundColor: 'var(--background)' }}>
                    <FiInbox className="w-6 h-6" style={{ color: 'var(--text-secondary)' }} />
                  </div>
                  <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>No wallet activity yet</p>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>Wallet payments and refunds will appear here.</p>
                </div>
              ) : (
                transactions.map((item, index) => {
                  const style = getTxStyle(item.type);
                  const Icon = style.Icon;
                  const prev = transactions[index - 1];
                  const showDay = !prev || dayLabel(prev.date) !== dayLabel(item.date);
                  const time = new Date(item.date).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

                  return (
                    <React.Fragment key={item.id || index}>
                      {showDay && (
                        <p className="text-[10px] font-extrabold uppercase tracking-widest pt-2 pb-0.5 px-1" style={{ color: 'var(--text-secondary)' }}>
                          {dayLabel(item.date)}
                        </p>
                      )}
                      <div
                        onClick={() => setSelectedTx(item)}
                        className="flex items-center justify-between p-3.5 border rounded-xl shadow-xs cursor-pointer active:scale-[0.99] hover:shadow-sm transition-all"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
                      >
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 border ${style.bg} ${style.ring}`}>
                            <Icon className={`w-[18px] h-[18px] ${style.text}`} />
                          </div>
                          <div className="flex-1 min-w-0 pr-2">
                            <p className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                              {sanitizeDescription(item.description || item.title)}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wide ${style.bg} ${style.text}`}>
                                {friendlyTypeLabel(item.type)}
                              </span>
                              <p className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>{time}</p>
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-sm font-black tabular-nums ${style.text}`}>
                            {style.sign}₹{Number(item.amount || 0).toLocaleString('en-IN')}
                          </p>
                          {item.balanceAfter > 0 && (
                            <p className="text-[10px] font-medium mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                              Bal ₹{Number(item.balanceAfter).toLocaleString('en-IN')}
                            </p>
                          )}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })
              )}

              {/* Load More Button */}
              {hasMore && transactions.length > 0 && (
                <div className="pt-2 text-center">
                  <button
                    onClick={loadMoreTransactions}
                    disabled={fetchingMore}
                    className="w-full py-3 rounded-xl text-xs font-bold border active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                  >
                    {fetchingMore ? (
                      <>
                        <FiLoader className="w-4 h-4 animate-spin" style={{ color: 'var(--text-secondary)' }} />
                        <span>Loading...</span>
                      </>
                    ) : (
                      <span>Load More Transactions</span>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      {/* Loyalty Points History Modal */}
      {showLoyaltyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl border border-gray-100 flex flex-col max-h-[85vh] animate-slideUp">
            {/* Modal Header */}
            <div className="px-6 py-5 text-white flex items-center justify-between" style={{ backgroundColor: '#01245d' }}>
              <div className="flex items-center gap-3">
                <span className="text-2xl">🎁</span>
                <div>
                  <h3 className="font-extrabold text-lg leading-tight">Loyalty Points History</h3>
                  <p className="text-xs text-blue-200 mt-0.5">Current Balance: <strong className="text-white text-sm">{loyaltyPoints}</strong> points</p>
                </div>
              </div>
              <button
                onClick={() => setShowLoyaltyModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 transition-all flex items-center justify-center"
              >
                <FiX className="w-5 h-5 text-white" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {loyaltyHistory.length === 0 ? (
                <div className="text-center py-16">
                  <div className="w-16 h-16 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-4">
                    <FiGift className="w-8 h-8 text-emerald-600" />
                  </div>
                  <p className="text-sm font-semibold text-gray-800">No loyalty history found</p>
                  <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto">Complete services to earn loyalty points which can be redeemed at checkout.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {loyaltyHistory.map((item) => {
                    const isCredit = item.type === 'earn' || item.type === 'refund';
                    const amountSign = isCredit ? '+' : '-';
                    const amountColor = isCredit ? 'text-green-600' : 'text-amber-600';
                    const badgeBg = isCredit ? 'bg-green-50' : 'bg-amber-50';

                    const itemDate = new Date(item.date).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit'
                    });

                    return (
                      <div
                        key={item.id}
                        className="p-4 bg-gray-50 border border-gray-100 rounded-2xl flex items-start gap-3 hover:border-gray-250 transition-colors"
                      >
                        <div className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center ${badgeBg} ${amountColor}`}>
                          {item.type === 'earn' && <FiPlus className="w-4 h-4" />}
                          {item.type === 'redeem' && <FiMinus className="w-4 h-4" />}
                          {item.type === 'refund' && <FiRotateCcw className="w-4 h-4" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-gray-900 leading-snug">
                            {item.description}
                          </p>
                          {item.serviceName && (
                            <p className="text-xs text-gray-600 mt-1 font-medium italic">
                              Service: {item.serviceName}
                            </p>
                          )}
                          <p className="text-[10px] text-gray-400 mt-1 font-medium">
                            {itemDate}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-base font-extrabold ${amountColor}`}>
                            {amountSign}{item.amount}
                          </p>
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${badgeBg} ${amountColor}`}>
                            {item.type}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end">
              <button
                onClick={() => setShowLoyaltyModal(false)}
                className="px-5 py-2.5 bg-black hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm active:scale-95 transition-all"
              >
                Close Ledger
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Details Modal */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl border flex flex-col animate-slideUp" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            {/* Modal Header */}
            <div className="px-4 py-3 text-white flex items-center justify-between" style={{ backgroundColor: '#01245d' }}>
              <div className="flex items-center gap-2">
                <span className="text-xl">📄</span>
                <div>
                  <h3 className="font-extrabold text-sm leading-tight">Transaction Details</h3>
                  <p className="text-[10px] text-blue-200 opacity-90">Full information & reference</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
              >
                <FiX className="w-4 h-4 text-white" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-3.5 space-y-2.5 max-h-[75vh] overflow-y-auto">
              <div className="text-center p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                <span className="text-[10px] uppercase tracking-wider font-bold block mb-0.5" style={{ color: 'var(--text-muted)' }}>Amount</span>
                <span className={`text-2xl font-black ${['credit', 'refund', 'topup', 'referral', 'cashback', 'cash_collected'].includes(selectedTx.type) ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {['payment', 'debit', 'withdrawal', 'penalty', 'fine'].includes(selectedTx.type) ? '-' : '+'}₹{selectedTx.amount?.toLocaleString('en-IN')}
                </span>
                <div className="mt-1">
                  <span className="inline-block px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border" style={{ backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)', borderColor: 'var(--border)' }}>
                    {friendlyTypeLabel(selectedTx.type)}
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <label className="text-[9.5px] font-bold uppercase tracking-wider block mb-0.5" style={{ color: 'var(--text-muted)' }}>Description / Title</label>
                  <p className="font-semibold leading-snug p-2.5 rounded-xl border text-[11.5px] whitespace-pre-wrap" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}>
                    {sanitizeDescription(selectedTx.description || selectedTx.title)}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                    <label className="text-[9.5px] font-bold uppercase tracking-wider block mb-0.5" style={{ color: 'var(--text-muted)' }}>Date & Time</label>
                    <p className="font-bold text-[11px]" style={{ color: 'var(--text-primary)' }}>
                      {new Date(selectedTx.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </p>
                  </div>

                </div>

                {selectedTx._id && (
                  <div className="p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                    <label className="text-[9.5px] font-bold uppercase tracking-wider block mb-0.5" style={{ color: 'var(--text-muted)' }}>Transaction ID</label>
                    <p className="font-mono text-[10px] break-all font-medium" style={{ color: 'var(--text-secondary)' }}>{selectedTx._id}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3 border-t flex justify-end" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="px-4 py-1.5 bg-brand hover:brightness-110 text-white rounded-lg text-xs font-bold uppercase tracking-wider shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Wallet;
