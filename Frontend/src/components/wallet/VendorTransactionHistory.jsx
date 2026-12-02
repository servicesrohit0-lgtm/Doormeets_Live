import React, { useMemo, useState } from 'react';
import { FiLock, FiUnlock, FiArrowDown, FiArrowRight, FiCheckCircle, FiClock, FiPlusCircle, FiArrowUp, FiAlertCircle, FiAward, FiChevronDown, FiChevronUp, FiUser } from 'react-icons/fi';
import { FaRupeeSign } from 'react-icons/fa';
import { vendorTheme as themeColors } from '../../theme';

// A vendor's wallet Transaction History: filter chips, one row per ledger entry, and the expandable
// details (balance before/after, cash collection split, booking details). Shared by the vendor's own
// Wallet page and the admin's view of a vendor's wallet, so both always show the same thing.

export const HISTORY_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'cash_collected', label: 'Cash Collected' },
  { id: 'settlement', label: 'Settlements' },
  { id: 'withdrawal', label: 'Withdrawals' },
  { id: 'credits_history', label: 'Credits' }
];

/**
 * Load the ledger for a filter: Transaction rows + CreditTransaction rows merged newest-first.
 * fetchTransactions(params) and fetchCreditHistory() return the API's `{ success, data }` body.
 */
export const loadVendorLedger = async ({ filter, fetchTransactions, fetchCreditHistory }) => {
  const typeParam = filter === 'all' ? undefined : filter;
  const [res, creditRes] = await Promise.all([
    filter !== 'credits_history'
      ? fetchTransactions({ type: typeParam }).catch(() => ({ success: false, data: [] }))
      : Promise.resolve({ success: true, data: [] }),
    filter === 'all' || filter === 'credits_history'
      ? fetchCreditHistory().catch(() => ({ success: false, data: [] }))
      : Promise.resolve({ success: true, data: [] })
  ]);

  let allTxns = [];
  if (res?.success && res.data) allTxns = [...allTxns, ...res.data];
  if (creditRes?.success && creditRes.data) {
    allTxns = [...allTxns, ...creditRes.data.map((c) => ({
      _id: c._id,
      type: c.type === 'purchase' ? 'credit_purchase' : (c.type === 'lead_deduct' ? 'credit_deduct' : (c.type === 'lead_freeze' ? 'credit_freeze' : (c.type === 'lead_unfreeze' ? 'credit_unfreeze' : (c.type === 'refund' ? 'credit_refund' : 'credit_txn')))),
      amount: c.amount,
      status: 'completed',
      createdAt: c.createdAt,
      description: c.description
    }))];
  }
  allTxns.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return allTxns;
};

// Shared with the two other places that classify a row as money-in/money-out (the row's icon
// color and its "+/-" amount) — kept as one list so a running balance and what's actually shown
// on the row can never disagree about which direction a transaction moved.
const DEBIT_TYPES = ['cash_collected', 'cash_collection', 'tds_deduction', 'withdrawal', 'platform_fee', 'commission', 'debit', 'penalty', 'credit_deduct', 'credit_freeze'];
const isTxnDebit = (txn) => DEBIT_TYPES.includes(txn.type) || (typeof txn.amount === 'number' && txn.amount < 0);

// Cash earnings collected directly in hand were kept by the vendor and not added to wallet.credits
const isCashUncreditedEarning = (txn) => {
  if (!txn || !['earnings_credit', 'material_money'].includes(txn.type)) return false;
  if (txn.metadata?.addedToWallet === false) return true;
  if (txn.metadata?.isCash === true && txn.metadata?.creditedTo !== 'worker') return true;
  const desc = (txn.description || '').toLowerCase();
  return desc.includes('not added to wallet') || desc.includes('collected in cash');
};

const getTransactionIcon = (txn) => {
  if (isCashUncreditedEarning(txn)) return <FiCheckCircle className="w-5 h-5 text-amber-600" />;
  const isDebit = isTxnDebit(txn);
  if (txn.type === 'credit') return <FiAward className="w-5 h-5 text-green-600" />;
  switch (txn.type) {
    case 'cash_collected':
    case 'cash_collection':
      return <FiArrowDown className="w-5 h-5 text-red-500" />;
    case 'earnings_credit':
    case 'material_money':
    case 'refund':
    case 'credit_refund':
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
    case 'credit_freeze':
      return <FiLock className="w-5 h-5 text-sky-600" />;
    case 'credit_unfreeze':
      return <FiUnlock className="w-5 h-5 text-emerald-600" />;
    default:
      return isDebit ? <FiArrowDown className="w-5 h-5 text-red-500" /> : <FiArrowUp className="w-5 h-5 text-green-500" />;
  }
};

