import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiSearch, FiDownload, FiTrendingUp, FiTrendingDown, FiAlertCircle, FiCheckCircle, FiClock, FiXCircle, FiPercent, FiX, FiCreditCard, FiChevronDown, FiUsers, FiLayers, FiUser, FiCheck } from 'react-icons/fi';
import { adminTransactionService } from '../../../../services/adminTransactionService';
import api from '../../../../services/api';
import toast from 'react-hot-toast';
import { exportToCSV, formatCurrencyIndian } from '../../../../utils/csvExport';
import { FaRupeeSign } from 'react-icons/fa';

// Plain-English description of every Transaction.type this page can show, so an admin never has
// to decode raw values like "earnings_credit". `dir` is from the PLATFORM's point of view:
// 'in' = money received by the platform, 'out' = money paid out to a vendor/customer.
// `entity` is who the section's per-party breakdown groups by. Tailwind class strings are spelled
// out in full (not built dynamically) so they survive the build's class purging.
const TX_META = {
  payment: {
    label: 'Customer Payments', desc: 'Money customers paid online for their bookings and add-ons.',
    dir: 'in', entity: 'user', icon: FiCreditCard,
    iconWrap: 'bg-blue-100 text-blue-600', soft: 'bg-blue-50/50', bar: 'bg-blue-500'
  },
  online_collection: {
    label: 'Online Collections', desc: 'Online booking payments recorded against the vendor who did the job.',
    dir: 'in', entity: 'vendor', icon: FiTrendingUp,
    iconWrap: 'bg-indigo-100 text-indigo-600', soft: 'bg-indigo-50/50', bar: 'bg-indigo-500'
  },
  earnings_credit: {
    label: 'Vendor Earnings', desc: 'What each vendor earned and was credited after a completed booking.',
    dir: 'out', entity: 'vendor', icon: FaRupeeSign,
    iconWrap: 'bg-emerald-100 text-emerald-600', soft: 'bg-emerald-50/50', bar: 'bg-emerald-500'
  },
  material_money: {
    label: 'Painting Material Money', desc: 'Material cost of painting jobs passed to the vendor to pay the shop (not an earning).',
    dir: 'out', entity: 'vendor', icon: FiLayers,
    iconWrap: 'bg-sky-100 text-sky-600', soft: 'bg-sky-50/50', bar: 'bg-sky-500'
  },
  cash_collection: {
    label: 'Cash Job – Admin Due', desc: 'Platform share a vendor owes after collecting cash from the customer.',
    dir: 'in', entity: 'vendor', icon: FiLayers,
    iconWrap: 'bg-amber-100 text-amber-600', soft: 'bg-amber-50/50', bar: 'bg-amber-500'
  },
  cash_collected: {
    label: 'Cash Collected', desc: 'Cash payments collected from customers.',
    dir: 'in', entity: 'user', icon: FaRupeeSign,
    iconWrap: 'bg-amber-100 text-amber-600', soft: 'bg-amber-50/50', bar: 'bg-amber-500'
  },
  lead_freeze: {
    label: 'Lead Fee Frozen', desc: 'Acceptance fee held from a vendor until the work is done (not income).',
    dir: 'in', entity: 'vendor', icon: FiCreditCard,
    iconWrap: 'bg-sky-100 text-sky-600', soft: 'bg-sky-50/50', bar: 'bg-sky-500'
  },
  lead_unfreeze: {
    label: 'Lead Fee Returned', desc: 'Held acceptance fee returned to the vendor after work done / cancellation.',
    dir: 'out', entity: 'vendor', icon: FiCreditCard,
    iconWrap: 'bg-emerald-100 text-emerald-600', soft: 'bg-emerald-50/50', bar: 'bg-emerald-500'
  },
  booking_acceptance: {
    label: 'Lead Acceptance Fees', desc: 'Fee charged to a vendor’s credits when they accept a booking.',
    dir: 'in', entity: 'vendor', icon: FiCreditCard,
    iconWrap: 'bg-teal-100 text-teal-600', soft: 'bg-teal-50/50', bar: 'bg-teal-500'
  },
  credit: {
    label: 'Loyalty & Credits', desc: 'Loyalty points and credits given to customers.',
    dir: 'out', entity: 'user', icon: FiPercent,
    iconWrap: 'bg-purple-100 text-purple-600', soft: 'bg-purple-50/50', bar: 'bg-purple-500'
  },
  debit: {
    label: 'Wallet Debits', desc: 'Amounts deducted from a wallet.',
    dir: 'out', entity: 'user', icon: FiTrendingDown,
    iconWrap: 'bg-orange-100 text-orange-600', soft: 'bg-orange-50/50', bar: 'bg-orange-500'
  },
  refund: {
    label: 'Refunds', desc: 'Money returned to customers.',
    dir: 'out', entity: 'user', icon: FiAlertCircle,
    iconWrap: 'bg-rose-100 text-rose-600', soft: 'bg-rose-50/50', bar: 'bg-rose-500'
  }
};

const FALLBACK_META = {
  label: 'Other', desc: 'Other ledger entry.', dir: 'in', entity: 'user', icon: FiCreditCard,
  iconWrap: 'bg-gray-100 text-gray-600', soft: 'bg-gray-50', bar: 'bg-gray-500'
};

const getMeta = (type) => TX_META[type] || { ...FALLBACK_META, label: type || 'Other' };

const SECTION_ORDER = ['payment', 'earnings_credit', 'material_money', 'online_collection', 'cash_collection', 'cash_collected', 'booking_acceptance', 'lead_freeze', 'lead_unfreeze', 'credit', 'debit', 'refund'];

const initials = (name = '') =>
  String(name).split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// The person/business a transaction is "about" for display and for the per-party breakdown.
// Prefers the section's own entity (e.g. vendor for earnings), falling back to whoever is present.
const partyOf = (tx, prefer) => {
  const vendor = tx.vendorId && {
    id: `v_${tx.vendorId._id || tx.vendorId}`,
    name: tx.vendorId.businessName || tx.vendorId.name || 'Vendor',
    email: tx.vendorId.email, phone: tx.vendorId.phone, role: 'Vendor'
  };
  const user = tx.userId && {
    id: `u_${tx.userId._id || tx.userId}`,
    name: tx.userId.name || 'Customer',
    email: tx.userId.email, phone: tx.userId.phone, role: 'Customer'
  };
  const worker = tx.workerId && {
    id: `w_${tx.workerId._id || tx.workerId}`,
    name: tx.workerId.name || 'Worker',
    email: tx.workerId.email, phone: tx.workerId.phone, role: 'Worker'
  };
  const ordered = prefer === 'vendor' ? [vendor, user, worker] : [user, vendor, worker];
  return ordered.find(Boolean) || { id: 'unknown', name: 'Unknown', role: '—' };
};

// Settlement figures snapshotted on the ledger row at completion — shown in the expanded row.
const getMetaDetails = (metadata) => {
  if (!metadata) return [];
  const fields = [
    ['totalCashCollected', 'Cash collected'],
    ['vendorShare', 'Vendor share'],
    ['adminDue', 'Admin due'],
    ['adminCommission', 'Admin commission'],
    ['adminMarginNet', 'Admin net margin']
  ];
  return fields
    .filter(([key]) => typeof metadata[key] === 'number')
    .map(([key, label]) => ({ label, value: metadata[key] }));
};

const formatDay = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const formatTime = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

