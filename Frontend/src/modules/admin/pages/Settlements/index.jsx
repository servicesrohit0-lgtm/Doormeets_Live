import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { FiCheck, FiX, FiEye, FiClock, FiUsers, FiTrendingUp, FiAlertCircle, FiDownload } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import Modal from '../../components/Modal';
import Button from '../../components/Button';
import adminSettlementService from '../../../../services/adminSettlementService';
import { getSettings } from '../../services/settingsService';
import { exportToCSV } from '../../../../utils/csvExport';
import { FaRupeeSign } from 'react-icons/fa';
import { useAdminRole } from '../../hooks/useAdminRole';

// Real money leaving the platform (Approve Withdrawal), so the bank reference is required rather
// than silently falling back to an auto-generated placeholder — an admin must have actually made
// the transfer and copied its real reference in. Also blocks obvious junk (all one repeated
// character, e.g. the same key held down) rather than a real UPI/NEFT/IMPS reference.
const validateTransactionReference = (value) => {
  const ref = (value || '').trim();
  if (!ref) return 'Transaction reference is required.';
  if (ref.length < 4) return 'Transaction reference is too short.';
  if (ref.length > 40) return 'Transaction reference must be 40 characters or fewer.';
  if (/^(.)\1*$/.test(ref)) return 'Enter the real bank/UPI transaction reference, not a repeated character.';
  return '';
};

