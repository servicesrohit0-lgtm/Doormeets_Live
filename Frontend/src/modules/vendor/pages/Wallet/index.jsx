import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowDown, FiArrowRight, FiCheckCircle, FiClock, FiPlusCircle, FiArrowUp, FiSend, FiAlertCircle, FiAward, FiChevronDown, FiChevronUp, FiUser, FiX, FiCheck, FiLock } from 'react-icons/fi';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import LogoLoader from '../../../../components/common/LogoLoader';
import vendorWalletService from '../../../../services/vendorWalletService';
import { getWorkerWithdrawals, approveWorkerWithdrawal, rejectWorkerWithdrawal } from '../../services/workerService';
import api from '../../../../services/api';
import { toast } from 'react-hot-toast';
import { motion } from 'framer-motion';
import { FaRupeeSign } from 'react-icons/fa';

// The instant-render cache key MUST be scoped per-vendor — it was previously a single shared
// 'vendor_wallet_cache' key, so logging in as a different vendor on the same browser/tab (very
// common when testing/demoing several accounts, or an admin checking a vendor's first login
// right after creating them) rendered the PREVIOUS vendor's cached balance for one frame before
// the real fetch below corrected it — e.g. flashing "100 Credits" if that's what the last-cached
// vendor happened to have.
const getWalletCacheKey = () => {
  try {
    const vd = JSON.parse(localStorage.getItem('vendorData') || '{}');
    const vendorId = vd.id || vd._id;
    return vendorId ? `vendor_wallet_cache_${vendorId}` : null;
  } catch {
    return null;
  }
};

