import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiUser, FiX, FiCheck, FiLock } from 'react-icons/fi';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import LogoLoader from '../../../../components/common/LogoLoader';
import vendorWalletService from '../../../../services/vendorWalletService';
import { getWorkerWithdrawals, approveWorkerWithdrawal, rejectWorkerWithdrawal } from '../../services/workerService';
import api from '../../../../services/api';
import { toast } from 'react-hot-toast';
import { motion } from 'framer-motion';
import VendorTransactionHistory, { loadVendorLedger } from '../../../../components/wallet/VendorTransactionHistory';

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
    frozenCredits: 0,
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
      const allTxns = await loadVendorLedger({
        filter,
        fetchTransactions: (params) => vendorWalletService.getTransactions(params),
        fetchCreditHistory: () => api.get('/vendors/credits/history').then((r) => r.data)
      });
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
          frozenCredits: walletRes.data.frozenCredits || 0,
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
          frozenCredits: walletRes.data.frozenCredits || 0,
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
              {wallet.frozenCredits > 0 && (
                <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-200 bg-white/10 rounded-md px-2 py-0.5">
                  <FiLock className="w-3 h-3" />
                  {parseFloat(Number(wallet.frozenCredits).toFixed(2))} Credits frozen · returned after work done
                </p>
              )}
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
        {false && workerWithdrawals.length > 0 && (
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

        <VendorTransactionHistory
          transactions={transactions}
          credits={wallet.credits}
          creditRate={creditRate}
          filter={filter}
          onFilterChange={setFilter}
        />

        </>)}

      </main>
      <BottomNav />
    </div>
  );
};

export default Wallet;
