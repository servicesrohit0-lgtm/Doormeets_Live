import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FiPieChart, FiTrendingUp, FiUsers, FiBriefcase, FiActivity, FiLoader } from 'react-icons/fi';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';
import { toast } from 'react-hot-toast';
import CardShell from '../UserCategories/components/CardShell';
import adminReportService from '../../../../services/adminReportService';

// Formats a Registration Trend bucket id into a readable axis label:
//  - month: "2026-08"    -> "Aug 2026"
//  - week:  "2026-W35"   -> "25 Aug" (the Monday that ISO week starts on — %G-W%V from the
//    backend is an ISO week-year, which can differ from the calendar year in the first/last
//    days of December/January, so the date is derived from the week number, not string-spliced)
const formatTrendLabel = (id, period) => {
  const str = String(id || '');
  if (period === 'week') {
    const match = str.match(/^(\d{4})-W(\d{1,2})$/);
    if (!match) return str;
    const isoYear = Number(match[1]);
    const isoWeek = Number(match[2]);
    // ISO week 1 is the week containing the year's first Thursday.
    const simple = new Date(Date.UTC(isoYear, 0, 1 + (isoWeek - 1) * 7));
    const dayOfWeek = simple.getUTCDay() || 7; // Sunday=0 -> 7
    simple.setUTCDate(simple.getUTCDate() + 1 - dayOfWeek); // back up to Monday
    return isNaN(simple) ? str : simple.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  const [y, mo] = str.split('-');
  const d = new Date(Number(y), Number(mo) - 1, 1);
  return isNaN(d) ? str : d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};

const VendorAnalytics = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [trendPeriod, setTrendPeriod] = useState('month');
  const [trendLoading, setTrendLoading] = useState(false);

  useEffect(() => {
    fetchData(trendPeriod);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchData = async (period) => {
    try {
      setLoading(true);
      const res = await adminReportService.getVendorReport({ trendPeriod: period });
      if (res.success) {
        setData(res.data);
      }
    } catch (error) {
      console.error('Vendor analytics error:', error);
      toast.error('Failed to load vendor analytics');
    } finally {
      setLoading(false);
    }
  };

  // Registration Trend's own period toggle — re-fetches just the trend bucket size (week vs
  // month) from the server rather than re-running every other card's queries, and swaps only
  // monthlyTrend/trendPeriod into the existing data so nothing else on the page re-renders/
  // flickers loading state.
  const handleTrendPeriodChange = async (period) => {
    if (period === trendPeriod || trendLoading) return;
    setTrendPeriod(period);
    try {
      setTrendLoading(true);
      const res = await adminReportService.getVendorReport({ trendPeriod: period });
      if (res.success) {
        setData(prev => ({ ...prev, monthlyTrend: res.data.monthlyTrend, trendPeriod: res.data.trendPeriod }));
      }
    } catch (error) {
      console.error('Registration trend fetch error:', error);
      toast.error('Failed to load registration trend');
    } finally {
      setTrendLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <FiLoader className="w-8 h-8 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (!data) return null;

  const COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-50 rounded-lg text-blue-600">
              <FiUsers className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Total Vendors</p>
              <h3 className="text-lg font-bold text-gray-900">{data.totalVendors}</h3>
            </div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-green-50 rounded-lg text-green-600">
              <FiBriefcase className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Total Bookings</p>
              <h3 className="text-lg font-bold text-gray-900">{data.totalBookings}</h3>
            </div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-yellow-50 rounded-lg text-yellow-600">
              <FiTrendingUp className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Growth</p>
              <h3 className="text-lg font-bold text-gray-900">{data.growth || '12.5%'}</h3>
            </div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-50 rounded-lg text-purple-600">
              <FiActivity className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Active Rate</p>
              <h3 className="text-lg font-bold text-gray-900">
                {data.totalVendors > 0 
                  ? Math.round(((data.statusDistribution?.find(s => s._id === 'approved')?.count || 0) / data.totalVendors) * 100)
                  : 0}%
              </h3>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Status Distribution */}
        <CardShell icon={FiPieChart} title="Status Distribution" className="p-3">
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.statusDistribution}
                  dataKey="count"
                  nameKey="_id"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={75}
                >
                  {data.statusDistribution.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '10px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </CardShell>

        {/* Top Vendors */}
        <CardShell icon={FiTrendingUp} title="Top Performers" className="p-3">
          <div className="h-[220px]">
            {(data.topVendors || []).length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.topVendors} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f0f0f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 9, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis dataKey="businessName" type="category" width={90} tick={{ fontSize: 9, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(value) => [value, 'Bookings']} />
                  <Bar dataKey="bookingCount" fill="#3B82F6" radius={[0, 4, 4, 0]} barSize={16} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-gray-400">
                No completed bookings yet
              </div>
            )}
          </div>
        </CardShell>
      </div>

      {/* Registration Trend — Month/Week toggle */}
      <CardShell
        icon={FiTrendingUp}
        title="Registration Trend"
        className="p-3"
        action={
          <div className="flex items-center bg-gray-100 rounded-lg p-0.5 text-xs font-bold">
            {['week', 'month'].map(p => (
              <button
                key={p}
                type="button"
                onClick={() => handleTrendPeriodChange(p)}
                disabled={trendLoading}
                className={`px-3 py-1 rounded-md capitalize transition-colors disabled:opacity-60 ${
                  trendPeriod === p ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        }
      >
        <div className="h-[250px] relative">
          {trendLoading && (
            <div className="absolute inset-0 bg-white/60 flex items-center justify-center z-10">
              <FiLoader className="w-5 h-5 text-blue-600 animate-spin" />
            </div>
          )}
          {(data.monthlyTrend || []).length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthlyTrend.map(m => ({ ...m, label: formatTrendLabel(m._id, trendPeriod) }))} margin={{ left: -20 }}>
                <defs>
                  <linearGradient id="colorTrend" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748B' }} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748B' }} />
                <Tooltip formatter={(value) => [value, 'New vendors']} />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke="#3B82F6"
                  fillOpacity={1}
                  fill="url(#colorTrend)"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#3B82F6', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-gray-400">
              No vendor registrations recorded yet
            </div>
          )}
        </div>
      </CardShell>
    </div>
  );
};

export default VendorAnalytics;
