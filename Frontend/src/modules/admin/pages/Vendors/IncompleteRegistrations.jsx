import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiRefreshCw, FiSearch, FiPhone, FiUsers } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';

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

const when = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

/**
 * Partners who started the registration and have not submitted it, and the page they stopped on.
 * (The partner account only exists after the last page, so this is the only place these people are visible.)
 */
const IncompleteRegistrations = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ total: 0, byStep: [], data: [] });
  const [step, setStep] = useState(null);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/partner-registration/incomplete', { params: { ...(step ? { step } : {}), ...(q.trim() ? { q: q.trim() } : {}) } });
      setData(res.data || { total: 0, byStep: [], data: [] });
    } catch (err) {
      toast.error('Could not load the incomplete registrations');
    } finally {
      setLoading(false);
    }
  }, [step, q]);

  // reload when the page filter changes; typing in the search waits a moment
  useEffect(() => {
    const t = setTimeout(load, q ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const maxCount = useMemo(() => Math.max(1, ...data.byStep.map((s) => s.count)), [data.byStep]);

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-5 sm:px-6 pt-5 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <FiUsers className="w-4 h-4 text-[#B33A35]" /> Registrations in progress
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-[#B33A35]">{data.total}</span>
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            People who verified their mobile number and started registering but have not submitted yet, and the page they stopped on. Once someone submits, they move to Vendors.
          </p>
        </div>
        <button type="button" onClick={load} className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 flex items-center gap-1.5">
          <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* where they stop: one bar per page; click to filter */}
      <div className="px-5 sm:px-6 mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {/* All: everyone, whatever page they stopped on */}
        <button
          type="button" onClick={() => setStep(null)}
          className={`text-left rounded-xl border p-2.5 transition-all ${step === null ? 'border-[#B33A35] bg-[#B33A35]/5' : 'border-gray-200 hover:border-gray-300 bg-white'}`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">All pages</p>
          <p className="text-[11px] font-semibold text-gray-700 leading-tight mt-0.5 min-h-[28px]">Everyone who has not submitted</p>
          <div className="mt-1.5 h-1.5 rounded-full bg-gray-100 overflow-hidden"><div className="h-full rounded-full bg-gray-700" style={{ width: '100%' }} /></div>
          <p className="mt-1 text-sm font-extrabold text-gray-900">{data.total}</p>
        </button>
        {data.byStep.map((s) => {
          const on = step === s.step;
          return (
            <button
              key={s.step} type="button" onClick={() => setStep(on ? null : s.step)}
              className={`text-left rounded-xl border p-2.5 transition-all ${on ? 'border-[#B33A35] bg-[#B33A35]/5' : 'border-gray-200 hover:border-gray-300 bg-white'}`}
            >
              <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Page {s.step}</p>
              <p className="text-[11px] font-semibold text-gray-700 leading-tight mt-0.5 min-h-[28px]">{s.label}</p>
              <div className="mt-1.5 h-1.5 rounded-full bg-gray-100 overflow-hidden"><div className="h-full rounded-full bg-[#B33A35]" style={{ width: `${(s.count / maxCount) * 100}%` }} /></div>
              <p className="mt-1 text-sm font-extrabold text-gray-900">{s.count}</p>
            </button>
          );
        })}
      </div>

      <div className="px-5 sm:px-6 mt-4">
        <div className="relative max-w-sm">
          <FiSearch className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number"
            className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#B33A35]/30 focus:border-[#B33A35]"
          />
        </div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 border-y border-gray-100">
            <tr className="text-[11px] uppercase tracking-wide text-gray-500">
              <th className="px-5 sm:px-6 py-2.5 font-semibold">Partner</th>
              <th className="px-3 py-2.5 font-semibold">City</th>
              <th className="px-3 py-2.5 font-semibold">Stopped at</th>
              <th className="px-3 py-2.5 font-semibold">Last active</th>
              <th className="px-3 py-2.5 font-semibold">Started</th>
              <th className="px-5 sm:px-6 py-2.5 font-semibold text-right">Call</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {data.data.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50/60">
                <td className="px-5 sm:px-6 py-3">
                  <p className="font-semibold text-gray-900">{r.name || <span className="text-gray-400 font-normal">Name not entered yet</span>}</p>
                  <p className="text-xs text-gray-500">+91 {r.phone}</p>
                </td>
                <td className="px-3 py-3 text-gray-700">{r.city || <span className="text-gray-300">-</span>}</td>
                <td className="px-3 py-3">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-100">
                    Page {r.currentStep}: {r.currentLabel}
                  </span>
                  {r.furthestStep > r.currentStep && (
                    <p className="text-[11px] text-gray-400 mt-1">Had reached page {r.furthestStep} ({r.furthestLabel})</p>
                  )}
                </td>
                <td className="px-3 py-3 text-gray-700 whitespace-nowrap">{timeAgo(r.lastActiveAt)}</td>
                <td className="px-3 py-3 text-xs text-gray-500 whitespace-nowrap">{when(r.startedAt)}</td>
                <td className="px-5 sm:px-6 py-3 text-right">
                  <a href={`tel:+91${r.phone}`} className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-green-600 hover:bg-green-50" title={`Call ${r.phone}`}>
                    <FiPhone className="w-4 h-4" />
                  </a>
                </td>
              </tr>
            ))}
            {!loading && data.data.length === 0 && (
              <tr><td colSpan="6" className="px-6 py-10 text-center text-sm text-gray-400">
                {step || q ? 'No one matches this filter.' : 'No one is stuck in the registration right now.'}
              </td></tr>
            )}
            {loading && data.data.length === 0 && (
              <tr><td colSpan="6" className="px-6 py-10 text-center text-sm text-gray-400">Loading...</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default IncompleteRegistrations;
