import React, { useState, useEffect } from 'react';
import {
  FiX,
  FiZap,
  FiCalendar,
  FiClock,
  FiCheckCircle,
  FiAlertCircle,
  FiGift,
  FiShield,
  FiCheck
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { getAllPlans, assignVendorSubscription, extendVendorSubscription } from '../../../services/vendorSubscriptionService';

const VendorSubscriptionModal = ({
  isOpen,
  onClose,
  vendor,
  initialTab = 'assign', // 'assign' or 'extend'
  onSuccess
}) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Assign Plan Form State
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [isCustomDuration, setIsCustomDuration] = useState(false);
  const [customDays, setCustomDays] = useState(30);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [isFreeGrant, setIsFreeGrant] = useState(true);
  const [assignAmount, setAssignAmount] = useState(0);
  const [assignNotes, setAssignNotes] = useState('');

  // Extend Plan Form State
  const [extendDays, setExtendDays] = useState(30);
  const [customExtendEndDate, setCustomExtendEndDate] = useState('');
  const [extendNotes, setExtendNotes] = useState('');

  // Sync initial tab when modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || 'assign');
      setStartDate(new Date().toISOString().split('T')[0]);
      setExtendDays(30);
      setCustomExtendEndDate('');
      setAssignNotes('');
      setExtendNotes('');
      fetchPlans();
    }
  }, [isOpen, initialTab, vendor]);

  const fetchPlans = async () => {
    try {
      setLoadingPlans(true);
      const res = await getAllPlans();
      if (res?.success && Array.isArray(res.data)) {
        const activePlans = res.data.filter(p => p.status !== 'hide');
        setPlans(activePlans);
        if (activePlans.length > 0 && !selectedPlanId) {
          setSelectedPlanId(activePlans[0]._id);
          setAssignAmount(activePlans[0].price || 0);
        }
      }
    } catch (err) {
      console.error('Failed to load subscription plans:', err);
      toast.error('Failed to load subscription plans');
    } finally {
      setLoadingPlans(false);
    }
  };

  if (!isOpen || !vendor) return null;

  // Resolve current subscription info for vendor
  const sub = vendor.subscription;
  const now = new Date();
  const currentEndDate = sub?.endDate ? new Date(sub.endDate) : null;
  const isCurrentlyActive = Boolean(vendor.isSubscriptionActive || (sub && sub.status === 'active' && currentEndDate && currentEndDate > now));
  const isExpired = Boolean(currentEndDate && currentEndDate <= now);

  let currentPlanName = 'No Active Plan';
  if (sub?.planId && typeof sub.planId === 'object') {
    currentPlanName = sub.planId.name || sub.planId.planName || 'Standard Plan';
  } else if (sub?.planName) {
    currentPlanName = sub.planName;
  } else if (isCurrentlyActive) {
    currentPlanName = 'Active Subscription';
  }

  // Calculate assign preview end date
  const selectedPlan = plans.find(p => p._id === selectedPlanId);
  const parsedCustomDays = parseInt(customDays, 10);
  const planDuration = isCustomDuration
    ? (!isNaN(parsedCustomDays) && parsedCustomDays > 0 ? parsedCustomDays : 0)
    : (selectedPlan?.duration || 30);

  const calculatedAssignEndDate = (() => {
    const s = new Date(startDate || Date.now());
    s.setDate(s.getDate() + planDuration);
    return s;
  })();

  // Calculate extend preview end date
  const calculatedNewEndDate = (() => {
    if (customExtendEndDate) {
      return new Date(customExtendEndDate);
    }
    const baseDate = (isCurrentlyActive && currentEndDate) ? new Date(currentEndDate) : new Date();
    const target = new Date(baseDate);
    const parsedExtendDays = parseInt(extendDays, 10);
    const safeExtendDays = !isNaN(parsedExtendDays) && parsedExtendDays > 0 ? parsedExtendDays : 0;
    target.setDate(target.getDate() + safeExtendDays);
    return target;
  })();

  const handlePlanSelect = (plan) => {
    setSelectedPlanId(plan._id);
    setIsCustomDuration(false);
    if (!isFreeGrant) {
      setAssignAmount(plan.price || 0);
    }
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!selectedPlanId && !isCustomDuration) {
      toast.error('Please select a subscription plan');
      return;
    }

    if (isCustomDuration && (!customDays || parseInt(customDays, 10) <= 0)) {
      toast.error('Please enter a valid duration in days');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        planId: isCustomDuration ? null : selectedPlanId,
        customDays: isCustomDuration ? parseInt(customDays, 10) : undefined,
        startDate,
        endDate: calculatedAssignEndDate.toISOString(),
        amount: isFreeGrant ? 0 : parseFloat(assignAmount) || 0,
        notes: assignNotes || (isFreeGrant ? 'Complimentary Admin Grant' : 'Assigned by Admin')
      };

      const res = await assignVendorSubscription(vendor._id || vendor.id, payload);
      if (res?.success) {
        toast.success(res.message || 'Subscription assigned successfully!');
        onSuccess?.(res.data, 'assigned');
        onClose();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to assign subscription');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExtendSubmit = async (e) => {
    e.preventDefault();
    const days = parseInt(extendDays) || 0;
    if (!customExtendEndDate && days <= 0) {
      toast.error('Please specify extension days or pick a new expiry date');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        extensionDays: customExtendEndDate ? undefined : days,
        newEndDate: customExtendEndDate ? new Date(customExtendEndDate).toISOString() : undefined,
        notes: extendNotes || `Extended by ${days || 'custom'} days by Admin`
      };

      const res = await extendVendorSubscription(vendor._id || vendor.id, payload);
      if (res?.success) {
        toast.success(res.message || 'Subscription extended successfully!');
        onSuccess?.(res.data, 'extended');
        onClose();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to extend subscription');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white w-full max-w-xl rounded-2xl shadow-xl border border-gray-200 overflow-hidden my-auto">
        {/* Header - Simple & Clean Admin Style */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#347989]/10 text-[#347989] flex items-center justify-center font-bold">
              <FiShield className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">
                Manage Vendor Subscription
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {vendor.businessName || vendor.name} &bull; <span className="font-mono">{vendor.phone}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition flex items-center justify-center"
            title="Close"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        {/* Current Subscription Status Bar - Minimal & Clean */}
        <div className="bg-gray-50/80 border-b border-gray-100 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-gray-500 font-medium">Current Plan:</span>
            <span className="font-semibold text-gray-800 bg-white px-2 py-0.5 rounded border border-gray-200">
              {currentPlanName}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              <span className="text-gray-500 font-medium">Status:</span>
              <span className={`font-semibold px-2 py-0.5 rounded text-[11px] ${
                isCurrentlyActive
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : (isExpired ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-gray-100 text-gray-600 border border-gray-200')
              }`}>
                {isCurrentlyActive ? 'Active' : (isExpired ? 'Expired' : 'Inactive')}
              </span>
            </div>
            {currentEndDate && (
              <div className="flex items-center gap-1.5">
                <span className="text-gray-500 font-medium">Expires:</span>
                <span className="font-semibold text-gray-700">
                  {currentEndDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Minimal Underline Tabs */}
        <div className="flex border-b border-gray-200 px-6 pt-1 bg-white gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('assign')}
            className={`pb-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'assign'
                ? 'border-[#347989] text-[#347989]'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <FiZap className="w-4 h-4" />
            Assign Plan
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('extend')}
            className={`pb-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'extend'
                ? 'border-[#347989] text-[#347989]'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <FiClock className="w-4 h-4" />
            Extend Validity
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 max-h-[62vh] overflow-y-auto space-y-4 text-left">
          {/* TAB 1: ASSIGN PLAN */}
          {activeTab === 'assign' && (
            <form onSubmit={handleAssignSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                  Select Subscription Plan <span className="text-red-500">*</span>
                </label>
                {loadingPlans ? (
                  <div className="py-6 text-center text-xs text-gray-400">Loading subscription plans...</div>
                ) : plans.length === 0 ? (
                  <div className="p-4 bg-gray-50 border border-dashed rounded-xl text-xs text-gray-500 text-center">
                    No active plans found. You can specify a custom duration below.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {plans.map((p) => {
                      const isSelected = !isCustomDuration && selectedPlanId === p._id;
                      return (
                        <div
                          key={p._id}
                          onClick={() => handlePlanSelect(p)}
                          className={`p-3.5 rounded-xl border cursor-pointer transition-all relative ${
                            isSelected
                              ? 'border-[#347989] bg-[#347989]/5 ring-1 ring-[#347989]'
                              : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                          }`}
                        >
                          {isSelected && (
                            <div className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-[#347989] text-white flex items-center justify-center text-[10px]">
                              <FiCheck />
                            </div>
                          )}
                          <div>
                            {p.badgeText && (
                              <span className="text-[10px] font-bold text-[#347989] bg-[#347989]/10 px-1.5 py-0.5 rounded mb-1.5 inline-block">
                                {p.badgeText}
                              </span>
                            )}
                            <h4 className="text-xs font-bold text-gray-800">{p.name}</h4>
                            <div className="flex items-baseline gap-1.5 mt-1">
                              <span className="text-base font-bold text-gray-900">₹{p.price}</span>
                              {p.originalPrice > p.price && (
                                <span className="text-xs text-gray-400 line-through">₹{p.originalPrice}</span>
                              )}
                            </div>
                          </div>
                          <div className="mt-2.5 pt-2 border-t border-gray-100 flex items-center text-[11px] text-gray-500">
                            <FiClock className="w-3 h-3 mr-1 text-gray-400" />
                            <span>{p.duration} Days</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Custom Duration Switch */}
              <div className="pt-1">
                <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-gray-700 font-medium">
                  <input
                    type="checkbox"
                    checked={isCustomDuration}
                    onChange={(e) => {
                      setIsCustomDuration(e.target.checked);
                      if (e.target.checked && (!customDays || parseInt(customDays, 10) <= 0)) {
                        setCustomDays(30);
                      }
                    }}
                    className="w-4 h-4 rounded border-gray-300 accent-[#347989] focus:ring-[#347989]"
                  />
                  <span>Specify Custom Duration (Days)</span>
                </label>
                {isCustomDuration && (
                  <div className="mt-2 max-w-xs">
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={customDays}
                      onChange={(e) => setCustomDays(e.target.value)}
                      placeholder="e.g. 45"
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#347989] focus:border-[#347989]"
                    />
                  </div>
                )}
              </div>

              {/* Start Date & Free Grant Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#347989] focus:border-[#347989]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Payment / Fee
                  </label>
                  <div className="flex items-center gap-2 mt-2">
                    <label className="flex items-center gap-1.5 cursor-pointer text-xs text-gray-700 font-medium">
                      <input
                        type="checkbox"
                        checked={isFreeGrant}
                        onChange={(e) => {
                          setIsFreeGrant(e.target.checked);
                          if (e.target.checked) setAssignAmount(0);
                          else setAssignAmount(selectedPlan?.price || 0);
                        }}
                        className="w-4 h-4 rounded border-gray-300 accent-[#347989] focus:ring-[#347989]"
                      />
                      <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                        <FiGift className="w-3.5 h-3.5" /> Complimentary / Free Grant
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {!isFreeGrant && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Collected Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={assignAmount}
                    onChange={(e) => setAssignAmount(e.target.value)}
                    placeholder="0"
                    className="w-full sm:w-48 px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#347989] focus:border-[#347989]"
                  />
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Reason / Internal Note <span className="text-gray-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="e.g. Granted by Admin, Onboarding offer, Offline Cash received"
                  className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#347989] focus:border-[#347989]"
                />
              </div>

              {/* Clean Summary Preview Box */}
              <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-700 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-gray-900">
                    Plan: <span className="font-normal text-gray-700">{isCustomDuration ? `Custom (${customDays} Days)` : (selectedPlan?.name || 'Selected Plan')}</span>
                  </p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Valid from <span className="font-medium text-gray-700">{new Date(startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span> until <span className="font-semibold text-[#347989]">{calculatedAssignEndDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span> ({planDuration} days)
                  </p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 bg-white border border-gray-200 rounded-lg text-gray-800 shrink-0">
                  {isFreeGrant ? 'Free Grant' : `₹${assignAmount}`}
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-semibold text-white rounded-lg shadow-sm transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer bg-[#347989] hover:bg-[#2b6471]"
                >
                  <FiZap className="w-3.5 h-3.5" />
                  {submitting ? 'Assigning...' : 'Assign Subscription Plan'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: EXTEND SUBSCRIPTION */}
          {activeTab === 'extend' && (
            <form onSubmit={handleExtendSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs">
                <p className="text-gray-900 font-semibold flex items-center gap-1.5">
                  <FiClock className="w-4 h-4 text-[#347989]" />
                  Subscription Expiry Extension
                </p>
                <p className="text-[11px] text-gray-600 mt-1">
                  {isCurrentlyActive && currentEndDate ? (
                    <>Currently expires on <strong className="font-semibold text-gray-900">{currentEndDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong>. Extension days will be added from the current expiry date.</>
                  ) : (
                    <>Vendor has no active subscription. Extension days will start immediately from <strong>Today</strong>.</>
                  )}
                </p>
              </div>

              {/* Quick Add Buttons */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                  Quick Add Duration
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: '+7 Days', days: 7 },
                    { label: '+15 Days', days: 15 },
                    { label: '+30 Days (1 Month)', days: 30 },
                    { label: '+60 Days (2 Months)', days: 60 },
                    { label: '+90 Days (3 Months)', days: 90 },
                    { label: '+180 Days (6 Months)', days: 180 },
                    { label: '+365 Days (1 Year)', days: 365 },
                  ].map(({ label, days }) => {
                    const isSelected = !customExtendEndDate && extendDays === days;
                    return (
                      <button
                        key={days}
                        type="button"
                        onClick={() => {
                          setExtendDays(days);
                          setCustomExtendEndDate('');
                        }}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#347989] text-white border-[#347989] shadow-sm'
                            : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Days vs Pick Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Or Enter Custom Days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={customExtendEndDate ? '' : extendDays}
                    onChange={(e) => {
                      setExtendDays(e.target.value);
                      setCustomExtendEndDate('');
                    }}
                    placeholder="e.g. 45"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#347989] focus:border-[#347989]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Or Pick Specific Expiry Date
                  </label>
                  <input
                    type="date"
                    min={new Date().toISOString().split('T')[0]}
                    value={customExtendEndDate}
                    onChange={(e) => setCustomExtendEndDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#347989] focus:border-[#347989]"
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Reason for Extension <span className="text-gray-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={extendNotes}
                  onChange={(e) => setExtendNotes(e.target.value)}
                  placeholder="e.g. Grace period extension, Festival bonus, Support resolution"
                  className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#347989] focus:border-[#347989]"
                />
              </div>

              {/* Extension Preview Box */}
              <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs flex items-center justify-between">
                <div>
                  <p className="text-gray-500 font-medium text-[11px]">New Expiry Date will be:</p>
                  <p className="text-sm font-bold text-gray-900 mt-0.5">
                    {calculatedNewEndDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                  </p>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#347989] text-white shadow-sm">
                    {customExtendEndDate ? 'Custom Date' : `+${extendDays} Days`}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-semibold text-white rounded-lg shadow-sm transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer bg-[#347989] hover:bg-[#2b6471]"
                >
                  <FiClock className="w-3.5 h-3.5" />
                  {submitting ? 'Extending...' : 'Extend Expiry Date'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default VendorSubscriptionModal;
