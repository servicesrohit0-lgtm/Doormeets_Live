import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FiSearch, FiCalendar, FiDownload, FiMoreVertical, FiPlus,
  FiClock, FiCheckCircle, FiBox, FiTruck, FiXCircle, FiRefreshCw, FiShoppingBag,
  FiPhoneCall, FiLoader
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { adminBookingService } from '../../../../services/adminBookingService';
import { getDashboardStats } from '../../../../services/adminDashboardService';
import { zoneService } from '../../../../services/catalogService';
import adminCrmService from '../../../../services/adminCrmService';
import useAdminRole from '../../hooks/useAdminRole';
import { SERVICE_TYPE_OPTIONS, serviceTypeLabel, serviceTypeBadgeClass } from '../../utils/serviceTypeLabels';

const BookingStatsCard = ({ title, count, icon: Icon, colorClass, bgClass, iconBg }) => (
  <div className={`p-3 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between ${bgClass}`}>
    <div>
      <div className={`w-8 h-8 rounded-full flex items-center justify-center mb-2 ${iconBg}`}>
        <Icon className={`w-4 h-4 ${colorClass}`} />
      </div>
      <h3 className="text-gray-500 text-[10px] font-bold uppercase tracking-wider">{title}</h3>
      <p className="text-xl font-bold text-gray-800 mt-0.5">{count}</p>
    </div>
    <div className={`w-12 h-12 rounded-full opacity-10 -mr-3 -mb-3 ${colorClass.replace('text-', 'bg-')}`}></div>
  </div>
);

/**
 * Payment of a booking at a glance: the amount, how it is paid and whether the money has come in
 * (Paid online / Cash collected / Pay at home - pending / Refunded ...). The painting work has its own
 * advance and balance, shown on the booking page.
 */
const PaymentCell = ({ booking }) => {
  const method = String(booking.paymentMethod || '').toLowerCase();
  const status = String(booking.paymentStatus || '').toLowerCase();
  const paidStatuses = ['success', 'completed', 'paid'];
  const online = ['online', 'razorpay', 'upi', 'card', 'netbanking'].includes(method);
  const wallet = method === 'wallet';
  const cod = ['pay_at_home', 'cash', 'cod'].includes(method);
  const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  let label; let cls;
  if (status === 'refunded') { label = 'Refunded'; cls = 'bg-purple-100 text-purple-700'; }
  else if (booking.status === 'cancelled' || booking.status === 'no_vendors') { label = status === 'pending' ? 'Not paid' : 'Cancelled'; cls = 'bg-gray-100 text-gray-600'; }
  else if (booking.cashCollected) { label = 'Cash collected'; cls = 'bg-emerald-100 text-emerald-700'; }
  else if (paidStatuses.includes(status)) { label = online ? 'Paid online' : wallet ? 'Paid by wallet' : 'Paid'; cls = 'bg-emerald-100 text-emerald-700'; }
  else if (status === 'partially_paid') { label = `Advance paid ${money(booking.codAdvanceAmount)}`; cls = 'bg-sky-100 text-sky-700'; }
  else if (status === 'failed') { label = 'Payment failed'; cls = 'bg-red-100 text-red-700'; }
  else { label = cod ? 'Pay at home · due' : 'Payment pending'; cls = 'bg-amber-100 text-amber-800'; }

  return (
    <div className="leading-tight">
      <p className="text-xs font-bold text-gray-900">{money(booking.finalAmount ?? booking.totalAmount)}</p>
      <span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${cls}`}>{label}</span>
      <p className="mt-0.5 text-[10px] capitalize text-gray-400">{(booking.paymentMethod || '—').replace(/_/g, ' ')}</p>
    </div>
  );
};

// Running booking whose zone has an IVR number assigned: ring that number first, then the customer.
// Only shown when the admin assigned an IVR to this booking's zone (booking.zoneIvr, joined server-side).
const ZoneIvrCallButton = ({ booking }) => {
  const [busy, setBusy] = useState(false);
  const agent = booking.zoneIvr;
  const userId = booking.userId?._id || booking.userId;
  if (!agent || !userId) return null;

  const call = async (e) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const res = await adminCrmService.callPerson(userId, agent._id);
      if (!res?.success) throw new Error(res?.message || 'Could not start the call');
      toast.success(res.message || 'Call started. Answer your phone first.');
    } catch (err) {
      toast.error(err.message || 'Could not start the call');
    } finally { setBusy(false); }
  };

  return (
    <button
      type="button" onClick={call} disabled={busy}
      title={`Rings the zone's IVR number ${agent.name} (${agent.number}) first, then the customer`}
      className="mt-1 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
    >
      {busy ? <FiLoader className="h-3 w-3 animate-spin" /> : <FiPhoneCall className="h-3 w-3" />} Call ({agent.name})
    </button>
  );
};

