import React, { useState, useEffect, useCallback } from 'react';
import {
  FiClock, FiCheckCircle, FiXCircle, FiCalendar,
  FiRefreshCw, FiSlash, FiAlertCircle, FiMapPin
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import vendorOfflineRequestService from '../../services/vendorOfflineRequestService';
import useAdminRole from '../../hooks/useAdminRole';

const STATUS_TABS = [
  { key: '', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'active', label: 'Active' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'completed', label: 'Completed' }
];

const StatusBadge = ({ status }) => {
  const cfg = {
    pending: { label: 'Pending', cls: 'bg-amber-100 text-amber-700' },
    approved: { label: 'Approved', cls: 'bg-blue-100 text-blue-700' },
    active: { label: 'Active', cls: 'bg-purple-100 text-purple-700' },
    rejected: { label: 'Rejected', cls: 'bg-red-100 text-red-600' },
    cancelled: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-600' },
    completed: { label: 'Completed', cls: 'bg-green-100 text-green-700' }
  }[status] || { label: status, cls: 'bg-gray-100 text-gray-600' };

  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
};

const IST = 'Asia/Kolkata';

const formatISTDate = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

const formatISTTime = (timeStr) => {
  if (!timeStr) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
};

const formatISTDateTime = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
};

const formatWindow = (req) => {
  if (req.type === 'hours') {
    return `${formatISTDate(req.startDate)} · ${formatISTTime(req.startTime)} – ${formatISTTime(req.endTime)} (IST)`;
  }
  if (req.startDate === req.endDate) return `${formatISTDate(req.startDate)} · Full day (IST)`;
  return `${formatISTDate(req.startDate)} → ${formatISTDate(req.endDate)} · Full days (IST)`;
};

const formatWindowTimeDetail = (req) => {
  if (req.type === 'hours') {
    return `Specific hours · ${formatISTTime(req.startTime)} – ${formatISTTime(req.endTime)} IST`;
  }
  if (req.startDate === req.endDate) {
    return 'Full day · 12:00 am – 11:59 pm IST';
  }
  const start = formatISTDateTime(req.windowStartIST || req.windowStart);
  const end = formatISTDateTime(req.windowEndIST || req.windowEnd);
  return `Full days · ${start} → ${end}`;
};

const VendorDetailCard = ({ vendor }) => {
  if (!vendor) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
        Vendor profile not found for this request.
      </div>
    );
  }

  const displayName = vendor.businessName || vendor.name || 'Vendor';

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
      <p className="font-black text-gray-900 text-base leading-tight">{displayName}</p>
      {vendor.businessName && vendor.name && vendor.businessName !== vendor.name && (
        <p className="text-sm text-gray-500 mt-0.5">{vendor.name}</p>
      )}
      <p className="mt-2 text-sm font-semibold text-purple-700 flex items-center gap-1.5">
        <FiMapPin className="w-4 h-4 shrink-0" />
        Zone: {vendor.zoneNames || '—'}
      </p>
    </div>
  );
};