const Wallet = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(() => {
    const key = getWalletCacheKey();
    return !(key && sessionStorage.getItem(key));
  });
  const [wallet, setWallet] = useState({
    credits: 0,
    availableBalance: 0,
    creditRate: 10,
    dues: 0,
    totalCashCollected: 0,
    totalSettled: 0,
    totalWithdrawn: 0,
    isBlocked: false,
    blockReason: '',
  });
  const [transactions, setTransactions] = useState([]);
  const [filter, setFilter] = useState('all');
  const [expandedTxn, setExpandedTxn] = useState(null);

  const [barChartData, setBarChartData] = useState([]);

  // Worker payout requests — a worker's withdrawal request routes here first, before admin.
  const [workerWithdrawals, setWorkerWithdrawals] = useState([]);
  const [processingWithdrawalId, setProcessingWithdrawalId] = useState(null);

  useLayoutEffect(() => {
    const bgStyle = themeColors.backgroundGradient;
    document.documentElement.style.background = bgStyle;
    document.body.style.background = bgStyle;
    return () => {
      document.documentElement.style.background = '';
      document.body.style.background = '';
    };
  }, []);

  useEffect(() => {
    // Load cached data instantly for 0ms render
    try {
      const key = getWalletCacheKey();
      const cached = key && sessionStorage.getItem(key);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.wallet) setWallet(parsed.wallet);
        if (parsed.barChartData) setBarChartData(parsed.barChartData);
        setLoading(false);
      }
    } catch (e) {}
    loadWalletData();
    loadWorkerWithdrawals();
  }, []);

  useEffect(() => {
    fetchTransactions();
  }, [filter]);

  const loadWorkerWithdrawals = async () => {
    try {
      const res = await getWorkerWithdrawals({ status: 'pending' });
      if (res.success) setWorkerWithdrawals(res.data || []);
    } catch (error) {
      console.error('Failed to load worker withdrawals', error);
    }
  };

  const handleApproveWithdrawal = async (id) => {
    if (!window.confirm('Approve this payout? The amount will be deducted from the worker\'s wallet.')) return;
    try {
      setProcessingWithdrawalId(id);
      const res = await approveWorkerWithdrawal(id);
      toast.success(res.message || 'Withdrawal approved');
      loadWorkerWithdrawals();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to approve withdrawal');
    } finally {
      setProcessingWithdrawalId(null);
    }
  };

  const handleRejectWithdrawal = async (id) => {
    const reason = window.prompt('Reason for rejecting this payout (optional):');
    if (reason === null) return;
    try {
      setProcessingWithdrawalId(id);
      await rejectWorkerWithdrawal(id, reason);
      toast.success('Withdrawal rejected');
      loadWorkerWithdrawals();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to reject withdrawal');
    } finally {
      setProcessingWithdrawalId(null);
    }
  };

  const fetchTransactions = async () => {
    try {
      const typeParam = filter === 'all' ? undefined : filter;
      
      const promises = [];
      if (filter !== 'credits_history') {
        promises.push(vendorWalletService.getTransactions({ type: typeParam }).catch(() => ({ success: false, data: [] })));
      } else {
        promises.push(Promise.resolve({ success: true, data: [] }));
      }

      if (filter === 'all' || filter === 'credits_history') {
        promises.push(api.get('/vendors/credits/history').catch(() => ({ data: { success: false, data: [] } })));
      } else {
        promises.push(Promise.resolve({ data: { success: true, data: [] } }));
      }

      const [res, creditRes] = await Promise.all(promises);

      let allTxns = [];
      if (res.success && res.data) {
        allTxns = [...allTxns, ...res.data];
      }

      if (creditRes?.data?.success && creditRes?.data?.data) {
        const formattedCredits = creditRes.data.data.map(c => ({
          _id: c._id,
          type: c.type === 'purchase' ? 'credit_purchase' : (c.type === 'lead_deduct' ? 'credit_deduct' : (c.type === 'refund' ? 'credit_refund' : 'credit_txn')),
          amount: c.amount,
          status: 'completed',
          createdAt: c.createdAt,
          description: c.description
        }));
        allTxns = [...allTxns, ...formattedCredits];
      }
      
      // Sort combined by date descending
      allTxns.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      
      setTransactions(allTxns);
    } catch (error) {
      console.error('Failed to fetch transactions', error);
    }
  };

  const loadWalletData = async () => {
    try {
      const cacheKey = getWalletCacheKey();
      const hasCache = !!(cacheKey && sessionStorage.getItem(cacheKey));
      if (!hasCache) setLoading(true);
      const [walletRes, analyticsRes] = await Promise.all([
        vendorWalletService.getWallet(),
        vendorWalletService.getEarningsAnalytics({ period: 'daily', filter: 'week' }).catch((err) => {
          console.error('Analytics Error:', err);
          return null;
        })
      ]);

      if (walletRes.success) {
        setWallet({
          credits: walletRes.data.credits !== undefined ? walletRes.data.credits : (walletRes.data.vendor?.wallet?.credits || 0),
          availableBalance: walletRes.data.availableBalance,
          creditRate: walletRes.data.creditRate,
          dues: walletRes.data.dues || 0,
          earnings: walletRes.data.earnings || 0,
          totalCashCollected: walletRes.data.totalCashCollected || 0,
          totalSettled: walletRes.data.totalSettled || 0,
          totalWithdrawn: walletRes.data.totalWithdrawn || 0,
          isBlocked: walletRes.data.vendor?.wallet?.isBlocked || false,
          blockReason: walletRes.data.vendor?.wallet?.blockReason || ''
        });
      }

      let finalChartData;

      if (analyticsRes?.success) {
        const rawChartData = analyticsRes.data.chartData || [];
        // Real ₹ earnings, not ÷10 "credits" — matches the balance card below, which now also
        // shows wallet.earnings directly instead of wallet.credits (a separate lead-unlock
        // currency that can diverge from real earnings whenever credits are bought or spent).
        const maxAmount = Math.max(...rawChartData.map(d => d.amount), 1);

        const last7Days = [];
        for (let i = 6; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          // format to local YYYY-MM-DD
          const dateStr = [
            d.getFullYear(),
            String(d.getMonth() + 1).padStart(2, '0'),
            String(d.getDate()).padStart(2, '0')
          ].join('-');

          const found = rawChartData.find(item => item.date === dateStr);
          const amountInRupees = found ? found.amount : 0;
          const dayInitial = d.toLocaleDateString('en-US', { weekday: 'short' }).charAt(0);

          last7Days.push({
            day: dayInitial,
            amount: amountInRupees,
            height: amountInRupees > 0 ? `${Math.max((amountInRupees / maxAmount) * 100, 5)}%` : '0%'
          });
        }
        setBarChartData(last7Days);
        finalChartData = last7Days;
      } else {
        // Fallback empty week
        const emptyWeek = Array(7).fill(0).map((_, i) => {
          const d = new Date();
          d.setDate(d.getDate() - (6 - i));
          return {
            day: d.toLocaleDateString('en-US', { weekday: 'short' }).charAt(0),
            amount: 0,
            height: '0%'
          };
        });
        setBarChartData(emptyWeek);
        finalChartData = emptyWeek;
      }
      // Save to session cache for instant next visit
      if (cacheKey) {
        sessionStorage.setItem(cacheKey, JSON.stringify({
          wallet: {
            credits: walletRes.data.credits !== undefined ? walletRes.data.credits : (walletRes.data.vendor?.wallet?.credits || 0),
            availableBalance: walletRes.data.availableBalance,
            creditRate: walletRes.data.creditRate,
            dues: walletRes.data.dues || 0,
            earnings: walletRes.data.earnings || 0,
            totalCashCollected: walletRes.data.totalCashCollected || 0,
            totalSettled: walletRes.data.totalSettled || 0,
            totalWithdrawn: walletRes.data.totalWithdrawn || 0,
            isBlocked: walletRes.data.vendor?.wallet?.isBlocked || false,
            blockReason: walletRes.data.vendor?.wallet?.blockReason || ''
          },
          barChartData: finalChartData
        }));
      }
    } catch (error) {
      console.error('loadWalletData error:', error);
      toast.error('Failed to load wallet data');
    } finally {
      setLoading(false);
    }
  };


  // Main balance — ONE unified, spendable "Available Balance": job commission, admin incentives,
  // and credit-package top-ups all land in wallet.credits (see commissionService.js and
  // giveVendorIncentive on the backend). Shown here purely in Credits (the vendor's actual wallet
  // unit) — no ₹ equivalent alongside, so there's only ever one number to reconcile. This is also
  // exactly what booking-acceptance fees deduct from, so what's shown here always matches what a
  // vendor can actually afford to spend on accepting jobs.
  // wallet.earnings still exists on the backend (real job income + incentives only, never
  // purchases) purely to cap bank withdrawals — see requestWithdrawal — so a vendor can't buy
  // credits and immediately cash them out; it's intentionally not surfaced as a second balance here.
  const rawCredits = wallet.credits || 0;
  const displayCredits = Number.isInteger(rawCredits) ? rawCredits : parseFloat(rawCredits).toFixed(2);
  // Net amount owed back to admin (Admin Commission + Taxes from Cash collection)
  const netDue = wallet.dues || 0;

  // Every ₹ figure on this page reads in Credits instead — one currency unit throughout the
  // wallet, matching the Available Balance card above (which has never shown a ₹ equivalent).
  // Same admin-configurable ₹-per-Credit rate as everywhere else (wallet.creditRate, from
  // Settings.walletCreditValue — see walletCreditHelper.js on the backend).
  const creditRate = wallet.creditRate || 10;
  // Shown to 2 decimals, per the product decision. (wallet.credits itself is stored to 3, so an
  // amount like ₹75.18 = 7.518 Credits displays as 7.52.)
  const toCredits = (rupees) => {
    const c = (Number(rupees) || 0) / creditRate;
    return Number.isInteger(c) ? c : parseFloat(c.toFixed(2));
  };

  // Shared with the two other places that classify a row as money-in/money-out (the row's icon
  // color and its "+/-" amount) — kept as one list so a running balance and what's actually shown
  // on the row can never disagree about which direction a transaction moved.
  const DEBIT_TYPES = ['cash_collected', 'cash_collection', 'tds_deduction', 'withdrawal', 'platform_fee', 'commission', 'debit', 'penalty', 'credit_deduct'];
  const isTxnDebit = (txn) => DEBIT_TYPES.includes(txn.type) || (typeof txn.amount === 'number' && txn.amount < 0);

  // Cash earnings collected directly in hand were kept by the vendor and not added to wallet.credits
  const isCashUncreditedEarning = (txn) => {
    if (!txn || txn.type !== 'earnings_credit') return false;
    if (txn.metadata?.addedToWallet === false) return true;
    if (txn.metadata?.isCash === true && txn.metadata?.creditedTo !== 'worker') return true;
    const desc = (txn.description || '').toLowerCase();
    return desc.includes('not added to wallet') || desc.includes('collected in cash');
  };

  // Signed effect on wallet.credits, in Credits — same magnitude the row's amount column shows
  // (credit_* types are already in Credits; everything else is ₹, converted via toCredits).
  // Note: Direct cash earnings kept in hand, dues transactions (cash_collection, settlement),
  // and TDS ledger breakdowns do NOT change wallet.credits balance.
  const txnCreditDelta = (txn) => {
    if (!txn) return 0;
    if (isCashUncreditedEarning(txn)) return 0;
    if (['cash_collected', 'cash_collection', 'settlement', 'tds_deduction', 'booking_acceptance'].includes(txn.type)) {
      return 0;
    }
    const magnitude = txn.type.startsWith('credit_') ? Math.abs(txn.amount) : toCredits(Math.abs(txn.amount));
    return isTxnDebit(txn) ? -magnitude : magnitude;
  };

  // Running Credits balance around each transaction. `transactions` is already sorted newest→oldest
  // and its newest entry is (at most) as new as the vendor's CURRENT wallet.credits, so walking it
  // backward from that real balance reconstructs an accurate balance-before/after for every loaded
  // row — even though the list itself may not go back to the very first transaction ever made.
  const txnBalances = React.useMemo(() => {
    const map = {};
    let running = Number(wallet.credits) || 0;
    for (const txn of transactions) {
      const after = running;
      const before = after - txnCreditDelta(txn);
      map[txn._id] = { before, after };
      running = before;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, wallet.credits, creditRate]);

  const formatCredits = (n) => {
    const v = Number(n) || 0;
    return (Number.isInteger(v) ? v : parseFloat(v.toFixed(2))).toLocaleString();
  };

  const getTransactionIcon = (txn) => {
    if (isCashUncreditedEarning(txn)) {
      return <FiCheckCircle className="w-5 h-5 text-amber-600" />;
    }
    const isDebit = isTxnDebit(txn);
    const isIncentive = txn.type === 'credit';
    if (isIncentive) {
      return <FiAward className="w-5 h-5 text-green-600" />;
    }
    switch (txn.type) {
      case 'cash_collected':
      case 'cash_collection':
        return <FiArrowDown className="w-5 h-5 text-red-500" />;
      case 'earnings_credit':
      case 'refund':
      case 'credit_refund':
        return <FiArrowUp className="w-5 h-5 text-green-500" />;
      case 'settlement':
        return <FiArrowUp className="w-5 h-5 text-green-500" />;
      case 'withdrawal':
        return <FiArrowDown className="w-5 h-5 text-purple-500" />;
      case 'tds_deduction':
        return <FiAlertCircle className="w-5 h-5 text-amber-500" />;
      case 'platform_fee':
      case 'commission':
      case 'penalty':
      case 'debit':
        return <FiArrowDown className="w-5 h-5 text-red-500" />;
      case 'credit_purchase':
        return <FiPlusCircle className="w-5 h-5" style={{ color: themeColors.button }} />;
      case 'credit_deduct':
        return <FiClock className="w-5 h-5 text-orange-500" />;
      default:
        return isDebit ? <FiArrowDown className="w-5 h-5 text-red-500" /> : <FiArrowUp className="w-5 h-5 text-green-500" />;
    }
  };

  const getTransactionLabel = (txn) => {
    const isIncentive = txn.type === 'credit';
    if (isIncentive) {
      return 'Incentive / Bonus';
    }
    if (isCashUncreditedEarning(txn)) {
      return 'Cash Earnings (In Hand)';
    }
    switch (txn.type) {
      case 'cash_collected':
      case 'cash_collection':
        return 'COD Admin Due';
      case 'earnings_credit':
        return 'Earnings Credited';
      case 'settlement':
        return 'Settlement Received';
      case 'withdrawal':
        return 'Withdrawal Payout';
      case 'tds_deduction':
        return 'TDS Deduction';
      case 'platform_fee':
      case 'commission':
        return 'Platform Commission';
      case 'penalty':
        return 'Penalty Charged';
      case 'debit':
        return 'Amount Debited';
      case 'refund':
      case 'credit_refund':
        return 'Refund Credited';
      case 'credit_purchase':
        return 'Credits Purchased';
      case 'credit_deduct':
        return 'Lead Deduction';
      default:
        return txn.type;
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

  return (
    <div className="min-h-screen pb-24" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Wallet" />

      <main className="px-4 py-6 space-y-6">

        {loading ? (
          <div className="space-y-4 animate-pulse">
            {/* Balance card skeleton */}
            <div className="bg-white rounded-md p-4 shadow-2xs border border-gray-100">
              <div className="h-3 w-32 bg-slate-100 rounded mb-3"></div>
              <div className="h-8 w-48 bg-slate-100 rounded mb-2"></div>
              <div className="flex gap-2 mt-4">
                <div className="h-10 flex-1 bg-slate-100 rounded-md"></div>
                <div className="h-10 flex-1 bg-slate-100 rounded-md"></div>
              </div>
            </div>
            {/* Chart skeleton */}
            <div className="bg-white rounded-md p-4 shadow-2xs border border-gray-100">
              <div className="h-3 w-40 bg-slate-100 rounded mb-4"></div>
              <div className="flex items-end justify-between h-28 px-2 gap-2">
                {[60, 80, 40, 90, 55, 70, 45].map((h, i) => (
                  <div key={i} className="flex flex-col items-center gap-1 flex-1">
                    <div className="w-full bg-slate-100 rounded-t-md" style={{ height: `${h}%` }}></div>
                    <div className="h-2 w-4 bg-slate-100 rounded"></div>
                  </div>
                ))}
              </div>
            </div>
            {/* Transaction list skeleton */}
            <div className="bg-white rounded-md p-4 shadow-2xs border border-gray-100 space-y-3">
              <div className="h-3 w-36 bg-slate-100 rounded mb-2"></div>
              {[1, 2, 3].map(i => (
                <div key={i} className="flex items-center gap-3 py-2">
                  <div className="w-9 h-9 bg-slate-100 rounded-full"></div>
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-28 bg-slate-100 rounded"></div>
                    <div className="h-2 w-20 bg-slate-100 rounded"></div>
                  </div>
                  <div className="h-4 w-16 bg-slate-100 rounded"></div>
                </div>
              ))}
            </div>
          </div>
        ) : (<>

        {/* Earnings Chart Section */}
        <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-100">
          <div className="flex justify-between items-start mb-4">
            <div>
              <h2 className="text-gray-800 font-bold text-sm">This Week</h2>
              <p className="text-gray-400 text-[11px] mt-0.5">Earnings overview</p>
            </div>
            <div className="w-8 h-8 rounded-xl bg-gray-50 flex items-center justify-center text-gray-500 border border-gray-100">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </div>
          </div>

          {/* Weekly Bar Chart matching mockup */}
          <div className="flex items-end justify-between h-28 mt-4 px-2">
            {barChartData.map((data, idx) => (
              <div key={idx} className="flex flex-col items-center gap-1.5 h-full flex-1">
                <div className="w-2.5 bg-gray-100 rounded-full relative group flex flex-col justify-end h-full">
                  <div 
                    className="w-full rounded-full transition-all duration-500" 
                    style={{ height: data.height || '20%', backgroundColor: '#B33A35' }}
                  ></div>
                  {/* Tooltip */}
                  <div className="opacity-0 group-hover:opacity-100 absolute -top-8 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-[10px] py-1 px-2 rounded font-bold transition-opacity whitespace-nowrap z-30">
                    {toCredits(data.amount).toLocaleString()} Credits
                  </div>
                </div>
                <span className="text-[10px] font-semibold text-gray-400 mt-1">{data.day}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Frozen banner — only ever shown while an admin has actually frozen the wallet
            (wallet.isBlocked), so it disappears the moment they unfreeze it. */}
        {wallet.isBlocked && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center shrink-0">
              <FiLock className="text-red-600 w-4 h-4" />
            </div>
            <div>
              <p className="text-red-700 font-bold text-xs">Wallet Frozen</p>
              <p className="text-red-600 text-[11px] mt-0.5 leading-snug">
                {wallet.blockReason || 'An admin has frozen your wallet.'} Withdrawals are disabled until it's unfrozen.
              </p>
            </div>
          </div>
        )}

        {/* Available Balance Card — real ₹ earnings from jobs (wallet.earnings) */}
        <div className="bg-[#01245d] rounded-lg p-5 shadow-sm text-white relative overflow-hidden">
          {/* Faint Background Wave Decoration */}
          <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none">
            <svg className="w-32 h-32 text-white" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="1">
              <path d="M0,50 Q25,70 50,50 T100,50" />
              <path d="M0,60 Q25,80 50,60 T100,60" />
            </svg>
          </div>

          {/* Frozen lock overlay — a solid visual "this wallet is locked" cue right on the balance
              itself, not just a banner elsewhere on the page. */}
          {wallet.isBlocked && (
            <div className="absolute inset-0 z-20 bg-[#01245d]/80 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5">
              <div className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center">
                <FiLock className="text-white w-5 h-5" />
              </div>
              <p className="text-white font-bold text-xs">Wallet Locked</p>
            </div>
          )}

          <div className="flex justify-between items-center relative z-10 gap-3">
            <div>
              <p className="text-gray-300 font-medium text-xs flex items-center gap-1.5">
                Available Balance
                {wallet.isBlocked && <FiLock className="w-3 h-3 text-red-300" />}
              </p>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <h2 className="text-3xl font-black">{displayCredits}</h2>
                <span className="text-gray-300 font-medium text-sm">Credits</span>
              </div>
            </div>
            <img src="/assets/wallet_3d_icon.jpg" alt="Wallet" className="w-20 h-20 object-contain shrink-0" />
          </div>

          <div className="mt-5 flex gap-3 relative z-10">
            <button
              onClick={() => navigate('/vendor/wallet/credit-history')}
              className="flex-1 text-white py-2.5 rounded-lg font-bold text-xs transition-transform active:scale-95 shadow-sm"
              style={{ backgroundColor: '#B33A35' }}
            >
              History
            </button>
            <button
              onClick={() => {
                if (wallet.isBlocked) {
                  toast.error('Your wallet is frozen — withdrawals are disabled until an admin unfreezes it.');
                  return;
                }
                navigate('/vendor/wallet/withdraw');
              }}
              disabled={wallet.isBlocked}
              className={`flex-1 text-white py-2.5 rounded-lg font-bold text-xs transition-transform shadow-sm flex items-center justify-center gap-1.5 ${
                wallet.isBlocked ? 'opacity-50 cursor-not-allowed' : 'active:scale-95'
              }`}
              style={{ backgroundColor: wallet.isBlocked ? '#8a8a8a' : '#B33A35' }}
            >
              {wallet.isBlocked && <FiLock className="w-3 h-3" />}
              Withdrawal
            </button>
          </div>
        </div>

        {/* Pending to Admin Card */}
        <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-100">
          <h2 className="text-gray-800 font-bold text-sm mb-3">Pending to Admin</h2>

          <div className="bg-white rounded-lg p-3.5 border border-gray-100 flex items-center justify-between">
            <div>
              <p className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">COD Dues</p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <h3 className="text-xl font-bold text-gray-800">{toCredits(netDue).toLocaleString()}</h3>
                <span className="text-xs font-semibold text-gray-500">Credits</span>
              </div>
            </div>

            {netDue > 0 ? (
              <button
                onClick={() => navigate('/vendor/wallet/settle')}
                className="px-4 py-2 text-white rounded-lg font-bold text-xs transition-transform active:scale-95"
                style={{ backgroundColor: '#B33A35' }}
              >
                Pay Dues Now
              </button>
            ) : (
              <div className="flex items-center gap-1.5 text-emerald-600 bg-emerald-50/50 border border-emerald-100/50 px-3 py-1.5 rounded-lg text-xs font-semibold">
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
                No pending dues
              </div>
            )}
          </div>
        </div>

        {/* Worker Payout Requests */}
        {workerWithdrawals.length > 0 && (
          <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-100">
            <h2 className="text-gray-800 font-bold text-sm mb-3 flex items-center gap-1.5">
              <FiUser className="text-indigo-500" /> Worker Payout Requests
            </h2>
            <div className="space-y-2.5">
              {workerWithdrawals.map((w) => (
                <div key={w._id} className="border border-gray-100 rounded-lg p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <p className="font-bold text-gray-900 text-sm">{w.workerId?.name || 'Worker'}</p>
                      <p className="text-[10px] text-gray-400">{formatDate(w.createdAt)}</p>
                    </div>
                    <p className="text-lg font-black text-gray-900">₹{w.amount?.toLocaleString('en-IN')}</p>
                  </div>
                  {w.bankDetails?.upiId && (
                    <p className="text-[10px] text-gray-500 mb-2">UPI: <span className="font-semibold text-gray-700">{w.bankDetails.upiId}</span></p>
                  )}
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleApproveWithdrawal(w._id)}
                      disabled={processingWithdrawalId === w._id}
                      className="flex-1 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-lg font-bold text-xs flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <FiCheck className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      onClick={() => handleRejectWithdrawal(w._id)}
                      disabled={processingWithdrawalId === w._id}
                      className="flex-1 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 rounded-lg font-bold text-xs flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <FiX className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filter Buttons */}
        <div className="flex gap-2 mb-3 overflow-x-auto pb-2 scrollbar-none">
          {[
            { id: 'all', label: 'All' },
            { id: 'cash_collected', label: 'Cash Collected' },
            { id: 'settlement', label: 'Settlements' },
            { id: 'withdrawal', label: 'Withdrawals' },
            { id: 'credits_history', label: 'Credits' },
          ].map((filterOption) => (
            <button
              key={filterOption.id}
              onClick={() => setFilter(filterOption.id)}
              className={`px-4 py-1.5 rounded-lg font-bold text-xs whitespace-nowrap transition-all ${filter === filterOption.id
                ? 'text-white'
                : 'bg-white text-gray-700 border border-gray-100'
                }`}
              style={
                filter === filterOption.id
                  ? {
                    backgroundColor: '#01245d',
                    boxShadow: '0 2px 6px rgba(1, 36, 93, 0.3)',
                  }
                  : {
                    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.02)',
                  }
              }
            >
              {filterOption.label}
            </button>
          ))}
        </div>

        {/* Transactions/Ledger */}
        <div>
          <h3 className="font-bold text-gray-800 text-sm md:text-base mb-3">Transaction History</h3>
          {transactions.length === 0 ? (
            <div className="bg-white rounded-md p-6 text-center shadow-2xs border border-gray-100">
              <FaRupeeSign className="w-12 h-12 mx-auto mb-3 text-gray-300" />
              <p className="text-gray-700 font-bold text-sm mb-1">No transactions yet</p>
              <p className="text-xs text-gray-500">Your ledger will appear here</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {transactions.map((txn) => {
                const isDebit = isTxnDebit(txn);
                const isIncentive = txn.type === 'credit';
                return (
                  <div
                    key={txn._id}
                    onClick={() => setExpandedTxn(expandedTxn === txn._id ? null : txn._id)}
                    className="bg-white rounded-md p-3.5 shadow-2xs border-l-4 cursor-pointer hover:bg-gray-50 transition-colors"
                    style={{
                      borderLeftColor:
                        isCashUncreditedEarning(txn) ? '#F59E0B' :
                          isDebit ? '#DC2626' :
                            isIncentive ? '#10B981' :
                              txn.type === 'settlement' ? '#10B981' :
                                txn.type === 'withdrawal' ? '#8B5CF6' :
                                  txn.type === 'tds_deduction' ? '#F59E0B' : '#10B981'
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 md:w-11 md:h-11 rounded-lg flex items-center justify-center shrink-0 border"
                        style={{
                          backgroundColor:
                            isCashUncreditedEarning(txn) ? '#FEF3C7' :
                              ['cash_collected', 'cash_collection', 'debit', 'penalty'].includes(txn.type) ? '#FEE2E2' :
                                isIncentive || txn.type === 'settlement' || txn.type === 'earnings_credit' || txn.type === 'refund' || txn.type === 'credit_refund' ? '#D1FAE5' :
                                  txn.type === 'withdrawal' ? '#EDE9FE' :
                                    txn.type === 'tds_deduction' ? '#FEF3C7' :
                                      txn.type === 'platform_fee' || txn.type === 'commission' ? '#FFF1F2' :
                                        txn.type === 'credit_purchase' ? `${themeColors.button}14` : '#FFEDD5',
                          borderColor:
                            isCashUncreditedEarning(txn) ? '#FDE68A' :
                              txn.type === 'credit_purchase' ? `${themeColors.button}30` : 'transparent'
                        }}
                      >
                        {getTransactionIcon(txn)}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5">
                          <p className="font-bold text-gray-900 text-xs md:text-sm">
                            {getTransactionLabel(txn)}
                          </p>
                          {isCashUncreditedEarning(txn) ? (
                            <div className="text-right flex-shrink-0 ml-2">
                              <p className="text-sm md:text-base font-bold text-amber-700 whitespace-nowrap">
                                {toCredits(Math.abs(txn.amount)).toLocaleString()} <span className="text-[10px]">Credits</span>
                              </p>
                              <span className="text-[10px] text-amber-600 font-medium block leading-tight">Cash (In Hand)</span>
                            </div>
                          ) : (
                            <p className={`text-base font-bold whitespace-nowrap flex-shrink-0 ml-2 text-right ${isDebit ? 'text-red-600' : 'text-green-600'}`}>
                              {isDebit ? '-' : '+'}
                              {txn.type.startsWith('credit_')
                                ? <>{Math.abs(txn.amount).toLocaleString()} <span className="text-[10px]">Credits</span></>
                                : <>{toCredits(Math.abs(txn.amount)).toLocaleString()} <span className="text-[10px]">Credits</span></>}
                            </p>
                          )}
                        </div>

                        <p className="text-[11px] text-gray-600 truncate mb-1">{txn.description}</p>

                        {txn.workerId && (
                          <p className="text-[10px] text-indigo-600 font-semibold mb-1 flex items-center gap-1">
                            <FiUser className="w-3 h-3" /> {txn.workerId.name || 'Worker'}
                          </p>
                        )}

                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-gray-400">{formatDate(txn.createdAt)}</span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md ${txn.status === 'completed' ? 'bg-green-100 text-green-700' :
                            txn.status === 'pending' ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-600'
                            }`}>
                            {txn.status}
                          </span>
                        </div>
                      </div>
                      <div className="text-gray-400">
                        {expandedTxn === txn._id ? <FiChevronUp /> : <FiChevronDown />}
                      </div>
                    </div>

                    {/* Expanded Content */}
                    {expandedTxn === txn._id && (
                      <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
                        {/* Wallet balance around this entry — reconstructed client-side by walking the
                            loaded, newest-first transaction list backward from the vendor's real current
                            balance (see txnBalances above). Answers "how much did I have before/after
                            this" for every row, not just ones with a booking attached. */}
                        {txnBalances[txn._id] && (
                          <div className="bg-gray-50 rounded-md p-2.5 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="text-gray-500">Balance Before</span>
                                <p className="font-bold text-gray-900">{formatCredits(txnBalances[txn._id].before)} Credits</p>
                              </div>
                              <FiArrowRight className="w-3.5 h-3.5 text-gray-300 shrink-0" />
                              <div className="text-right">
                                <span className="text-gray-500">Balance After</span>
                                <p className="font-bold text-gray-900">{formatCredits(txnBalances[txn._id].after)} Credits</p>
                              </div>
                            </div>
                            {isCashUncreditedEarning(txn) && (
                              <p className="text-[10px] text-amber-700 font-medium text-center pt-1 border-t border-gray-200">
                                Direct cash collection — kept in hand, wallet balance remained unchanged.
                              </p>
                            )}
                          </div>
                        )}
                        {/* Cash Collection Split — this is exactly the number vendors keep asking
                            "how much did I actually get from this cash?" about. The backend already
                            stores this breakdown in metadata (see commissionService.js#
                            processBookingCompletion's cash_collection Transaction.create) but it was
                            never rendered here, so a vendor could only see the raw ₹298 they
                            physically collected with no visible link to their own ₹153.3 share or
                            admin's ₹144.7 (GST-inclusive) share of it. adminDue is computed as
                            amount - vendorShare (never from metadata.adminMarginGross directly) so it
                            always reconciles exactly with the "Earnings Credited" row above it,
                            regardless of how admin's own margin/GST/commission internally split. */}
                        {(txn.type === 'cash_collected' || txn.type === 'cash_collection') && (txn.metadata?.vendorShare !== undefined || txn.metadata?.totalCashCollected !== undefined) && (
                          <>
                            <p className="text-[10px] font-bold text-gray-800 uppercase tracking-wider mb-1">Cash Collection Split</p>
                            <div className="bg-gray-50 rounded-md p-2.5 space-y-1.5">
                              <div className="flex justify-between text-xs">
                                <span className="text-gray-500">Total Cash Collected</span>
                                <span className="font-bold text-gray-900">
                                  {toCredits(Number(txn.metadata?.totalCashCollected || (txn.metadata?.adminDue ? Number(txn.metadata.adminDue) + Number(txn.metadata?.vendorShare || 0) : Math.abs(txn.amount)))).toLocaleString()} Credits
                                </span>
                              </div>
                              <div className="flex justify-between text-xs">
                                <span className="text-gray-500">Your Earning (kept)</span>
                                <span className="font-bold text-green-600">{toCredits(Number(txn.metadata?.vendorShare || 0)).toLocaleString()} Credits</span>
                              </div>
                              <div className="flex justify-between text-xs pt-1.5 border-t border-gray-200">
                                <span className="text-gray-500">Admin Due (incl. GST)</span>
                                <span className="font-bold text-red-600">
                                  {toCredits(Number(txn.metadata?.adminDue !== undefined ? txn.metadata.adminDue : (txn.metadata?.totalCashCollected ? Math.abs(txn.amount) : Math.max(0, Math.abs(txn.amount) - Number(txn.metadata?.vendorShare || 0))))).toLocaleString()} Credits
                                </span>
                              </div>
                              {txn.metadata?.adminMarginGst !== undefined && (
                                <p className="text-[10px] text-gray-400">Includes {toCredits(Number(txn.metadata.adminMarginGst)).toLocaleString()} Credits GST on admin's margin.</p>
                              )}
                            </div>
                          </>
                        )}
                        {txn.bookingId ? (
                          <>
                            <p className="text-[10px] font-bold text-gray-800 uppercase tracking-wider mb-1">Booking Details</p>
                            <div className="bg-gray-50 rounded-md p-2.5 space-y-1">
                              <p className="text-xs"><span className="text-gray-500">Booking ID:</span> <span className="font-semibold text-gray-900">{txn.bookingId.bookingNumber}</span></p>
                              <p className="text-xs"><span className="text-gray-500">Service:</span> <span className="font-semibold text-gray-900">{txn.bookingId.serviceName}</span></p>
                              {txn.bookingId.scheduledDate && (
                                <p className="text-xs"><span className="text-gray-500">Scheduled Date:</span> <span className="font-semibold text-gray-900">{formatDate(txn.bookingId.scheduledDate)}</span></p>
                              )}
                              {txn.workerId && (
                                <p className="text-xs"><span className="text-gray-500">Done by Worker:</span> <span className="font-semibold text-indigo-700">{txn.workerId.name || 'Worker'}</span></p>
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="text-[10px] font-bold text-gray-800 uppercase tracking-wider mb-1">Transaction Details</p>
                            <div className="bg-gray-50 rounded-md p-2.5 space-y-1">
                              <p className="text-xs"><span className="text-gray-500">Type:</span> <span className="font-semibold text-gray-900">{getTransactionLabel(txn)}</span></p>
                              <p className="text-xs"><span className="text-gray-500">Amount:</span> <span className="font-semibold text-gray-900">{txn.type.startsWith('credit_') ? Math.abs(txn.amount) + ' Credits' : toCredits(Math.abs(txn.amount)).toLocaleString() + ' Credits'}</span></p>
                              {txn.description && <p className="text-xs"><span className="text-gray-500">Description:</span> <span className="font-semibold text-gray-900">{txn.description}</span></p>}
                              <p className="text-xs"><span className="text-gray-500">Date:</span> <span className="font-semibold text-gray-900">{formatDate(txn.createdAt)}</span></p>
                              <p className="text-xs"><span className="text-gray-500">Status:</span> <span className={`font-semibold ${txn.status === 'completed' ? 'text-green-700' : txn.status === 'pending' ? 'text-orange-700' : 'text-gray-700'}`}>{txn.status}</span></p>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        </>)}

      </main>
      <BottomNav />
    </div>
  );
};

export default Wallet;
