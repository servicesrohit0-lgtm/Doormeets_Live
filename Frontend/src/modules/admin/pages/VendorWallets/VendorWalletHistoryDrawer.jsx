import React, { useCallback, useEffect, useState } from 'react';
import { FiX, FiLock, FiRefreshCw } from 'react-icons/fi';
import api from '../../../../services/api';
import VendorTransactionHistory, { loadVendorLedger } from '../../../../components/wallet/VendorTransactionHistory';

// Admin -> Vendor Wallets -> a vendor: their wallet summary and the same Transaction History the
// vendor sees in their own app (same API handlers, same component).
const VendorWalletHistoryDrawer = ({ vendor, onClose }) => {
  const vendorId = vendor?._id;
  const [wallet, setWallet] = useState(null);
  const [walletError, setWalletError] = useState('');
  const [transactions, setTransactions] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loadingLedger, setLoadingLedger] = useState(true);

  const loadWallet = useCallback(async () => {
    try {
      setWalletError('');
      const res = await api.get(`/admin/vendors/${vendorId}/wallet`);
      if (res.data?.success) setWallet(res.data.data);
      else setWalletError(res.data?.message || 'Failed to load wallet');
    } catch (err) {
      setWalletError(err?.response?.data?.message || 'Failed to load wallet');
    }
  }, [vendorId]);

  const loadLedger = useCallback(async () => {
    setLoadingLedger(true);
    try {
      const rows = await loadVendorLedger({
        filter,
        fetchTransactions: (params) => api.get(`/admin/vendors/${vendorId}/wallet/transactions`, { params }).then((r) => r.data),
        fetchCreditHistory: () => api.get(`/admin/vendors/${vendorId}/wallet/credit-history`).then((r) => r.data)
      });
      setTransactions(rows);
    } finally {
      setLoadingLedger(false);
    }
  }, [vendorId, filter]);

  useEffect(() => { if (vendorId) loadWallet(); }, [vendorId, loadWallet]);
  useEffect(() => { if (vendorId) loadLedger(); }, [vendorId, loadLedger]);

  // Close on Esc; keep the page behind from scrolling while the drawer is open.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  if (!vendor) return null;

  const creditRate = wallet?.creditRate || 10;
  const credits = Number(wallet?.credits) || 0;
  const fmtCredits = (n) => {
    const v = Number(n) || 0;
    return (Number.isInteger(v) ? v : parseFloat(v.toFixed(2))).toLocaleString();
  };
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isBlocked = !!wallet?.vendor?.wallet?.isBlocked;

  const refresh = () => { loadWallet(); loadLedger(); };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" onClick={onClose} />
      <aside className="relative w-full max-w-xl h-full bg-gray-50 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="bg-white border-b border-gray-200 px-5 py-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white font-bold shrink-0">
              {(vendor.businessName || vendor.name || '?')[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-gray-900 truncate">{vendor.businessName || vendor.name}</h3>
              <p className="text-xs text-gray-500">{vendor.phone} · Wallet history</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={refresh} title="Refresh" className="p-2 rounded-lg text-gray-500 hover:bg-gray-100">
              <FiRefreshCw className={`w-4 h-4 ${loadingLedger ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={onClose} title="Close" className="p-2 rounded-lg text-gray-500 hover:bg-gray-100">
              <FiX className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {walletError && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{walletError}</div>
          )}

          {isBlocked && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2.5">
              <FiLock className="text-red-600 w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <p className="text-red-700 font-bold text-xs">Wallet Frozen</p>
                <p className="text-red-600 text-[11px] mt-0.5">{wallet?.vendor?.wallet?.blockReason || 'Frozen by an admin.'} Withdrawals are disabled.</p>
              </div>
            </div>
          )}

          {/* Summary — the same figures the vendor's wallet page shows */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#01245d] text-white rounded-lg p-4 col-span-2">
              <p className="text-gray-300 text-xs font-medium">Available Balance</p>
              {wallet ? (
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-black">{fmtCredits(credits)}</span>
                  <span className="text-sm text-gray-300">Credits</span>
                  <span className="text-sm text-gray-300 ml-auto">{inr(wallet.availableBalance)}</span>
                </div>
              ) : (
                <div className="h-8 w-40 bg-white/10 rounded mt-1.5 animate-pulse" />
              )}
              {Number(wallet?.frozenCredits) > 0 && (
                <p className="text-[11px] text-sky-200 font-semibold mt-1.5">
                  Frozen (lead fees held): {fmtCredits(wallet.frozenCredits)} Credits · {inr(wallet.frozenAmount)}
                </p>
              )}
              <p className="text-[10px] text-gray-400 mt-1">1 Credit = ₹{creditRate}</p>
            </div>
            <div className="bg-white rounded-lg p-3 border border-gray-100">
              <p className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">COD Dues</p>
              <p className="text-lg font-bold text-gray-800 mt-0.5">{fmtCredits((Number(wallet?.dues) || 0) / creditRate)} <span className="text-xs font-semibold text-gray-500">Credits</span></p>
              <p className="text-[11px] text-gray-400">{inr(wallet?.dues)}</p>
            </div>
            <div className="bg-white rounded-lg p-3 border border-gray-100">
              <p className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Withdrawn</p>
              <p className="text-lg font-bold text-gray-800 mt-0.5">{inr(wallet?.totalWithdrawn)}</p>
              <p className="text-[11px] text-gray-400">Cash collected {inr(wallet?.totalCashCollected)}</p>
            </div>
          </div>

          {loadingLedger && transactions.length === 0 ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((i) => <div key={i} className="h-16 bg-white rounded-md border border-gray-100 animate-pulse" />)}
            </div>
          ) : (
            <VendorTransactionHistory
              transactions={transactions}
              credits={credits}
              creditRate={creditRate}
              filter={filter}
              onFilterChange={setFilter}
              adminView
              emptyText="This vendor's ledger will appear here"
            />
          )}
        </div>
      </aside>
    </div>
  );
};

export default VendorWalletHistoryDrawer;
