import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiCalendar, FiClock, FiAlertCircle,
  FiRefreshCw, FiXCircle
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import Header from '../../components/layout/Header';
import offlineRequestService from '../../services/offlineRequestService';
import { vendorTheme as themeColors } from '../../../../theme';

const STATUS_STYLE = {
  pending: { label: 'Pending approval', cls: 'bg-amber-100 text-amber-800' },
  approved: { label: 'Approved — scheduled', cls: 'bg-blue-100 text-blue-800' },
  active: { label: 'Active (offline now)', cls: 'bg-purple-100 text-purple-800' },
  rejected: { label: 'Rejected', cls: 'bg-red-100 text-red-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-600' },
  completed: { label: 'Completed', cls: 'bg-green-100 text-green-700' }
};

const formatRange = (req) => req.windowLabel || (() => {
  if (req.type === 'hours') {
    return `${req.startDate} · ${req.startTime} – ${req.endTime} (IST)`;
  }
  if (req.startDate === req.endDate) return `${req.startDate} · Full day (IST)`;
  return `${req.startDate} → ${req.endDate} · Full days (IST)`;
})();

export default function OfflineSchedule() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState({ requests: [], activeRequest: null, pendingCount: 0, today: '', minSelectableDate: '' });

  const [type, setType] = useState('full_day');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('18:00');
  const [reason, setReason] = useState('');

  const minDate = data.minSelectableDate || '';

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await offlineRequestService.getAll();
      if (res.success) {
        setData({
          requests: res.requests || [],
          activeRequest: res.activeRequest || null,
          pendingCount: res.pendingCount || 0,
          today: res.today || '',
          minSelectableDate: res.minSelectableDate || ''
        });
        setStartDate((prev) => prev || res.minSelectableDate || '');
        setEndDate((prev) => prev || res.minSelectableDate || '');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load offline schedule');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (type === 'hours' && startDate) setEndDate(startDate);
  }, [type, startDate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!startDate || !endDate) {
      toast.error('Please select dates');
      return;
    }
    try {
      setSubmitting(true);
      const payload = {
        type,
        startDate,
        endDate: type === 'hours' ? startDate : endDate,
        reason: reason.trim()
      };
      if (type === 'hours') {
        payload.startTime = startTime;
        payload.endTime = endTime;
      }
      const res = await offlineRequestService.submit(payload);
      if (res.success) {
        toast.success(res.message || 'Request submitted');
        setReason('');
        await load();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit request');
    } finally {
      setSubmitting(false);
    }
  };

  const [cancellingId, setCancellingId] = useState(null);

  const handleCancelPending = async (id) => {
    if (!window.confirm('Cancel this offline request? It will not be sent to admin for approval.')) {
      return;
    }
    try {
      setCancellingId(id);
      const res = await offlineRequestService.cancelPending(id);
      if (res.success) {
        toast.success('Request cancelled');
        load();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not cancel request');
    } finally {
      setCancellingId(null);
    }
  };

  const inForcedOffline = data.activeRequest?.status === 'active';

  return (
    <div className="min-h-screen pb-24" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Schedule Offline" onBack={() => navigate(-1)} showOnlineToggle={false} />

      <div className="px-4 pt-20 space-y-5 max-w-lg mx-auto">
        <div className="rounded-2xl border border-purple-100 bg-white p-4 shadow-sm">
          <p className="text-sm text-gray-600 leading-relaxed">
            You stay <span className="font-bold text-green-600">online</span> by default when you open the app.
            To go offline, pick a <span className="font-semibold">future date</span> (not today). Admin must approve before it applies.
          </p>
          {inForcedOffline && (
            <p className="mt-3 text-sm font-semibold text-purple-700 flex items-start gap-2">
              <FiAlertCircle className="shrink-0 mt-0.5" />
              You are currently offline per an approved schedule. Contact admin to cancel early.
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm space-y-4">
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <FiCalendar className="text-purple-600" />
            New offline request
          </h2>

          <div className="flex gap-2 p-1 bg-gray-100 rounded-xl">
            {[
              { id: 'full_day', label: 'Full day(s)' },
              { id: 'hours', label: 'Specific hours' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setType(opt.id)}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${
                  type === opt.id ? 'bg-white shadow text-purple-700' : 'text-gray-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div>
            <label className="text-xs font-bold text-gray-500 uppercase">From date</label>
            <input
              type="date"
              required
              min={minDate}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
            />
            <p className="text-[10px] text-gray-400 mt-1">
              Today ({data.today || '—'} IST) cannot be selected · earliest: {minDate || '—'}
            </p>
          </div>

          {type === 'full_day' && (
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase">To date</label>
              <input
                type="date"
                required
                min={startDate || minDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
              />
            </div>
          )}

          {type === 'hours' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase">Start time</label>
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase">End time</label>
                <input
                  type="time"
                  required
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-gray-500 uppercase">Reason (optional)</label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="e.g. Personal leave, festival..."
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || loading}
            className="w-full py-3 rounded-xl text-white font-bold text-sm disabled:opacity-60"
            style={{ backgroundColor: themeColors.button }}
          >
            {submitting ? 'Submitting...' : 'Submit for admin approval'}
          </button>
        </form>

        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-gray-900">Your requests</h2>
            <button type="button" onClick={load} className="p-2 text-gray-400 hover:text-gray-600">
              <FiRefreshCw className={loading ? 'animate-spin' : ''} />
            </button>
          </div>

          {loading ? (
            <p className="text-sm text-gray-400 py-6 text-center">Loading...</p>
          ) : data.requests.length === 0 ? (
            <p className="text-sm text-gray-400 py-6 text-center">No offline requests yet</p>
          ) : (
            <ul className="space-y-3">
              {data.requests.map((req) => {
                const st = STATUS_STYLE[req.status] || STATUS_STYLE.pending;
                return (
                  <li key={req.id} className="border border-gray-100 rounded-xl p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-lg ${st.cls}`}>
                          {st.label}
                        </span>
                        <p className="text-sm font-semibold text-gray-800 mt-2 flex items-center gap-1">
                          <FiClock className="text-gray-400" />
                          {formatRange(req)}
                        </p>
                        {req.reason && <p className="text-xs text-gray-500 mt-1">{req.reason}</p>}
                        {req.adminNote && (
                          <p className="text-xs text-gray-600 mt-1 bg-gray-50 rounded-lg p-2">
                            Admin: {req.adminNote}
                          </p>
                        )}
                      </div>
                      {req.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => handleCancelPending(req.id)}
                          disabled={cancellingId === req.id}
                          className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-600 text-[11px] font-bold hover:bg-red-100 disabled:opacity-60"
                        >
                          <FiXCircle className="w-3.5 h-3.5" />
                          {cancellingId === req.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