const Bookings = () => {
  const { can } = useAdminRole();
  const canCancelBooking = can('bookings_all', 'refund');
  const navigate = useNavigate();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openMenuId, setOpenMenuId] = useState(null);
  // Cancel-from-list state. Admin support staff cancel on a phone call, so the action needs to
  // be reachable straight from the list instead of only inside a booking's detail page.
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  // Shown inline in the modal instead of a toast — red toast popups were removed app-wide, so a
  // failed cancel (e.g. a stale row already cancelled by someone else) needs some other way to
  // tell the admin it didn't go through instead of the modal just silently sitting there.
  const [cancelError, setCancelError] = useState('');

  const handleCancelBooking = async () => {
    if (!canCancelBooking) {
      setCancelError('You do not have permission to cancel bookings (View Only mode)');
      return;
    }
    if (!cancelReason.trim()) {
      setCancelError('Please enter a cancellation reason');
      return;
    }
    try {
      setCancelling(true);
      setCancelError('');
      const res = await adminBookingService.cancelBooking(cancelTarget._id, cancelReason.trim());
      if (res.success) {
        toast.success('Booking cancelled');
        setCancelTarget(null);
        setCancelReason('');
        fetchData();
      } else {
        setCancelError(res.message || 'Failed to cancel booking');
      }
    } catch (err) {
      setCancelError(err.message || 'Failed to cancel booking');
    } finally {
      setCancelling(false);
    }
  };

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [typeFilter, setTypeFilter] = useState(''); // '' = every service type
  const [zoneFilter, setZoneFilter] = useState(''); // '' = every zone the admin may see
  const [zones, setZones] = useState([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Stats
  const [stats, setStats] = useState({
    pending: 0,
    confirmed: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
    total: 0
  });

  // Debounce search
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500);
    return () => clearTimeout(timer);
  }, [search]);

  // Load Data
  const fetchData = async () => {
    try {
      setLoading(true);

      // 1. Build params
      const params = {
        page,
        limit: 10,
        search: debouncedSearch,
        startDate,
        endDate
      };
      if (typeFilter === 'revisit') params.bookingKind = 'revisit';
      else if (typeFilter) params.serviceType = typeFilter;
      if (zoneFilter) params.zoneId = zoneFilter;
      if (statusFilter !== 'All Status') {
        // Booking status is lowercase snake_case everywhere (BOOKING_STATUS in the API's
        // utils/constants.js). Send it in that one format.
        params.status = statusFilter.trim().toLowerCase().replace(/\s+/g, '_');
      }

      // 2. Fetch bookings and stats in parallel for faster page load
      const [res, statsRes] = await Promise.all([
        adminBookingService.getAllBookings(params),
        stats.total === 0 ? getDashboardStats() : Promise.resolve(null)
      ]);

      if (res.success) {
        setBookings(res.data);
        setTotalPages(res.pagination.pages);
      }

      if (statsRes?.success) {
        const s = statsRes.data.stats;
        setStats({
          pending: s.pendingBookings || 0,
          confirmed: 0,
          inProgress: 0,
          completed: s.completedBookings || 0,
          cancelled: s.cancelledBookings || 0,
          total: s.totalBookings || 0
        });
      }
    } catch (error) {
      console.error('Error loading data:', error);
      toast.error('Failed to load bookings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [page, debouncedSearch, statusFilter, typeFilter, zoneFilter, startDate, endDate]);

  // Zones for the filter. The API already limits this list to the admin's own assigned zones.
  useEffect(() => {
    let cancelled = false;
    zoneService.getAll()
      .then((res) => { if (!cancelled) setZones(res?.zones || res?.data || []); })
      .catch(() => { if (!cancelled) setZones([]); });
    return () => { cancelled = true; };
  }, []);

  const handleExport = () => {
    if (!bookings || bookings.length === 0) {
      toast.error('No data available to export');
      return;
    }
    const headers = ['Order ID', 'Customer', 'Service', 'Total', 'Status', 'Date'];
    const rows = bookings.map(b => [
      b.bookingNumber,
      b.userId?.name || 'Unknown',
      b.serviceId?.title || 'Service',
      b.finalAmount,
      b.status,
      new Date(b.createdAt).toLocaleDateString()
    ]);

    const csvContent = "data:text/csv;charset=utf-8,"
      + headers.join(",") + "\n"
      + rows.map(e => e.join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "bookings.csv");
    document.body.appendChild(link);
    link.click();
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <BookingStatsCard title="Awaiting" count={stats.pending} icon={FiClock} bgClass="bg-yellow-50" colorClass="text-yellow-600" iconBg="bg-yellow-100" />
        <BookingStatsCard title="Confirmed" count={stats.pending} icon={FiCheckCircle} bgClass="bg-blue-50" colorClass="text-blue-600" iconBg="bg-blue-100" />
        <BookingStatsCard title="In Progress" count={stats.inProgress} icon={FiBox} bgClass="bg-purple-50" colorClass="text-purple-600" iconBg="bg-purple-100" />
        <BookingStatsCard title="Completed" count={stats.completed} icon={FiTruck} bgClass="bg-green-50" colorClass="text-green-600" iconBg="bg-green-100" />
        <BookingStatsCard title="Delivered" count={stats.completed} icon={FiCheckCircle} bgClass="bg-emerald-50" colorClass="text-emerald-600" iconBg="bg-emerald-100" />
        <BookingStatsCard title="Cancelled" count={stats.cancelled} icon={FiXCircle} bgClass="bg-red-50" colorClass="text-red-600" iconBg="bg-red-100" />
        <BookingStatsCard title="Returned" count={0} icon={FiRefreshCw} bgClass="bg-amber-50" colorClass="text-amber-600" iconBg="bg-amber-100" />
        <BookingStatsCard title="Total Orders" count={stats.total} icon={FiShoppingBag} bgClass="bg-gray-50" colorClass="text-gray-600" iconBg="bg-gray-100" />
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-100 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Booking #, customer, vendor or service"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-10 pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 transition-all text-xs"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
              type="button"
            onClick={() => navigate('/admin/bookings/create-self')}
            className="h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <FiPlus className="w-4 h-4" /> Create Booking
          </button>

            <button
            onClick={handleExport}
            className="h-10 px-4 bg-green-500 hover:bg-green-600 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm shadow-green-200"
          >
            <FiDownload className="w-4 h-4" /> Export
          </button>
        </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-center">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 w-full px-3 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-green-500 cursor-pointer"
          >
            <option>All Status</option>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
            className="h-10 w-full px-3 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-green-500 cursor-pointer"
            title="Filter by service type"
          >
            <option value="">All Service Types</option>
            <option value="revisit">Revisits</option>
            {SERVICE_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>

          <select
            value={zoneFilter}
            onChange={(e) => { setZoneFilter(e.target.value); setPage(1); }}
            className="h-10 w-full px-3 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-green-500 cursor-pointer"
            title="Filter by zone"
          >
            <option value="">All Zones</option>
            {zones.map((z) => <option key={z._id} value={z._id}>{z.name}</option>)}
          </select>

          <div className="col-span-2 md:col-span-1 flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-2 h-10">
            <FiCalendar className="text-gray-400 w-3.5 h-3.5" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-transparent text-[11px] text-gray-600 focus:outline-none min-w-0 flex-1"
            />
            <span className="text-gray-400 text-[10px]">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-transparent text-[11px] text-gray-600 focus:outline-none min-w-0 flex-1"
            />
            {(startDate || endDate) && (
              <button
                onClick={() => { setStartDate(''); setEndDate(''); }}
                className="ml-1 p-0.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors cursor-pointer"
                title="Clear dates"
              >
                <FiXCircle className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50/50">
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Order ID</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Customer</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Items</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Total (₹)</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Payment</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Order Date</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading ? (
                <tr>
                  <td colSpan="8" className="px-4 py-8 text-center text-xs text-gray-500">Loading bookings...</td>
                </tr>
              ) : bookings.length === 0 ? (
                <tr>
                  <td colSpan="8" className="px-4 py-8 text-center text-xs text-gray-500">No bookings found</td>
                </tr>
              ) : (
                bookings.map((booking) => (
                  <tr key={booking._id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3">
                      <span className="font-bold text-gray-900 text-xs">#{booking.bookingNumber || booking._id.slice(-6).toUpperCase()}</span>
                      {booking.bookingKind === 'revisit' && <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200 text-[9px] font-bold">REVISIT</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div>
                        <p className="font-bold text-gray-900 text-xs">{booking.userId?.name || 'Guest'}</p>
                        <p className="text-[10px] text-gray-400">{booking.userId?.phone || booking.customerPhone}</p>
                        {!['completed', 'cancelled', 'no_vendors'].includes(booking.status) && <ZoneIvrCallButton booking={booking} />}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-blue-600 text-[11px] font-bold">
                        {booking.items?.length || 1} items
                      </div>
                      {booking.serviceId?.serviceType && (
                        <span className={`inline-block mt-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${serviceTypeBadgeClass(booking.serviceId.serviceType)}`}>
                          {serviceTypeLabel(booking.serviceId.serviceType)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-gray-900 text-xs">₹{booking.finalAmount?.toLocaleString()}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider
                            ${booking.paintingWorkPending ? 'bg-amber-100 text-amber-800' : booking.status === 'completed' ? 'bg-green-100 text-green-700' :
                          (booking.status === 'cancelled' || booking.status === 'no_vendors') ? 'bg-red-100 text-red-700' :
                            booking.status === 'in_progress' ? 'bg-purple-100 text-purple-700' :
                              'bg-yellow-100 text-yellow-700'}`}>
                        {/* no_vendors is already a fully-cancelled, fully-refunded terminal state
                            (set only by admin cancelling a pending_admin booking) — label it
                            plainly as cancelled so it doesn't look pending and invite a re-cancel. */}
                        {booking.paintingWorkPending ? 'painting in progress' : booking.status === 'no_vendors' ? 'cancelled' : booking.status?.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <PaymentCell booking={booking} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-[10px] text-gray-600 font-medium">
                        {new Date(booking.createdAt).toLocaleDateString('en-US', {
                          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
                        })}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right relative">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId(openMenuId === booking._id ? null : booking._id);
                        }}
                        className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition-colors"
                      >
                        <FiMoreVertical className="w-4 h-4" />
                      </button>

                      {openMenuId === booking._id && (
                        <>
                          {/* Backdrop to close menu */}
                          <div
                            className="fixed inset-0 z-10"
                            onClick={() => setOpenMenuId(null)}
                          />
                          <div className="absolute right-8 top-8 z-20 bg-white border border-gray-100 rounded-xl shadow-xl min-w-[160px] py-1 overflow-hidden">
                            <a
                              href={`/admin/bookings/${booking._id}`}
                              className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                              onClick={() => setOpenMenuId(null)}
                            >
                              <svg className="w-3.5 h-3.5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                              View Details
                            </a>
                            {booking.vendorId && (
                              <a
                                href={`/admin/bookings/${booking._id}/manage`}
                                className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors"
                                onClick={() => setOpenMenuId(null)}
                              >
                                <svg className="w-3.5 h-3.5 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                                Manage Booking
                              </a>
                            )}
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(booking.bookingNumber || booking._id);
                                toast.success('Booking ID copied!');
                                setOpenMenuId(null);
                              }}
                              className="w-full flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                            >
                              <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                              Copy Booking ID
                            </button>
                            {/* no_vendors already means this pending_admin booking was cancelled by
                                admin (refunds/notifications already ran) — hiding Cancel here too
                                stops the "cancel it, still shows an action, cancel it again" loop. */}
                            {canCancelBooking && !['cancelled', 'completed', 'no_vendors'].includes(booking.status) && (
                              <button
                                onClick={() => {
                                  setCancelTarget(booking);
                                  setCancelReason('');
                                  setCancelError('');
                                  setOpenMenuId(null);
                                }}
                                className="w-full flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors border-t border-gray-100"
                              >
                                <FiXCircle className="w-3.5 h-3.5" />
                                Cancel Booking
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {!loading && bookings.length > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-gray-50/30">
            <p className="text-[10px] text-gray-500 font-bold uppercase tracking-tight">Showing {bookings.length} of {stats.total} entries</p>
            <div className="flex gap-1.5">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 disabled:opacity-50 hover:bg-white transition-all"
              >
                Prev
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 disabled:opacity-50 hover:bg-white transition-all"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Cancel confirmation. Reason is required — it is written to the booking and shown to the
          vendor in their cancellation notification. */}
      {cancelTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-800">Cancel Booking</h3>
            <p className="text-xs text-gray-500">
              Cancel <span className="font-bold text-gray-700">#{cancelTarget.bookingNumber || cancelTarget._id}</span>?
              {cancelTarget.vendorId && ' The assigned vendor will be notified and freed up.'}
              {' '}Any payment, wallet balance and loyalty points are refunded automatically.
            </p>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Reason for cancellation</label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Customer called support and asked to cancel"
                className="w-full border border-gray-200 rounded-lg p-2.5 text-xs focus:ring-2 focus:ring-red-500/20 focus:border-red-500 outline-none min-h-[90px]"
              />
            </div>
            {cancelError && (
              <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                {cancelError}
              </p>
            )}
            <div className="flex justify-end gap-2 text-xs font-semibold pt-1">
              <button
                onClick={() => { setCancelTarget(null); setCancelReason(''); setCancelError(''); }}
                className="px-4 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors"
                disabled={cancelling}
              >
                No, Keep it
              </button>
              <button
                onClick={handleCancelBooking}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors disabled:opacity-60"
                disabled={cancelling}
              >
                {cancelling ? 'Cancelling...' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export default Bookings;