export const getTransactionLabel = (txn) => {
  if (txn.type === 'credit') return 'Incentive / Bonus';
  if (txn.metadata?.type === 'painting_advance_recovery') return 'Advance to Return (Due)';
  if (txn.metadata?.type === 'painting_vendor_advance') return 'Advance on Earning';
  if (txn.type === 'material_money') return isCashUncreditedEarning(txn) ? 'Material Money (In Hand)' : 'Material Money (pay the shop)';
  if (isCashUncreditedEarning(txn)) return 'Cash Earnings (In Hand)';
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
    case 'credit_freeze':
      return 'Lead Fee Frozen';
    case 'credit_unfreeze':
      return 'Lead Fee Returned';
    default:
      return txn.type;
  }
};

const formatDate = (dateStr) => new Date(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const formatCredits = (n) => {
  const v = Number(n) || 0;
  return (Number.isInteger(v) ? v : parseFloat(v.toFixed(2))).toLocaleString();
};

/**
 * props:
 *   transactions    merged ledger (loadVendorLedger)
 *   credits         the vendor's current wallet.credits (running balances walk back from it)
 *   creditRate      ₹ per Credit (wallet.creditRate)
 *   filter, onFilterChange
 *   adminView       admin is looking at a vendor's wallet: also show ₹ next to Credits, "Vendor" wording
 *   emptyText
 */
const VendorTransactionHistory = ({
  transactions = [],
  credits = 0,
  creditRate = 10,
  filter = 'all',
  onFilterChange = () => {},
  adminView = false,
  emptyText = 'Your ledger will appear here'
}) => {
  const [expandedTxn, setExpandedTxn] = useState(null);
  const rate = creditRate || 10;

  // Shown to 2 decimals (wallet.credits itself is stored to 3, so ₹75.18 = 7.518 Credits shows 7.52).
  const toCredits = (rupees) => {
    const c = (Number(rupees) || 0) / rate;
    return Number.isInteger(c) ? c : parseFloat(c.toFixed(2));
  };
  const rupeesOf = (txn) => (txn.type.startsWith('credit_') ? Math.abs(txn.amount) * rate : Math.abs(txn.amount));
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  // Signed effect on wallet.credits, in Credits. Cash kept in hand, dues entries (cash_collection,
  // settlement), TDS breakdowns and the acceptance fee ledger row do NOT change wallet.credits.
  const txnCreditDelta = (txn) => {
    if (!txn) return 0;
    if (isCashUncreditedEarning(txn)) return 0;
    if (['cash_collected', 'cash_collection', 'settlement', 'tds_deduction', 'booking_acceptance'].includes(txn.type)) return 0;
    const magnitude = txn.type.startsWith('credit_') ? Math.abs(txn.amount) : toCredits(Math.abs(txn.amount));
    return isTxnDebit(txn) ? -magnitude : magnitude;
  };

  // Running Credits balance around each transaction, walked backward (newest → oldest) from the
  // vendor's real current balance.
  const txnBalances = useMemo(() => {
    const map = {};
    let running = Number(credits) || 0;
    for (const txn of transactions) {
      const after = running;
      const before = after - txnCreditDelta(txn);
      map[txn._id] = { before, after };
      running = before;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, credits, rate]);

  return (
    <div>
      {/* Filter Buttons */}
      <div className="flex gap-2 mb-3 overflow-x-auto pb-2 scrollbar-none">
        {HISTORY_FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => onFilterChange(f.id)}
            className={`px-4 py-1.5 rounded-lg font-bold text-xs whitespace-nowrap transition-all ${filter === f.id ? 'text-white' : 'bg-white text-gray-700 border border-gray-100'}`}
            style={filter === f.id
              ? { backgroundColor: '#01245d', boxShadow: '0 2px 6px rgba(1, 36, 93, 0.3)' }
              : { boxShadow: '0 1px 2px rgba(0, 0, 0, 0.02)' }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Transactions/Ledger */}
      <h3 className="font-bold text-gray-800 text-sm md:text-base mb-3">Transaction History</h3>
      {transactions.length === 0 ? (
        <div className="bg-white rounded-md p-6 text-center shadow-2xs border border-gray-100">
          <FaRupeeSign className="w-12 h-12 mx-auto mb-3 text-gray-300" />
          <p className="text-gray-700 font-bold text-sm mb-1">No transactions yet</p>
          <p className="text-xs text-gray-500">{emptyText}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {transactions.map((txn) => {
            const isDebit = isTxnDebit(txn);
            const isIncentive = txn.type === 'credit';
            const cashInHand = isCashUncreditedEarning(txn);
            return (
              <div
                key={txn._id}
                onClick={() => setExpandedTxn(expandedTxn === txn._id ? null : txn._id)}
                className="bg-white rounded-md p-3.5 shadow-2xs border-l-4 cursor-pointer hover:bg-gray-50 transition-colors"
                style={{
                  borderLeftColor:
                    cashInHand ? '#F59E0B' :
                      txn.type === 'credit_freeze' ? '#0284C7' :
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
                        cashInHand ? '#FEF3C7' :
                          ['cash_collected', 'cash_collection', 'debit', 'penalty'].includes(txn.type) ? '#FEE2E2' :
                            isIncentive || ['settlement', 'earnings_credit', 'material_money', 'refund', 'credit_refund', 'credit_unfreeze'].includes(txn.type) ? '#D1FAE5' :
                              txn.type === 'withdrawal' ? '#EDE9FE' :
                                txn.type === 'tds_deduction' ? '#FEF3C7' :
                                  txn.type === 'platform_fee' || txn.type === 'commission' ? '#FFF1F2' :
                                    txn.type === 'credit_purchase' ? `${themeColors.button}14` : txn.type === 'credit_freeze' ? '#E0F2FE' : txn.type === 'credit_unfreeze' ? '#D1FAE5' : '#FFEDD5',
                      borderColor:
                        cashInHand ? '#FDE68A' :
                          txn.type === 'credit_purchase' ? `${themeColors.button}30` : 'transparent'
                    }}
                  >
                    {getTransactionIcon(txn)}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <p className="font-bold text-gray-900 text-xs md:text-sm">{getTransactionLabel(txn)}</p>
                      {cashInHand ? (
                        <div className="text-right flex-shrink-0 ml-2">
                          <p className="text-sm md:text-base font-bold text-amber-700 whitespace-nowrap">
                            {toCredits(Math.abs(txn.amount)).toLocaleString()} <span className="text-[10px]">Credits</span>
                          </p>
                          <span className="text-[10px] text-amber-600 font-medium block leading-tight">Cash (In Hand)</span>
                        </div>
                      ) : (
                        <div className="text-right flex-shrink-0 ml-2">
                          <p className={`text-base font-bold whitespace-nowrap ${isDebit ? 'text-red-600' : 'text-green-600'}`}>
                            {isDebit ? '-' : '+'}
                            {txn.type.startsWith('credit_') ? Math.abs(txn.amount).toLocaleString() : toCredits(Math.abs(txn.amount)).toLocaleString()}{' '}
                            <span className="text-[10px]">Credits</span>
                          </p>
                          {adminView && <span className="text-[10px] text-gray-400 block leading-tight">{inr(rupeesOf(txn))}</span>}
                        </div>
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
                      <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md ${txn.status === 'completed' ? 'bg-green-100 text-green-700' : txn.status === 'pending' ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-600'}`}>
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
                        {cashInHand && (
                          <p className="text-[10px] text-amber-700 font-medium text-center pt-1 border-t border-gray-200">
                            Direct cash collection — kept in hand, wallet balance remained unchanged.
                          </p>
                        )}
                      </div>
                    )}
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
                            <span className="text-gray-500">{adminView ? 'Vendor Earning (kept)' : 'Your Earning (kept)'}</span>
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
                          <p className="text-xs"><span className="text-gray-500">Amount:</span> <span className="font-semibold text-gray-900">{txn.type.startsWith('credit_') ? Math.abs(txn.amount) + ' Credits' : toCredits(Math.abs(txn.amount)).toLocaleString() + ' Credits'}{adminView ? ` (${inr(rupeesOf(txn))})` : ''}</span></p>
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
  );
};

export default VendorTransactionHistory;