const SettlementManagement = () => {
  const { can } = useAdminRole();
  // each tab's buttons follow that tab's own rights
  const canApproveSettlements = can('settlements_pending', 'approve');
  const canApproveWithdrawals = can('settlements_withdrawals', 'approve');
  const canClearDue = can('settlements_dues', 'process');
  const canChangeLimit = can('settlements_dues', 'configure');
  const canBlockVendor = can('settlements_dues', 'suspend');
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('pending');
  const [dashboard, setDashboard] = useState(null);
  const [pendingSettlements, setPendingSettlements] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [history, setHistory] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  // Which withdrawal requests the Withdrawals tab shows — 'pending' is the default queue admins
  // act on; 'approved' lets them look up what's already been paid out.
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState('pending');
  const [actionLoading, setActionLoading] = useState(false);
  const [settings, setSettings] = useState(null);

  // BUG-018 fix: "View Ledger" used to navigate to /admin/settlements/vendor/:id (singular
  // "vendor"), a URL the tab-detection effect above doesn't recognize, so it silently fell back
  // to the "pending" tab and the ledger was never actually shown — getVendorLedger() (which
  // already exists and works on the backend) was never even called. A modal on this same page
  // avoids touching the route/tab-detection logic at all.
  const [ledgerVendor, setLedgerVendor] = useState(null);
  const [ledgerData, setLedgerData] = useState(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Modal State
  const [activeModal, setActiveModal] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [modalInput, setModalInput] = useState('');
  const [modalInput2, setModalInput2] = useState('');

  // History search and status filter
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState('all');

  // Clear Partner Due State
  const [clearDueVendor, setClearDueVendor] = useState(null);
  const [clearDueAmount, setClearDueAmount] = useState('');
  const [clearDueMethod, setClearDueMethod] = useState('cash');
  const [clearDueReference, setClearDueReference] = useState('');
  const [clearDueNotes, setClearDueNotes] = useState('');

  // Determine active tab from URL
  useEffect(() => {
    const path = location.pathname.split('/').pop();
    if (['pending', 'vendors', 'history', 'withdrawals'].includes(path)) {
      setActiveTab(path);
    } else {
      setActiveTab('pending');
    }
  }, [location.pathname]);

  useEffect(() => {
    loadData();
  }, [activeTab, withdrawalStatusFilter, historyStatusFilter]);

  const loadData = async () => {
    try {
      setLoading(true);

      // Always load dashboard
      const dashRes = await adminSettlementService.getDashboard();
      if (dashRes.success) {
        setDashboard(dashRes.data);
      }

      if (activeTab === 'pending') {
        const res = await adminSettlementService.getPendingSettlements();
        if (res.success) setPendingSettlements(res.data || []);
      } else if (activeTab === 'vendors') {
        const res = await adminSettlementService.getVendorBalances({ filterDue: 'true' });
        if (res.success) setVendors(res.data || []);
      } else if (activeTab === 'history') {
        const params = {};
        if (historyStatusFilter !== 'all') params.status = historyStatusFilter;
        if (historySearch && historySearch.trim()) params.search = historySearch.trim();
        const res = await adminSettlementService.getSettlementHistory(params);
        if (res.success) setHistory(res.data || []);
      } else if (activeTab === 'withdrawals') {
        const res = await adminSettlementService.getWithdrawalRequests({ status: withdrawalStatusFilter });
        if (res.success) setWithdrawals(res.data || []);

        // Load settings for fee calculation
        const setRes = await getSettings();
        if (setRes.success) setSettings(setRes.settings);
      }
    } catch (error) {
      console.error('Error loading data:', error);
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  // --- Modal Openers ---
  const openApproveSettlement = (item) => {
    setSelectedItem(item);
    setActiveModal('approve_settlement');
  };

  const openRejectSettlement = (item) => {
    setSelectedItem(item);
    setModalInput('');
    setActiveModal('reject_settlement');
  };

  const openBlockVendor = (vendor) => {
    setSelectedItem(vendor);
    setModalInput('');
    setActiveModal('block_vendor');
  };

  const openUnblockVendor = (vendor) => {
    setSelectedItem(vendor);
    setActiveModal('unblock_vendor');
  };

  const openUpdateLimit = (vendor) => {
    setSelectedItem(vendor);
    setModalInput(vendor.cashLimit || 10000);
    setActiveModal('update_limit');
  };

  const openVendorLedger = async (vendor) => {
    setLedgerVendor(vendor);
    setLedgerData(null);
    setLedgerLoading(true);
    setActiveModal('vendor_ledger');
    try {
      const res = await adminSettlementService.getVendorLedger(vendor._id);
      if (res.success) {
        setLedgerData(res);
      } else {
        toast.error(res.message || 'Failed to load ledger');
      }
    } catch (error) {
      toast.error('Failed to load vendor ledger');
    } finally {
      setLedgerLoading(false);
    }
  };

  const openApproveWithdrawal = (item) => {
    setSelectedItem(item);
    setModalInput('');
    setActiveModal('approve_withdrawal');
  };

  const openRejectWithdrawal = (item) => {
    setSelectedItem(item);
    setModalInput('');
    setActiveModal('reject_withdrawal');
  };

  const openClearDueModal = (vendor) => {
    setClearDueVendor(vendor);
    setClearDueAmount(vendor.amountDue ? vendor.amountDue.toString() : '');
    setClearDueMethod('cash');
    setClearDueReference('');
    setClearDueNotes('');
    setActiveModal('clear_due');
  };

  const closeModals = () => {
    setActiveModal(null);
    setSelectedItem(null);
    setModalInput('');
    setModalInput2('');
    setLedgerVendor(null);
    setLedgerData(null);
    setClearDueVendor(null);
    setClearDueAmount('');
    setClearDueMethod('cash');
    setClearDueReference('');
    setClearDueNotes('');
  };

  // --- Action Handlers ---
  const handleClearDueSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!clearDueVendor) return;

    const numAmount = parseFloat(clearDueAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      toast.error('Please enter a valid clearance amount greater than 0');
      return;
    }

    if (numAmount > (clearDueVendor.amountDue || 0)) {
      toast.error(`Clearance amount cannot exceed current dues (₹${(clearDueVendor.amountDue || 0).toLocaleString()})`);
      return;
    }

    try {
      setActionLoading(true);
      const res = await adminSettlementService.clearVendorDue(clearDueVendor._id, {
        amount: numAmount,
        paymentMethod: clearDueMethod,
        paymentReference: clearDueReference.trim() || undefined,
        adminNotes: clearDueNotes.trim() || undefined
      });

      if (res.success) {
        toast.success(res.message || 'Vendor dues cleared and recorded in history!');
        closeModals();
        loadData();
      } else {
        toast.error(res.message || 'Failed to clear dues');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to clear vendor dues');
    } finally {
      setActionLoading(false);
    }
  };

  const handleApproveSettlement = async () => {
    try {
      setActionLoading(true);
      const res = await adminSettlementService.approveSettlement(selectedItem._id);
      if (res.success) {
        toast.success('Settlement approved!');
        loadData();
        closeModals();
      } else {
        toast.error(res.message || 'Failed to approve');
      }
    } catch (error) {
      toast.error('Failed to approve');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectSettlement = async () => {
    if (!modalInput.trim()) return toast.error('Rejection reason is required');
    try {
      setActionLoading(true);
      const res = await adminSettlementService.rejectSettlement(selectedItem._id, modalInput);
      if (res.success) {
        toast.success('Settlement rejected');
        loadData();
        closeModals();
      }
    } catch (error) {
      toast.error('Failed to reject');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBlockVendor = async () => {
    if (!modalInput.trim()) return toast.error('Blocking reason is required');
    try {
      setActionLoading(true);
      const res = await adminSettlementService.blockVendor(selectedItem._id, modalInput);
      if (res.success) {
        toast.success('Vendor blocked');
        loadData();
        closeModals();
      }
    } catch (error) {
      toast.error('Failed to block');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUpdateLimitSubmit = async () => {
    if (!modalInput || isNaN(modalInput)) return toast.error('Valid limit required');
    try {
      setActionLoading(true);
      const res = await adminSettlementService.updateCashLimit(selectedItem._id, parseInt(modalInput));
      if (res.success) {
        // BUG-031: surface the backend's exceeded-state warning (vendor auto-blocked because the
        // new limit is below their current exposure) instead of a generic success toast that
        // would silently hide it — this is the "alert" half of the fix, the block itself already
        // happened server-side.
        if (res.isOverLimit) {
          toast.error(res.message, { duration: 6000 });
        } else {
          toast.success(res.message || 'Limit updated');
        }
        loadData();
        closeModals();
      }
    } catch (error) {
      toast.error('Failed to update limit');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnblockVendorSubmit = async () => {
    try {
      setActionLoading(true);
      const res = await adminSettlementService.unblockVendor(selectedItem._id);
      if (res.success) {
        toast.success('Vendor unblocked');
        loadData();
        closeModals();
      }
    } catch (error) {
      toast.error('Failed to unblock');
    } finally {
      setActionLoading(false);
    }
  };

  const handleApproveWithdrawalSubmit = async () => {
    const refError = validateTransactionReference(modalInput);
    if (refError) return toast.error(refError);
    const ref = modalInput.trim();
    try {
      setActionLoading(true);
      const res = await adminSettlementService.approveWithdrawal(selectedItem._id, { transactionReference: ref });
      if (res.success) {
        toast.success('Withdrawal approved');
        loadData();
        closeModals();
      }
    } catch (error) {
      toast.error('Failed to approve');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectWithdrawalSubmit = async () => {
    if (!modalInput.trim()) return toast.error('Rejection reason required');
    try {
      setActionLoading(true);
      const res = await adminSettlementService.rejectWithdrawal(selectedItem._id, modalInput);
      if (res.success) {
        toast.success('Withdrawal rejected');
        loadData();
        closeModals();
      }
    } catch (error) {
      toast.error('Failed to reject');
    } finally {
      setActionLoading(false);
    }
  };

  const formatDate = (dateStr) => {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const handleExport = () => {
    if (activeTab === 'history' && history.length > 0) {
      exportToCSV(history, 'settlement_history', [
        { key: 'vendorId.name', label: 'Partner Name' },
        { key: 'vendorId.businessName', label: 'Business Name' },
        { key: 'vendorId.phone', label: 'Phone' },
        { key: 'amount', label: 'Cleared Amount', type: 'currency' },
        { key: 'balanceBefore', label: 'Balance Before', type: 'currency' },
        { key: 'balanceAfter', label: 'Balance After', type: 'currency' },
        { key: 'paymentMethod', label: 'Payment Method' },
        { key: 'paymentReference', label: 'Reference / UTR' },
        { key: 'status', label: 'Status' },
        { key: 'processedBy.name', label: 'Processed By' },
        { key: 'createdAt', label: 'Date', type: 'datetime' }
      ]);
    } else if (activeTab === 'vendors' && vendors.length > 0) {
      exportToCSV(vendors, 'vendor_dues', [
        { key: 'name', label: 'Vendor Name' },
        { key: 'businessName', label: 'Business Name' },
        { key: 'phone', label: 'Phone', type: 'phone' },
        { key: 'amountDue', label: 'Amount Due', type: 'currency' },
        { key: 'cashLimit', label: 'Cash Limit', type: 'currency' },
        { key: 'isBlocked', label: 'Blocked' }
      ]);
    } else if (activeTab === 'withdrawals' && withdrawals.length > 0) {
      exportToCSV(withdrawals, 'withdrawal_requests', [
        { key: 'vendorId.name', label: 'Vendor Name' },
        { key: 'vendorId.businessName', label: 'Business Name' },
        { key: 'amount', label: 'Amount', type: 'currency' },
        { key: 'status', label: 'Status' },
        { key: 'requestDate', label: 'Request Date', type: 'date' }
      ]);
    } else if (activeTab === 'pending' && pendingSettlements.length > 0) {
      exportToCSV(pendingSettlements, 'pending_settlements', [
        { key: 'vendorId.name', label: 'Vendor Name' },
        { key: 'vendorId.businessName', label: 'Business Name' },
        { key: 'amount', label: 'Amount', type: 'currency' },
        { key: 'paymentMethod', label: 'Payment Method' },
        { key: 'paymentReference', label: 'Reference' },
        { key: 'createdAt', label: 'Date', type: 'datetime' }
      ]);
    } else {
      toast.error('No data to export');
    }
  };

  /* --- Dynamic Dashboard Card Renderer --- */
  const renderDashboardCards = () => {
    if (loading && !dashboard) return null;

    let cards = [];

    if (activeTab === 'withdrawals') {
      // Withdrawals specific stats
      const pendingCount = withdrawals.length;
      const pendingAmount = withdrawals.reduce((sum, w) => sum + (w.amount || 0), 0);

      cards = [
        {
          title: 'Total Pending Amount',
          value: `₹${pendingAmount.toLocaleString()}`,
          icon: FaRupeeSign,
          color: 'text-orange-600',
          bg: 'bg-orange-50',
          border: 'border-orange-100'
        },
        {
          title: 'Pending Requests',
          value: pendingCount,
          icon: FiClock,
          color: 'text-blue-600',
          bg: 'bg-blue-50',
          border: 'border-blue-100'
        },
        // Fallback to dashboard stats if available, or static
        {
          title: 'Avg. Payout',
          value: pendingCount > 0 ? `₹${Math.round(pendingAmount / pendingCount).toLocaleString()}` : '₹0',
          icon: FiTrendingUp,
          color: 'text-green-600',
          bg: 'bg-green-50',
          border: 'border-green-100'
        },
        {
          title: 'Processing Status',
          value: 'Active',
          icon: FiCheck,
          color: 'text-purple-600',
          bg: 'bg-purple-50',
          border: 'border-purple-100'
        }
      ];
    } else if (activeTab === 'vendors') {
      // Vendor Payables stats
      const totalVendors = vendors.length;
      const totalDue = vendors.reduce((sum, v) => sum + (v.amountDue || 0), 0);
      const blockedCount = vendors.filter(v => v.isBlocked).length;
      const totalLimit = vendors.reduce((sum, v) => sum + (v.cashLimit || 0), 0);

      cards = [
        {
          title: 'Total Due from Vendors',
          value: `₹${totalDue.toLocaleString()}`,
          icon: FaRupeeSign,
          color: 'text-red-600',
          bg: 'bg-red-50',
          border: 'border-red-100'
        },
        {
          title: 'Vendors with Dues',
          value: totalVendors,
          icon: FiUsers,
          color: 'text-blue-600',
          bg: 'bg-blue-50',
          border: 'border-blue-100'
        },
        {
          title: 'Blocked Vendors',
          value: blockedCount,
          icon: FiAlertCircle,
          color: 'text-orange-600',
          bg: 'bg-orange-50',
          border: 'border-orange-100'
        },
        {
          title: 'Total Cash Limit',
          value: `₹${(totalLimit / 100000).toFixed(1)}L`,
          icon: FiCheck,
          color: 'text-indigo-600',
          bg: 'bg-indigo-50',
          border: 'border-indigo-100'
        }
      ];
    } else if (activeTab === 'history') {
      // History stats
      const totalTxns = history.length;
      const totalSettled = history.reduce((sum, h) => h.status === 'approved' ? sum + (h.amount || 0) : 0, 0);
      const approvedCount = history.filter(h => h.status === 'approved').length;
      const rejectedCount = history.filter(h => h.status === 'rejected').length;

      cards = [
        {
          title: 'Total Settled Amount',
          value: `₹${totalSettled.toLocaleString()}`,
          icon: FiCheck,
          color: 'text-green-600',
          bg: 'bg-green-50',
          border: 'border-green-100'
        },
        {
          title: 'Total Transactions',
          value: totalTxns,
          icon: FiTrendingUp,
          color: 'text-blue-600',
          bg: 'bg-blue-50',
          border: 'border-blue-100'
        },
        {
          title: 'Approved Requests',
          value: approvedCount,
          icon: FiCheck,
          color: 'text-teal-600',
          bg: 'bg-teal-50',
          border: 'border-teal-100'
        },
        {
          title: 'Rejected Requests',
          value: rejectedCount,
          icon: FiX,
          color: 'text-red-600',
          bg: 'bg-red-50',
          border: 'border-red-100'
        }
      ];
    } else {
      // Default Pending Tab (use dashboard data)
      if (!dashboard) return null;
      cards = [
        {
          // BUG-029 fix (terminology only, no logic change): this figure and "Settlement
          // Requests Pending" below are two genuinely different, both-correct numbers — this one
          // is every vendor's outstanding wallet.dues (accrues automatically from cash jobs,
          // whether or not the vendor has asked to pay it back yet). The old, near-identical
          // "Pending Settlements" label next to it read as if they measured the same thing, which
          // is what made "0 pending but ₹8,392.5 due" look like a bug rather than two distinct,
          // simultaneously-true facts.
          title: 'Total Due to Admin',
          subtitle: 'All outstanding vendor dues',
          value: `₹${dashboard.totalDueToAdmin?.toLocaleString() || 0}`,
          icon: FaRupeeSign,
          color: 'text-red-600',
          bg: 'bg-red-50',
          border: 'border-red-100'
        },
        {
          // Counts Settlement documents (status: 'pending') — formal, vendor-submitted payment
          // claims awaiting admin approval on the "Pending" tab's list below. A vendor can owe
          // money (counted above) without ever having submitted one of these, so this can
          // correctly read 0 even while "Total Due to Admin" is nonzero.
          title: 'Settlement Requests Pending',
          subtitle: 'Vendor-submitted, awaiting your approval',
          value: dashboard.pendingSettlements?.count || 0,
          icon: FiClock,
          color: 'text-orange-600',
          bg: 'bg-orange-50',
          border: 'border-orange-100'
        },
        {
          title: "Today's Collection",
          value: `₹${dashboard.todayCashCollected?.amount?.toLocaleString() || 0}`,
          icon: FiTrendingUp,
          color: 'text-blue-600',
          bg: 'bg-blue-50',
          border: 'border-blue-100'
        },
        {
          title: 'Weekly Collection',
          value: `₹${dashboard.weeklySettlements?.amount?.toLocaleString() || 0}`,
          icon: FiCheck,
          color: 'text-green-600',
          bg: 'bg-green-50',
          border: 'border-green-100'
        }
      ];
    }

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card, index) => (
          <div key={index} className={`bg-white rounded-xl p-4 shadow-sm border hover:shadow-md transition-all ${card.border}`}>
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">{card.title}</p>
                <h3 className="text-2xl font-black text-gray-800 tracking-tight">{card.value}</h3>
                {card.subtitle && <p className="text-[10px] text-gray-400 mt-1">{card.subtitle}</p>}
              </div>
              <div className={`p-3 rounded-xl ${card.bg} ${card.color}`}>
                <card.icon className="w-5 h-5" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };
  const getPageTitle = () => {
    switch (activeTab) {
      case 'pending': return 'Pending Settlements';
      case 'vendors': return 'Vendor Balances & Limits';
      case 'history': return 'Settlement History';
      case 'withdrawals': return 'Withdrawal Requests';
      default: return 'Settlements';
    }
  };

  // --- Render Helpers ---

  const renderPendingSettlements = () => (
    pendingSettlements.length === 0 ? (
      <div className="text-center py-10">
        <FiClock className="w-12 h-12 mx-auto mb-3 text-gray-200" />
        <p className="text-gray-500 text-sm font-medium">No pending settlements</p>
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {pendingSettlements.map(settlement => (
          <div key={settlement._id} className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm hover:shadow-md transition-all">
            <div className="flex justify-between items-start gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <h3 className="font-bold text-gray-900">{settlement.vendorId?.name || 'Unknown Vendor'}</h3>
                  <span className="px-2 py-0.5 bg-gray-100 text-gray-600 text-xs rounded-full">{settlement.vendorId?.businessName}</span>
                </div>

                <div className="flex items-center gap-2 mb-2">
                  <p className="text-2xl font-bold text-blue-600">₹{settlement.amount?.toLocaleString()}</p>
                  <span className="px-2 py-0.5 bg-blue-50 text-blue-600 text-[10px] font-bold uppercase rounded">{settlement.paymentMethod}</span>
                </div>

                {settlement.paymentReference && (
                  <p className="text-xs text-gray-500 font-mono bg-gray-50 px-2 py-1 rounded inline-block">Ref: {settlement.paymentReference}</p>
                )}

                <p className="text-xs text-gray-400 mt-2">{formatDate(settlement.createdAt)}</p>
              </div>

              <div className="flex flex-col gap-2 shrink-0">
                {settlement.paymentProof && (
                  <a
                    href={settlement.paymentProof}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 bg-gray-100 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-200 text-center transition-colors mb-2"
                  >
                    View Proof
                  </a>
                )}
                {canApproveSettlements ? (
                  <>
                    <button
                      onClick={() => openApproveSettlement(settlement)}
                      className="px-4 py-2 bg-green-600 text-white rounded-lg text-xs font-bold uppercase hover:bg-green-700 shadow-sm transition-all"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => openRejectSettlement(settlement)}
                      className="px-4 py-2 bg-white border border-red-200 text-red-600 rounded-lg text-xs font-bold uppercase hover:bg-red-50 transition-all"
                    >
                      Reject
                    </button>
                  </>
                ) : (
                  <span className="text-[10px] text-gray-400 italic text-center py-2">View Only</span>
                )}
              </div>
            </div>
            {settlement.vendorNotes && (
              <div className="mt-3 pt-3 border-t border-gray-50">
                <p className="text-xs text-gray-500 italic">"{settlement.vendorNotes}"</p>
              </div>
            )}
          </div>
        ))}
      </div>
    )
  );

  const renderVendorsList = () => (
    vendors.length === 0 ? (
      <div className="text-center py-10">
        <FiCheck className="w-12 h-12 mx-auto mb-3 text-gray-200" />
        <p className="text-gray-500 text-sm font-medium">All vendors are settled!</p>
      </div>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[800px]">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="px-6 py-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Vendor Details</th>
              <th className="px-6 py-4 text-xs font-bold text-gray-500 uppercase tracking-wider text-right">Cash Limit Status</th>
              <th className="px-6 py-4 text-xs font-bold text-gray-500 uppercase tracking-wider text-right">Amount Due</th>
              <th className="px-6 py-4 text-xs font-bold text-gray-500 uppercase tracking-wider text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {vendors.map(vendor => (
              <tr key={vendor._id} className="hover:bg-gray-50/50 transition-colors">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold ${vendor.isBlocked ? 'bg-red-500' : 'bg-blue-600'}`}>
                      {vendor.name.charAt(0)}
                    </div>
                    <div>
                      <p className="font-bold text-gray-900 text-sm">{vendor.name}</p>
                      <p className="text-xs text-gray-500">{vendor.businessName} • {vendor.phone}</p>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4 text-right">
                  <div className="flex flex-col items-end">
                    <p className="text-xs font-semibold text-gray-700 mb-1">
                      ₹{Math.abs(vendor.balance).toLocaleString()} <span className="text-gray-400">/</span> ₹{vendor.cashLimit?.toLocaleString()}
                    </p>
                    <div className="w-32 h-2 bg-gray-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${vendor.isBlocked ? 'bg-red-500' : 'bg-blue-500'}`}
                        style={{ width: `${Math.min((vendor.amountDue / vendor.cashLimit) * 100, 100)}%` }}
                      />
                    </div>
                    {vendor.isBlocked && <span className="text-[10px] text-red-600 font-bold mt-1 uppercase tracking-wide">Blocked</span>}
                  </div>
                </td>
                <td className="px-6 py-4 text-right">
                  <span className="font-bold text-red-600 text-base">
                    ₹{vendor.amountDue?.toLocaleString() || 0}
                  </span>
                </td>
                <td className="px-6 py-4 text-right">
                  <div className="flex justify-end items-center gap-2">
                    {canClearDue && (vendor.amountDue > 0) && (
                      <button
                        onClick={() => openClearDueModal(vendor)}
                        className="px-3 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg text-xs font-bold uppercase transition-all shadow-xs flex items-center gap-1 active:scale-95"
                        title="Clear dues for this partner"
                      >
                        <FiCheck className="w-3.5 h-3.5" />
                        Clear Due
                      </button>
                    )}
                    <button
                      onClick={() => openVendorLedger(vendor)}
                      className="p-2 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                      title="View Ledger"
                    >
                      <FiEye className="w-4 h-4" />
                    </button>
                    {(canChangeLimit || canBlockVendor) && (
                      <>
                        {canChangeLimit && <button
                          onClick={() => openUpdateLimit(vendor)}
                          className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
                          title="Update Limit"
                        >
                          <FaRupeeSign className="w-4 h-4" />
                        </button>}
                        {!canBlockVendor ? null : vendor.isBlocked ? (
                          <button
                            onClick={() => openUnblockVendor(vendor)}
                            className="px-3 py-1.5 bg-orange-100 text-orange-700 rounded-lg text-xs font-bold uppercase hover:bg-orange-200 transition-colors"
                          >
                            Unblock
                          </button>
                        ) : (
                          <button
                            onClick={() => openBlockVendor(vendor)}
                            className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-bold uppercase hover:bg-red-100 transition-colors"
                          >
                            Block
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  );

  const renderHistoryList = () => {
    const methodLabels = {
      cash: 'Cash',
      upi: 'UPI',
      bank_transfer: 'Bank Transfer',
      other: 'Other'
    };

    return (
      <div className="space-y-4">
        {/* Search & Filter Header for History */}
        <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 pb-3 border-b border-gray-100">
          <div className="flex-1 max-w-md relative">
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') loadData(); }}
              placeholder="Search partner, phone, reference..."
              className="w-full pl-9 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
            <span className="absolute left-3 top-2.5 text-gray-400">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => loadData()}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
            >
              Search
            </button>
            <select
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value)}
              className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 shadow-xs outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="all">All Status</option>
              <option value="approved">Approved / Cleared</option>
              <option value="pending">Pending</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>

        {history.length === 0 ? (
          <div className="text-center py-12 bg-gray-50/50 rounded-2xl border border-dashed border-gray-200">
            <FiTrendingUp className="w-12 h-12 mx-auto mb-3 text-gray-300" />
            <p className="text-gray-600 font-semibold text-sm">No settlement history found</p>
            <p className="text-gray-400 text-xs mt-1">Cleared partner dues and approved settlements will appear here</p>
          </div>
        ) : (
          <div className="space-y-3">
            {history.map(settlement => {
              const isApproved = settlement.status === 'approved' || settlement.status === 'completed';
              const isRejected = settlement.status === 'rejected';

              return (
                <div
                  key={settlement._id}
                  className={`bg-white rounded-2xl p-4 sm:p-5 border transition-all hover:shadow-md ${
                    isApproved ? 'border-l-4 border-l-emerald-500 border-gray-100 hover:border-emerald-200' :
                    isRejected ? 'border-l-4 border-l-red-500 border-gray-100 hover:border-red-200' :
                    'border-l-4 border-l-orange-500 border-gray-100 hover:border-orange-200'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* Left: Partner details + Avatar */}
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 font-black text-sm shadow-xs ${
                        isApproved ? 'bg-emerald-100 text-emerald-700' :
                        isRejected ? 'bg-red-100 text-red-700' :
                        'bg-orange-100 text-orange-700'
                      }`}>
                        {isApproved ? <FiCheck className="w-5 h-5" /> : isRejected ? <FiX className="w-5 h-5" /> : <FiClock className="w-5 h-5" />}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-gray-900 truncate">
                            {settlement.vendorId?.name || 'Unknown Partner'}
                          </h4>
                          {settlement.vendorId?.businessName && (
                            <span className="text-xs text-gray-500 font-medium">
                              ({settlement.vendorId.businessName})
                            </span>
                          )}
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                            isApproved ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' :
                            isRejected ? 'bg-red-50 text-red-700 border border-red-200/60' :
                            'bg-orange-50 text-orange-700 border border-orange-200/60'
                          }`}>
                            {settlement.status}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 mt-1">
                          {settlement.vendorId?.phone && (
                            <span>📞 {settlement.vendorId.phone}</span>
                          )}
                          <span>📅 {formatDate(settlement.processedAt || settlement.createdAt)}</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-gray-700">
                            💳 {methodLabels[settlement.paymentMethod] || settlement.paymentMethod || 'Cash'}
                          </span>
                          {settlement.paymentReference && (
                            <span className="bg-gray-100 text-gray-700 px-2 py-0.5 rounded-md font-mono text-[11px] font-medium" title="Payment Reference / UTR">
                              Ref: {settlement.paymentReference}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Amount & Related Balance */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center lg:items-end justify-between lg:justify-end gap-4 border-t lg:border-t-0 pt-3 lg:pt-0">
                      {/* Related Balance Info */}
                      {(settlement.balanceBefore !== undefined || settlement.balanceAfter !== undefined) && (
                        <div className="bg-gray-50 px-3 py-1.5 rounded-xl border border-gray-100 text-right">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">COD Due Balance</p>
                          <div className="flex items-center gap-1.5 text-xs mt-0.5">
                            <span className="text-gray-500 line-through">₹{Number(settlement.balanceBefore || 0).toLocaleString()}</span>
                            <span className="text-gray-400">→</span>
                            <span className="font-bold text-gray-800">₹{Number(settlement.balanceAfter || 0).toLocaleString()}</span>
                          </div>
                        </div>
                      )}

                      {/* Cleared Amount */}
                      <div className="text-right">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Cleared Amount</p>
                        <p className="text-xl font-extrabold text-emerald-600">
                          ₹{Number(settlement.amount || 0).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Footer details: Processed By, Notes & Proof */}
                  {(settlement.processedBy || settlement.adminNotes || settlement.vendorNotes || settlement.paymentProof || settlement.rejectionReason) && (
                    <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-y-1">
                        {settlement.processedBy?.name && (
                          <p className="text-gray-500 text-[11px]">
                            Processed by: <span className="font-semibold text-gray-700">{settlement.processedBy.name}</span>
                          </p>
                        )}
                        {settlement.adminNotes && (
                          <p className="text-gray-600 italic text-[11px]">
                            Note: "{settlement.adminNotes}"
                          </p>
                        )}
                        {settlement.vendorNotes && (
                          <p className="text-gray-500 italic text-[11px]">
                            Partner Note: "{settlement.vendorNotes}"
                          </p>
                        )}
                        {settlement.rejectionReason && (
                          <p className="text-red-600 font-semibold text-[11px]">
                            Rejection Reason: {settlement.rejectionReason}
                          </p>
                        )}
                      </div>

                      {settlement.paymentProof && (
                        <a
                          href={settlement.paymentProof}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg text-xs font-semibold transition-colors"
                        >
                          View Payment Proof ↗
                        </a>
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

  const renderWithdrawalsList = () => (
    withdrawals.length === 0 ? (
      <div className="text-center py-10">
        <FiCheck className="w-12 h-12 mx-auto mb-3 text-gray-200" />
        <p className="text-gray-500 text-sm font-medium">
          {withdrawalStatusFilter === 'pending' ? 'No pending withdrawal requests. All settled!' : `No ${withdrawalStatusFilter === 'all' ? '' : withdrawalStatusFilter + ' '}withdrawal requests found.`}
        </p>
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {withdrawals.map(request => {
          const isPending = request.status === 'pending';
          const isApproved = request.status === 'approved';
          const isRejected = request.status === 'rejected';

          // Shows the same figure approveWithdrawal itself validates against —
          // vendor.wallet.earnings, real job income only, never the shared wallet.credits pool
          // (which also includes anything the vendor separately bought via a lead-acceptance
          // credit package — see verifyCreditsPurchase / commissionService.js#
          // applyVendorWalletSettlement). Keeping this in sync with the backend check prevents
          // the two disagreeing: an admin seeing "sufficient" here while approveWithdrawal
          // correctly rejects it, or vice versa. Worker-type requests have no vendorId populated
          // at all, so this check only applies to vendor requests.
          const isVendorRequest = !!request.vendorId;
          const availableEarnings = isVendorRequest ? (request.vendorId?.wallet?.earnings || 0) : null;
          const isInsufficient = isPending && isVendorRequest && availableEarnings < request.amount;

          // For a pending request, TDS is only a live PREVIEW off the current setting (nothing is
          // locked in yet). For an approved/rejected one, use what was actually recorded at the time
          // (withdrawal.tdsRate/tdsAmount/netAmount) — the setting may have changed since.
          const tdsPct = isPending ? (settings?.tdsPercentage || 1) : (request.tdsRate ?? settings?.tdsPercentage ?? 1);
          // TDS is already withheld on every booking, so a withdrawal takes none unless admin chose "TDS at withdrawal"
          const tdsAmount = isPending ? (settings?.tdsDeductOn === 'withdrawal' ? Math.round((request.amount * tdsPct) / 100) : 0) : (request.tdsAmount ?? 0);
          const netPayout = isPending ? Math.max(0, request.amount - tdsAmount) : (request.netAmount ?? request.amount);

          return (
            <div key={request._id} className={`bg-white rounded-xl p-5 shadow-sm border transition-all group ${isPending ? 'border-gray-200 hover:border-green-200' : isApproved ? 'border-green-100' : 'border-red-100'}`}>
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-green-50 text-green-600 flex items-center justify-center font-bold text-lg">
                    {request.vendorId?.name?.charAt(0)}
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900">{request.vendorId?.name}</h3>
                    <p className="text-xs text-gray-500">{request.vendorId?.businessName}</p>
                  </div>
                </div>
                <div className="text-right">
                  {!isPending && (
                    <span className={`inline-block mb-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${isApproved ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                      {isApproved ? 'Paid' : 'Rejected'}
                    </span>
                  )}
                  <p className="text-3xl font-bold text-green-600">₹{netPayout.toLocaleString()}</p>
                  <p className="text-[10px] text-gray-400 uppercase tracking-wider font-semibold mt-1">
                    {isPending ? `Net Payout (after ${tdsPct}% TDS)` : isApproved ? `Net Paid (after ${tdsPct}% TDS)` : 'Requested (not paid)'}
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5">Requested: ₹{request.amount?.toLocaleString()}</p>
                </div>
              </div>

              <div className="bg-gray-50 rounded-lg p-3 mb-4 space-y-2">
                {isPending && isVendorRequest && (
                  <>
                    <div className="flex justify-between text-xs items-center">
                      <span className="text-gray-500">Current Balance</span>
                      <span className={`font-bold ${isInsufficient ? 'text-red-600' : 'text-gray-700'}`}>₹{availableEarnings.toLocaleString()}</span>
                    </div>
                    {/* The whole REQUESTED amount leaves the vendor's wallet.earnings on approval — see
                        settlementController.approveWithdrawal (decEarnings = grossAmount). TDS only
                        reduces what reaches their bank, it doesn't stay in the wallet. */}
                    <div className="flex justify-between text-xs items-center">
                      <span className="text-gray-500">Balance After Withdrawal</span>
                      <span className="font-bold text-gray-700">₹{Math.max(0, availableEarnings - request.amount).toLocaleString()}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500">TDS ({tdsPct}%)</span>
                  <span className="font-bold text-red-600">-₹{tdsAmount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500">Requested Date</span>
                  <span className="font-medium text-gray-700">{formatDate(request.requestDate)}</span>
                </div>
                {!isPending && request.processedDate && (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">{isApproved ? 'Paid Date' : 'Rejected Date'}</span>
                    <span className="font-medium text-gray-700">{formatDate(request.processedDate)}</span>
                  </div>
                )}
                {isApproved && request.transactionReference && (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Transaction Ref</span>
                    <span className="font-medium text-gray-700">{request.transactionReference}</span>
                  </div>
                )}
                {isRejected && request.rejectionReason && (
                  <p className="text-[11px] text-red-600 pt-1 border-t border-red-100 mt-1">Reason: {request.rejectionReason}</p>
                )}
                {request.bankDetails && (
                  <div className="pt-2 border-t border-gray-200 mt-2">
                    <p className="text-xs font-bold text-gray-400 uppercase mb-1">Bank Details</p>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      {Object.entries(request.bankDetails).map(([key, val]) => (
                        <div key={key}>
                          <span className="text-gray-500 capitalize">{key}:</span> <span className="text-gray-800 font-medium">{val}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {isInsufficient && (
                  <p className="text-[10px] text-red-600 font-bold pt-1 border-t border-red-100 mt-1">
                    ⚠ Requested amount exceeds available earnings — approval will be rejected by the server.
                  </p>
                )}
              </div>

              {!isPending ? null : canApproveWithdrawals ? (
                <div className="flex gap-2">
                  <button
                    onClick={() => openApproveWithdrawal(request)}
                    disabled={isInsufficient}
                    title={isInsufficient ? 'Vendor does not have enough available earnings for this amount' : undefined}
                    className="flex-1 py-2.5 bg-green-600 text-white rounded-lg font-bold text-sm shadow-sm hover:bg-green-700 hover:shadow transform active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-green-600 disabled:active:scale-100"
                  >
                    Approve & Pay
                  </button>
                  <button
                    onClick={() => openRejectWithdrawal(request)}
                    className="flex-1 py-2.5 bg-white border border-red-200 text-red-600 rounded-lg font-bold text-sm hover:bg-red-50 active:scale-95 transition-all"
                  >
                    Reject
                  </button>
                </div>
              ) : (
                <div className="py-2.5 bg-gray-50 border border-gray-200 text-center rounded-lg text-xs text-gray-400 font-medium">
                  View Only (Approval Disabled)
                </div>
              )}
              {request.adminNotes && (
                <p className="mt-3 text-xs text-gray-500 italic text-center">"{request.adminNotes}"</p>
              )}
            </div>
          );
        })}
      </div>
    )
  );

  return (
    <div className="space-y-6">
      {/* Dynamic Dashboard Cards */}
      {renderDashboardCards()}

      <div className="flex justify-end gap-3">
        {activeTab === 'withdrawals' && (
          <select
            value={withdrawalStatusFilter}
            onChange={(e) => setWithdrawalStatusFilter(e.target.value)}
            className="px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 shadow-sm outline-none focus:ring-2 focus:ring-green-500/30"
          >
            <option value="pending">Pending</option>
            <option value="approved">Approved (Paid)</option>
            <option value="rejected">Rejected</option>
            <option value="all">All</option>
          </select>
        )}
        <button
          onClick={handleExport}
          className="px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 flex items-center gap-2 shadow-sm transition-all"
        >
          <FiDownload className="w-4 h-4" />
          Export CSV
        </button>
        <button
          onClick={() => loadData()}
          className="px-3 py-2.5 bg-blue-50 text-blue-600 rounded-lg text-sm hover:bg-blue-100 transition-colors"
        >
          <FiClock className="w-4 h-4" />
        </button>
      </div>

      {/* Main Content Area */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden min-h-[400px]">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-gray-500 mt-4 font-medium">Loading data...</p>
          </div>
        ) : (
          <div className="p-6">
            {activeTab === 'pending' && renderPendingSettlements()}
            {activeTab === 'vendors' && renderVendorsList()}
            {activeTab === 'history' && renderHistoryList()}
            {activeTab === 'withdrawals' && renderWithdrawalsList()}
          </div>
        )}
      </div>

      {/* --- Modals --- */}
      {/* Clear Partner Due Modal */}
      <Modal
        isOpen={activeModal === 'clear_due'}
        onClose={closeModals}
        title="Clear Partner Due (बकाया चुकता करें)"
        size="md"
      >
        <form onSubmit={handleClearDueSubmit} className="space-y-4">
          {/* Partner Info Banner */}
          <div className="p-3.5 bg-gradient-to-r from-emerald-50 to-teal-50 rounded-xl border border-emerald-100 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-sm shadow-xs">
                {clearDueVendor?.name?.charAt(0) || 'P'}
              </div>
              <div>
                <p className="font-bold text-gray-900 text-sm">{clearDueVendor?.name}</p>
                <p className="text-xs text-gray-500">{clearDueVendor?.businessName} • {clearDueVendor?.phone}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase text-gray-400">Total Outstanding</p>
              <p className="text-base font-extrabold text-red-600">₹{clearDueVendor?.amountDue?.toLocaleString() || 0}</p>
            </div>
          </div>

          {/* Amount Input */}
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                Clearance Amount (₹) <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => setClearDueAmount(clearDueVendor?.amountDue?.toString() || '0')}
                className="text-xs font-bold text-emerald-600 hover:text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md hover:bg-emerald-100 transition-colors"
              >
                Clear Full Due (₹{clearDueVendor?.amountDue?.toLocaleString()})
              </button>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-gray-500 font-bold">₹</span>
              <input
                type="number"
                step="any"
                min="1"
                max={clearDueVendor?.amountDue || undefined}
                value={clearDueAmount}
                onChange={(e) => setClearDueAmount(e.target.value)}
                placeholder="Enter amount to clear"
                className="w-full p-2.5 pl-8 border border-gray-300 rounded-xl text-sm font-semibold focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                required
              />
            </div>
          </div>

          {/* Payment Method Selector */}
          <div>
            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block mb-1">
              Payment Method (भुगतान माध्यम) <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: 'cash', label: 'Cash', icon: '💵' },
                { id: 'upi', label: 'UPI / QR', icon: '📱' },
                { id: 'bank_transfer', label: 'Bank Transfer', icon: '🏦' },
                { id: 'other', label: 'Other', icon: '📝' }
              ].map(method => (
                <button
                  type="button"
                  key={method.id}
                  onClick={() => setClearDueMethod(method.id)}
                  className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition-all text-center ${
                    clearDueMethod === method.id
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-700 shadow-xs'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  <span className="block text-sm mb-0.5">{method.icon}</span>
                  <span className="truncate block">{method.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Reference / UTR Number */}
          <div>
            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block mb-1">
              Payment Reference / UTR / Receipt No.
            </label>
            <input
              type="text"
              value={clearDueReference}
              onChange={(e) => setClearDueReference(e.target.value)}
              placeholder="e.g. UPI Ref, NEFT UTR, Cash receipt no..."
              className="w-full p-2.5 border border-gray-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
            />
          </div>

          {/* Admin Notes */}
          <div>
            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block mb-1">
              Notes (टिप्पणी - optional)
            </label>
            <textarea
              value={clearDueNotes}
              onChange={(e) => setClearDueNotes(e.target.value)}
              placeholder="Additional details about this settlement..."
              rows={2}
              className="w-full p-2.5 border border-gray-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
            />
          </div>

          {/* Live Balance Preview */}
          {parseFloat(clearDueAmount) > 0 && (
            <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs space-y-1.5">
              <div className="flex justify-between text-gray-600">
                <span>Current Outstanding Due:</span>
                <span className="font-semibold">₹{clearDueVendor?.amountDue?.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Amount to Clear:</span>
                <span>-₹{parseFloat(clearDueAmount).toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-gray-900 font-bold pt-1.5 border-t border-gray-200">
                <span>Remaining Due After Settlement:</span>
                <span className={Math.max(0, (clearDueVendor?.amountDue || 0) - parseFloat(clearDueAmount)) === 0 ? 'text-emerald-600' : 'text-gray-900'}>
                  ₹{Math.max(0, (clearDueVendor?.amountDue || 0) - parseFloat(clearDueAmount)).toLocaleString()}
                </span>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={closeModals} type="button">
              Cancel
            </Button>
            <Button
              type="submit"
              isLoading={actionLoading}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              Confirm Due Clearance
            </Button>
          </div>
        </form>
      </Modal>

      {/* Approve Settlement Modal */}
      <Modal
        isOpen={activeModal === 'approve_settlement'}
        onClose={closeModals}
        title="Approve Settlement"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600">
            Are you sure you want to approve this settlement of
            <span className="font-bold text-gray-900 mx-1">₹{selectedItem?.amount?.toLocaleString()}</span>
            from {selectedItem?.vendorId?.name}?
          </p>
          <div className="flex justify-end gap-3 mt-6">
            <Button variant="ghost" onClick={closeModals}>Cancel</Button>
            <Button
              onClick={handleApproveSettlement}
              isLoading={actionLoading}
              className="bg-green-600 hover:bg-green-700 text-white"
            >
              Confirm Approval
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reject Settlement Modal */}
      <Modal
        isOpen={activeModal === 'reject_settlement'}
        onClose={closeModals}
        title="Reject Settlement"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600">Please provide a reason for rejecting this settlement.</p>
          <textarea
            value={modalInput}
            onChange={(e) => setModalInput(e.target.value)}
            placeholder="e.g., Transaction ID not found, Invalid screenshot..."
            className="w-full p-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all"
            rows={3}
          />
          <div className="flex justify-end gap-3 mt-4">
            <Button variant="ghost" onClick={closeModals}>Cancel</Button>
            <Button
              onClick={handleRejectSettlement}
              isLoading={actionLoading}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              Reject Settlement
            </Button>
          </div>
        </div>
      </Modal>

      {/* Block Vendor Modal */}
      <Modal
        isOpen={activeModal === 'block_vendor'}
        onClose={closeModals}
        title="Block Vendor"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600">
            Blocking <span className="font-bold">{selectedItem?.name}</span> will prevent them from accepting new cash jobs.
          </p>
          <textarea
            value={modalInput}
            onChange={(e) => setModalInput(e.target.value)}
            placeholder="Reason for blocking..."
            className="w-full p-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all"
            rows={3}
          />
          <div className="flex justify-end gap-3 mt-4">
            <Button variant="ghost" onClick={closeModals}>Cancel</Button>
            <Button
              onClick={handleBlockVendor}
              isLoading={actionLoading}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              Block Vendor
            </Button>
          </div>
        </div>
      </Modal>

      {/* Unblock Vendor Modal */}
      <Modal
        isOpen={activeModal === 'unblock_vendor'}
        onClose={closeModals}
        title="Unblock Vendor"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600">
            Are you sure you want to unblock <span className="font-bold text-gray-900">{selectedItem?.name}</span>?
            Their cash limit and blocking status will be reset.
          </p>
          <div className="flex justify-end gap-3 mt-6">
            <Button variant="ghost" onClick={closeModals}>Cancel</Button>
            <Button
              onClick={handleUnblockVendorSubmit}
              isLoading={actionLoading}
              className="bg-orange-600 hover:bg-orange-700 text-white"
            >
              Confirm Unblock
            </Button>
          </div>
        </div>
      </Modal>

      {/* Update Limit Modal */}
      <Modal
        isOpen={activeModal === 'update_limit'}
        onClose={closeModals}
        title="Update Cash Limit"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600">Set a new cash collection limit for {selectedItem?.name}.</p>
          {/* BUG-031: show current exposure alongside the input so admin sees the consequence
              before saving, not just after — the "validation" half of the fix. */}
          <p className="text-xs text-gray-500 -mt-2">
            Current exposure (dues − earnings): <span className="font-bold text-gray-700">₹{Math.max(0, (selectedItem?.dues || 0) - (selectedItem?.earnings || 0)).toLocaleString()}</span>
          </p>
          <div className="relative">
            <span className="absolute left-3 top-3 text-gray-500 font-bold">₹</span>
            <input
              type="number"
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              className="w-full p-3 pl-8 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
            />
          </div>
          {modalInput !== '' && !isNaN(modalInput) && Number(modalInput) < Math.max(0, (selectedItem?.dues || 0) - (selectedItem?.earnings || 0)) && (
            <p className="text-xs text-red-600 font-semibold bg-red-50 border border-red-100 rounded-lg p-2">
              ⚠ This limit is below the vendor's current exposure — saving will block them from accepting new cash-payment jobs until dues are settled.
            </p>
          )}
          <div className="flex justify-end gap-3 mt-4">
            <Button variant="ghost" onClick={closeModals}>Cancel</Button>
            <Button
              onClick={handleUpdateLimitSubmit}
              isLoading={actionLoading}
            >
              Update Limit
            </Button>
          </div>
        </div>
      </Modal>

      {/* Approve Withdrawal Modal */}
      <Modal
        isOpen={activeModal === 'approve_withdrawal'}
        onClose={closeModals}
        title="Approve Withdrawal"
        size="md"
      >
        <div className="space-y-5">
          <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-100">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center text-white font-black text-sm">
              {selectedItem?.vendorId?.name?.charAt(0) || 'V'}
            </div>
            <div>
              <p className="font-bold text-gray-900 text-sm">{selectedItem?.vendorId?.name}</p>
              <p className="text-xs text-gray-500">{selectedItem?.vendorId?.businessName}</p>
            </div>
          </div>

          {/* Fee Breakdown */}
          <div className="bg-gray-50 rounded-xl p-4 border border-gray-200 space-y-3">
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Payout Breakdown</h4>

            {selectedItem?.vendorId && (
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-600">Current Balance</span>
                <span className="font-bold text-gray-900">₹{(selectedItem.vendorId?.wallet?.earnings || 0).toLocaleString()}</span>
              </div>
            )}

            <div className="flex justify-between items-center text-sm">
              <span className="text-gray-600">Gross Amount</span>
              <span className="font-bold text-gray-900">₹{selectedItem?.amount?.toLocaleString()}</span>
            </div>

            {selectedItem?.vendorId && (
              // The whole gross amount leaves wallet.earnings on approval — see
              // settlementController.approveWithdrawal (decEarnings = grossAmount).
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-600">Balance After Withdrawal</span>
                <span className="font-bold text-gray-900">₹{Math.max(0, (selectedItem.vendorId?.wallet?.earnings || 0) - (selectedItem?.amount || 0)).toLocaleString()}</span>
              </div>
            )}

            <div className="flex justify-between items-center text-sm">
              <div className="flex items-center gap-1">
                <span className="text-gray-600">TDS Deduction</span>
                <span className="text-[10px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded font-bold">{settings?.tdsPercentage || 1}%</span>
              </div>
              <span className="font-bold text-red-600">-₹{Math.round((selectedItem?.amount * (settings?.tdsPercentage || 1)) / 100).toLocaleString()}</span>
            </div>

            {/* Platform Commission is set at Admin → Commission and already deducted when the
                booking itself was settled — a withdrawal never charges it a second time. */}
            <p className="text-[10px] text-gray-400">Platform Commission was already deducted when each booking settled — see Admin → Commission. Not charged again here.</p>

            <div className="pt-3 border-t border-gray-200 flex justify-between items-center">
              <span className="font-bold text-gray-800">Final Net Payout</span>
              <span className="text-xl font-black text-green-600">
                ₹{Math.round(selectedItem?.amount - (selectedItem?.amount * (settings?.tdsPercentage || 1) / 100)).toLocaleString()}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Transaction Reference</label>
            <input
              type="text"
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              placeholder="Enter Transaction ID / Ref No."
              maxLength={40}
              className={`w-full p-3 border rounded-xl focus:ring-2 outline-none ${modalInput.trim() && validateTransactionReference(modalInput) ? 'border-red-400 focus:ring-red-400' : 'border-gray-300 focus:ring-green-500'}`}
            />
            {modalInput.trim() && validateTransactionReference(modalInput) ? (
              <p className="text-xs text-red-600 mt-1">{validateTransactionReference(modalInput)}</p>
            ) : (
              <p className="text-xs text-gray-400 mt-1">Reference ID for the manual bank transfer.</p>
            )}
          </div>

          <div className="flex justify-end gap-3 mt-4">
            <Button variant="ghost" onClick={closeModals}>Cancel</Button>
            <Button
              onClick={handleApproveWithdrawalSubmit}
              isLoading={actionLoading}
              disabled={!!validateTransactionReference(modalInput)}
              className="bg-green-600 hover:bg-green-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Confirm Payment
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reject Withdrawal Modal */}
      <Modal
        isOpen={activeModal === 'reject_withdrawal'}
        onClose={closeModals}
        title="Reject Withdrawal"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600">Reason for rejection:</p>
          <textarea
            value={modalInput}
            onChange={(e) => setModalInput(e.target.value)}
            placeholder="Reason for rejecting withdrawal..."
            className="w-full p-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-red-500 outline-none"
            rows={3}
          />
          <div className="flex justify-end gap-3 mt-4">
            <Button variant="ghost" onClick={closeModals}>Cancel</Button>
            <Button
              onClick={handleRejectWithdrawalSubmit}
              isLoading={actionLoading}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              Reject Request
            </Button>
          </div>
        </div>
      </Modal>

      {/* Vendor Ledger Modal — BUG-018 fix: line-item traceability for the "Amount Due" shown on
          the Vendors with Due tab, using the existing (previously unreachable) getVendorLedger API */}
      <Modal
        isOpen={activeModal === 'vendor_ledger'}
        onClose={closeModals}
        title={`Ledger — ${ledgerVendor?.name || ''}`}
        size="lg"
      >
        {ledgerLoading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-red-50 border border-red-100 rounded-xl p-3">
                <p className="text-[10px] font-bold text-red-500 uppercase tracking-wider">Amount Due (owed to admin)</p>
                <p className="text-xl font-black text-red-600">₹{(ledgerData?.vendor?.dues ?? ledgerVendor?.amountDue ?? 0).toLocaleString()}</p>
              </div>
              <div className="bg-green-50 border border-green-100 rounded-xl p-3">
                <p className="text-[10px] font-bold text-green-600 uppercase tracking-wider">Earnings (owed by admin)</p>
                <p className="text-xl font-black text-green-700">₹{(ledgerData?.vendor?.earnings ?? 0).toLocaleString()}</p>
              </div>
            </div>

            <div className="border border-gray-100 rounded-xl overflow-hidden">
              <div className="max-h-[50vh] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-gray-50">
                    <tr className="border-b border-gray-200">
                      <th className="px-4 py-2.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Date</th>
                      <th className="px-4 py-2.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Type</th>
                      <th className="px-4 py-2.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Description</th>
                      <th className="px-4 py-2.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider text-right">Amount</th>
                      <th className="px-4 py-2.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider text-right">Balance After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(ledgerData?.data || []).map(txn => (
                      <tr key={txn._id} className="hover:bg-gray-50/50">
                        <td className="px-4 py-2.5 text-xs text-gray-600 whitespace-nowrap">{formatDate(txn.createdAt)}</td>
                        <td className="px-4 py-2.5 text-xs">
                          <span className="inline-block px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-semibold capitalize">{txn.type?.replace(/_/g, ' ')}</span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-gray-600 max-w-[240px]">
                          <p className="truncate" title={txn.description}>{txn.description}</p>
                          {/* Cash collection rows already carry the vendor/admin split in
                              metadata (see commissionService.js#processBookingCompletion) — surface
                              it here so admin can see, per cash job, exactly how much of that cash
                              the vendor rightfully kept vs. what's still owed back (GST-inclusive),
                              instead of only the raw total collected. */}
                          {(txn.type === 'cash_collected' || txn.type === 'cash_collection') && txn.metadata?.vendorShare !== undefined && (
                            <p className="text-[10px] text-gray-400 mt-0.5">
                              Vendor kept ₹{Number(txn.metadata.vendorShare).toLocaleString()} · Admin due ₹{Math.max(0, (txn.amount || 0) - Number(txn.metadata.vendorShare)).toFixed(2)}
                              {txn.metadata.adminMarginGst !== undefined && ` (incl. ₹${Number(txn.metadata.adminMarginGst).toFixed(2)} GST)`}
                            </p>
                          )}
                        </td>
                        <td className={`px-4 py-2.5 text-xs font-bold text-right whitespace-nowrap ${['debit', 'withdrawal', 'tds_deduction', 'platform_fee'].includes(txn.type) ? 'text-red-600' : 'text-green-600'}`}>
                          ₹{txn.amount?.toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-gray-500 text-right whitespace-nowrap">₹{txn.balanceAfter?.toLocaleString() ?? '—'}</td>
                      </tr>
                    ))}
                    {(!ledgerData?.data || ledgerData.data.length === 0) && (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-sm text-gray-400">No transactions recorded for this vendor yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            {ledgerData?.pagination?.total > (ledgerData?.data?.length || 0) && (
              <p className="text-[11px] text-gray-400 text-center">
                Showing latest {ledgerData.data.length} of {ledgerData.pagination.total} transactions.
              </p>
            )}
          </div>
        )}
      </Modal>

    </div>
  );
};

export default SettlementManagement;
