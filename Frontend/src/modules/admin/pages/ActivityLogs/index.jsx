import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiActivity, FiDownload, FiRefreshCw, FiSearch, FiChevronDown, FiChevronUp } from 'react-icons/fi';
import { activityLogService } from '../../services/approvalService';
import useAdminRole from '../../hooks/useAdminRole';

/**
 * Activity Logs & Login History (Roles & Permissions, Phase 2).
 * Every change an admin makes through the admin panel, with the values before and after for edits,
 * and every admin login attempt. Kept for one year.
 */

const OUTCOME = {
  done: { label: 'Done', cls: 'bg-green-100 text-green-700' },
  failed: { label: 'Failed', cls: 'bg-red-100 text-red-700' },
  denied: { label: 'Not allowed', cls: 'bg-gray-200 text-gray-700' },
  sent_for_approval: { label: 'Sent for approval', cls: 'bg-amber-100 text-amber-800' }
};
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const show = (v) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

const downloadCsv = (name, header, rows) => {
  const csv = [header, ...rows].map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const ActivityRow = ({ log }) => {
  const [open, setOpen] = useState(false);
  const o = OUTCOME[log.outcome] || OUTCOME.done;
  const hasMore = (log.changes && log.changes.length) || log.body || log.message;
  return (
    <>
      <tr className="hover:bg-gray-50/60 align-top">
        <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">{when(log.createdAt)}</td>
        <td className="px-4 py-3">
          <p className="text-sm font-semibold text-gray-900">{log.adminName || '—'}</p>
          <p className="text-[11px] text-gray-400">{log.roleName}</p>
        </td>
        <td className="px-4 py-3">
          <p className="text-sm text-gray-800">{log.summary}</p>
          <p className="text-[11px] text-gray-400 font-mono break-all">{log.method} {log.path.replace(/^\/api/, '')}</p>
        </td>
        <td className="px-4 py-3"><span className={`text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${o.cls}`}>{o.label}</span>{log.approvalRequestId && <p className="text-[10px] text-gray-400 mt-1">after approval</p>}</td>
        <td className="px-4 py-3 text-xs text-gray-500">{log.ip}</td>
        <td className="px-4 py-3 text-right">
          {hasMore ? <button type="button" onClick={() => setOpen((x) => !x)} className="p-1.5 text-gray-500 hover:bg-gray-100 rounded-lg">{open ? <FiChevronUp /> : <FiChevronDown />}</button> : null}
        </td>
      </tr>
      {open && (
        <tr className="bg-gray-50/60">
          <td colSpan={6} className="px-4 py-3 space-y-2">
            {log.message && <p className="text-xs text-gray-700">Message: {log.message}</p>}
            {log.changes?.length > 0 && (
              <div className="rounded-lg border border-gray-200 bg-white divide-y divide-gray-100 text-xs">
                <div className="grid grid-cols-3 gap-3 px-3 py-1.5 font-semibold text-gray-600"><span>Field</span><span>Before</span><span>After</span></div>
                {log.changes.map((c, i) => (
                  <div key={i} className="grid grid-cols-3 gap-3 px-3 py-1.5">
                    <span className="text-gray-700">{c.field}</span>
                    <span className="text-gray-500 break-all">{show(c.before)}</span>
                    <span className="text-gray-900 break-all">{show(c.after)}</span>
                  </div>
                ))}
              </div>
            )}
            {log.body && (!log.changes || !log.changes.length) && (
              <pre className="text-[11px] bg-white border border-gray-200 rounded-lg p-3 overflow-x-auto max-h-48">{JSON.stringify(log.body, null, 2)}</pre>
            )}
          </td>
        </tr>
      )}
    </>
  );
};

const ActivityLogs = () => {
  const { isSuperAdmin, can, hasRole } = useAdminRole();
  const mayExport = isSuperAdmin || (hasRole && can('activity_logs', 'export'));
  const [tab, setTab] = useState('activity');
  const [filters, setFilters] = useState({ q: '', adminId: '', outcome: '', result: '', from: '', to: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, pages: 1 });
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const params = useCallback(() => {
    const p = { q: filters.q || undefined, adminId: filters.adminId || undefined, from: filters.from || undefined, to: filters.to || undefined };
    if (tab === 'activity') p.outcome = filters.outcome || undefined; else p.result = filters.result || undefined;
    return p;
  }, [filters, tab]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = tab === 'activity' ? await activityLogService.list({ ...params(), page }) : await activityLogService.logins({ ...params(), page });
      if (res.success) setData({ items: res.data || [], total: res.total || 0, pages: res.pages || 1 });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load the logs');
    } finally {
      setLoading(false);
    }
  }, [tab, params, page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { activityLogService.admins().then((r) => r.success && setAdmins(r.data || [])).catch(() => {}); }, []);
  // search box applies after a short pause
  useEffect(() => { const t = setTimeout(() => { setFilters((f) => (f.q === search ? f : { ...f, q: search })); setPage(1); }, 400); return () => clearTimeout(t); }, [search]);

  const setFilter = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };

  const exportCsv = async () => {
    setExporting(true);
    try {
      if (tab === 'activity') {
        const res = await activityLogService.exportAll(params());
        downloadCsv('admin-activity.csv', ['Time', 'Admin', 'Email', 'Role', 'Action', 'Method', 'Path', 'Outcome', 'Status', 'Message', 'IP', 'Changes'],
          (res.data || []).map((l) => [when(l.createdAt), l.adminName, l.adminEmail, l.roleName, l.summary, l.method, l.path, (OUTCOME[l.outcome] || {}).label || l.outcome, l.statusCode, l.message, l.ip,
            (l.changes || []).map((c) => `${c.field}: ${show(c.before)} -> ${show(c.after)}`).join(' | ')]));
        if (res.capped) toast('Only the latest 5000 rows were exported. Narrow the dates for more.');
      } else {
        const res = await activityLogService.exportLogins(params());
        downloadCsv('admin-logins.csv', ['Time', 'Admin', 'Email', 'Result', 'Reason', 'IP', 'Device'],
          (res.data || []).map((l) => [when(l.createdAt), l.adminName, l.email, l.success ? 'Success' : 'Failed', l.reason, l.ip, l.userAgent]));
        if (res.capped) toast('Only the latest 5000 rows were exported. Narrow the dates for more.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FiActivity className="text-blue-600" /> Activity Logs</h1>
          <p className="text-sm text-gray-500 mt-1">Who changed what and when, and every admin login. Kept for one year.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} className="p-2 border border-gray-200 rounded-lg bg-white hover:bg-gray-50" title="Refresh"><FiRefreshCw /></button>
          {mayExport && (
            <button type="button" onClick={exportCsv} disabled={exporting} className="flex items-center gap-2 px-3 py-2 text-sm font-semibold border border-gray-200 bg-white text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50">
              <FiDownload /> {exporting ? 'Exporting...' : 'Export CSV'}
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 border-b border-gray-200">
        {[['activity', 'Activity'], ['logins', 'Login history']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => { setTab(id); setPage(1); }}
            className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors ${tab === id ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>{label}</button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
        <div className="relative lg:col-span-2">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === 'activity' ? 'Search action, page, admin...' : 'Search email, name, IP...'}
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <select value={filters.adminId} onChange={(e) => setFilter('adminId', e.target.value)} className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white">
          <option value="">All admins</option>
          {admins.map((a) => <option key={a._id} value={a._id}>{a.name || a.email}</option>)}
        </select>
        {tab === 'activity' ? (
          <select value={filters.outcome} onChange={(e) => setFilter('outcome', e.target.value)} className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white">
            <option value="">Any outcome</option>
            {Object.entries(OUTCOME).map(([id, o]) => <option key={id} value={id}>{o.label}</option>)}
          </select>
        ) : (
          <select value={filters.result} onChange={(e) => setFilter('result', e.target.value)} className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white">
            <option value="">All attempts</option>
            <option value="success">Successful</option>
            <option value="failed">Failed</option>
          </select>
        )}
        <div className="flex gap-2">
          <input type="date" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} className="w-full px-2 py-2 text-sm border border-gray-200 rounded-lg bg-white" title="From" />
          <input type="date" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} className="w-full px-2 py-2 text-sm border border-gray-200 rounded-lg bg-white" title="To" />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
        {tab === 'activity' ? (
          <table className="w-full min-w-[860px] text-sm">
            <thead><tr className="bg-gray-50 text-left text-xs font-semibold text-gray-600">
              <th className="px-4 py-3">Time</th><th className="px-4 py-3">Admin</th><th className="px-4 py-3">What</th><th className="px-4 py-3">Outcome</th><th className="px-4 py-3">IP</th><th className="px-4 py-3" />
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {!loading && data.items.map((l) => <ActivityRow key={l._id} log={l} />)}
            </tbody>
          </table>
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="bg-gray-50 text-left text-xs font-semibold text-gray-600">
              <th className="px-4 py-3">Time</th><th className="px-4 py-3">Admin</th><th className="px-4 py-3">Result</th><th className="px-4 py-3">IP</th><th className="px-4 py-3">Device</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {!loading && data.items.map((l) => (
                <tr key={l._id}>
                  <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">{when(l.createdAt)}</td>
                  <td className="px-4 py-3"><p className="text-sm font-semibold text-gray-900">{l.adminName || '—'}</p><p className="text-[11px] text-gray-400">{l.email}</p></td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${l.success ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{l.success ? 'Success' : 'Failed'}</span>
                    {l.reason && <p className="text-[11px] text-gray-500 mt-1">{l.reason}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{l.ip}</td>
                  <td className="px-4 py-3 text-[11px] text-gray-500 max-w-[280px] truncate" title={l.userAgent}>{l.userAgent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {loading && <div className="text-center py-12 text-gray-500 text-sm">Loading...</div>}
        {!loading && data.items.length === 0 && <div className="text-center py-12 text-gray-400 text-sm">Nothing recorded yet for these filters.</div>}
      </div>

      {data.pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 border border-gray-200 rounded-lg bg-white disabled:opacity-40">Previous</button>
          <span className="text-gray-600">Page {page} of {data.pages} · {data.total} rows</span>
          <button type="button" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 border border-gray-200 rounded-lg bg-white disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
};

export default ActivityLogs;
