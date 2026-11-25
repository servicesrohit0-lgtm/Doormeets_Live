import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { toast } from 'react-hot-toast';
import {
  FiAlertCircle, FiCalendar, FiChevronLeft, FiChevronRight, FiClock, FiList, FiPhone, FiRefreshCw,
  FiSearch, FiTrendingDown, FiTrendingUp, FiUserX, FiXCircle
} from 'react-icons/fi';
import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { adminBookingService } from '../../../../services/adminBookingService';
import { zoneService, serviceService } from '../../../../services/catalogService';
import { formatCurrency } from '../../utils/adminHelpers';

const BRAND = '#B33A35';
const MUTED = '#9CA3AF'; // last month: a neutral gray, not a second hue — the dash pattern carries "previous"

const REASON = {
  no_vendor: { label: 'No vendor yet', icon: FiUserX, cls: 'bg-red-50 text-red-700 border-red-100' },
  cancel_request: { label: 'Cancellation request', icon: FiXCircle, cls: 'bg-purple-50 text-purple-700 border-purple-100' },
  awaiting_vendor_accept: { label: 'Awaiting vendor accept', icon: FiClock, cls: 'bg-amber-50 text-amber-700 border-amber-100' }
};

const timeAgo = (value) => {
  if (!value) return '';
  const diff = Date.now() - new Date(value).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d > 1 ? 's' : ''} ago`;
};

/** A top-row number: today's/this month's bookings, with a trend chip where there is one to show. */
const StatCard = ({ label, value, icon: Icon, sub, trend }) => (
  <motion.div
    initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
    className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-200"
  >
    <div className="flex items-center justify-between">
      <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{label}</p>
      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-50 text-[#B33A35]"><Icon className="h-4 w-4" /></span>
    </div>
    <p className="mt-2 text-2xl font-extrabold text-gray-900">{value}</p>
    {sub && <p className="mt-1 text-xs text-gray-400">{sub}</p>}
    {trend != null && (
      <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${trend >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
        {trend >= 0 ? <FiTrendingUp className="h-3 w-3" /> : <FiTrendingDown className="h-3 w-3" />}
        {trend >= 0 ? '+' : ''}{trend}% vs last month
      </span>
    )}
  </motion.div>
);

const ChartTooltip = ({ active, payload, label, labelPrefix }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-lg">
      <p className="mb-1 text-xs font-bold text-gray-700">{labelPrefix}{label}</p>
      {payload.map((entry) => (
        <p key={entry.dataKey} className="text-xs" style={{ color: entry.color }}>
          <span className="font-semibold text-gray-600">{entry.name}:</span> {entry.value} bookings
        </p>
      ))}
    </div>
  );
};

const TREND_MODES = [
  { key: 'day', label: 'Day-wise', title: 'Bookings: this week vs last week', sub: 'Day by day (Mon-Sun), so a slow day or a busy one stands out — check last week here' },
  { key: 'week', label: 'Week-wise', title: 'Bookings: this month vs last month', sub: 'Week by week, so a slow start or a strong finish stands out' },
  { key: 'month', label: 'Month-wise', title: 'Bookings over the last 6 months', sub: 'The longer trend — growing, flat, or shrinking' }
];

/** Day / Week / Month trend — the comparison the reference chart showed, with a switch to zoom in or out. */
const BookingTrendChart = ({ dailySeries, weeklySeries, monthlySeries }) => {
  const [mode, setMode] = useState('week');
  const meta = TREND_MODES.find((t) => t.key === mode);

  const data = useMemo(() => {
    if (mode === 'day') return (dailySeries || []).map((d) => ({ ...d, label: d.day }));
    if (mode === 'month') return (monthlySeries || []).map((mo) => ({ ...mo, label: mo.month }));
    return (weeklySeries || []).map((w) => ({ ...w, label: `Week ${w.week}` }));
  }, [mode, dailySeries, weeklySeries, monthlySeries]);

  const labelPrefix = mode === 'week' ? 'Week ' : '';

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-white rounded-2xl p-4 sm:p-6 shadow-sm border border-gray-200">
      <div className="flex items-start justify-between mb-4 gap-3 flex-wrap">
        <div>
          <h3 className="text-base font-extrabold text-gray-800">{meta.title}</h3>
          <p className="text-xs text-gray-500 mt-1">{meta.sub}</p>
        </div>
        <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1">
          {TREND_MODES.map((t) => (
            <button
              key={t.key} type="button" onClick={() => setMode(t.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${mode === t.key ? 'bg-white text-[#B33A35] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="w-full overflow-x-auto scrollbar-admin">
        <ResponsiveContainer width="100%" height={260} minHeight={220}>
          <LineChart data={data} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
            <XAxis dataKey="label" stroke="#6b7280" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="#6b7280" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} width={32} />
            <Tooltip content={<ChartTooltip labelPrefix={labelPrefix} />} />
            {mode === 'month' ? (
              <Line type="monotone" dataKey="count" name="Bookings" stroke={BRAND} strokeWidth={2} dot={{ r: 3, fill: BRAND, strokeWidth: 0 }} />
            ) : (
              <>
                <Legend wrapperStyle={{ fontSize: 12 }} iconType="plainline" />
                <Line
                  type="monotone" dataKey={mode === 'day' ? 'lastWeek' : 'lastMonth'} name={mode === 'day' ? 'Last week' : 'Last month'}
                  stroke={MUTED} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3, fill: MUTED, strokeWidth: 0 }}
                />
                <Line
                  type="monotone" dataKey={mode === 'day' ? 'thisWeek' : 'thisMonth'} name={mode === 'day' ? 'This week' : 'This month'}
                  stroke={BRAND} strokeWidth={2} dot={{ r: 3, fill: BRAND, strokeWidth: 0 }}
                />
              </>
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </motion.div>
  );
};

/** One "needs action" booking, with enough on the card that admin rarely needs to open it to decide. */
const ActionRow = ({ booking, onOpen }) => {
  const reason = REASON[booking.actionReason] || REASON.no_vendor;
  const Icon = reason.icon;
  return (
    <button
      type="button" onClick={() => onOpen(booking._id)}
      className="w-full text-left flex flex-wrap items-center gap-3 px-4 sm:px-5 py-3 hover:bg-gray-50 transition-colors border-b border-gray-100 last:border-b-0"
    >
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 ${reason.cls}`}>
        <Icon className="h-3 w-3" /> {reason.label}
      </span>
      <div className="min-w-[140px]">
        <p className="text-xs font-bold text-gray-900">#{booking.bookingNumber || booking._id.slice(-6).toUpperCase()}</p>
        <p className="text-[10px] text-gray-400">{timeAgo(booking.createdAt)}</p>
      </div>
      <div className="min-w-[150px]">
        <p className="text-xs font-semibold text-gray-800">{booking.userId?.name || 'Guest'}</p>
        <p className="text-[10px] text-gray-500 flex items-center gap-1"><FiPhone className="h-2.5 w-2.5" /> {booking.userId?.phone || booking.customerPhone || '—'}</p>
      </div>
      <div className="min-w-[120px] text-[11px] text-gray-600">{booking.serviceId?.title || booking.categoryId?.title || 'Service'}</div>
      <div className="min-w-[90px] text-[11px] text-gray-500">{booking.zoneId?.name || '—'}</div>
      <div className="min-w-[80px] text-xs font-bold text-gray-900 ml-auto">{formatCurrency(booking.finalAmount ?? booking.totalAmount ?? 0)}</div>
    </button>
  );
};

