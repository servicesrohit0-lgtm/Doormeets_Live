import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiCheckCircle, FiXCircle, FiClock, FiChevronDown, FiChevronUp, FiRefreshCw, FiMapPin, FiUser, FiInbox } from 'react-icons/fi';
import approvalService from '../../services/approvalService';
import useAdminRole from '../../hooks/useAdminRole';

/**
 * Approvals (maker-checker, Roles & Permissions Phase 2).
 * "Waiting for me": requests this admin may decide. "My requests": what this admin sent.
 * "All": every request (Super Admin).
 */

const STATUS = {
  pending: { label: 'Waiting', cls: 'bg-amber-100 text-amber-800' },
  processing: { label: 'Running', cls: 'bg-blue-100 text-blue-700' },
  approved: { label: 'Approved', cls: 'bg-green-100 text-green-700' },
  rejected: { label: 'Rejected', cls: 'bg-red-100 text-red-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-600' },
  failed: { label: 'Approved · failed', cls: 'bg-red-100 text-red-700' }
};
const HISTORY_LABEL = { requested: 'Requested', escalated: 'Sent up', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', failed: 'Failed' };

const rs = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const show = (v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

const DetailRows = ({ details }) => {
  const entries = Object.entries(details || {});
  if (!entries.length) return null;
  return (
    <div className="rounded-lg border border-gray-100 divide-y divide-gray-100 text-sm">
      {entries.map(([k, v]) => (
        <div key={k} className="grid grid-cols-3 gap-3 px-3 py-2">
          <span className="text-gray-500">{k}</span>
          {v && typeof v === 'object' && 'before' in v && 'after' in v ? (
            <span className="col-span-2 text-gray-800 break-words">
              <span className="line-through text-gray-400 mr-2">{show(v.before)}</span>→ <span className="font-semibold">{show(v.after)}</span>
            </span>
          ) : (
            <span className="col-span-2 text-gray-800 break-words">{show(v)}</span>
          )}
        </div>
      ))}
    </div>
  );
};

const RequestCard = ({ r, types, onDone }) => {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const st = STATUS[r.status] || STATUS.pending;
  const type = types.find((t) => t.id === r.type);

  const act = async (kind) => {
    if (kind === 'reject' && !note.trim()) { toast.error('Write why you are rejecting it.'); return; }
    if (kind === 'cancel' && !window.confirm('Cancel this request? It will not be done.')) return;
    setBusy(kind);
    try {
      const res = kind === 'approve' ? await approvalService.approve(r._id, note)
        : kind === 'reject' ? await approvalService.reject(r._id, note)
          : await approvalService.cancel(r._id);
      if (res.success) toast.success(res.message); else toast.error(res.message || 'Could not finish');
      onDone();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the decision');
      onDone();
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full text-left px-4 py-3 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
            {type && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">{type.label}</span>}
            {r.amount != null && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">{rs(r.amount)}</span>}
          </div>
          <p className="mt-1.5 text-sm font-semibold text-gray-900">{r.title}</p>
          <p className="mt-1 text-xs text-gray-500 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1"><FiUser className="w-3 h-3" />{r.mine ? 'You' : r.requestedByName}{r.requesterRoleName ? ` · ${r.requesterRoleName}` : ''}</span>
            {r.zones?.length > 0 && <span className="inline-flex items-center gap-1"><FiMapPin className="w-3 h-3" />{r.zones.join(', ')}</span>}
            <span className="inline-flex items-center gap-1"><FiClock className="w-3 h-3" />{when(r.createdAt)}</span>
            {r.status === 'pending' && <span>Approver: <b className="text-gray-700">{r.approverRoleName}</b></span>}
            {r.decidedByName && r.status !== 'pending' && <span>By {r.decidedByName}</span>}
          </p>
        </div>
        {open ? <FiChevronUp className="text-gray-400 mt-1" /> : <FiChevronDown className="text-gray-400 mt-1" />}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-gray-100 pt-3">
          <DetailRows details={r.details} />
          {r.result?.message && r.status !== 'pending' && (
            <p className={`text-xs rounded-lg px-3 py-2 ${r.status === 'failed' ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'}`}>Result: {r.result.message}</p>
          )}
          {r.decisionNote && <p className="text-xs text-gray-600">Note: {r.decisionNote}</p>}
          <div className="text-xs text-gray-500 space-y-0.5">
            {(r.history || []).map((h, i) => (
              <p key={i}>{when(h.at)} — <b className="text-gray-700">{HISTORY_LABEL[h.action] || h.action}</b>{h.byName ? ` by ${h.byName}` : ''}{h.note ? `: ${h.note}` : ''}</p>
            ))}
          </div>

          {r.canDecide && (
            <div className="space-y-2">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500}
                placeholder="Note (needed to reject, optional to approve)"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <div className="flex gap-2 justify-end">
                <button type="button" disabled={!!busy} onClick={() => act('reject')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                  <FiXCircle /> {busy === 'reject' ? 'Rejecting...' : 'Reject'}
                </button>
                <button type="button" disabled={!!busy} onClick={() => act('approve')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                  <FiCheckCircle /> {busy === 'approve' ? 'Approving...' : 'Approve'}
                </button>
              </div>
            </div>
          )}
          {r.mine && r.status === 'pending' && (
            <div className="flex justify-end">
              <button type="button" disabled={!!busy} onClick={() => act('cancel')} className="px-4 py-2 text-sm font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                {busy === 'cancel' ? 'Cancelling...' : 'Cancel my request'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const Approvals = () => {
  const { isSuperAdmin } = useAdminRole();
  const [box, setBox] = useState('todo');
  const [status, setStatus] = useState('pending');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, pages: 1, types: [] });
  const [counts, setCounts] = useState({ todo: 0, minePending: 0 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, c] = await Promise.all([
        approvalService.list({ box, status, type: type || undefined, page }),
        approvalService.count()
      ]);
      if (res.success) setData({ items: res.data || [], total: res.total || 0, pages: res.pages || 1, types: res.types || [] });
      if (c.success) setCounts(c.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load approval requests');
    } finally {
      setLoading(false);
    }
  }, [box, status, type, page]);
  useEffect(() => { load(); }, [load]);

  const switchBox = (b) => { setBox(b); setStatus(b === 'todo' ? 'pending' : 'all'); setPage(1); };
  const tabs = [
    { id: 'todo', label: `Waiting for me${counts.todo ? ` (${counts.todo})` : ''}` },
    { id: 'mine', label: `My requests${counts.minePending ? ` (${counts.minePending} waiting)` : ''}` },
    ...(isSuperAdmin ? [{ id: 'all', label: 'All requests' }] : [])
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FiCheckCircle className="text-blue-600" /> Approvals</h1>
          <p className="text-sm text-gray-500 mt-1">Refunds, payouts, wallet changes, rate changes and deletes that wait for a second person</p>
        </div>
        <button type="button" onClick={load} className="p-2 border border-gray-200 rounded-lg bg-white hover:bg-gray-50" title="Refresh"><FiRefreshCw /></button>
      </div>

      <div className="flex gap-2 border-b border-gray-200 overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => switchBox(t.id)}
            className={`pb-3 px-4 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${box === t.id ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {[['pending', 'Waiting'], ['done', 'Decided'], ['all', 'All']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => { setStatus(id); setPage(1); }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-full border ${status === id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}>{label}</button>
        ))}
        <select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} className="ml-auto px-3 py-1.5 text-xs border border-gray-200 rounded-lg bg-white">
          <option value="">All kinds</option>
          {data.types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500 text-sm">Loading...</div>
      ) : data.items.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border border-gray-100">
          <FiInbox className="w-8 h-8 text-gray-300 mx-auto mb-2" />
          <p className="text-sm text-gray-500">{box === 'todo' ? 'Nothing is waiting for your approval.' : 'No requests here.'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {data.items.map((r) => <RequestCard key={r._id} r={r} types={data.types} onDone={load} />)}
        </div>
      )}

      {data.pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 border border-gray-200 rounded-lg bg-white disabled:opacity-40">Previous</button>
          <span className="text-gray-600">Page {page} of {data.pages}</span>
          <button type="button" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 border border-gray-200 rounded-lg bg-white disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
};

export default Approvals;