// Section dropdown — an in-flow, height-capped list (not a native <select>), so each option can
// carry its own icon + one-line explanation and can never render outside the viewport.
const SectionPicker = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const current = value === 'all' ? null : getMeta(value);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm text-left hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          {current ? (
            <span className={`h-6 w-6 rounded-md flex items-center justify-center shrink-0 ${current.iconWrap}`}>
              <current.icon className="w-3.5 h-3.5" />
            </span>
          ) : (
            <span className="h-6 w-6 rounded-md flex items-center justify-center shrink-0 bg-gray-200 text-gray-600">
              <FiLayers className="w-3.5 h-3.5" />
            </span>
          )}
          <span className="font-semibold text-gray-800 truncate">{current ? current.label : 'All Transactions'}</span>
        </span>
        <FiChevronDown className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-[300px] bg-white border border-gray-200 rounded-xl shadow-xl max-h-80 overflow-y-auto py-1">
          {[{ key: 'all', label: 'All Transactions', desc: 'Every entry, newest first.', icon: FiLayers, iconWrap: 'bg-gray-200 text-gray-600' },
            ...SECTION_ORDER.map((key) => ({ key, ...getMeta(key) }))].map((opt) => {
            const selected = opt.key === value;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => { onChange(opt.key); setOpen(false); }}
                className={`w-full flex items-start gap-3 px-3 py-2 text-left hover:bg-blue-50/60 cursor-pointer ${selected ? 'bg-blue-50' : ''}`}
              >
                <span className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${opt.iconWrap}`}>
                  <opt.icon className="w-3.5 h-3.5" />
                </span>
                <span className="min-w-0">
                  <span className={`block text-sm font-semibold ${selected ? 'text-blue-700' : 'text-gray-800'}`}>{opt.label}</span>
                  <span className="block text-[11px] text-gray-500 leading-snug">{opt.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const TAX_TYPE_OPTIONS = [
  { value: 'all', label: 'All Taxes' },
  { value: 'gst', label: 'Platform GST' },
  { value: 'cgst', label: 'Vendor CGST' },
  { value: 'sgst', label: 'Vendor SGST' },
];

const TaxTypePicker = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const current = TAX_TYPE_OPTIONS.find(o => o.value === value) || TAX_TYPE_OPTIONS[0];

  return (
    <div className="relative w-full sm:w-44" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 border rounded-lg text-sm text-left transition-all cursor-pointer ${
          open
            ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white'
            : 'border-gray-200 hover:border-gray-300'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="h-6 w-6 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <FiPercent className="w-3.5 h-3.5" />
          </span>
          <span className="truncate text-sm font-semibold text-gray-800">{current.label}</span>
        </span>
        <FiChevronDown className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-1 w-full bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden py-1">
          {TAX_TYPE_OPTIONS.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs cursor-pointer hover:bg-blue-50/60 transition-colors ${
                  isSelected ? 'bg-blue-50 font-semibold text-blue-700' : 'text-gray-700'
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && <FiCheck className="w-3.5 h-3.5 text-blue-600" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// Searchable Vendor Picker with modern styled dropdown
const VendorPicker = ({ vendors = [], value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setSearch('');
      return undefined;
    }
    const t = setTimeout(() => searchInputRef.current?.focus(), 50);
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const selectedVendor = value && value !== 'all'
    ? vendors.find(v => {
        const id = v._id || v.vendorId?._id || v.vendorId;
        return String(id) === String(value);
      })
    : null;

  const displayName = selectedVendor
    ? (selectedVendor.businessName || selectedVendor.name || selectedVendor.vendorId?.businessName || selectedVendor.vendorId?.name || 'Unknown Vendor')
    : 'All Vendors';

  const filtered = vendors.filter(v => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const bName = (v.businessName || v.vendorId?.businessName || '').toLowerCase();
    const pName = (v.name || v.vendorId?.name || '').toLowerCase();
    const phone = (v.phone || v.vendorId?.phone || '').toLowerCase();
    return bName.includes(q) || pName.includes(q) || phone.includes(q);
  });

  return (
    <div className="relative w-full sm:w-64" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 border rounded-lg text-sm text-left transition-all cursor-pointer ${
          open
            ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white'
            : 'border-gray-200 hover:border-gray-300'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className={`h-6 w-6 rounded-md flex items-center justify-center shrink-0 ${
            selectedVendor ? 'bg-blue-100 text-blue-600' : 'bg-gray-200 text-gray-500'
          }`}>
            <FiUser className="w-3.5 h-3.5" />
          </span>
          <span className={`truncate text-sm ${selectedVendor ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
            {displayName}
          </span>
        </span>

        <span className="flex items-center gap-1 shrink-0">
          {selectedVendor && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onChange('all');
              }}
              className="p-1 hover:bg-gray-200 rounded text-gray-400 hover:text-gray-600 transition cursor-pointer"
              title="Clear vendor filter"
            >
              <FiX className="w-3 h-3" />
            </span>
          )}
          <FiChevronDown className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-1 w-full min-w-[280px] sm:min-w-[320px] bg-white border border-gray-200 rounded-xl shadow-2xl overflow-hidden py-1">
          {/* Search bar inside dropdown */}
          <div className="p-2 border-b border-gray-100 bg-gray-50/70">
            <div className="relative">
              <FiSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search vendor by name, phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-700 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Vendors list */}
          <div className="max-h-64 overflow-y-auto divide-y divide-gray-50">
            {/* All Vendors option */}
            <button
              type="button"
              onClick={() => {
                onChange('all');
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-blue-50/60 cursor-pointer transition-colors ${
                value === 'all' || !value ? 'bg-blue-50 font-semibold text-blue-700' : 'text-gray-700'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span className="h-6 w-6 rounded-md bg-gray-100 flex items-center justify-center text-gray-500 text-xs font-semibold">
                  *
                </span>
                <span className="text-sm font-medium">All Vendors ({vendors.length})</span>
              </span>
              {(value === 'all' || !value) && <FiCheck className="w-4 h-4 text-blue-600" />}
            </button>

            {filtered.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">
                No vendors found matching "{search}"
              </div>
            ) : (
              filtered.map(v => {
                const vId = v._id || v.vendorId?._id || v.vendorId;
                const bName = v.businessName || v.vendorId?.businessName;
                const pName = v.name || v.vendorId?.name;
                const phone = v.phone || v.vendorId?.phone;
                const isSelected = String(vId) === String(value);

                return (
                  <button
                    key={vId}
                    type="button"
                    onClick={() => {
                      onChange(String(vId));
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-left hover:bg-blue-50/60 cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      <span className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                        isSelected ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'
                      }`}>
                        {(bName || pName || 'V').charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <span className={`block text-xs font-semibold truncate ${
                          isSelected ? 'text-blue-700' : 'text-gray-800'
                        }`}>
                          {bName || pName || 'Unknown Vendor'}
                        </span>
                        {((bName && pName && bName !== pName) || phone) && (
                          <span className="block text-[10px] text-gray-400 truncate">
                            {bName && pName && bName !== pName ? `${pName} • ` : ''}
                            {phone || ''}
                          </span>
                        )}
                      </div>
                    </div>
                    {isSelected && <FiCheck className="w-4 h-4 text-blue-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};


const PaymentOverview = () => {
  const [stats, setStats] = useState({
    totalRevenue: 0,
    totalRefunds: 0,
    netRevenue: 0,
    totalGST: 0,
    totalCGST: 0,
    totalSGST: 0,
    totalDeductions: 0,
    deductionCount: 0
  });

  // Deduction Amount tab — every 'booking_acceptance' Transaction (the lead-acceptance fee
  // charged to a vendor's credits the moment they accept a booking). Kept as its own tab/section
  // rather than folded into Total Revenue above, since it's a distinct revenue stream (from
  // vendors, not customers) admin asked to see called out on its own.
  const [deductions, setDeductions] = useState([]);
  const [deductionsLoading, setDeductionsLoading] = useState(false);
  const [deductionsPagination, setDeductionsPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    pages: 0
  });

  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    pages: 0
  });

  const [filters, setFilters] = useState({
    search: '',
    status: 'all',
    type: 'all'
  });

  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Section view: which row is expanded, and the "where did the money go" rollup for the picked
  // section (fetched with a large page size so the totals cover more than just the visible page).
  const [expandedId, setExpandedId] = useState(null);
  const [sectionSummary, setSectionSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [showAllParties, setShowAllParties] = useState(false);
  const [expandedParty, setExpandedParty] = useState(null);

  // Refunds tab — every Transaction of type 'refund' (cancelled-booking refunds to the customer's
  // wallet, admin-approved cancellations, etc.), with its own search/pagination and a total that
  // covers ALL refunds, not just the visible page.
  const [refunds, setRefunds] = useState([]);
  const [refundsLoading, setRefundsLoading] = useState(false);
  const [refundsPagination, setRefundsPagination] = useState({ page: 1, limit: 10, total: 0, pages: 0 });
  const [refundSearch, setRefundSearch] = useState('');
  const [debouncedRefundSearch, setDebouncedRefundSearch] = useState('');
  const [refundTotals, setRefundTotals] = useState({ total: 0, count: 0, customers: 0 });

  // ── NEW: Tab and Breakdown States ──
  const [activeTab, setActiveTab] = useState('transactions');
  const [vendors, setVendors] = useState([]);
  const [breakdownData, setBreakdownData] = useState([]);
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [breakdownPagination, setBreakdownPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    pages: 0
  });
  const [breakdownFilters, setBreakdownFilters] = useState({
    search: '',
    taxType: 'all',
    vendorId: 'all'
  });
  const [debouncedBreakdownSearch, setDebouncedBreakdownSearch] = useState('');
  const [selectedTaxDetails, setSelectedTaxDetails] = useState(null);

  // GST Overview tab — platform-wide GST, one card per source, distinct from the "Tax Earnings"
  // tab above (which lists individual bookings). Includes credit-package-purchase GST, which
  // was being charged for real at checkout but never reported anywhere before now.
  const [gstOverview, setGstOverview] = useState(null);
  const [gstLoading, setGstLoading] = useState(false);

  // Sync pathname to activeTab. Both "Payment Overview" and "Tax Earnings" sidebar links point
  // at this same component (/admin/payments/overview and /admin/payments/taxes), so switching
  // between them via the sidebar never unmounts/remounts it — only the URL changes. Reading
  // `window.location.pathname` directly (as this used to) isn't reactive: the effect only
  // re-fires when THIS component re-renders for some other reason, which sidebar navigation
  // alone doesn't cause, so clicking "Tax Earnings" after "Payment Overview" was already open
  // silently left the same tab showing. useLocation() is driven by the Router's own context, so
  // it reliably re-renders this component on every route change, including this same-component
  // sibling-route case.
  const location = useLocation();
  useEffect(() => {
    if (location.pathname.endsWith('/taxes')) {
      setActiveTab('taxes');
    } else if (location.pathname.endsWith('/overview')) {
      setActiveTab('transactions');
    }
  }, [location.pathname]);

  // Debounce search for transactions
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(filters.search);
    }, 500);
    return () => clearTimeout(timer);
  }, [filters.search]);

  // Debounce search for breakdown
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedBreakdownSearch(breakdownFilters.search);
    }, 500);
    return () => clearTimeout(timer);
  }, [breakdownFilters.search]);

  // Fetch vendors list for filters on mount
  useEffect(() => {
    const fetchVendors = async () => {
      try {
        const res = await adminTransactionService.getVendorBalances({ limit: 1000 });
        if (res.success) {
          setVendors(res.data || []);
        }
      } catch (err) {
        console.error('Error fetching vendors for filter:', err);
      }
    };
    fetchVendors();
  }, []);

  useEffect(() => {
    if (activeTab === 'transactions') {
      fetchData();
    }
  }, [pagination.page, debouncedSearch, filters.status, filters.type, activeTab]);

  useEffect(() => {
    if (activeTab !== 'transactions' || filters.type === 'all') {
      setSectionSummary(null);
      return undefined;
    }
    let cancelled = false;
    const loadSummary = async () => {
      setSummaryLoading(true);
      try {
        const res = await adminTransactionService.getAllTransactions({
          page: 1,
          limit: 1000,
          type: filters.type,
          status: filters.status
        });
        if (cancelled || !res.success) return;
        const rows = res.data || [];
        const prefer = getMeta(filters.type).entity;
        const byParty = new Map();
        let total = 0;
        rows.forEach((tx) => {
          const amount = Number(tx.amount) || 0;
          total += amount;
          const party = partyOf(tx, prefer);
          const entry = byParty.get(party.id) || { id: party.id, name: party.name, amount: 0, count: 0, bookings: new Map() };
          entry.amount += amount;
          entry.count += 1;
          // Which booking each rupee came from — grouped so a booking with several ledger rows
          // (e.g. payment + add-on payment) shows once with its combined amount.
          const bookingNo = tx.bookingId?.bookingNumber;
          if (bookingNo) entry.bookings.set(bookingNo, (entry.bookings.get(bookingNo) || 0) + amount);
          byParty.set(party.id, entry);
        });
        setSectionSummary({
          total,
          loaded: rows.length,
          count: res.pagination?.total ?? rows.length,
          parties: Array.from(byParty.values())
            .map((p) => ({ ...p, bookings: Array.from(p.bookings, ([no, amount]) => ({ no, amount })) }))
            .sort((a, b) => b.amount - a.amount)
        });
      } catch (err) {
        console.error('Error loading section summary:', err);
        if (!cancelled) setSectionSummary(null);
      } finally {
        if (!cancelled) setSummaryLoading(false);
      }
    };
    loadSummary();
    return () => { cancelled = true; };
  }, [filters.type, filters.status, activeTab]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedRefundSearch(refundSearch), 500);
    return () => clearTimeout(timer);
  }, [refundSearch]);

  useEffect(() => {
    if (activeTab !== 'refunds') return undefined;
    let cancelled = false;
    const load = async () => {
      setRefundsLoading(true);
      try {
        const [pageRes, allRes] = await Promise.all([
          adminTransactionService.getAllTransactions({
            page: refundsPagination.page,
            limit: refundsPagination.limit,
            type: 'refund',
            search: debouncedRefundSearch
          }),
          // Whole-set totals, independent of the search box and the current page
          adminTransactionService.getAllTransactions({ page: 1, limit: 1000, type: 'refund' })
        ]);
        if (cancelled) return;
        if (pageRes.success) {
          setRefunds(pageRes.data || []);
          setRefundsPagination(prev => ({ ...prev, total: pageRes.pagination.total, pages: pageRes.pagination.pages }));
        }
        if (allRes.success) {
          const rows = allRes.data || [];
          setRefundTotals({
            total: rows.reduce((s, t) => s + (Number(t.amount) || 0), 0),
            count: allRes.pagination?.total ?? rows.length,
            customers: new Set(rows.map(t => String(t.userId?._id || t.userId || ''))).size
          });
        }
      } catch (err) {
        console.error('Error fetching refunds:', err);
        if (!cancelled) toast.error('Failed to load refunds');
      } finally {
        if (!cancelled) setRefundsLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [activeTab, refundsPagination.page, refundsPagination.limit, debouncedRefundSearch]);

  useEffect(() => {
    if (activeTab === 'commissions' || activeTab === 'taxes') {
      fetchBreakdownData();
    }
  }, [breakdownPagination.page, debouncedBreakdownSearch, breakdownFilters.taxType, breakdownFilters.vendorId, activeTab]);

  useEffect(() => {
    if (activeTab === 'deductions') {
      fetchDeductions();
    }
  }, [deductionsPagination.page, activeTab]);

  // Fetched once on mount (not gated behind the GST Overview tab) so the "Overall GST" summary
  // is already visible in the top stats strip the moment this page opens, per admin's ask —
  // previously the only place to see any GST breakdown was after clicking into that tab.
  useEffect(() => {
    fetchGstOverview();
  }, []);

  const fetchGstOverview = async () => {
    try {
      setGstLoading(true);
      const res = await adminTransactionService.getGstOverview();
      if (res.success) {
        setGstOverview(res.data);
      }
    } catch (err) {
      console.error('Error fetching GST overview:', err);
      toast.error('Failed to load GST overview');
    } finally {
      setGstLoading(false);
    }
  };

  const fetchDeductions = async () => {
    try {
      setDeductionsLoading(true);
      const res = await adminTransactionService.getAllTransactions({
        page: deductionsPagination.page,
        limit: deductionsPagination.limit,
        type: 'lead_freeze,lead_unfreeze,booking_acceptance'
      });
      if (res.success) {
        setDeductions(res.data);
        setDeductionsPagination(prev => ({
          ...prev,
          total: res.pagination.total,
          pages: res.pagination.pages
        }));
      }
    } catch (err) {
      console.error('Error fetching deductions:', err);
      toast.error('Failed to load deduction transactions');
    } finally {
      setDeductionsLoading(false);
    }
  };

  const fetchBreakdownData = async () => {
    try {
      setBreakdownLoading(true);
      const res = await adminTransactionService.getEarningsBreakdown({
        page: breakdownPagination.page,
        limit: breakdownPagination.limit,
        search: debouncedBreakdownSearch,
        taxType: breakdownFilters.taxType,
        vendorId: breakdownFilters.vendorId
      });
      if (res.success) {
        setBreakdownData(res.data);
        setBreakdownPagination(prev => ({
          ...prev,
          total: res.pagination.total,
          pages: res.pagination.pages
        }));
      }
    } catch (err) {
      console.error('Error fetching breakdown data:', err);
      toast.error('Failed to load earnings breakdown');
    } finally {
      setBreakdownLoading(false);
    }
  };

  const fetchData = async () => {
    try {
      setLoading(true);

      // Fetch stats and transactions in parallel
      const [statsRes, transactionsRes] = await Promise.all([
        adminTransactionService.getTransactionStats(),
        adminTransactionService.getAllTransactions({
          page: pagination.page,
          limit: pagination.limit,
          search: debouncedSearch,
          status: filters.status,
          type: filters.type
        })
      ]);

      if (statsRes.success) {
        setStats(statsRes.data);
      }

      if (transactionsRes.success) {
        setTransactions(transactionsRes.data);
        setPagination(prev => ({
          ...prev,
          total: transactionsRes.pagination.total,
          pages: transactionsRes.pagination.pages
        }));
      }
    } catch (error) {
      console.error('Error fetching payment data:', error);
      toast.error('Failed to load payment data');
    } finally {
      setLoading(false);
    }
  };

  const handlePageChange = (newPage) => {
    if (newPage >= 1 && newPage <= pagination.pages) {
      setPagination(prev => ({ ...prev, page: newPage }));
    }
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0
    }).format(amount);
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'completed': return 'bg-green-100 text-green-700';
      case 'pending': return 'bg-yellow-100 text-yellow-700';
      case 'failed': return 'bg-red-100 text-red-700';
      case 'refunded': return 'bg-purple-100 text-purple-700';
      default: return 'bg-gray-100 text-gray-700';
    }
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'completed': return <FiCheckCircle className="w-3.5 h-3.5 mr-1" />;
      case 'pending': return <FiClock className="w-3.5 h-3.5 mr-1" />;
      case 'failed': return <FiXCircle className="w-3.5 h-3.5 mr-1" />;
      case 'refunded': return <FiAlertCircle className="w-3.5 h-3.5 mr-1" />;
      default: return null;
    }
  };

  // Export transactions to CSV
  const handleExport = () => {
    if (!transactions || transactions.length === 0) {
      toast.error('No transactions to export');
      return;
    }
    exportToCSV(transactions, 'payment_transactions', [
      { key: '_id', label: 'Transaction ID' },
      { key: 'userId.name', label: 'User Name' },
      { key: 'userId.phone', label: 'Phone' },
      { key: 'userId.email', label: 'Email' },
      { key: 'type', label: 'Type' },
      { key: 'amount', label: 'Amount', type: 'currency' },
      { key: 'status', label: 'Status' },
      { key: 'createdAt', label: 'Date', type: 'datetime' },
      { key: 'razorpayOrderId', label: 'Razorpay Order ID' },
      { key: 'referenceId', label: 'Reference ID' },
      { key: 'description', label: 'Description' }
    ]);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      {/* Stats — grouped so it's clear what each number is: money in, taxes, vendor fees */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-5 bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-3">Revenue</p>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-gray-500 text-[11px] font-medium">
                <span className="h-5 w-5 rounded-md bg-green-100 text-green-600 flex items-center justify-center"><FaRupeeSign className="w-3 h-3" /></span>
                Total Revenue
              </div>
              <h3 className="text-xl font-extrabold text-gray-900 mt-1.5 tabular-nums">{formatCurrency(stats.totalRevenue)}</h3>
            </div>
            <button
              onClick={() => setActiveTab('refunds')}
              className="text-left rounded-lg -m-1.5 p-1.5 transition-all cursor-pointer hover:bg-gray-50"
              title="View all refunds"
            >
              <div className="flex items-center gap-1.5 text-gray-500 text-[11px] font-medium">
                <span className="h-5 w-5 rounded-md bg-red-100 text-red-600 flex items-center justify-center"><FiTrendingDown className="w-3 h-3" /></span>
                Refunds
              </div>
              <h3 className="text-xl font-extrabold text-gray-900 mt-1.5 tabular-nums">{formatCurrency(stats.totalRefunds)}</h3>
            </button>
            <div>
              <div className="flex items-center gap-1.5 text-gray-500 text-[11px] font-medium">
                <span className="h-5 w-5 rounded-md bg-blue-100 text-blue-600 flex items-center justify-center"><FiTrendingUp className="w-3 h-3" /></span>
                Net Revenue
              </div>
              <h3 className="text-xl font-extrabold text-blue-700 mt-1.5 tabular-nums">{formatCurrency(stats.netRevenue)}</h3>
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-3">Taxes collected <span className="normal-case font-medium text-gray-300">· click to see bookings</span></p>
          <div className="grid grid-cols-3 gap-3">
            {[
              { key: 'gst', label: 'Total GST', value: stats.totalGST, wrap: 'bg-purple-100 text-purple-600', hover: 'hover:border-purple-300' },
              { key: 'cgst', label: 'CGST', value: stats.totalCGST, wrap: 'bg-indigo-100 text-indigo-600', hover: 'hover:border-indigo-300' },
              { key: 'sgst', label: 'SGST', value: stats.totalSGST, wrap: 'bg-teal-100 text-teal-600', hover: 'hover:border-teal-300' }
            ].map((t) => (
              <button
                key={t.key}
                onClick={() => {
                  setActiveTab('taxes');
                  setBreakdownFilters(prev => ({ ...prev, taxType: t.key }));
                }}
                className={`text-left rounded-lg border border-transparent -m-1.5 p-1.5 transition-all cursor-pointer hover:bg-gray-50 ${t.hover}`}
              >
                <div className="flex items-center gap-1.5 text-gray-500 text-[11px] font-medium">
                  <span className={`h-5 w-5 rounded-md flex items-center justify-center ${t.wrap}`}><FiPercent className="w-3 h-3" /></span>
                  {t.label}
                </div>
                <h3 className="text-xl font-extrabold text-gray-900 mt-1.5 tabular-nums">{formatCurrency(t.value || 0)}</h3>
              </button>
            ))}
          </div>
        </div>

        {/* Lead-acceptance-fee revenue — deducted from a vendor's credits the moment they accept
            a booking (see acceptBooking in vendorBookingController.js). Kept separate from Total
            Revenue above since it's money from vendors, not customers. */}
        <button
          onClick={() => setActiveTab('deductions')}
          className="xl:col-span-2 text-left bg-white rounded-xl shadow-sm border border-gray-100 p-4 hover:shadow-md hover:border-orange-300 transition-all cursor-pointer"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-3">Vendor fees</p>
          <div className="flex items-center gap-1.5 text-gray-500 text-[11px] font-medium">
            <span className="h-5 w-5 rounded-md bg-orange-100 text-orange-600 flex items-center justify-center"><FiCreditCard className="w-3 h-3" /></span>
            Lead fees frozen now
          </div>
          <h3 className="text-xl font-extrabold text-gray-900 mt-1.5 tabular-nums">{formatCurrency(stats.totalFrozen || 0)}</h3>
          <p className="text-[10px] text-gray-400 mt-0.5">{stats.frozenCount || 0} held until work done · held fees are not income</p>
        </button>
      </div>

      {/* Tabs Navigation */}
      <div className="flex border-b border-gray-200 bg-white px-2 rounded-xl shadow-sm border border-gray-100">
        <button
          onClick={() => { setActiveTab('transactions'); }}
          className={`py-3 px-4 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'transactions' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          <FiCreditCard className="w-4 h-4" /> Transactions Overview
        </button>
        <button
          onClick={() => { setActiveTab('refunds'); }}
          className={`py-3 px-4 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'refunds' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          <FiTrendingDown className="w-4 h-4" /> Refunds
        </button>
        <button
          onClick={() => { setActiveTab('commissions'); }}
          className={`py-3 px-4 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'commissions' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          <FaRupeeSign className="w-4 h-4" /> Commission Earnings
        </button>
        <button
          onClick={() => { setActiveTab('taxes'); }}
          className={`py-3 px-4 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'taxes' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          <FiPercent className="w-4 h-4" /> Tax Earnings
        </button>
        <button
          onClick={() => { setActiveTab('deductions'); }}
          className={`py-3 px-4 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'deductions' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          <FiCreditCard className="w-4 h-4" /> Frozen / Unfrozen
        </button>
      </div>

      {activeTab === 'transactions' && (
        <>
          {/* Filters & Actions */}
          <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 space-y-3">
            <div className="flex flex-col lg:flex-row gap-3 lg:items-end">
              <div className="w-full lg:w-80">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Section</label>
                <SectionPicker
                  value={filters.type}
                  onChange={(type) => {
                    setFilters(prev => ({ ...prev, type }));
                    setPagination(prev => ({ ...prev, page: 1 }));
                    setExpandedId(null);
                    setShowAllParties(false);
                  }}
                />
              </div>

              <div className="relative flex-1 min-w-0">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Search</label>
                <FiSearch className="absolute left-3 bottom-[11px] text-gray-400" />
                <input
                  type="text"
                  placeholder="Search by name, booking # or reference..."
                  value={filters.search}
                  onChange={(e) => setFilters(prev => ({ ...prev, search: e.target.value }))}
                  className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Status</label>
                <select
                  value={filters.status}
                  onChange={(e) => setFilters(prev => ({ ...prev, status: e.target.value }))}
                  className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-600 focus:outline-none focus:border-blue-500 w-full lg:w-auto"
                >
                  <option value="all">All Status</option>
                  <option value="completed">Completed</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                  <option value="refunded">Refunded</option>
                </select>
              </div>

              <button
                onClick={handleExport}
                className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700 flex items-center justify-center gap-2 transition-colors"
              >
                <FiDownload className="w-4 h-4" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Section summary — appears once a section is picked: how much money moved in it in
              total, and who it went to / came from (vendor, customer…). */}
          {filters.type !== 'all' && (() => {
            const meta = getMeta(filters.type);
            const partyWord = meta.entity === 'vendor' ? 'Vendor' : 'Customer';
            const parties = sectionSummary?.parties || [];
            const visibleParties = showAllParties ? parties : parties.slice(0, 6);
            const maxAmount = parties.length ? parties[0].amount : 0;
            return (
              <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                <div className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 ${meta.soft}`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${meta.iconWrap}`}>
                      <meta.icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-gray-800">{meta.label}</h3>
                      <p className="text-xs text-gray-500 mt-0.5">{meta.desc}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-6 shrink-0">
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Total amount</p>
                      <p className="text-xl font-extrabold text-gray-900 tabular-nums">
                        {summaryLoading ? '…' : formatCurrency(sectionSummary?.total || 0)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Transactions</p>
                      <p className="text-xl font-extrabold text-gray-900 tabular-nums">
                        {summaryLoading ? '…' : (sectionSummary?.count ?? 0)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                      <FiUsers className="w-3.5 h-3.5" /> {meta.entity === 'vendor' ? 'Paid to / charged from each vendor' : 'Paid by / to each customer'}
                    </h4>
                    {parties.length > 6 && (
                      <button
                        onClick={() => setShowAllParties(v => !v)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        {showAllParties ? 'Show less' : `View all ${parties.length}`}
                      </button>
                    )}
                  </div>

                  {summaryLoading ? (
                    <div className="py-6 flex justify-center">
                      <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  ) : parties.length === 0 ? (
                    <p className="text-sm text-gray-400 py-4 text-center">No transactions in this section yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {visibleParties.map((p) => (
                        <div key={p.id} className="flex items-center gap-3">
                          <div className={`h-8 w-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${meta.iconWrap}`}>
                            {initials(p.name)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-sm font-semibold text-gray-800 truncate">{p.name}</p>
                              <p className="text-sm font-bold text-gray-900 tabular-nums shrink-0">{formatCurrency(p.amount)}</p>
                            </div>
                            <div className="flex items-center gap-3 mt-1">
                              <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${meta.bar}`}
                                  style={{ width: `${maxAmount > 0 ? Math.max(4, (p.amount / maxAmount) * 100) : 0}%` }}
                                />
                              </div>
                              <span className="text-[10px] text-gray-400 shrink-0 w-16 text-right">
                                {p.count} {p.count === 1 ? 'entry' : 'entries'}
                              </span>
                            </div>
                            {p.bookings.length > 0 && (() => {
                              const open = expandedParty === p.id;
                              const shown = open ? p.bookings : p.bookings.slice(0, 4);
                              return (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                  {shown.map((b) => (
                                    <span
                                      key={b.no}
                                      className="inline-flex items-center gap-1 text-[10px] font-mono bg-gray-100 text-gray-600 rounded px-1.5 py-0.5"
                                    >
                                      <span className="font-semibold">#{b.no}</span>
                                      <span className="text-gray-400">·</span>
                                      <span className="tabular-nums">{formatCurrency(b.amount)}</span>
                                    </span>
                                  ))}
                                  {p.bookings.length > 4 && (
                                    <button
                                      type="button"
                                      onClick={() => setExpandedParty(open ? null : p.id)}
                                      className="text-[10px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                                    >
                                      {open ? 'Show less' : `+${p.bookings.length - 4} more`}
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {sectionSummary && sectionSummary.count > sectionSummary.loaded && (
                    <p className="text-[10px] text-gray-400 mt-3">
                      {partyWord} breakdown is based on the latest {sectionSummary.loaded} of {sectionSummary.count} transactions.
                    </p>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Transactions Table */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Transaction</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Party</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Booking</th>
                    <th className="py-3 px-4 text-right text-[10px] font-bold text-gray-500 uppercase tracking-wider">Amount</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Status</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Date</th>
                    <th className="py-3 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {loading ? (
                    <tr>
                      <td colSpan="7" className="py-10 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-2"></div>
                          <p className="text-sm">Loading transactions...</p>
                        </div>
                      </td>
                    </tr>
                  ) : transactions.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="py-10 text-center text-gray-500">
                        <p className="text-sm">No transactions found</p>
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => {
                      const meta = getMeta(tx.type);
                      const party = partyOf(tx, meta.entity);
                      const isOpen = expandedId === tx._id;
                      const isIn = meta.dir === 'in';
                      const bookingNo = tx.bookingId?.bookingNumber;
                      const details = getMetaDetails(tx.metadata);
                      return (
                        <React.Fragment key={tx._id}>
                          <tr
                            onClick={() => setExpandedId(isOpen ? null : tx._id)}
                            className={`transition-colors cursor-pointer ${isOpen ? 'bg-blue-50/40' : 'hover:bg-gray-50'}`}
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${meta.iconWrap}`}>
                                  <meta.icon className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-gray-800">{meta.label}</p>
                                  <p className="text-[10px] font-mono text-gray-400">#{tx._id.slice(-6).toUpperCase()}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <div className="h-7 w-7 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center text-[10px] font-bold shrink-0">
                                  {initials(party.name)}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-gray-800 truncate max-w-[180px]">{party.name}</p>
                                  <p className="text-[10px] uppercase tracking-wide font-bold text-gray-400">{party.role}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              {bookingNo ? (
                                <span className="inline-block text-xs font-mono font-semibold text-gray-600 bg-gray-100 px-2 py-0.5 rounded">#{bookingNo}</span>
                              ) : (
                                <span className="text-xs text-gray-300">—</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <span className={`text-sm font-bold tabular-nums ${isIn ? 'text-emerald-600' : 'text-rose-600'}`}>
                                {isIn ? '+' : '−'}{formatCurrency(tx.amount)}
                              </span>
                              <p className="text-[10px] text-gray-400">{isIn ? 'Received' : 'Paid out'}</p>
                            </td>
                            <td className="py-3 px-4">
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(tx.status)}`}>
                                {getStatusIcon(tx.status)}
                                <span className="capitalize">{tx.status}</span>
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <p className="text-sm text-gray-700">{formatDay(tx.createdAt)}</p>
                              <p className="text-[10px] text-gray-400">{formatTime(tx.createdAt)}</p>
                            </td>
                            <td className="py-3 px-2 text-gray-400">
                              <FiChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180 text-blue-600' : ''}`} />
                            </td>
                          </tr>

                          {isOpen && (
                            <tr className="bg-blue-50/20">
                              <td colSpan="7" className="px-4 pb-4 pt-1">
                                <div className="rounded-xl border border-gray-100 bg-white p-4 grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-3 text-xs">
                                  <div className="md:col-span-3">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">What this is</p>
                                    <p className="text-sm text-gray-700 mt-0.5">{tx.description || meta.desc}</p>
                                  </div>
                                  {bookingNo && (
                                    <div>
                                      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Booking ID</p>
                                      <p className="font-mono font-semibold text-gray-800 mt-0.5">#{bookingNo}</p>
                                    </div>
                                  )}
                                  <div>
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Transaction ID</p>
                                    <p className="font-mono text-gray-700 break-all mt-0.5">{tx._id}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Payment method</p>
                                    <p className="text-gray-700 capitalize mt-0.5">{tx.paymentMethod || '—'}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Reference</p>
                                    <p className="font-mono text-gray-700 break-all mt-0.5">{tx.razorpayOrderId || tx.referenceId || '—'}</p>
                                  </div>
                                  {(party.email || party.phone) && (
                                    <div className="md:col-span-3">
                                      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Contact</p>
                                      <p className="text-gray-700 mt-0.5">{[party.email, party.phone].filter(Boolean).join('  ·  ')}</p>
                                    </div>
                                  )}
                                  {details.length > 0 && (
                                    <div className="md:col-span-3 pt-3 border-t border-dashed border-gray-200">
                                      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">Money split for this booking</p>
                                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                        {details.map((d) => (
                                          <div key={d.label} className="bg-gray-50 rounded-lg px-3 py-2 border border-gray-100">
                                            <p className="text-[10px] text-gray-400">{d.label}</p>
                                            <p className="text-sm font-bold text-gray-800 tabular-nums">{formatCurrency(d.value)}</p>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {!loading && transactions.length > 0 && (
              <div className="px-4 py-3 border-t border-gray-100 flex flex-col sm:flex-row gap-2 sm:items-center justify-between bg-gray-50">
                <div className="text-xs text-gray-500">
                  Showing <span className="font-medium">{((pagination.page - 1) * pagination.limit) + 1}</span> to <span className="font-medium">{Math.min(pagination.page * pagination.limit, pagination.total)}</span> of <span className="font-medium">{pagination.total}</span> results
                  <span className="hidden md:inline text-gray-400"> &nbsp;·&nbsp; <span className="text-emerald-600 font-semibold">+</span> received by platform &nbsp; <span className="text-rose-600 font-semibold">−</span> paid out to vendors / customers</span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => handlePageChange(pagination.page - 1)}
                    disabled={pagination.page === 1}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => handlePageChange(pagination.page + 1)}
                    disabled={pagination.page === pagination.pages}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'refunds' && (
        <>
          {/* Refund totals — across ALL refunds, not just the page below */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Total refunded</p>
                <h3 className="text-2xl font-extrabold text-rose-600 mt-1 tabular-nums">{formatCurrency(refundTotals.total)}</h3>
              </div>
              <div className="h-10 w-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center"><FiTrendingDown className="w-5 h-5" /></div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Number of refunds</p>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1 tabular-nums">{refundTotals.count}</h3>
              </div>
              <div className="h-10 w-10 rounded-xl bg-gray-100 text-gray-600 flex items-center justify-center"><FiLayers className="w-5 h-5" /></div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Customers refunded</p>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1 tabular-nums">{refundTotals.customers}</h3>
              </div>
              <div className="h-10 w-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center"><FiUsers className="w-5 h-5" /></div>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex flex-col sm:flex-row gap-3 justify-between items-center">
            <div className="relative w-full sm:w-80">
              <FiSearch className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search by customer, booking # or reference..."
                value={refundSearch}
                onChange={(e) => {
                  setRefundSearch(e.target.value);
                  setRefundsPagination(prev => ({ ...prev, page: 1 }));
                }}
                className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>
            <button
              onClick={() => {
                if (!refunds.length) { toast.error('No refunds to export'); return; }
                exportToCSV(refunds, 'refunds', [
                  { key: 'bookingId.bookingNumber', label: 'Booking Number' },
                  { key: 'userId.name', label: 'Customer' },
                  { key: 'userId.phone', label: 'Phone' },
                  { key: 'amount', label: 'Amount', type: 'currency' },
                  { key: 'paymentMethod', label: 'Refunded To' },
                  { key: 'status', label: 'Status' },
                  { key: 'createdAt', label: 'Date', type: 'datetime' },
                  { key: 'description', label: 'Reason' }
                ]);
              }}
              className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700 flex items-center gap-2 transition-colors w-full sm:w-auto justify-center"
            >
              <FiDownload className="w-4 h-4" />
              Export CSV
            </button>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Booking</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Customer</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Reason</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Refunded to</th>
                    <th className="py-3 px-4 text-right text-[10px] font-bold text-gray-500 uppercase tracking-wider">Amount</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Status</th>
                    <th className="py-3 px-4 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {refundsLoading ? (
                    <tr>
                      <td colSpan="7" className="py-10 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-2"></div>
                          <p className="text-sm">Loading refunds...</p>
                        </div>
                      </td>
                    </tr>
                  ) : refunds.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="py-10 text-center text-gray-500">
                        <p className="text-sm">No refunds found</p>
                      </td>
                    </tr>
                  ) : (
                    refunds.map((tx) => {
                      const customer = tx.userId?.name || tx.bookingId?.userId?.name || 'Customer';
                      const bookingNo = tx.bookingId?.bookingNumber;
                      return (
                        <tr key={tx._id} className="hover:bg-gray-50 transition-colors">
                          <td className="py-3 px-4">
                            {bookingNo ? (
                              <span className="inline-block text-xs font-mono font-semibold text-gray-600 bg-gray-100 px-2 py-0.5 rounded">#{bookingNo}</span>
                            ) : <span className="text-xs text-gray-300">—</span>}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="h-7 w-7 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-[10px] font-bold shrink-0">{initials(customer)}</div>
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-gray-800 truncate max-w-[180px]">{customer}</p>
                                <p className="text-[10px] text-gray-400">{tx.userId?.phone || tx.userId?.email || ''}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 max-w-[280px]">
                            <p className="text-xs text-gray-600 line-clamp-2" title={tx.description}>{tx.description || '—'}</p>
                          </td>
                          <td className="py-3 px-4">
                            <span className="text-xs font-semibold text-gray-700 capitalize">{tx.paymentMethod || 'wallet'}</span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span className="text-sm font-bold text-rose-600 tabular-nums">−{formatCurrency(tx.amount)}</span>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(tx.status)}`}>
                              {getStatusIcon(tx.status)}
                              <span className="capitalize">{tx.status}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <p className="text-sm text-gray-700">{formatDay(tx.createdAt)}</p>
                            <p className="text-[10px] text-gray-400">{formatTime(tx.createdAt)}</p>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {!refundsLoading && refunds.length > 0 && (
              <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between bg-gray-50">
                <div className="text-xs text-gray-500">
                  Showing <span className="font-medium">{((refundsPagination.page - 1) * refundsPagination.limit) + 1}</span> to <span className="font-medium">{Math.min(refundsPagination.page * refundsPagination.limit, refundsPagination.total)}</span> of <span className="font-medium">{refundsPagination.total}</span> results
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setRefundsPagination(prev => ({ ...prev, page: prev.page - 1 }))}
                    disabled={refundsPagination.page === 1}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setRefundsPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                    disabled={refundsPagination.page >= refundsPagination.pages}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'commissions' && (
        <>
          {/* Commission Filters & Actions */}
          <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex flex-col sm:flex-row gap-4 justify-between items-center">
            <div className="relative w-full sm:w-64">
              <FiSearch className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search by Booking # or User..."
                value={breakdownFilters.search}
                onChange={(e) => setBreakdownFilters(prev => ({ ...prev, search: e.target.value }))}
                className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>

            <div className="flex gap-2 w-full sm:w-auto">
              <VendorPicker
                vendors={vendors}
                value={breakdownFilters.vendorId}
                onChange={(val) => setBreakdownFilters(prev => ({ ...prev, vendorId: val }))}
              />

              <button
                onClick={() => {
                  exportToCSV(breakdownData, 'commission_earnings', [
                    { key: 'bookingNumber', label: 'Booking Number' },
                    { key: 'createdAt', label: 'Completed Date', type: 'datetime' },
                    { key: 'vendor.businessName', label: 'Vendor' },
                    { key: 'vendorLevel', label: 'Vendor Level' },
                    { key: 'customerPay', label: 'Customer Pay', type: 'currency' },
                    { key: 'vendorPayoutBase', label: 'Vendor Base', type: 'currency' },
                    { key: 'platformCommissionAmount', label: 'Platform Commission', type: 'currency' },
                    { key: 'levelCommissionAmount', label: 'Level Commission', type: 'currency' },
                    { key: 'netVendorPayout', label: 'Vendor Net Payout', type: 'currency' },
                    { key: 'adminGrossShare', label: 'Admin Gross Earning', type: 'currency' },
                    { key: 'adminTaxableEarning', label: 'Admin Net Profit (After GST)', type: 'currency' }
                  ]);
                }}
                className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700 flex items-center gap-2 transition-colors"
              >
                <FiDownload className="w-4 h-4" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Commission Table */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Booking Number</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Vendor / Level</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Customer Pay</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Vendor Base</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Platform Comm</th>
                    {/* Charged on the vendor's base AFTER their own SGST/CGST + platform commission
                        are already taken out (see applyVendorDeductions in commissionService.js) —
                        this used to be entirely invisible on this page even though it's routinely
                        the single largest deduction from the vendor's payout (level commission %
                        is set per PricingConfig row, e.g. L2/L3 tiers), which is exactly what made
                        "vendor got less than base minus tax" look like a bug instead of a missing
                        column. */}
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Level Comm</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Vendor Net Payout</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Admin Gross</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Admin Net Profit</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {breakdownLoading ? (
                    <tr>
                      <td colSpan="10" className="py-8 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-2"></div>
                          <p className="text-sm">Loading commission details...</p>
                        </div>
                      </td>
                    </tr>
                  ) : breakdownData.length === 0 ? (
                    <tr>
                      <td colSpan="10" className="py-8 text-center text-gray-500">
                        <p className="text-sm">No commission records found</p>
                      </td>
                    </tr>
                  ) : (
                    breakdownData.map((row) => (
                      <tr key={row._id} className="hover:bg-gray-50 transition-colors">
                        <td className="py-3 px-4 font-bold text-gray-800">#{row.bookingNumber}</td>
                        <td className="py-3 px-4">
                          <div className="flex flex-col">
                            <span className="text-sm font-semibold text-gray-800">{row.vendor?.businessName || row.vendor?.name || '—'}</span>
                            <span className="text-xs text-indigo-600 font-bold">
                              {row.vendorLevel || 'Level 1'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-medium text-gray-700">{formatCurrency(row.customerPay)}</td>
                        <td className="py-3 px-4 text-gray-600">{formatCurrency(row.vendorPayoutBase)}</td>
                        <td className="py-3 px-4 text-gray-600">{formatCurrency(row.platformCommissionAmount)}</td>
                        <td className="py-3 px-4 text-gray-600">{formatCurrency(row.levelCommissionAmount)}</td>
                        <td className="py-3 px-4 font-bold text-gray-800">{formatCurrency(row.netVendorPayout)}</td>
                        <td className="py-3 px-4 font-bold text-blue-600">{formatCurrency(row.adminGrossShare)}</td>
                        <td className="py-3 px-4 font-bold text-emerald-600">{formatCurrency(row.adminTaxableEarning)}</td>
                        <td className="py-3 px-4 text-gray-500 text-sm">{formatDate(row.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Commission Pagination */}
            {!breakdownLoading && breakdownData.length > 0 && (
              <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between bg-gray-50">
                <div className="text-xs text-gray-500">
                  Showing <span className="font-medium">{((breakdownPagination.page - 1) * breakdownPagination.limit) + 1}</span> to <span className="font-medium">{Math.min(breakdownPagination.page * breakdownPagination.limit, breakdownPagination.total)}</span> of <span className="font-medium">{breakdownPagination.total}</span> results
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setBreakdownPagination(prev => ({ ...prev, page: prev.page - 1 }))}
                    disabled={breakdownPagination.page === 1}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setBreakdownPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                    disabled={breakdownPagination.page === breakdownPagination.pages}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'taxes' && (
        <>
          {/* Tax Filters & Actions */}
          <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex flex-col sm:flex-row gap-4 justify-between items-center">
            <div className="relative w-full sm:w-64">
              <FiSearch className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search by Booking # or User..."
                value={breakdownFilters.search}
                onChange={(e) => setBreakdownFilters(prev => ({ ...prev, search: e.target.value }))}
                className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>

            <div className="flex gap-2 w-full sm:w-auto">
              <TaxTypePicker
                value={breakdownFilters.taxType}
                onChange={(val) => setBreakdownFilters(prev => ({ ...prev, taxType: val }))}
              />

              <VendorPicker
                vendors={vendors}
                value={breakdownFilters.vendorId}
                onChange={(val) => setBreakdownFilters(prev => ({ ...prev, vendorId: val }))}
              />

              <button
                onClick={() => {
                  exportToCSV(breakdownData, 'tax_earnings', [
                    { key: 'bookingNumber', label: 'Booking Number' },
                    { key: 'createdAt', label: 'Date', type: 'datetime' },
                    { key: 'customerPay', label: 'Customer Pay', type: 'currency' },
                    { key: 'adminGrossShare', label: 'Admin Gross Share', type: 'currency' },
                    // Same platformGstAmount figure as before — shown as its CGST + SGST halves
                    // (9% + 9%) instead of one flat 18% column, per admin's request.
                    { key: 'platformGstAmount', label: 'Platform CGST', formatter: (v) => formatCurrencyIndian((Number(v) || 0) / 2) },
                    { key: 'platformGstAmount', label: 'Platform SGST', formatter: (v) => formatCurrencyIndian((Number(v) || 0) / 2) },
                    { key: 'vendorPayoutBase', label: 'Vendor Base', type: 'currency' },
                    { key: 'vendorCgstAmount', label: 'Vendor CGST', type: 'currency' },
                    { key: 'vendorSgstAmount', label: 'Vendor SGST', type: 'currency' },
                    { key: 'totalGstCalculated', label: 'Total Tax', type: 'currency' }
                  ]);
                }}
                className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700 flex items-center gap-2 transition-colors"
              >
                <FiDownload className="w-4 h-4" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Tax Table */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Booking Number</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Service Name</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Customer Name</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Vendor CGST</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Vendor SGST</th>
                    {/* Same platformGstAmount figure as before — shown as its CGST + SGST
                        halves (9% + 9%) instead of one flat 18% column. */}
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Platform CGST</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Platform SGST</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Tax</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Vendor Details</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {breakdownLoading ? (
                    <tr>
                      <td colSpan="10" className="py-8 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-2"></div>
                          <p className="text-sm">Loading tax details...</p>
                        </div>
                      </td>
                    </tr>
                  ) : breakdownData.length === 0 ? (
                    <tr>
                      <td colSpan="10" className="py-8 text-center text-gray-500">
                        <p className="text-sm">No tax records found</p>
                      </td>
                    </tr>
                  ) : (
                    breakdownData.map((row) => (
                      <tr 
                        key={row._id} 
                        onClick={() => setSelectedTaxDetails(row)}
                        className="hover:bg-blue-50/30 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4 font-bold text-gray-800">#{row.bookingNumber}</td>
                        <td className="py-3 px-4 font-semibold text-gray-700">{row.serviceName || 'General Service'}</td>
                        <td className="py-3 px-4 text-gray-700">
                          <div className="flex flex-col">
                            <span className="font-semibold text-gray-800">{row.user?.name || '—'}</span>
                            <span className="text-[10px] text-gray-400">{row.user?.email || ''}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-gray-600 font-semibold">{formatCurrency(row.vendorCgstAmount)}</td>
                        <td className="py-3 px-4 text-gray-600 font-semibold">{formatCurrency(row.vendorSgstAmount)}</td>
                        <td className="py-3 px-4 font-semibold text-indigo-600">{formatCurrency((row.platformGstAmount || 0) / 2)}</td>
                        <td className="py-3 px-4 font-semibold text-indigo-600">{formatCurrency((row.platformGstAmount || 0) / 2)}</td>
                        <td className="py-3 px-4 font-extrabold text-blue-700">{formatCurrency(row.totalGstCalculated)}</td>
                        <td className="py-3 px-4 text-gray-700 font-medium">{row.vendor?.businessName || row.vendor?.name || '—'}</td>
                        <td className="py-3 px-4 text-gray-400 text-xs font-mono">{formatDate(row.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Tax Pagination */}
            {!breakdownLoading && breakdownData.length > 0 && (
              <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between bg-gray-50">
                <div className="text-xs text-gray-500">
                  Showing <span className="font-medium">{((breakdownPagination.page - 1) * breakdownPagination.limit) + 1}</span> to <span className="font-medium">{Math.min(breakdownPagination.page * breakdownPagination.limit, breakdownPagination.total)}</span> of <span className="font-medium">{breakdownPagination.total}</span> results
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setBreakdownPagination(prev => ({ ...prev, page: prev.page - 1 }))}
                    disabled={breakdownPagination.page === 1}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setBreakdownPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                    disabled={breakdownPagination.page === breakdownPagination.pages}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* GST Overview — platform-wide total plus exactly which source each rupee came from.
              Same numbers the table above lists per-booking, rolled up here, plus the one source
              that table can't show (credit package purchases aren't bookings at all). Same
              small-stat-tile visual language as the cards at the top of this page. */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 mt-4">
            <div className="mb-4">
              <h3 className="text-sm font-bold text-gray-800">GST Overview</h3>
              <p className="text-xs text-gray-500 mt-0.5">Every GST-bearing source on the platform, and what each one has collected so far</p>
            </div>

            {gstLoading ? (
              <div className="py-10 flex justify-center">
                <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
              </div>
            ) : !gstOverview ? (
              <p className="text-sm text-gray-500 py-6 text-center">Failed to load GST overview.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
                  <div>
                    <p className="text-gray-500 text-xs font-medium uppercase tracking-wider">Vendor Tax Withheld</p>
                    <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.vendorTaxWithheld)}</h3>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-red-100 flex items-center justify-center text-red-600 shrink-0">
                    <FiPercent className="w-5 h-5" />
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
                  <div>
                    <p className="text-gray-500 text-xs font-medium uppercase tracking-wider">Platform Margin GST</p>
                    <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.platformMarginGst)}</h3>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 shrink-0">
                    <FiPercent className="w-5 h-5" />
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
                  <div>
                    <p className="text-gray-500 text-xs font-medium uppercase tracking-wider">Credit Purchase GST</p>
                    <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.creditPurchaseGst)}</h3>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                    <FiPercent className="w-5 h-5" />
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl shadow-sm border-2 border-blue-200 flex items-center justify-between">
                  <div>
                    <p className="text-blue-600 text-xs font-bold uppercase tracking-wider">Overall GST</p>
                    <h3 className="text-xl font-bold text-blue-700 mt-1">{formatCurrency(gstOverview.overallGst)}</h3>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 shrink-0">
                    <FiPercent className="w-5 h-5" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'deductions' && (
        <>
          {/* Deduction Amount Table — every lead-acceptance fee (Transaction.type
              'booking_acceptance') collected from a vendor's credits when they accept a
              booking. This is admin's own revenue, distinct from customer payments. */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
              <p className="text-xs text-gray-500">
                Lead acceptance fees are held (frozen) from the vendor's wallet when they accept a booking and returned
                (unfrozen) once the work is done or the booking is cancelled. This is history only — held fees are not
                platform income. Older entries marked "Collected (old)" were charged before this change.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Booking</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Vendor</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Event</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Amount</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Status</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {deductionsLoading ? (
                    <tr>
                      <td colSpan="6" className="py-8 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-2"></div>
                          <p className="text-sm">Loading deductions...</p>
                        </div>
                      </td>
                    </tr>
                  ) : deductions.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="py-8 text-center text-gray-500">
                        <p className="text-sm">No deduction transactions found</p>
                      </td>
                    </tr>
                  ) : (
                    deductions.map((tx) => (
                      <tr key={tx._id} className="hover:bg-gray-50 transition-colors">
                        <td className="py-3 px-4">
                          <span className="text-sm font-semibold text-gray-800">
                            {tx.bookingId?.bookingNumber ? `#${tx.bookingId.bookingNumber}` : (tx.referenceId || '—')}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-sm font-medium text-gray-800">
                            {tx.vendorId?.businessName || tx.vendorId?.name || '—'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {tx.type === 'lead_freeze' && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700">Frozen</span>}
                          {tx.type === 'lead_unfreeze' && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">Unfrozen · returned</span>}
                          {tx.type === 'booking_acceptance' && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">Collected (old)</span>}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`text-sm font-semibold ${tx.type === 'lead_freeze' ? 'text-sky-700' : tx.type === 'lead_unfreeze' ? 'text-emerald-700' : 'text-orange-600'}`}>{formatCurrency(tx.amount)}</span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(tx.status)}`}>
                            {getStatusIcon(tx.status)}
                            <span className="capitalize">{tx.status}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-sm text-gray-500">{formatDate(tx.createdAt)}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {!deductionsLoading && deductions.length > 0 && (
              <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between bg-gray-50">
                <div className="text-xs text-gray-500">
                  Showing <span className="font-medium">{((deductionsPagination.page - 1) * deductionsPagination.limit) + 1}</span> to <span className="font-medium">{Math.min(deductionsPagination.page * deductionsPagination.limit, deductionsPagination.total)}</span> of <span className="font-medium">{deductionsPagination.total}</span> results
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setDeductionsPagination(prev => ({ ...prev, page: prev.page - 1 }))}
                    disabled={deductionsPagination.page === 1}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setDeductionsPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                    disabled={deductionsPagination.page === deductionsPagination.pages}
                    className="px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Dynamic Tax Details Modal */}
      {selectedTaxDetails && (
        <div className="fixed inset-0 bg-black/50 z-[99999] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 relative animate-in fade-in zoom-in duration-200">
            <button 
              onClick={() => setSelectedTaxDetails(null)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors p-1.5 hover:bg-gray-100 rounded-lg"
            >
              <FiX className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-gray-100 pb-4">
              <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600">
                <FiPercent className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-800">Tax Breakdown Details</h3>
                <p className="text-xs text-gray-400">Booking #{selectedTaxDetails.bookingNumber}</p>
              </div>
            </div>

            <div className="py-4 space-y-4">
              {/* Service & Customer */}
              <div className="grid grid-cols-2 gap-4 bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                <div>
                  <span className="text-[10px] text-gray-400 uppercase font-bold tracking-wider block">Service</span>
                  <span className="text-sm font-semibold text-gray-800">{selectedTaxDetails.serviceName}</span>
                </div>
                <div>
                  <span className="text-[10px] text-gray-400 uppercase font-bold tracking-wider block">Customer</span>
                  <span className="text-sm font-semibold text-gray-800">{selectedTaxDetails.user?.name || '—'}</span>
                  {selectedTaxDetails.user?.phone && (
                    <span className="text-xs text-gray-400 block">{selectedTaxDetails.user.phone}</span>
                  )}
                </div>
              </div>

              {/* Tax Table Breakdown */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-gray-500 uppercase tracking-wider block">Tax Distribution</span>
                
                <div className="border border-gray-100 rounded-xl divide-y divide-gray-100 overflow-hidden">
                  {/* Same platformGstAmount figure as before — shown as its CGST + SGST halves
                      (9% + 9%) instead of one flat 18% line. */}
                  <div className="flex justify-between p-3 text-sm">
                    <span className="text-gray-500">Platform CGST</span>
                    <span className="font-semibold text-gray-800">{formatCurrency((selectedTaxDetails.platformGstAmount || 0) / 2)}</span>
                  </div>
                  <div className="flex justify-between p-3 text-sm">
                    <span className="text-gray-500">Platform SGST</span>
                    <span className="font-semibold text-gray-800">{formatCurrency((selectedTaxDetails.platformGstAmount || 0) / 2)}</span>
                  </div>
                  <div className="flex justify-between p-3 text-sm">
                    <span className="text-gray-500">Vendor CGST</span>
                    <span className="font-semibold text-gray-800">{formatCurrency(selectedTaxDetails.vendorCgstAmount)}</span>
                  </div>
                  <div className="flex justify-between p-3 text-sm">
                    <span className="text-gray-500">Vendor SGST</span>
                    <span className="font-semibold text-gray-800">{formatCurrency(selectedTaxDetails.vendorSgstAmount)}</span>
                  </div>
                  <div className="flex justify-between p-3 text-sm bg-blue-50/30 font-bold">
                    <span className="text-blue-700">Total GST Earning</span>
                    <span className="text-blue-700">{formatCurrency(selectedTaxDetails.totalGstCalculated)}</span>
                  </div>
                </div>
              </div>

              {/* Transaction Details */}
              <div className="grid grid-cols-2 gap-4 text-sm pt-2">
                <div>
                  <span className="text-gray-400 block">Customer Paid</span>
                  <span className="font-semibold text-gray-700">{formatCurrency(selectedTaxDetails.customerPay)}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Vendor Payout Base</span>
                  <span className="font-semibold text-gray-700">{formatCurrency(selectedTaxDetails.vendorPayoutBase)}</span>
                </div>
              </div>
            </div>

            <div className="border-t border-gray-100 pt-4 flex justify-end">
              <button 
                onClick={() => setSelectedTaxDetails(null)}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold hover:bg-gray-200 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export default PaymentOverview;