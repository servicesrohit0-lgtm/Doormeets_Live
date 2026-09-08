import React, { useState, useEffect } from 'react';
import { FiPlus, FiEdit2, FiTrash2, FiPercent, FiX, FiTag, FiBarChart2, FiClock, FiExternalLink, FiSearch } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';
import api from '../../../../services/api';
import { adminUserService } from '../../../../services/adminUserService';
import { toast } from 'react-hot-toast';

import useAdminRole from '../../hooks/useAdminRole';

const PromoManagement = () => {
  const navigate = useNavigate();
  const { canEdit, canDelete } = useAdminRole();
  const [activeTab, setActiveTab] = useState('list'); // 'list' | 'analytics' | 'history'
  const [promos, setPromos] = useState([]);
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);

  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPages, setHistoryPages] = useState(1);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentPromo, setCurrentPromo] = useState(null);
  const [saving, setSaving] = useState(false);
  // Free-text filter for the Restricted Service picker — the catalog can run to hundreds of
  // services, which is unusable as a bare dropdown. Kept out of formData so it is never submitted.
  const [serviceSearch, setServiceSearch] = useState('');

  // Admin's real per-service earning (GET /admin/promos/service-earning/:id) — vendor payout is
  // a fixed amount per PricingConfig row, so a flat promo bigger than (customerPrice -
  // vendorPayoutBase) never touches the vendor at all, it just makes ADMIN's own margin
  // negative on this service. Shown here, and used as the flat-discount cap below, so admin can
  // see and self-limit to their own earning instead of only being capped at the full price.
  const [serviceEarning, setServiceEarning] = useState(null);
  const [serviceEarningLoading, setServiceEarningLoading] = useState(false);

  // Specific-user picker for "Audience: Specific Users". The customer list can be large, so this
  // searches server-side (adminUserService.getAllUsers, same endpoint/search behaviour Admin ->
  // Users -> All Users already uses) rather than loading everyone up front. Kept out of formData
  // like serviceSearch — only formData.allowedUsers (the actual selection) is submitted.
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState([]);
  const [userSearchLoading, setUserSearchLoading] = useState(false);

  const [formData, setFormData] = useState({
    code: '',
    discountType: 'percentage',
    discountValue: '',
    maxDiscountAmount: '',
    minOrderValue: '',
    maxDiscountQty: '',
    appliesTo: 'all',
    serviceId: '',
    categoryId: '',
    expiryDate: '',
    usageLimit: '',
    perUserLimit: '',
    firstBookingOnly: false,
    // Audience: 'all' (default, today's only behaviour) or 'specific' — allowedUsers holds the
    // full {id, name, phone} objects (for the chip UI); handleSubmit maps it down to plain ids.
    userScope: 'all',
    allowedUsers: [],
    // Independent of audience — hides this promo from the customer-facing offers list while
    // leaving it fully redeemable by typing the exact code.
    isHidden: false,
    isActive: true
  });

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (activeTab === 'analytics' && !analytics) {
      fetchAnalytics();
    } else if (activeTab === 'history') {
      fetchHistory(historyPage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, historyPage]);

  const fetchAnalytics = async () => {
    setAnalyticsLoading(true);
    try {
      const res = await api.get('/admin/promos/analytics');
      setAnalytics(res.data.data);
    } catch (error) {
      console.error('Error fetching promo analytics:', error);
      toast.error('Failed to load promo analytics');
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const fetchHistory = async (page = 1) => {
    setHistoryLoading(true);
    try {
      const res = await api.get('/admin/promos/usage-history', { params: { page, limit: 20 } });
      setHistory(res.data.data || []);
      setHistoryPages(res.data.pagination?.pages || 1);
    } catch (error) {
      console.error('Error fetching promo usage history:', error);
      toast.error('Failed to load promo usage history');
    } finally {
      setHistoryLoading(false);
    }
  };

  // Fetch the selected service's real admin earning whenever it changes. formData.appliesTo
  // stays 'category' throughout the merged Category -> Service picker (only translated to
  // 'service' at submit time), so this has to key off serviceId being set at all, not off
  // appliesTo === 'service' (which nothing ever sets anymore while the form is open).
  useEffect(() => {
    if (!formData.serviceId) {
      setServiceEarning(null);
      return;
    }
    let cancelled = false;
    setServiceEarningLoading(true);
    api.get(`/admin/promos/service-earning/${formData.serviceId}`)
      .then(res => { if (!cancelled) setServiceEarning(res.data.data); })
      .catch(() => { if (!cancelled) setServiceEarning(null); })
      .finally(() => { if (!cancelled) setServiceEarningLoading(false); });
    return () => { cancelled = true; };
  }, [formData.appliesTo, formData.serviceId]);

  // Dynamically enforce discount caps in real-time
  useEffect(() => {
    const selectedService = services.find(srv => (srv._id || srv.id) === formData.serviceId);
    if (formData.discountType === 'percentage') {
      if (Number(formData.discountValue) > 100) {
        setFormData(prev => ({ ...prev, discountValue: 100 }));
      }
    } else if (formData.discountType === 'flat' && formData.appliesTo === 'category' && selectedService) {
      // A specific service was narrowed to within the category picker (see below) — cap at
      // admin's own real earning on THAT service once known, never at the full customer price,
      // or the discount could still make admin's margin negative while "looking" capped. Falls
      // back to basePrice only while the earning figure hasn't loaded yet / isn't available
      // (e.g. no pricing configured), so the field is never stuck disabled.
      const cap = (serviceEarning?.minAdminEarning !== null && serviceEarning?.minAdminEarning !== undefined)
        ? serviceEarning.minAdminEarning
        : selectedService.basePrice;
      if (Number(formData.discountValue) > cap) {
        setFormData(prev => ({ ...prev, discountValue: cap }));
      }
    }
  }, [formData.discountType, formData.appliesTo, formData.serviceId, services, formData.discountValue, serviceEarning]);

  // Debounced server-side user search for the "Specific Users" audience picker. 300ms so it
  // doesn't fire a request on every keystroke; cleared on unmount/query-change via the timeout
  // cleanup, same pattern most debounced search boxes in this codebase use.
  useEffect(() => {
    if (formData.userScope !== 'specific' || !userSearchQuery.trim()) {
      setUserSearchResults([]);
      return;
    }
    setUserSearchLoading(true);
    const timeout = setTimeout(async () => {
      try {
        const res = await adminUserService.getAllUsers({ search: userSearchQuery.trim(), limit: 20 });
        setUserSearchResults(res.success ? (res.data || []) : []);
      } catch (err) {
        console.error('Error searching users for promo audience:', err);
        setUserSearchResults([]);
      } finally {
        setUserSearchLoading(false);
      }
    }, 300);
    return () => clearTimeout(timeout);
  }, [userSearchQuery, formData.userScope]);

  const addAllowedUser = (user) => {
    const id = user._id || user.id;
    if (formData.allowedUsers.some(u => u.id === id)) return;
    setFormData(prev => ({
      ...prev,
      allowedUsers: [...prev.allowedUsers, { id, name: user.name, phone: user.phone }]
    }));
  };

  const removeAllowedUser = (id) => {
    setFormData(prev => ({ ...prev, allowedUsers: prev.allowedUsers.filter(u => u.id !== id) }));
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      const [promoRes, catRes, srvRes] = await Promise.all([
        api.get('/admin/promos'),
        api.get('/admin/categories'),
        api.get('/admin/services')
      ]);

      setPromos(promoRes.data.data || []);
      setCategories(catRes.data.categories || catRes.data.data || []);
      setServices(srvRes.data.services || []);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to load promo codes');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenModal = (promo = null) => {
    setCurrentPromo(promo);
    if (promo) {
      setFormData({
        code: promo.code,
        discountType: promo.discountType,
        discountValue: promo.discountValue,
        maxDiscountAmount: promo.maxDiscountAmount || '',
        minOrderValue: promo.minOrderValue || '',
        maxDiscountQty: promo.maxDiscountQty || '',
        // A service-scoped promo is edited through the same merged Category -> Service picker
        // it was created with (see the Applies To Scope select below) — 'service' has no option
        // of its own anymore, so it maps back to 'category' here, with categoryId derived from
        // the service's own category (services is already loaded by the time this can run).
        appliesTo: promo.appliesTo === 'service' ? 'category' : (promo.appliesTo || 'all'),
        serviceId: promo.serviceId?._id || promo.serviceId || '',
        categoryId: promo.appliesTo === 'service'
          ? (services.find(s => (s._id || s.id) === (promo.serviceId?._id || promo.serviceId))?.categoryId?._id
              || services.find(s => (s._id || s.id) === (promo.serviceId?._id || promo.serviceId))?.categoryId
              || '')
          : (promo.categoryId?._id || promo.categoryId || ''),
        expiryDate: promo.expiryDate ? new Date(promo.expiryDate).toISOString().split('T')[0] : '',
        usageLimit: promo.usageLimit || '',
        perUserLimit: promo.perUserLimit || '',
        firstBookingOnly: Boolean(promo.firstBookingOnly),
        userScope: promo.userScope === 'specific' ? 'specific' : 'all',
        // getAllPromos populates allowedUserIds with { _id, name, phone }, so this is already
        // the shape the chip UI needs — no extra lookup required.
        allowedUsers: Array.isArray(promo.allowedUserIds)
          ? promo.allowedUserIds.map(u => ({ id: u._id || u, name: u.name, phone: u.phone }))
          : [],
        isHidden: Boolean(promo.isHidden),
        isActive: promo.isActive
      });
    } else {
      setFormData({
        code: '',
        discountType: 'percentage',
        discountValue: '',
        maxDiscountAmount: '',
        minOrderValue: '',
        maxDiscountQty: '',
        appliesTo: 'all',
        serviceId: '',
        categoryId: '',
        expiryDate: '',
        usageLimit: '',
    perUserLimit: '',
    firstBookingOnly: false,
        userScope: 'all',
        allowedUsers: [],
        isHidden: false,
        isActive: true
      });
    }
    // Start each open with an unfiltered list — a stale filter from the previous promo would
    // hide the service/user this one actually needs.
    setServiceSearch('');
    setUserSearchQuery('');
    setUserSearchResults([]);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.code.trim()) return toast.error('Promo code is required');
    if (!formData.discountValue) return toast.error('Discount value is required');
    if (!formData.expiryDate) return toast.error('Expiry date is required');
    const todayStr = new Date().toISOString().split('T')[0];
    if (formData.expiryDate < todayStr) return toast.error('Expiry date cannot be a past date');

    if (formData.discountType === 'percentage' && Number(formData.discountValue) > 100) {
      return toast.error('Percentage discount value cannot exceed 100%');
    }

    const selectedService = services.find(srv => (srv._id || srv.id) === formData.serviceId);
    if (formData.discountType === 'flat' && formData.appliesTo === 'category' && formData.serviceId && selectedService) {
      const hasEarningCap = serviceEarning?.minAdminEarning !== null && serviceEarning?.minAdminEarning !== undefined;
      const cap = hasEarningCap ? serviceEarning.minAdminEarning : selectedService.basePrice;
      if (Number(formData.discountValue) > cap) {
        return toast.error(hasEarningCap
          ? `Flat discount cannot exceed your own earning on this service (₹${cap}) — vendor payout is fixed and is never reduced by a promo.`
          : `Flat discount amount cannot exceed the service original base price of ₹${cap}`);
      }
    }

    if (formData.appliesTo === 'category' && !formData.categoryId) {
      return toast.error('Please select a specific category');
    }
    if (formData.userScope === 'specific' && formData.allowedUsers.length === 0) {
      return toast.error('Select at least one user for a specific-user promo code');
    }

    setSaving(true);
    try {
      const payload = {
        ...formData,
        code: formData.code.trim().toUpperCase(),
        discountValue: Number(formData.discountValue),
        minOrderValue: Number(formData.minOrderValue || 0),
        usageLimit: formData.usageLimit ? Number(formData.usageLimit) : null,
        perUserLimit: formData.perUserLimit ? Number(formData.perUserLimit) : null,
        firstBookingOnly: Boolean(formData.firstBookingOnly),
        maxDiscountAmount: formData.maxDiscountAmount ? Number(formData.maxDiscountAmount) : null,
        maxDiscountQty: formData.maxDiscountQty ? Number(formData.maxDiscountQty) : null,
        // The server wants plain ids, not the {id, name, phone} chip objects this form keeps for
        // display — mapped down here rather than carrying two parallel representations in state.
        allowedUserIds: formData.userScope === 'specific' ? formData.allowedUsers.map(u => u.id) : [],
        isHidden: Boolean(formData.isHidden)
      };

      // The Category -> Service picker (formData.appliesTo === 'category') is the only way to
      // pick a service now — there's no standalone "Particular Service" scope in the UI anymore.
      // Narrowing it to one specific service still needs to save exactly like the old
      // appliesTo: 'service' + serviceId promos did (so promoValidator.js and the earning-cap
      // logic above both keep working unchanged) — leaving it on 'category' would apply the
      // promo to every service in the category instead of just the one admin picked.
      if (payload.appliesTo === 'category' && payload.serviceId) {
        payload.appliesTo = 'service';
        payload.categoryId = null;
      }
      delete payload.allowedUsers;

      if (currentPromo) {
        const res = await api.put(`/admin/promos/${currentPromo._id}`, payload);
        if (res.data.success) {
          toast.success('Promo code updated successfully!');
        }
      } else {
        const res = await api.post('/admin/promos', payload);
        if (res.data.success) {
          toast.success('Promo code created successfully!');
        }
      }
      setIsModalOpen(false);
      fetchData();
    } catch (error) {
      console.error(error);
      const errMsg = error.response?.data?.message || 'Error saving promo code';
      toast.error(errMsg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this promo code? This cannot be undone.')) return;
    try {
      const res = await api.delete(`/admin/promos/${id}`);
      if (res.data.success) {
        toast.success('Promo code deleted');
        fetchData();
      }
    } catch (error) {
      toast.error('Failed to delete promo code');
    }
  };

  return (
    <div className="p-6 bg-white rounded-xl shadow-sm space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
            <FiTag className="text-blue-600" /> Promo & Coupon Codes
          </h2>
          <p className="text-sm text-gray-500">Create and manage discounts for your services</p>
        </div>
        {activeTab === 'list' && canEdit && (
          <button
            onClick={() => handleOpenModal()}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg flex items-center gap-2 hover:bg-blue-700 transition-colors text-sm font-semibold"
          >
            <FiPlus /> Create Promo Code
          </button>
        )}
      </div>

      {/* Tab Switcher */}
      <div className="flex gap-1 bg-gray-50 p-1 rounded-lg border border-gray-100 w-fit">
        {[
          { key: 'list', label: 'Promo Codes', icon: FiTag },
          { key: 'analytics', label: 'Analytics', icon: FiBarChart2 },
          { key: 'history', label: 'Usage History', icon: FiClock }
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-3.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition-colors ${activeTab === tab.key ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            <tab.icon className="w-3.5 h-3.5" /> {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'list' && (loading ? (
        <div className="text-center py-10 text-gray-500 text-sm">Loading promo codes...</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="p-4 font-semibold text-gray-600 text-sm">Promo Code</th>
                <th className="p-4 font-semibold text-gray-600 text-sm">Discount</th>
                <th className="p-4 font-semibold text-gray-600 text-sm">Applies To</th>
                <th className="p-4 font-semibold text-gray-600 text-sm">Usage</th>
                <th className="p-4 font-semibold text-gray-600 text-sm">Min Value</th>
                <th className="p-4 font-semibold text-gray-600 text-sm">Expiry Date</th>
                <th className="p-4 font-semibold text-gray-600 text-sm">Status</th>
                <th className="p-4 font-semibold text-gray-600 text-sm text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {promos.map((promo) => {
                const exp = new Date(promo.expiryDate);
                exp.setHours(23, 59, 59, 999);
                const isExpired = exp < new Date();
                return (
                  <tr key={promo._id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                    <td className="p-4">
                      <span className="font-mono font-bold bg-blue-50 text-blue-700 px-2.5 py-1 rounded text-xs tracking-wider border border-blue-100">
                        {promo.code}
                      </span>
                    </td>
                    <td className="p-4">
                      <span className="font-bold text-gray-800">
                        {promo.discountType === 'flat' ? `₹${promo.discountValue}` : `${promo.discountValue}%`}
                      </span>
                      {promo.maxDiscountAmount && (
                        <p className="text-[10px] text-gray-400 mt-0.5">Max ₹{promo.maxDiscountAmount}</p>
                      )}
                    </td>
                    <td className="p-4 text-xs font-semibold text-gray-600">
                      {promo.appliesTo === 'all' && (
                        <span className="px-2 py-0.5 bg-green-50 text-green-700 rounded-full border border-green-100">All Services</span>
                      )}
                      {promo.appliesTo === 'service' && (
                        <span className="px-2 py-0.5 bg-purple-50 text-purple-700 rounded-full border border-purple-100">
                          Svc: {promo.serviceId?.title || 'Unknown'} {promo.maxDiscountQty ? `(Max Qty: ${promo.maxDiscountQty})` : ''}
                        </span>
                      )}
                      {promo.appliesTo === 'category' && (
                        <span className="px-2 py-0.5 bg-teal-50 text-teal-700 rounded-full border border-teal-100">
                          Cat: {promo.categoryId?.title || 'Unknown'}
                        </span>
                      )}
                      {promo.firstBookingOnly && (
                        <span className="ml-1 px-2 py-0.5 bg-amber-50 text-amber-700 rounded-full border border-amber-100 whitespace-nowrap">
                          ✨ 1st booking
                        </span>
                      )}
                      {promo.userScope === 'specific' && (
                        <span
                          className="ml-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-full border border-indigo-100 whitespace-nowrap"
                          title={(promo.allowedUserIds || []).map(u => u.name || u.phone).join(', ')}
                        >
                          👤 {(promo.allowedUserIds || []).length} user{(promo.allowedUserIds || []).length === 1 ? '' : 's'}
                        </span>
                      )}
                      {promo.isHidden && (
                        <span className="ml-1 px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full border border-gray-200 whitespace-nowrap">
                          🙈 Hidden
                        </span>
                      )}
                    </td>
                    <td className="p-4 text-xs text-gray-600 font-semibold">
                      <div>{promo.usageCount} {promo.usageLimit ? `/ ${promo.usageLimit}` : 'uses'}</div>
                      {(promo.perUserLimit || promo.firstBookingOnly) && (
                        <div className="text-[10px] font-medium text-gray-400 mt-0.5">
                          max {promo.firstBookingOnly ? 1 : promo.perUserLimit}/customer
                        </div>
                      )}
                    </td>
                    <td className="p-4 text-xs text-gray-600 font-semibold">
                      ₹{promo.minOrderValue}
                    </td>
                    <td className="p-4 text-xs font-medium">
                      <span className={isExpired ? 'text-red-500 font-bold' : 'text-gray-600'}>
                        {new Date(promo.expiryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </span>
                      {isExpired && <p className="text-[9px] text-red-500 font-bold uppercase mt-0.5">Expired</p>}
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${promo.isActive && !isExpired ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                        {promo.isActive && !isExpired ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="p-4 flex justify-end gap-2">
                      {canEdit && <button onClick={() => handleOpenModal(promo)} className="p-2 text-blue-600 hover:bg-blue-50 rounded" title="Edit Promo"><FiEdit2 /></button>}
                      {canDelete && <button onClick={() => handleDelete(promo._id)} className="p-2 text-red-600 hover:bg-red-50 rounded" title="Delete Promo"><FiTrash2 /></button>}
                    </td>
                  </tr>
                );
              })}
              {promos.length === 0 && (
                <tr>
                  <td colSpan="8" className="p-8 text-center text-gray-500 text-sm">No promo codes created yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ))}

      {/* Analytics Tab */}
      {activeTab === 'analytics' && (
        analyticsLoading ? (
          <div className="text-center py-10 text-gray-500 text-sm">Loading analytics...</div>
        ) : !analytics ? (
          <div className="text-center py-10 text-gray-500 text-sm">No data available.</div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: 'Total Promo Codes', value: analytics.totalPromoCodes, color: 'text-gray-800' },
                { label: 'Active', value: analytics.activePromoCodes, color: 'text-green-600' },
                { label: 'Expired', value: analytics.expiredPromoCodes, color: 'text-red-500' },
                { label: 'Total Usage', value: analytics.totalUsage, color: 'text-blue-600' },
                { label: 'Total Discount Given', value: `₹${analytics.totalDiscountGiven}`, color: 'text-red-500' },
                { label: 'Total Revenue Generated', value: `₹${analytics.totalRevenueGenerated}`, color: 'text-green-700' },
                { label: 'Average Discount', value: `₹${analytics.averageDiscount}`, color: 'text-gray-800' },
                {
                  label: 'Last Used',
                  value: analytics.lastUsedDate ? new Date(analytics.lastUsedDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
                  color: 'text-gray-800'
                }
              ].map(stat => (
                <div key={stat.label} className="bg-gray-50 border border-gray-100 rounded-xl p-4">
                  <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wide">{stat.label}</p>
                  <p className={`text-lg font-black mt-1 ${stat.color}`}>{stat.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
                <p className="text-[10px] uppercase font-bold text-blue-400 tracking-wide">Most Used Promo</p>
                {analytics.mostUsedPromo ? (
                  <p className="text-sm font-bold text-blue-800 mt-1">{analytics.mostUsedPromo.code} — {analytics.mostUsedPromo.usage} uses</p>
                ) : (
                  <p className="text-sm text-blue-400 mt-1">No usage yet</p>
                )}
              </div>
              <div className="bg-purple-50 border border-purple-100 rounded-xl p-4">
                <p className="text-[10px] uppercase font-bold text-purple-400 tracking-wide">Highest Discount Promo</p>
                {analytics.highestDiscountPromo ? (
                  <p className="text-sm font-bold text-purple-800 mt-1">{analytics.highestDiscountPromo.code} — ₹{analytics.highestDiscountPromo.discountGiven} given</p>
                ) : (
                  <p className="text-sm text-purple-400 mt-1">No usage yet</p>
                )}
              </div>
            </div>
          </div>
        )
      )}

      {/* Usage History Tab */}
      {activeTab === 'history' && (
        <div className="overflow-x-auto">
          {historyLoading ? (
            <div className="text-center py-10 text-gray-500 text-sm">Loading usage history...</div>
          ) : (
            <>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="p-3 font-semibold text-gray-600 text-xs">Booking</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Customer</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Vendor</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Service</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Promo</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Discount</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Original</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Paid</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Date</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs">Status</th>
                    <th className="p-3 font-semibold text-gray-600 text-xs text-right">Booking</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map(h => (
                    <tr key={h.bookingId} className="border-b border-gray-50 hover:bg-gray-50 transition-colors text-xs">
                      <td className="p-3 font-mono text-gray-600">{h.bookingNumber}</td>
                      <td className="p-3 text-gray-700">{h.customer}</td>
                      <td className="p-3 text-gray-700">{h.vendor}</td>
                      <td className="p-3 text-gray-700">{h.service}</td>
                      <td className="p-3">
                        <span className="font-mono font-bold bg-blue-50 text-blue-700 px-2 py-0.5 rounded text-[10px]">{h.promoCode}</span>
                      </td>
                      <td className="p-3 text-red-500 font-semibold">-₹{h.discountAmount}</td>
                      <td className="p-3 text-gray-500">₹{h.originalAmount}</td>
                      <td className="p-3 text-green-700 font-semibold">₹{h.finalPaidAmount}</td>
                      <td className="p-3 text-gray-500">{new Date(h.bookingDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700 capitalize">{h.bookingStatus}</span>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => navigate(`/admin/bookings/${h.bookingId}`)}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded inline-flex"
                          title="View booking"
                        >
                          <FiExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {history.length === 0 && (
                    <tr>
                      <td colSpan="11" className="p-8 text-center text-gray-500 text-sm">No promo redemptions yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
              {historyPages > 1 && (
                <div className="flex justify-center items-center gap-3 mt-4">
                  <button
                    disabled={historyPage <= 1}
                    onClick={() => setHistoryPage(p => Math.max(1, p - 1))}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-gray-500">Page {historyPage} of {historyPages}</span>
                  <button
                    disabled={historyPage >= historyPages}
                    onClick={() => setHistoryPage(p => Math.min(historyPages, p + 1))}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-white">
              <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                <FiTag className="text-blue-600" /> {currentPromo ? 'Edit Promo Code' : 'Create Promo Code'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-2 text-gray-400 hover:bg-gray-100 rounded-lg">
                <FiX />
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto bg-gray-50/50">
              <form id="promo-form" onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Promo Code Name *</label>
                    <input
                      type="text"
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white uppercase font-mono font-bold tracking-wider"
                      value={formData.code}
                      onChange={(e) => setFormData({...formData, code: e.target.value.toUpperCase()})}
                      placeholder="e.g. WELCOME50, SUPERAC"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Discount Type *</label>
                    <select
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.discountType}
                      onChange={(e) => setFormData({...formData, discountType: e.target.value})}
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="flat">Flat Amount (₹)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Discount Value *</label>
                    <input
                      type="number"
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.discountValue}
                      onChange={(e) => {
                        let val = Number(e.target.value);
                        val = Math.max(0, val); // Enforce non-negative
                        const selectedService = services.find(srv => (srv._id || srv.id) === formData.serviceId);
                        if (formData.discountType === 'percentage' && val > 100) {
                          val = 100;
                        } else if (formData.discountType === 'flat' && formData.appliesTo === 'category' && formData.serviceId && selectedService) {
                          const cap = (serviceEarning?.minAdminEarning !== null && serviceEarning?.minAdminEarning !== undefined)
                            ? serviceEarning.minAdminEarning
                            : selectedService.basePrice;
                          if (val > cap) val = cap;
                        }
                        setFormData({...formData, discountValue: e.target.value === '' ? '' : val});
                      }}
                      placeholder={formData.discountType === 'flat' ? '₹ discount' : '% discount'}
                      required
                      min="0"
                      max={formData.discountType === 'percentage' ? 100 : (formData.appliesTo === 'category' && formData.serviceId && services.find(srv => (srv._id || srv.id) === formData.serviceId) ? ((serviceEarning?.minAdminEarning !== null && serviceEarning?.minAdminEarning !== undefined) ? serviceEarning.minAdminEarning : services.find(srv => (srv._id || srv.id) === formData.serviceId).basePrice) : undefined)}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Min Order Value (₹ optional)</label>
                    <input
                      type="number"
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.minOrderValue}
                      onChange={(e) => {
                        let val = Number(e.target.value);
                        val = Math.max(0, val); // Enforce non-negative
                        setFormData({...formData, minOrderValue: e.target.value === '' ? '' : val});
                      }}
                      placeholder="e.g. ₹199 minimum"
                      min="0"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Max Discounted Qty (optional)</label>
                    <input
                      type="number"
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.maxDiscountQty}
                      onChange={(e) => {
                        let val = Number(e.target.value);
                        val = Math.max(1, val); // Enforce at least 1
                        setFormData({...formData, maxDiscountQty: e.target.value === '' ? '' : val});
                      }}
                      placeholder="e.g. limit to 1 item"
                      min="1"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Usage Limit (Global optional)</label>
                    <input
                      type="number"
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.usageLimit}
                      onChange={(e) => setFormData({...formData, usageLimit: e.target.value})}
                      placeholder="Total max uses overall"
                      min="1"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Per-User Limit (optional)</label>
                    <input
                      type="number"
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white disabled:bg-gray-100 disabled:text-gray-400"
                      value={formData.firstBookingOnly ? 1 : formData.perUserLimit}
                      onChange={(e) => setFormData({...formData, perUserLimit: e.target.value})}
                      placeholder="Max uses per customer"
                      min="1"
                      disabled={formData.firstBookingOnly}
                    />
                    <p className="text-[10px] text-gray-400 mt-1">
                      {formData.firstBookingOnly
                        ? 'Fixed at 1 for a first-booking offer.'
                        : 'Leave blank for unlimited uses per customer.'}
                    </p>
                  </div>

                  <div className="md:col-span-2">
                    <label className="flex items-start gap-2.5 p-3 border border-gray-200 rounded-lg cursor-pointer hover:bg-gray-50 transition-colors">
                      <input
                        type="checkbox"
                        className="mt-0.5 w-4 h-4 rounded accent-blue-600"
                        checked={formData.firstBookingOnly}
                        onChange={(e) => setFormData({
                          ...formData,
                          firstBookingOnly: e.target.checked,
                          perUserLimit: e.target.checked ? '' : formData.perUserLimit
                        })}
                      />
                      <span>
                        <span className="block text-xs font-semibold text-gray-700">First booking only (welcome offer)</span>
                        <span className="block text-[10px] text-gray-500 mt-0.5">
                          Only customers who have never booked can use this code. Cancelled bookings
                          don&apos;t count against them, and each customer can redeem it once.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Expiry Date *</label>
                    <input
                      type="date"
                      min={new Date().toISOString().split('T')[0]}
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.expiryDate}
                      onChange={(e) => setFormData({...formData, expiryDate: e.target.value})}
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Applies To Scope *</label>
                    <select
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.appliesTo}
                      onChange={(e) => setFormData({...formData, appliesTo: e.target.value})}
                    >
                      <option value="all">All Services (Global)</option>
                      <option value="category">Particular Category</option>
                    </select>
                  </div>
                </div>

                {formData.appliesTo === 'category' && (
                  <div className="pt-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Select Restricted Category *</label>
                    <select
                      className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      value={formData.categoryId}
                      onChange={(e) => setFormData({...formData, categoryId: e.target.value, serviceId: ''})}
                      required
                    >
                      <option value="">-- Choose Category --</option>
                      {categories.map(cat => (
                        <option key={cat.id || cat._id} value={cat.id || cat._id}>{cat.title}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Once a category is chosen, narrow straight to one of ITS services — no more
                    flat, unfiltered search across the whole catalog. Optional: leaving it blank
                    applies the promo to every service in the category; picking one narrows it to
                    just that service (submitted as appliesTo: 'service', see handleSubmit). */}
                {formData.appliesTo === 'category' && formData.categoryId && (() => {
                  const categoryServices = services.filter(srv => {
                    const catId = srv.categoryId?._id || srv.categoryId;
                    return String(catId) === String(formData.categoryId);
                  });
                  const selectedService = categoryServices.find(srv => (srv._id || srv.id) === formData.serviceId);
                  const query = serviceSearch.trim().toLowerCase();
                  const visibleServices = query
                    ? categoryServices.filter(srv => (srv.title || '').toLowerCase().includes(query))
                    : categoryServices;
                  // A filtered-out selection must stay in the list, or the native select would fall
                  // back to the placeholder and silently misrepresent what is actually saved.
                  const optionServices = (selectedService && !visibleServices.some(srv => (srv._id || srv.id) === formData.serviceId))
                    ? [selectedService, ...visibleServices]
                    : visibleServices;
                  return (
                    <div className="pt-2">
                      <div className="flex justify-between items-center mb-1">
                        <label className="block text-xs font-semibold text-gray-700">Narrow to a Service (optional)</label>
                        {selectedService && (
                          <span className="text-xs font-bold text-green-600 bg-green-50 px-2.5 py-0.5 rounded-full border border-green-200">
                            Original Base Price: ₹{selectedService.basePrice}
                          </span>
                        )}
                      </div>
                      <div className="relative mb-2">
                        <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                        <input
                          type="text"
                          value={serviceSearch}
                          onChange={(e) => setServiceSearch(e.target.value)}
                          placeholder="Search this category's services..."
                          className="w-full pl-9 pr-8 p-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                        {serviceSearch && (
                          <button
                            type="button"
                            onClick={() => setServiceSearch('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                            title="Clear search"
                          >
                            <FiX className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {/* While filtering, the matches render as an expanded list rather than a
                          collapsed dropdown, so results are visible without a second click. */}
                      <select
                        className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                        value={formData.serviceId}
                        onChange={(e) => setFormData({...formData, serviceId: e.target.value})}
                        size={query ? Math.min(Math.max(optionServices.length + 1, 2), 8) : undefined}
                      >
                        <option value="">-- Whole category (every service) --</option>
                        {optionServices.map(srv => (
                          <option key={srv._id || srv.id} value={srv._id || srv.id}>
                            {srv.title}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-gray-500 mt-1">
                        {query
                          ? `${visibleServices.length} of ${categoryServices.length} services in this category match "${serviceSearch.trim()}"`
                          : `${categoryServices.length} services in this category`}
                      </p>

                      {/* Admin's real earning on this service — vendor payout is fixed per
                          zone/variant and a promo never touches it, so this is exactly the
                          ceiling a flat discount should never cross. Shown before the admin picks
                          a number, not just enforced silently after. */}
                      {selectedService && (
                        <div className="mt-2 p-2.5 rounded-lg border border-blue-100 bg-blue-50/60">
                          {serviceEarningLoading ? (
                            <p className="text-[11px] text-blue-600">Loading this service's earning…</p>
                          ) : serviceEarning && serviceEarning.rows.length > 0 ? (
                            <>
                              <p className="text-xs font-bold text-blue-800">
                                Your earning on this service: ₹{serviceEarning.minAdminEarning}
                                {serviceEarning.rows.length > 1 && ' (lowest across zones/variants)'}
                              </p>
                              <p className="text-[10px] text-blue-500 mt-0.5">
                                Vendor payout is fixed and is never reduced by a promo — a flat discount above this amount would only cut into your own margin, so keep it at or below ₹{serviceEarning.minAdminEarning}.
                              </p>
                              {serviceEarning.rows.length > 1 && (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {serviceEarning.rows.map((r, i) => (
                                    <span key={i} className="text-[10px] font-semibold text-blue-700 bg-white border border-blue-200 rounded px-1.5 py-0.5">
                                      {r.zoneName}{r.variantTitle ? ` · ${r.variantTitle}` : ''}: ₹{r.adminEarning}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </>
                          ) : (
                            <p className="text-[11px] text-amber-600">
                              No pricing configured for this service yet — capped at the full base price (₹{selectedService.basePrice}) instead of your real earning.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Audience — independent of Applies To Scope above: that decides WHICH service/
                    category the discount is valid on, this decides WHO may redeem it at all. */}
                <div className="pt-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Audience *</label>
                  <select
                    className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                    value={formData.userScope}
                    onChange={(e) => setFormData({ ...formData, userScope: e.target.value })}
                  >
                    <option value="all">All Users</option>
                    <option value="specific">Specific Users</option>
                  </select>
                </div>

                {formData.userScope === 'specific' && (
                  <div className="pt-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Select Users *</label>

                    {formData.allowedUsers.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {formData.allowedUsers.map(u => (
                          <span
                            key={u.id}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-full pl-3 pr-1.5 py-1"
                          >
                            {u.name || u.phone || u.id}
                            <button
                              type="button"
                              onClick={() => removeAllowedUser(u.id)}
                              className="p-0.5 rounded-full hover:bg-blue-100 cursor-pointer"
                              title="Remove"
                            >
                              <FiX className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="relative mb-1">
                      <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                      <input
                        type="text"
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        placeholder="Search users by name, phone or email..."
                        className="w-full pl-9 pr-8 p-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                      {userSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setUserSearchQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                          title="Clear search"
                        >
                          <FiX className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {userSearchQuery.trim() && (
                      <div className="border border-gray-200 rounded-lg max-h-40 overflow-y-auto divide-y divide-gray-100">
                        {userSearchLoading ? (
                          <p className="text-xs text-gray-400 italic p-2">Searching...</p>
                        ) : userSearchResults.length === 0 ? (
                          <p className="text-xs text-gray-400 italic p-2">No matching users.</p>
                        ) : (
                          userSearchResults.map(u => {
                            const alreadyAdded = formData.allowedUsers.some(a => a.id === (u._id || u.id));
                            return (
                              <button
                                type="button"
                                key={u._id || u.id}
                                onClick={() => addAllowedUser(u)}
                                disabled={alreadyAdded}
                                className="w-full flex items-center justify-between gap-2 p-2 text-left text-xs hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <span>
                                  <span className="font-semibold text-gray-800">{u.name}</span>
                                  <span className="text-gray-400"> · {u.phone}</span>
                                </span>
                                <span className="text-blue-600 font-bold text-[11px]">{alreadyAdded ? 'Added' : 'Add'}</span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                    <p className="text-[11px] text-gray-500 mt-1">
                      Only these {formData.allowedUsers.length || ''} selected user{formData.allowedUsers.length === 1 ? '' : 's'} will be able to redeem this code.
                    </p>
                  </div>
                )}

                <div className="pt-2">
                  <label className="flex items-start gap-2.5 p-3 border border-gray-200 rounded-lg cursor-pointer hover:bg-gray-50 transition-colors">
                    <input
                      type="checkbox"
                      className="mt-0.5 w-4 h-4 rounded accent-blue-600"
                      checked={formData.isHidden}
                      onChange={(e) => setFormData({ ...formData, isHidden: e.target.checked })}
                    />
                    <span>
                      <span className="block text-xs font-semibold text-gray-700">Hide from public offers list</span>
                      <span className="block text-[10px] text-gray-500 mt-0.5">
                        {formData.userScope === 'specific'
                          ? "Not even the selected users will see this in their offers list — they must type the exact code to redeem it."
                          : 'Nobody will see this browsing offers — anyone can still redeem it by typing the exact code.'}
                      </span>
                    </span>
                  </label>
                </div>

                <div className="pt-4">
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-semibold">
                    <input
                      type="checkbox"
                      className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                      checked={formData.isActive}
                      onChange={(e) => setFormData({...formData, isActive: e.target.checked})}
                    />
                    <span className="text-gray-700">Promo Code is Active</span>
                  </label>
                </div>
              </form>
            </div>

            <div className="p-4 border-t border-gray-100 flex gap-3 justify-end bg-gray-50">
              <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-200 rounded-lg text-sm font-medium">Cancel</button>
              <button type="submit" form="promo-form" disabled={saving} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-semibold disabled:opacity-60">
                {saving ? 'Saving...' : 'Save Promo Code'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PromoManagement;
