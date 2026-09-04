import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FiPieChart, FiTrendingUp, FiUsers, FiShoppingBag, FiActivity, FiLoader } from 'react-icons/fi';
import {
  Area,
  ComposedChart,
  Line,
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

const UserAnalytics = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [period, setPeriod] = useState('month'); // 'week' | 'month' | 'year'

  useEffect(() => {
    fetchData(period);
  }, [period]);

  const fetchData = async (selectedPeriod = period) => {
    try {
      setLoading(true);
      const res = await adminReportService.getCustomerReport({ period: selectedPeriod });
      if (res.success) {
        setData(res.data);
      }
    } catch (error) {
      console.error('User analytics error:', error);
      toast.error('Failed to load user analytics');
    } finally {
      setLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <FiLoader className="w-8 h-8 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (!data) return null;

  const COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];
  const trendList = data.registrationTrend || data.monthlyTrend || [];
  const totalRegistrations = trendList.reduce((sum, d) => sum + (d.total || 0), 0);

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
              <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Total Users</p>
              <h3 className="text-lg font-bold text-gray-900">{data.totalUsers}</h3>
            </div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-green-50 rounded-lg text-green-600">
              <FiShoppingBag className="w-4 h-4" />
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
              <h3 className="text-lg font-bold text-gray-900">
                {typeof data.growth === 'number' ? `${data.growth > 0 ? '+' : ''}${data.growth}%` : '—'}
              </h3>
              <p className="text-[9px] text-gray-400">New users vs last month</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-50 rounded-lg text-purple-600">
              <FiActivity className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Retention</p>
              <h3 className="text-lg font-bold text-gray-900">
                {typeof data.retentionRate === 'number' ? `${data.retentionRate}%` : '—'}
              </h3>
              <p className="text-[9px] text-gray-400">Users with 2+ bookings</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Verification Status Distribution */}
        <CardShell icon={FiPieChart} title="User Verification" className="p-3">
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.verificationStatus}
                  dataKey="count"
                  nameKey="_id"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={75}
                >
                  {data.verificationStatus.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '10px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </CardShell>

        {/* Top Users by Spending */}
        <CardShell icon={FiTrendingUp} title="Top Users" className="p-3">
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.topUsers} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f0f0f0" />
                <XAxis type="number" hide />
                <YAxis dataKey="name" type="category" width={70} tick={{ fontSize: 9, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="bookingCount" fill="#3B82F6" radius={[0, 4, 4, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardShell>
      </div>

      {/* User Registration Trend (Weekly, Monthly, Yearly) */}
      <CardShell
        icon={FiTrendingUp}
        title="User Registration Trend"
        subtitle="New sign-ups over time"
        action={
          <div className="flex items-center gap-4">
            {/* Period Selector Toggle */}
            <div className="flex items-center bg-gray-100 p-1 rounded-lg border border-gray-200">
              {[
                { label: 'Weekly', value: 'week' },
                { label: 'Monthly', value: 'month' },
                { label: 'Yearly', value: 'year' }
              ].map((item) => (
                <button
                  key={item.value}
                  onClick={() => setPeriod(item.value)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                    period === item.value
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="text-right">
              <p className="text-xl font-bold text-gray-900 leading-none">{totalRegistrations}</p>
              <p className="text-[9px] text-gray-400 font-bold uppercase tracking-wider mt-1">Total in range</p>
            </div>
          </div>
        }
      >
        {trendList && trendList.length > 0 ? (
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trendList} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorTrend" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2874F0" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#2874F0" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="_id" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748B' }} dy={8} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} width={30} />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.15)' }}
                  labelStyle={{ fontWeight: 700, color: '#1e293b', marginBottom: 4 }}
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  name="New Users"
                  stroke="#2874F0"
                  fill="url(#colorTrend)"
                  strokeWidth={3}
                  activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-[300px] flex items-center justify-center text-sm text-gray-400">
            No registration data available for this range
          </div>
        )}
      </CardShell>
    </div>
  );
};

export default UserAnalytics;