const VendorOfflineRequests = () => {
  const { canEdit } = useAdminRole();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('');
  const [total, setTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [approvedCount, setApprovedCount] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [actionModal, setActionModal] = useState(null);
  const [adminNote, setAdminNote] = useState('');
  const [isActing, setIsActing] = useState(false);

  const fetchRequests = useCallback(async () => {
    try {
      setLoading(true);
      const res = await vendorOfflineRequestService.getAllRequests({
        status: activeTab || undefined,
        limit: 100
      });
      if (res.success) {
        setRequests(res.requests || []);
        setTotal(res.total || 0);
        setPendingCount(res.pendingCount || 0);
        setApprovedCount(res.approvedCount || 0);
        setActiveCount(res.activeCount || 0);
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load offline requests');
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const openAction = (request, action) => {
    if (!canEdit) {
      toast.error('You do not have permission to manage offline requests (View Only mode)');
      return;
    }
    setActionModal({ request, action });
    setAdminNote('');
  };

  const handleAction = async () => {
    if (!actionModal) return;
    const { request, action } = actionModal;
    try {
      setIsActing(true);
      const res = await vendorOfflineRequestService.updateRequest(request.id, {
        action,
        adminNote
      });
      if (res.success) {
        toast.success(res.message || 'Updated');
        setActionModal(null);
        fetchRequests();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed');
    } finally {
      setIsActing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Vendor Offline Requests</h1>
          <p className="text-sm text-gray-500 mt-1">
            Approve scheduled offline time · {pendingCount} pending
          </p>
        </div>
        <button
          type="button"
          onClick={fetchRequests}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 text-gray-600 rounded-xl text-sm font-semibold hover:bg-gray-50"
        >
          <FiRefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Pending', value: pendingCount },
          { label: 'Approved', value: approvedCount },
          { label: 'Active now', value: activeCount },
          { label: 'Total listed', value: total }
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-gray-100 bg-white p-4">
            <p className="text-2xl font-black text-gray-900">{s.value}</p>
            <p className="text-xs font-bold text-gray-500 uppercase mt-1">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 bg-gray-100 p-1 rounded-xl">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.key || 'all'}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`py-2 px-3 rounded-lg text-xs font-bold transition ${
              activeTab === tab.key ? 'bg-white shadow text-gray-900' : 'text-gray-500'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-16 text-center text-gray-400">Loading...</div>
      ) : requests.length === 0 ? (
        <div className="py-16 text-center text-gray-400 bg-white rounded-2xl border">No requests found</div>
      ) : (
        <div className="space-y-4">
          {requests.map((req) => (
            <div key={req.id} className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge status={req.status} />
                <p className="text-[10px] text-gray-400">
                  Requested {formatISTDateTime(req.createdAt)}
                </p>
              </div>

              <VendorDetailCard vendor={req.vendor} />

              <div className="rounded-xl border border-purple-100 bg-purple-50/50 p-3 space-y-2">
                <p className="text-xs font-bold text-purple-800 uppercase tracking-wide">Offline window</p>
                <p className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <FiCalendar className="text-purple-500" />
                  {formatWindow(req)}
                </p>
                <p className="text-xs text-gray-600 flex items-center gap-1">
                  <FiClock className="text-gray-400 shrink-0" />
                  {formatWindowTimeDetail(req)}
                </p>
                {req.reason && (
                  <p className="text-sm text-gray-600 bg-white rounded-lg p-2 border border-purple-100">
                    <span className="font-bold text-gray-800">Vendor reason: </span>{req.reason}
                  </p>
                )}
                {req.adminNote && (
                  <p className="text-sm text-blue-700 bg-blue-50 rounded-lg p-2 border border-blue-100">
                    <span className="font-bold">Admin note: </span>{req.adminNote}
                  </p>
                )}
              </div>

              {canEdit && (
                <div className="flex flex-wrap gap-2 justify-end">
                  {req.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openAction(req, 'approve')}
                        className="flex items-center gap-1 px-4 py-2 rounded-xl bg-green-600 text-white text-xs font-bold"
                      >
                        <FiCheckCircle /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => openAction(req, 'reject')}
                        className="flex items-center gap-1 px-4 py-2 rounded-xl bg-red-500 text-white text-xs font-bold"
                      >
                        <FiXCircle /> Reject
                      </button>
                    </>
                  )}
                  {(req.status === 'approved' || req.status === 'active') && (
                    <button
                      type="button"
                      onClick={() => openAction(req, 'cancel')}
                      className="flex items-center gap-1 px-4 py-2 rounded-xl bg-gray-800 text-white text-xs font-bold"
                    >
                      <FiSlash /> Cancel & return online
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-lg p-5 shadow-xl my-4">
            <h3 className="font-bold text-lg capitalize flex items-center gap-2">
              <FiAlertCircle className="text-amber-500" />
              {actionModal.action} request
            </h3>

            <div className="mt-4 space-y-4">
              <VendorDetailCard vendor={actionModal.request.vendor} />

              <div className="text-sm text-gray-600 bg-gray-50 rounded-xl p-3">
                <p className="font-bold text-gray-800">{formatWindow(actionModal.request)}</p>
                {actionModal.request.reason && (
                  <p className="mt-1">Reason: {actionModal.request.reason}</p>
                )}
              </div>

              {actionModal.action === 'cancel' && (
                <p className="text-xs text-purple-700 font-semibold">
                  Vendor will be set back online immediately if this window is active.
                </p>
              )}

              <textarea
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Admin note (optional)"
                rows={3}
                className="w-full border border-gray-200 rounded-xl p-3 text-sm"
              />
            </div>

            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="flex-1 py-2.5 rounded-xl border text-sm font-bold"
              >
                Close
              </button>
              <button
                type="button"
                disabled={isActing}
                onClick={handleAction}
                className="flex-1 py-2.5 rounded-xl bg-purple-600 text-white text-sm font-bold disabled:opacity-60"
              >
                {isActing ? 'Saving...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendorOfflineRequests;
