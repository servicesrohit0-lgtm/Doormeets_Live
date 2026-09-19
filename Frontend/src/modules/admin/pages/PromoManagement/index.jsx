import React, { useState, useEffect, useRef } from 'react';
import { FiPlus, FiEdit2, FiTrash2, FiPercent, FiX, FiTag, FiBarChart2, FiClock, FiExternalLink, FiSearch, FiSliders, FiUsers, FiEye, FiLayers, FiCheckCircle, FiChevronDown } from 'react-icons/fi';import { useNavigate } from 'react-router-dom';
import api from '../../../../services/api';
import { zoneService } from '../../../../services/catalogService';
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

  // The Restricted Category field used to be a plain native <select> — with ~20 categories, the
  // browser's own dropdown popup renders taller than the viewport and gets clipped/pushed off
  // screen (browsers position/size a native select popup themselves; nothing here can control
  // that). Replaced with a custom in-flow dropdown (search box + a height-capped, scrollable list
  // that's an ordinary DOM element, not an OS-level popup) so it always stays inside the modal.
  // Zones the promo can be limited to. Margins differ zone to zone, so a promo may be limited to
  // one or more zones: the earning table below then shows only services sold in those zones and
  // judges safety against those zones' pricing, and at checkout the promo only works there.
  const [zones, setZones] = useState([]);
  const [zoneDropdownOpen, setZoneDropdownOpen] = useState(false);
  const zoneDropdownRef = useRef(null);
  useEffect(() => {
    zoneService.getAll()
      .then(res => setZones(res?.zones || []))
      .catch(() => setZones([]));
  }, []);
  useEffect(() => {
    if (!zoneDropdownOpen) return undefined;
    const onDown = (e) => { if (zoneDropdownRef.current && !zoneDropdownRef.current.contains(e.target)) setZoneDropdownOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [zoneDropdownOpen]);

  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const categoryDropdownRef = useRef(null);

  useEffect(() => {
    if (!categoryDropdownOpen) return;
    const handleClickOutside = (e) => {
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(e.target)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [categoryDropdownOpen]);

  // Full "who keeps what after this promo" table (GET /admin/promos/margin-preview) — a promo's
  // discount is split 50/50 between admin's margin and the vendor's payout, so this shows every
  // service in scope (one service, or every service in the chosen category) with its
  // before/after admin & vendor figures, and flags any service where the split would push either
  // side negative so admin can set a lower per-service override right here.
  const [marginPreview, setMarginPreview] = useState(null);
  const [marginPreviewLoading, setMarginPreviewLoading] = useState(false);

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
    // Per-service % / ₹ exceptions — {serviceId, discountValue}[] — for services the margin
    // preview below flags as unsafe at the default discountValue. Same discountType as the promo.
    serviceOverrides: [],
    // Zones this promo is limited to; empty = every zone.
    zoneIds: [],
    // Variants of the narrowed service this promo is limited to; empty = every variant.
    variantIds: [],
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

  // Enforce the one hard cap that never depends on margin data: a percentage can't exceed 100.
  // The margin-aware cap (50/50 split against admin's/vendor's real numbers) is informational —
  // shown live by the margin-preview table below — rather than force-clamped, since a promo
  // spanning a whole category legitimately has a different safe ceiling per service; admin sets
  // a per-service override instead of the whole field silently snapping to one service's limit.
  useEffect(() => {
    if (formData.discountType === 'percentage' && Number(formData.discountValue) > 100) {
      setFormData(prev => ({ ...prev, discountValue: 100 }));
    }
  }, [formData.discountType, formData.discountValue]);

  // Live "who keeps what after this promo" preview (GET /admin/promos/margin-preview) — refetches
  // whenever the scope (service/category) or the discount itself changes. Debounced so typing a
  // discount value doesn't fire a request per keystroke.
  useEffect(() => {
    if (!isModalOpen) return;
    if (formData.appliesTo !== 'category' && formData.appliesTo !== 'all') return;
    if (!formData.discountValue) { setMarginPreview(null); return; }

    let cancelled = false;
    const timeout = setTimeout(() => {
      setMarginPreviewLoading(true);
      const params = {
        discountType: formData.discountType,
        discountValue: formData.discountValue
      };
      if (formData.serviceId) params.serviceId = formData.serviceId;
      else if (formData.categoryId) params.categoryId = formData.categoryId;
      if (currentPromo?._id) params.promoId = currentPromo._id;
      if (formData.zoneIds.length > 0) params.zoneIds = formData.zoneIds.join(',');
      if (formData.serviceId && formData.variantIds.length > 0) params.variantIds = formData.variantIds.join(',');

      api.get('/admin/promos/margin-preview', { params })
        .then(res => { if (!cancelled) setMarginPreview(res.data.data); })
        .catch(() => { if (!cancelled) setMarginPreview(null); })
        .finally(() => { if (!cancelled) setMarginPreviewLoading(false); });
    }, 400);

    return () => { cancelled = true; clearTimeout(timeout); };
  }, [isModalOpen, formData.appliesTo, formData.serviceId, formData.categoryId, formData.discountType, formData.discountValue, formData.zoneIds, formData.variantIds, currentPromo]);

  const setServiceOverride = (serviceId, discountValue) => {
    setFormData(prev => {
      const others = prev.serviceOverrides.filter(o => o.serviceId !== serviceId);
      if (discountValue === '' || discountValue === null || Number.isNaN(Number(discountValue))) {
        return { ...prev, serviceOverrides: others };
      }
      return { ...prev, serviceOverrides: [...others, { serviceId, discountValue: Number(discountValue) }] };
    });
  };

  // What the box shows while typing (a raw string, so "27." doesn't collapse to 27 mid-keystroke).
  const [overrideDrafts, setOverrideDrafts] = useState({});
  // Which services have their per-variant list expanded in the earning table.
  const [expandedVariants, setExpandedVariants] = useState({});

  // Live safety check for one service at whatever % it would actually get: the promo's own value,
  // or the admin's per-service adjustment if there is one. Works off the service's tightest
  // zone/variant row (what the preview returns), so "safe" here means safe everywhere. Computed
  // locally so it updates on every keystroke — the server preview only knows saved overrides.
  const evaluateService = (s) => {
    if (!s.hasPricing) return { hasPricing: false, safe: true };
    const r2n = (n) => Math.round((Number(n) || 0) * 100) / 100;
    const isFlat = formData.discountType === 'flat';
    const baseValue = Number(formData.discountValue) || 0;
    const override = formData.serviceOverrides.find(o => o.serviceId === String(s.serviceId));
    const effective = override ? Number(override.discountValue) || 0 : baseValue;

    const price = Number(s.customerPrice) || 0;
    const adminBefore = Number(s.adminMarginBefore) || 0;
    const vendorBefore = Number(s.vendorPayoutBefore) || 0;
    const headroom = Math.min(adminBefore, vendorBefore);

    const shareFor = (value) => r2n(Math.min(isFlat ? value : (price * value) / 100, price) / 2);
    const fits = (value) => shareFor(value) <= headroom + 1e-9;

    // Rounded DOWN to 2 places, never up — rounding up could tip the share a paisa over the
    // margin and the redemption-time safety check would then reject the promo for this service.
    const rawMax = isFlat ? headroom * 2 : (price > 0 ? Math.min(100, (headroom * 2 / price) * 100) : 0);
    const safeMax = Math.floor(rawMax * 100 + 1e-9) / 100;

    const share = shareFor(effective);
    return {
      hasPricing: true,
      hasOverride: !!override,
      needsAdjust: !fits(baseValue),
      safe: fits(effective),
      effective,
      safeMax,
      adminAfter: r2n(Math.max(0, adminBefore - share)),
      vendorAfter: r2n(Math.max(0, vendorBefore - share))
    };
  };

  const unsafeServices = (marginPreview?.services || []).filter(s => s.hasPricing && !evaluateService(s).safe);

  const handleOverrideChange = (s, raw) => {
    const key = String(s.serviceId);
    setOverrideDrafts(prev => ({ ...prev, [key]: raw }));
    const n = Number(raw);
    if (raw === '' || Number.isNaN(n) || n < 0) {
      setServiceOverride(key, null);
    } else {
      setServiceOverride(key, formData.discountType === 'percentage' ? Math.min(n, 100) : n);
    }
  };

  const adjustToMaxSafe = (services) => {
    const drafts = {};
    const next = {};
    services.forEach((s) => {
      const key = String(s.serviceId);
      const { safeMax } = evaluateService(s);
      drafts[key] = String(safeMax);
      next[key] = safeMax;
    });
    setOverrideDrafts(prev => ({ ...prev, ...drafts }));
    setFormData(prev => ({
      ...prev,
      serviceOverrides: [
        ...prev.serviceOverrides.filter(o => !(o.serviceId in next)),
        ...Object.entries(next).map(([serviceId, discountValue]) => ({ serviceId, discountValue }))
      ]
    }));
  };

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
        zoneIds: Array.isArray(promo.zoneIds) ? promo.zoneIds.map(z => String(z._id || z)) : [],
        variantIds: Array.isArray(promo.variantIds) ? promo.variantIds.map(String) : [],
        serviceOverrides: Array.isArray(promo.serviceOverrides)
          ? promo.serviceOverrides.map(o => ({ serviceId: o.serviceId?._id || o.serviceId, discountValue: o.discountValue }))
          : [],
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
        serviceOverrides: [],
        zoneIds: [],
        variantIds: [],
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
    setCategoryDropdownOpen(false);
    setCategorySearch('');
    setUserSearchQuery('');
    setUserSearchResults([]);
    setMarginPreview(null);
    setOverrideDrafts({});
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

    // The margin-preview table already flags any unsafe service live while the form is open —
    // block save only if one is still unsafe with no override set, rather than clamping a single
    // field (a category-wide promo has a different safe ceiling per service, so there's no one
    // number to clamp to).
    // A promo can't be created while ANY service in scope would push admin's or the vendor's
    // share negative — each such service must first be adjusted down to a % it can safely take
    // (an adjustment above its own limit doesn't count).
    if (unsafeServices.length > 0) {
      const first = unsafeServices[0];
      return toast.error(`${unsafeServices.length} service${unsafeServices.length === 1 ? '' : 's'} can't safely take this discount — adjust "${first.title}"${unsafeServices.length > 1 ? ' and the others' : ''} to a safe ${formData.discountType === 'flat' ? '₹ amount' : '%'} first.`);
    }
    if (marginPreviewLoading) {
      return toast.error('Still calculating each service\'s earning — try again in a moment.');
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
        // Only adjustments for services actually in scope right now — changing the zones can hide
        // services that had one, and a stale adjustment for a hidden service shouldn't be saved.
        serviceOverrides: marginPreview?.services?.length
          ? formData.serviceOverrides.filter(o => marginPreview.services.some(s => String(s.serviceId) === o.serviceId))
          : formData.serviceOverrides,
        zoneIds: formData.zoneIds,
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
                          {Array.isArray(promo.variantIds) && promo.variantIds.length > 0 && (() => {
                            const names = (promo.serviceId?.variants || [])
                              .filter(v => promo.variantIds.map(String).includes(String(v._id)))
                              .map(v => v.title);
                            return ` · ${names.length ? names.join(', ') : `${promo.variantIds.length} variant${promo.variantIds.length === 1 ? '' : 's'}`}`;
                          })()}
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
                      {Array.isArray(promo.zoneIds) && promo.zoneIds.length > 0 ? (
                        <span
                          className="ml-1 px-2 py-0.5 bg-sky-50 text-sky-700 rounded-full border border-sky-100 whitespace-nowrap"
                          title={promo.zoneIds.map(z => zones.find(x => String(x._id) === String(z._id || z))?.name || 'Zone').join(', ')}
                        >
                          📍 {promo.zoneIds.length === 1
                            ? (zones.find(x => String(x._id) === String(promo.zoneIds[0]._id || promo.zoneIds[0]))?.name || '1 zone')
                            : `${promo.zoneIds.length} zones`}
                        </span>
                      ) : (
                        <span className="ml-1 px-2 py-0.5 bg-gray-50 text-gray-500 rounded-full border border-gray-200 whitespace-nowrap">All zones</span>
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
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-5 border-b border-gray-100 flex justify-between items-center bg-gradient-to-r from-blue-600 to-blue-700">
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center text-white">
                  <FiTag className="w-4.5 h-4.5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-white leading-tight">
                    {currentPromo ? 'Edit Promo Code' : 'Create Promo Code'}
                  </h3>
                  <p className="text-[11px] text-blue-100 mt-0.5">
                    {currentPromo ? `Editing ${currentPromo.code}` : 'Discount is split 50/50 between your margin and the vendor\'s payout'}
                  </p>
                </div>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="p-2 text-blue-100 hover:bg-white/15 hover:text-white rounded-lg transition-colors cursor-pointer">
                <FiX />
              </button>
            </div>

            <div className="p-6 overflow-y-auto bg-gray-50 space-y-4">
              <form id="promo-form" onSubmit={handleSubmit} className="space-y-4">

                {/* ── Section: Discount ── */}
                <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-center gap-2 mb-3.5">
                    <FiPercent className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">Discount Details</h4>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Promo Code Name *</label>
                      <input
                        type="text"
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white uppercase font-mono font-bold tracking-wider transition-shadow"
                        value={formData.code}
                        onChange={(e) => setFormData({...formData, code: e.target.value.toUpperCase()})}
                        placeholder="e.g. WELCOME50, SUPERAC"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Discount Type *</label>
                      <select
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white disabled:bg-gray-100 disabled:text-gray-400 appearance-none cursor-default"
                        value={formData.discountType}
                        onChange={(e) => setFormData({...formData, discountType: e.target.value})}
                        disabled={formData.discountType === 'flat'}
                      >
                        <option value="percentage">Percentage (%)</option>
                        {/* Flat-amount promos are retired — this option only exists so an older,
                            already-saved flat promo still displays correctly when reopened for
                            editing; the field is disabled so it can't be re-selected on a new one. */}
                        {formData.discountType === 'flat' && <option value="flat">Flat Amount (₹) — legacy</option>}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Discount Value *</label>
                      <input
                        type="number"
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white transition-shadow"
                        value={formData.discountValue}
                        onChange={(e) => {
                          let val = Number(e.target.value);
                          val = Math.max(0, val); // Enforce non-negative
                          if (formData.discountType === 'percentage' && val > 100) {
                            val = 100;
                          }
                          setFormData({...formData, discountValue: e.target.value === '' ? '' : val});
                        }}
                        placeholder={formData.discountType === 'flat' ? '₹ discount' : '% discount'}
                        required
                        min="0"
                        max={formData.discountType === 'percentage' ? 100 : undefined}
                      />
                    </div>
                    <p className="col-span-2 text-[11px] text-blue-700 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2 -mt-1">
                      Split 50/50 between your margin and the vendor's payout on each service — see the earning table below.
                    </p>
                  </div>
                </section>

                {/* ── Section: Usage Rules ── */}
                <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-center gap-2 mb-3.5">
                    <FiSliders className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">Usage Rules & Validity</h4>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Min Order Value (₹ optional)</label>
                      <input
                        type="number"
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white transition-shadow"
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
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white transition-shadow"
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
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white transition-shadow"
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
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white disabled:bg-gray-100 disabled:text-gray-400 transition-shadow"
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

                    <div className="col-span-2">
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

                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Expiry Date *</label>
                      <input
                        type="date"
                        min={new Date().toISOString().split('T')[0]}
                        className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white transition-shadow"
                        value={formData.expiryDate}
                        onChange={(e) => setFormData({...formData, expiryDate: e.target.value})}
                        required
                      />
                    </div>
                  </div>
                </section>

                {/* ── Section: Applies To ── */}
                <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-center gap-2 mb-3.5">
                    <FiLayers className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">Applies To</h4>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Applies To Scope *</label>
                    <select
                      className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white transition-shadow"
                      value={formData.appliesTo}
                      onChange={(e) => setFormData({...formData, appliesTo: e.target.value})}
                    >
                      <option value="all">All Services (Global)</option>
                      <option value="category">Particular Category</option>
                    </select>
                  </div>

                  {/* Zones — margins differ zone to zone, so a promo can be limited to specific
                      zones (pick several). Only services sold in the picked zones are listed below
                      and judged for safety, and at checkout the promo works only in those zones.
                      Nothing picked = every zone. */}
                  <div className="pt-3" ref={zoneDropdownRef}>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Zones</label>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setZoneDropdownOpen(o => !o)}
                        className="w-full min-h-[42px] p-2 border border-gray-200 rounded-lg bg-white text-left text-sm flex items-center justify-between gap-2 cursor-pointer focus:ring-2 focus:ring-blue-500 outline-none"
                      >
                        <span className="flex flex-wrap gap-1.5 min-w-0">
                          {formData.zoneIds.length === 0 ? (
                            <span className="text-gray-500 font-medium">All zones (works everywhere)</span>
                          ) : formData.zoneIds.map(id => {
                            const z = zones.find(x => String(x._id) === id);
                            return (
                              <span key={id} className="inline-flex items-center gap-1 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-full pl-2.5 pr-1.5 py-0.5">
                                {z?.name || 'Zone'}
                                <span
                                  role="button"
                                  onClick={(e) => { e.stopPropagation(); setFormData(prev => ({ ...prev, zoneIds: prev.zoneIds.filter(x => x !== id) })); }}
                                  className="p-0.5 rounded-full hover:bg-blue-100 cursor-pointer"
                                  title="Remove zone"
                                >
                                  <FiX className="w-3 h-3" />
                                </span>
                              </span>
                            );
                          })}
                        </span>
                        <FiChevronDown className={`w-3.5 h-3.5 text-gray-400 shrink-0 transition-transform ${zoneDropdownOpen ? 'rotate-180' : ''}`} />
                      </button>

                      {zoneDropdownOpen && (
                        <div className="relative z-10 mt-1 border border-gray-200 rounded-lg bg-white shadow-lg">
                          <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100">
                            <span className="text-[11px] text-gray-500">{formData.zoneIds.length === 0 ? 'No zone picked = all zones' : `${formData.zoneIds.length} zone${formData.zoneIds.length === 1 ? '' : 's'} picked`}</span>
                            {formData.zoneIds.length > 0 && (
                              <button type="button" onClick={() => setFormData(prev => ({ ...prev, zoneIds: [] }))} className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer">Clear (all zones)</button>
                            )}
                          </div>
                          <div className="max-h-48 overflow-y-auto divide-y divide-gray-50">
                            {zones.length === 0 ? (
                              <p className="text-xs text-gray-400 italic p-3">No zones found.</p>
                            ) : zones.map(z => {
                              const id = String(z._id);
                              const checked = formData.zoneIds.includes(id);
                              return (
                                <label key={id} className={`flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-blue-50 ${checked ? 'bg-blue-50/60' : ''}`}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => setFormData(prev => ({
                                      ...prev,
                                      zoneIds: checked ? prev.zoneIds.filter(x => x !== id) : [...prev.zoneIds, id]
                                    }))}
                                    className="w-3.5 h-3.5 accent-blue-600"
                                  />
                                  <span className="font-medium text-gray-700">{z.name}</span>
                                  {z.isActive === false && <span className="text-[10px] text-gray-400">(inactive)</span>}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-400 mt-1">
                      {formData.zoneIds.length === 0
                        ? 'Every zone. The safety check below uses the tightest margin across all zones.'
                        : 'Only these zones. The earning table below lists just the services sold here, and the promo works only for customers in these zones.'}
                    </p>
                  </div>

                {formData.appliesTo === 'category' && (
                  <div className="pt-3">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Select Restricted Category *</label>
                    {(() => {
                      const selectedCategory = categories.find(c => (c.id || c._id) === formData.categoryId);
                      const query = categorySearch.trim().toLowerCase();
                      const visibleCategories = query
                        ? categories.filter(c => (c.title || '').toLowerCase().includes(query))
                        : categories;
                      return (
                        <div className="relative" ref={categoryDropdownRef}>
                          <button
                            type="button"
                            onClick={() => setCategoryDropdownOpen(o => !o)}
                            className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white text-left text-sm flex items-center justify-between cursor-pointer transition-shadow"
                          >
                            <span className={selectedCategory ? 'text-gray-800 font-medium' : 'text-gray-400'}>
                              {selectedCategory ? selectedCategory.title : '-- Choose Category --'}
                            </span>
                            <FiChevronDown
                              className={`w-3.5 h-3.5 text-gray-400 transition-transform ${categoryDropdownOpen ? 'rotate-180' : ''}`}
                            />
                          </button>

                          {/* An ordinary in-flow element, height-capped and internally scrollable
                              — unlike a native <select> popup, this can never render outside the
                              modal/viewport regardless of how many categories there are. */}
                          {categoryDropdownOpen && (
                            <div className="relative z-10 mt-1 border border-gray-200 rounded-lg bg-white shadow-lg">
                              <div className="relative p-2 border-b border-gray-100">
                                <FiSearch className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                                <input
                                  type="text"
                                  autoFocus
                                  value={categorySearch}
                                  onChange={(e) => setCategorySearch(e.target.value)}
                                  placeholder="Search categories..."
                                  className="w-full pl-8 pr-2 py-1.5 border border-gray-200 rounded-md text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                              </div>
                              <div className="max-h-48 overflow-y-auto divide-y divide-gray-50">
                                {visibleCategories.length === 0 ? (
                                  <p className="text-xs text-gray-400 italic p-3">No matching categories.</p>
                                ) : (
                                  visibleCategories.map(cat => {
                                    const id = cat.id || cat._id;
                                    const isSelected = id === formData.categoryId;
                                    return (
                                      <button
                                        type="button"
                                        key={id}
                                        onClick={() => {
                                          setFormData({...formData, categoryId: id, serviceId: ''});
                                          setCategoryDropdownOpen(false);
                                          setCategorySearch('');
                                        }}
                                        className={`w-full text-left px-3 py-2 text-xs hover:bg-blue-50 cursor-pointer ${isSelected ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-gray-700'}`}
                                      >
                                        {cat.title}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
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
                        onChange={(e) => setFormData({...formData, serviceId: e.target.value, variantIds: []})}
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

                      {/* Variant limit — for a service that has variants (e.g. "Regular switch" /
                          "Power switch"), the promo can be limited to one or more of them. Nothing
                          ticked = every variant. */}
                      {selectedService && Array.isArray(selectedService.variants) && selectedService.variants.length > 0 && (
                        <div className="mt-3 p-3 rounded-lg border border-gray-200 bg-gray-50/60">
                          <div className="flex items-center justify-between mb-1.5">
                            <p className="text-xs font-semibold text-gray-700">Limit to variants <span className="font-normal text-gray-400">(optional)</span></p>
                            {formData.variantIds.length > 0 && (
                              <button type="button" onClick={() => setFormData(prev => ({ ...prev, variantIds: [] }))} className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer">
                                Clear (all variants)
                              </button>
                            )}
                          </div>
                          <div className="space-y-1">
                            {selectedService.variants.map((v) => {
                              const id = String(v._id);
                              const checked = formData.variantIds.includes(id);
                              return (
                                <label key={id} className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-md border text-xs cursor-pointer transition-colors ${checked ? 'bg-blue-50 border-blue-200' : 'bg-white border-gray-100 hover:bg-gray-50'}`}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => setFormData(prev => ({
                                      ...prev,
                                      variantIds: checked ? prev.variantIds.filter(x => x !== id) : [...prev.variantIds, id]
                                    }))}
                                    className="w-3.5 h-3.5 accent-blue-600"
                                  />
                                  <span className="font-medium text-gray-700">{v.title}</span>
                                </label>
                              );
                            })}
                          </div>
                          <p className="text-[10px] text-gray-500 mt-1.5">
                            {formData.variantIds.length === 0
                              ? 'Every variant of this service gets the promo.'
                              : `Only ${formData.variantIds.length === 1 ? 'this variant' : `these ${formData.variantIds.length} variants`} get the promo — customers booking any other variant of this service can't use it. The earning table below is judged on just ${formData.variantIds.length === 1 ? 'this variant' : 'these variants'}.`}
                          </p>
                        </div>
                      )}

                    </div>
                  );
                })()}

                {/* Margin preview — every service in scope, before/after this promo's 50/50
                    split, with a per-service override for anything flagged unsafe. Covers both
                    "whole category" (formData.serviceId empty) and "narrowed to one service". */}
                {(formData.appliesTo === 'category' || formData.appliesTo === 'all') && !!formData.discountValue && (
                  <div className="pt-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Earning After Discount ({formData.discountType === 'flat' ? `₹${formData.discountValue}` : `${formData.discountValue}%`} off, split 50/50)
                    </label>
                    {marginPreviewLoading ? (
                      <p className="text-[11px] text-gray-500 p-2">Calculating admin/vendor earning for every service…</p>
                    ) : !marginPreview || marginPreview.services.length === 0 ? (
                      <p className="text-[11px] text-gray-400 p-2">
                        {formData.zoneIds.length > 0
                          ? 'No service in this scope is priced in the selected zone(s), so there is nothing this promo could apply to there.'
                          : 'No services to preview yet.'}
                      </p>
                    ) : (
                      <div className="border border-gray-200 rounded-lg overflow-hidden">
                        {unsafeServices.length > 0 ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50 border-b border-red-100 px-2.5 py-2">
                            <p className="text-[11px] text-red-700 font-semibold leading-snug">
                              {unsafeServices.length} service{unsafeServices.length === 1 ? '' : 's'} can&apos;t safely take {formData.discountType === 'flat' ? `₹${formData.discountValue}` : `${formData.discountValue}%`}.
                              Adjust {unsafeServices.length === 1 ? 'it' : 'each'} below — the promo can&apos;t be saved until every service is safe.
                            </p>
                            <button
                              type="button"
                              onClick={() => adjustToMaxSafe(unsafeServices)}
                              className="text-[11px] font-bold px-2 py-1 rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer whitespace-nowrap"
                            >
                              Auto-adjust all
                            </button>
                          </div>
                        ) : formData.serviceOverrides.length > 0 ? (
                          <p className="text-[11px] text-blue-700 bg-blue-50 border-b border-blue-100 px-2.5 py-1.5">
                            Every service is safe. Adjusted services get only their own reduced {formData.discountType === 'flat' ? '₹ amount' : '%'} — all others get {formData.discountType === 'flat' ? `₹${formData.discountValue}` : `${formData.discountValue}%`}.
                          </p>
                        ) : null}
                        {marginPreview.zoneFiltered && (
                          <p className="text-[10px] text-blue-700 bg-blue-50 px-2.5 py-1.5 border-b border-blue-100">
                            Showing only services sold in {formData.zoneIds.length === 1 ? 'the selected zone' : 'the selected zones'}
                            {marginPreview.hiddenNotInZones > 0 ? ` — ${marginPreview.hiddenNotInZones} other service${marginPreview.hiddenNotInZones === 1 ? '' : 's'} in this scope aren't sold there.` : '.'}
                            {' '}Safety is judged on these zones only.
                          </p>
                        )}
                        {marginPreview.truncated && (
                          <p className="text-[10px] text-amber-600 bg-amber-50 px-2 py-1 border-b border-amber-100">
                            Showing the first {marginPreview.services.length} services — narrow to a category to see every one.
                          </p>
                        )}
                        <div className="max-h-56 overflow-y-auto divide-y divide-gray-100">
                          {marginPreview.services.map(s => {
                            const key = String(s.serviceId);
                            const ev = evaluateService(s);
                            const isFlat = formData.discountType === 'flat';
                            const fmt = (v) => (isFlat ? `₹${v}` : `${v}%`);
                            const bad = s.hasPricing && !ev.safe;
                            const showAdjuster = s.hasPricing && (ev.needsAdjust || ev.hasOverride);
                            const draft = overrideDrafts[key] ?? (ev.hasOverride ? String(ev.effective) : '');
                            return (
                              <div key={key} className={`p-2 text-[11px] ${bad ? 'bg-red-50' : ev.hasOverride ? 'bg-blue-50/50' : ''}`}>
                                <div className="flex justify-between items-center gap-2">
                                  <span className="font-semibold text-gray-700 truncate">{s.title}</span>
                                  {!s.hasPricing ? (
                                    <span className="text-gray-400 italic">no pricing configured</span>
                                  ) : (
                                    <span className={`font-bold whitespace-nowrap ${bad ? 'text-red-600' : ev.hasOverride ? 'text-blue-700' : 'text-green-700'}`}>
                                      {bad ? '⚠ needs adjustment' : ev.hasOverride ? `✓ adjusted to ${fmt(ev.effective)}` : '✓ safe'}
                                    </span>
                                  )}
                                </div>
                                {s.hasPricing && (
                                  <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-gray-500">
                                    <span>Admin keeps: ₹{s.adminMarginBefore} → <b className={bad ? 'text-red-600' : 'text-gray-800'}>₹{ev.adminAfter}</b></span>
                                    <span>Vendor gets: ₹{s.vendorPayoutBefore} → <b className={bad ? 'text-red-600' : 'text-gray-800'}>₹{ev.vendorAfter}</b></span>
                                  </div>
                                )}
                                {/* Every priced variant of this service (per zone), each judged at the % this
                                    service would actually get. The line above is the tightest of these. */}
                                {s.hasPricing && Array.isArray(s.rows) && s.rows.length > 1 && (
                                  <div className="mt-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setExpandedVariants(prev => ({ ...prev, [key]: !prev[key] }))}
                                      className="text-[10px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                                    >
                                      {expandedVariants[key] ? 'Hide' : 'Show'} variants ({s.rows.length})
                                    </button>
                                    {expandedVariants[key] && (
                                      <div className="mt-1 border border-gray-100 rounded bg-white divide-y divide-gray-50">
                                        {s.rows.map((r, i) => {
                                          const rv = evaluateService({ ...s, ...r, hasPricing: true });
                                          return (
                                            <div key={i} className="px-2 py-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                                              <span className="font-medium text-gray-700">
                                                {r.variantTitle || 'Standard'}
                                                {s.rows.some(x => x.zoneName !== r.zoneName) && <span className="text-gray-400 font-normal"> · {r.zoneName}</span>}
                                                <span className="text-gray-400 font-normal"> · ₹{r.customerPrice}</span>
                                              </span>
                                              <span className="text-gray-500">
                                                Admin ₹{r.adminMarginBefore} → <b className={rv.safe ? 'text-gray-800' : 'text-red-600'}>₹{rv.adminAfter}</b>
                                                {' · '}Vendor ₹{r.vendorPayoutBefore} → <b className={rv.safe ? 'text-gray-800' : 'text-red-600'}>₹{rv.vendorAfter}</b>
                                                {' · '}<span className={rv.safe ? 'text-green-700' : 'text-red-600'}>{rv.safe ? '✓' : '⚠'} max {fmt(rv.safeMax)}</span>
                                              </span>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )}
                                {showAdjuster && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                    <span className={bad ? 'text-red-600' : 'text-gray-500'}>
                                      Max safe for this service: <b>{fmt(ev.safeMax)}</b>. Give it:
                                    </span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      max={isFlat ? undefined : 100}
                                      value={draft}
                                      onChange={(e) => handleOverrideChange(s, e.target.value)}
                                      placeholder={isFlat ? '₹' : '%'}
                                      className={`w-20 px-1.5 py-0.5 border rounded text-[11px] outline-none focus:ring-1 ${bad ? 'border-red-300 focus:ring-red-400' : 'border-blue-200 focus:ring-blue-400'}`}
                                    />
                                    <span className="text-gray-400">{isFlat ? '₹' : '%'}</span>
                                    <button
                                      type="button"
                                      onClick={() => adjustToMaxSafe([s])}
                                      className="px-1.5 py-0.5 rounded bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                                    >
                                      Set to max safe
                                    </button>
                                    {ev.hasOverride && (
                                      <button
                                        type="button"
                                        onClick={() => { setServiceOverride(key, null); setOverrideDrafts(prev => ({ ...prev, [key]: '' })); }}
                                        className="underline text-gray-500 hover:text-gray-700 cursor-pointer"
                                      >
                                        Remove
                                      </button>
                                    )}
                                  </div>
                                )}
                                {bad && ev.hasOverride && (
                                  <p className="mt-1 text-red-600 font-medium">That is above what this service can take — use {fmt(ev.safeMax)} or less.</p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <p className="text-[10px] text-gray-400 mt-1">
                      Vendor payout is now shared with the promo cost — see the 50/50 split — so both figures move when this discount is applied.
                    </p>
                  </div>
                )}
                </section>

                {/* ── Section: Audience — independent of Applies To Scope above: that decides
                    WHICH service/category the discount is valid on, this decides WHO may redeem
                    it at all. ── */}
                <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-center gap-2 mb-3.5">
                    <FiUsers className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">Audience</h4>
                  </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Audience *</label>
                  <select
                    className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white transition-shadow"
                    value={formData.userScope}
                    onChange={(e) => setFormData({ ...formData, userScope: e.target.value })}
                  >
                    <option value="all">All Users</option>
                    <option value="specific">Specific Users</option>
                  </select>
                </div>

                {formData.userScope === 'specific' && (
                  <div className="pt-3">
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
                </section>

                {/* ── Section: Visibility & Status ── */}
                <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-center gap-2 mb-3.5">
                    <FiEye className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">Visibility & Status</h4>
                  </div>
                  <div className="space-y-3">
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

                    <label className="flex items-center gap-2.5 p-3 border border-gray-200 rounded-lg cursor-pointer hover:bg-gray-50 transition-colors">
                      <input
                        type="checkbox"
                        className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                        checked={formData.isActive}
                        onChange={(e) => setFormData({...formData, isActive: e.target.checked})}
                      />
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                        <FiCheckCircle className="w-3.5 h-3.5 text-green-600" /> Promo Code is Active
                      </span>
                    </label>
                  </div>
                </section>
              </form>
            </div>

            <div className="px-6 py-4 border-t border-gray-100 flex gap-3 justify-end bg-white">
              <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2.5 text-gray-600 hover:bg-gray-100 rounded-lg text-sm font-semibold transition-colors cursor-pointer">Cancel</button>
              <button
                type="submit"
                form="promo-form"
                disabled={saving || unsafeServices.length > 0}
                title={unsafeServices.length > 0 ? `Adjust the ${unsafeServices.length} flagged service${unsafeServices.length === 1 ? '' : 's'} first` : undefined}
                className="px-5 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed shadow-sm shadow-blue-200 transition-colors cursor-pointer"
              >
                {saving ? 'Saving...' : (currentPromo ? 'Save Changes' : 'Create Promo Code')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PromoManagement;