const STATUS_BADGE = (status) =>
  status === 'completed' ? 'bg-green-100 text-green-700'
    : (status === 'cancelled' || status === 'no_vendors') ? 'bg-red-100 text-red-700'
      : status === 'in_progress' ? 'bg-purple-100 text-purple-700'
        : 'bg-yellow-100 text-yellow-700';

/** One row in the full "All Bookings" list on this page — every booking, not just the ones needing action. */
const BookingRow = ({ booking, onOpen }) => (
  <tr className="hover:bg-gray-50 transition-colors cursor-pointer" onClick={() => onOpen(booking._id)}>
    <td className="px-4 py-3">
      <span className="font-bold text-gray-900 text-xs">#{booking.bookingNumber || booking._id.slice(-6).toUpperCase()}</span>
      {booking.bookingKind === 'revisit' && <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200 text-[9px] font-bold">REVISIT</span>}
    </td>
    <td className="px-3 py-3">
      <p className="font-bold text-gray-900 text-xs">{booking.userId?.name || 'Guest'}</p>
      <p className="text-[10px] text-gray-400">{booking.userId?.phone || booking.customerPhone || '—'}</p>
    </td>
    <td className="px-3 py-3 text-[11px] text-gray-600">{booking.serviceId?.title || booking.categoryId?.title || 'Service'}</td>
    <td className="px-3 py-3 text-[11px] text-gray-500">{booking.zoneId?.name || '—'}</td>
    <td className="px-3 py-3 text-xs font-bold text-gray-900">{formatCurrency(booking.finalAmount ?? booking.totalAmount ?? 0)}</td>
    <td className="px-3 py-3">
      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${STATUS_BADGE(booking.status)}`}>
        {booking.status === 'no_vendors' ? 'cancelled' : booking.status?.replace(/_/g, ' ')}
      </span>
    </td>
    <td className="px-4 py-3 text-right text-[10px] text-gray-500 whitespace-nowrap">
      {new Date(booking.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
    </td>
  </tr>
);

const PAGE_SIZE = 15;

/**
 * Booking Management: today/this-month vs last-month at a glance, and every booking that needs
 * an admin's decision right now — no vendor found yet, sent to a vendor who hasn't accepted, or a
 * cancellation request waiting on approve/reject — with the most urgent ones on top.
 */
const BookingManagement = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await adminBookingService.getManagementOverview();
      setData(res);
    } catch (err) {
      toast.error(err?.message || 'Could not load the booking management overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // The full list — every booking, not just the ones needing action — with its own search/filter/paging.
  const [list, setList] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listPage, setListPage] = useState(1);
  const [listTotalPages, setListTotalPages] = useState(1);
  const [listTotal, setListTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [serviceFilter, setServiceFilter] = useState('');
  const [zoneListFilter, setZoneListFilter] = useState('');
  const [vendorSearch, setVendorSearch] = useState('');
  const [debouncedVendorSearch, setDebouncedVendorSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [debouncedUserSearch, setDebouncedUserSearch] = useState('');
  const [services, setServices] = useState([]);
  const [zonesForFilter, setZonesForFilter] = useState([]);

  // Catalogs for the Service / Zone dropdowns — loaded once.
  useEffect(() => {
    let cancelled = false;
    serviceService.getAll().then((res) => { if (!cancelled) setServices(res?.services || []); }).catch(() => {});
    zoneService.getAll().then((res) => { if (!cancelled) setZonesForFilter(res?.zones || res?.data || []); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedVendorSearch(vendorSearch), 400);
    return () => clearTimeout(t);
  }, [vendorSearch]);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedUserSearch(userSearch), 400);
    return () => clearTimeout(t);
  }, [userSearch]);

  useEffect(() => { setListPage(1); }, [debouncedSearch, statusFilter, serviceFilter, zoneListFilter, debouncedVendorSearch, debouncedUserSearch]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setListLoading(true);
        // Always sorted priority-first here: pending/active on top, completed next, cancelled last.
        const params = { page: listPage, limit: PAGE_SIZE, search: debouncedSearch, sort: 'priority' };
        if (statusFilter !== 'All Status') params.status = statusFilter;
        if (serviceFilter) params.serviceId = serviceFilter;
        if (zoneListFilter) params.zoneId = zoneListFilter;
        if (debouncedVendorSearch) params.vendorSearch = debouncedVendorSearch;
        if (debouncedUserSearch) params.userSearch = debouncedUserSearch;
        const res = await adminBookingService.getAllBookings(params);
        if (cancelled) return;
        if (res.success) {
          setList(res.data);
          setListTotalPages(res.pagination.pages);
          setListTotal(res.pagination.total);
        }
      } catch (err) {
        if (!cancelled) toast.error(err?.message || 'Could not load bookings');
      } finally {
        if (!cancelled) setListLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [listPage, debouncedSearch, statusFilter, serviceFilter, zoneListFilter, debouncedVendorSearch, debouncedUserSearch]);

  const stats = data?.stats;
  const action = data?.actionRequired;

  const chips = useMemo(() => {
    if (!action) return [];
    return [
      { label: 'No vendor yet', count: action.pendingAdminCount, cls: 'bg-red-50 text-red-700' },
      { label: 'Awaiting vendor accept', count: action.awaitingAcceptCount, cls: 'bg-amber-50 text-amber-700' },
      { label: 'Cancellation requests', count: action.cancelRequestCount, cls: 'bg-purple-50 text-purple-700' }
    ];
  }, [action]);

  return (
    <div className="space-y-5 pb-10">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-extrabold text-gray-900">Booking Management</h1>
          <p className="text-sm text-gray-500 mt-0.5">Today's numbers, the month's trend, and what needs your decision right now</p>
        </div>
        <button type="button" onClick={load} className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 flex items-center gap-1.5">
          <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {loading && !data ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-sm text-gray-400">Loading...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Today's bookings" value={stats?.todayCount ?? 0} icon={FiCalendar} />
            <StatCard
              label="This month so far"
              value={stats?.thisMonthCount ?? 0}
              icon={FiTrendingUp}
              sub={`Day 1-${stats?.comparableDayLastMonth ?? ''} compared below`}
              trend={stats?.monthChangePercent}
            />
            <StatCard label="Last month (full)" value={stats?.lastMonthFullCount ?? 0} icon={FiClock} sub={`vs ${stats?.lastMonthComparableCount ?? 0} in the same first ${stats?.comparableDayLastMonth ?? ''} days`} />
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900 flex items-center gap-2">
                  <FiAlertCircle className="h-4 w-4 text-[#B33A35]" /> Action required
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-[#B33A35]">{action?.total ?? 0}</span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">Most urgent first. Tap any row to open the full booking.</p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {chips.map((c) => (
                  <span key={c.label} className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${c.cls}`}>{c.label}: {c.count ?? 0}</span>
                ))}
              </div>
            </div>
            <div className="mt-3">
              {action?.items?.length ? (
                action.items.map((b) => <ActionRow key={b._id} booking={b} onOpen={(id) => navigate(`/admin/bookings/${id}`)} />)
              ) : (
                <p className="px-5 py-10 text-center text-sm text-gray-400">Nothing needs your attention right now.</p>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 pb-3 flex items-start justify-between gap-3 flex-wrap border-b border-gray-100">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900 flex items-center gap-2">
                  <FiList className="h-4 w-4 text-[#B33A35]" /> All bookings
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{listTotal}</span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">Every booking — pending/active first, completed next, cancelled at the bottom. Search or filter to narrow it down.</p>
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
              <div className="relative">
                <FiSearch className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Booking # or service name"
                  className="pl-8 pr-3 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#B33A35]/30 focus:border-[#B33A35]"
                />
              </div>
              <input
                value={vendorSearch} onChange={(e) => setVendorSearch(e.target.value)} placeholder="Vendor name or phone"
                className="w-40 px-3 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#B33A35]/30 focus:border-[#B33A35]"
              />
              <input
                value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Customer name or phone"
                className="w-40 px-3 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#B33A35]/30 focus:border-[#B33A35]"
              />
              <select
                value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}
                className="py-1.5 px-2.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-[#B33A35] cursor-pointer max-w-[160px]"
              >
                <option value="">All Services</option>
                {services.map((s) => <option key={s._id} value={s._id}>{s.title}</option>)}
              </select>
              <select
                value={zoneListFilter} onChange={(e) => setZoneListFilter(e.target.value)}
                className="py-1.5 px-2.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-[#B33A35] cursor-pointer"
              >
                <option value="">All Zones</option>
                {zonesForFilter.map((z) => <option key={z._id} value={z._id}>{z.name}</option>)}
              </select>
              <select
                value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
                className="py-1.5 px-2.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-[#B33A35] cursor-pointer"
              >
                <option>All Status</option>
                <option value="pending_admin">No vendor yet</option>
                <option value="requested">Requested</option>
                <option value="assigned">Assigned</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
                <option value="no_vendors">No vendors (cancelled)</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr className="text-[10px] uppercase tracking-wide text-gray-500">
                    <th className="px-4 py-2.5 font-semibold">Booking</th>
                    <th className="px-3 py-2.5 font-semibold">Customer</th>
                    <th className="px-3 py-2.5 font-semibold">Service</th>
                    <th className="px-3 py-2.5 font-semibold">Zone</th>
                    <th className="px-3 py-2.5 font-semibold">Amount</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {list.map((b) => <BookingRow key={b._id} booking={b} onOpen={(id) => navigate(`/admin/bookings/${id}`)} />)}
                  {!listLoading && list.length === 0 && (
                    <tr><td colSpan="7" className="px-6 py-10 text-center text-sm text-gray-400">No bookings match this filter.</td></tr>
                  )}
                  {listLoading && list.length === 0 && (
                    <tr><td colSpan="7" className="px-6 py-10 text-center text-sm text-gray-400">Loading...</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            {listTotalPages > 1 && (
              <div className="px-4 sm:px-5 py-3 flex items-center justify-between border-t border-gray-100">
                <p className="text-xs text-gray-500">Page {listPage} of {listTotalPages}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button" disabled={listPage <= 1} onClick={() => setListPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-gray-200 text-gray-500 disabled:opacity-40 hover:bg-gray-50"
                  ><FiChevronLeft className="h-4 w-4" /></button>
                  <button
                    type="button" disabled={listPage >= listTotalPages} onClick={() => setListPage((p) => Math.min(listTotalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-gray-200 text-gray-500 disabled:opacity-40 hover:bg-gray-50"
                  ><FiChevronRight className="h-4 w-4" /></button>
                </div>
              </div>
            )}
          </div>

          <BookingTrendChart dailySeries={data?.dailySeries} weeklySeries={data?.weeklySeries} monthlySeries={data?.monthlySeries} />
        </>
      )}
    </div>
  );
};

export default BookingManagement;
