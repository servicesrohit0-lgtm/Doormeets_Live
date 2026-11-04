import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FiSearch, FiPhoneCall, FiEdit2, FiUserPlus, FiUploadCloud, FiArrowRight, FiRefreshCw,
  FiX, FiMapPin, FiClock, FiFileText
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import adminCrmService from '../../../../services/adminCrmService';
import DmyDateInput from './DmyDateInput';

/**
 * Admin > User Management > CRM Logs.
 *
 * Every call support made and every support detail they changed, for everyone, newest first. An admin
 * sees the lines for the people in the zones they manage, going by the zone the person is in today:
 * move someone from Indore to Bhopal and their history moves with them. Somebody with no zone set
 * belongs to no zone admin, so only the Super Admin sees them.
 */

const PAGE_SIZE = 25;

const KIND = {
  call: { label: 'Called', Icon: FiPhoneCall, cls: 'bg-green-100 text-green-700 border-green-200' },
  created: { label: 'Added', Icon: FiUserPlus, cls: 'bg-blue-100 text-blue-700 border-blue-200' },
  imported: { label: 'Excel import', Icon: FiUploadCloud, cls: 'bg-amber-100 text-amber-700 border-amber-200' },
  updated: { label: 'Details changed', Icon: FiEdit2, cls: 'bg-gray-100 text-gray-600 border-gray-200' }
};
const KIND_OPTIONS = [
  { id: '', label: 'Everything' },
  { id: 'call', label: 'Calls only' },
  { id: 'updated', label: 'Detail changes' },
  { id: 'created', label: 'People added' },
  { id: 'imported', label: 'Excel imports' }
];

const FIELD = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500';
const LABEL = 'block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1';
const EMPTY = { search: '', kind: '', type: '', zoneId: '', adminId: '', from: '', to: '' };

const when = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';

const Value = ({ text, old }) => (
  text
    ? <span className={old ? 'line-through text-gray-400' : 'font-semibold text-gray-900'}>{text}</span>
    : <span className="italic text-gray-400">nothing</span>
);

const CrmLogs = () => {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(EMPTY);
  const [debounced, setDebounced] = useState('');
  const [zones, setZones] = useState([]);
  const [admins, setAdmins] = useState([]);

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(filters.search); setPage(1); }, 450);
    return () => clearTimeout(t);
  }, [filters.search]);

  const query = useMemo(() => {
    const q = { page, limit: PAGE_SIZE };
    if (debounced.trim()) q.search = debounced.trim();
    if (filters.kind) q.kind = filters.kind;
    if (filters.type) q.type = filters.type;
    if (filters.zoneId) q.zoneId = filters.zoneId;
    if (filters.adminId) q.adminId = filters.adminId;
    if (filters.from) q.from = filters.from;
    if (filters.to) q.to = filters.to;
    return q;
  }, [page, filters, debounced]);

  // only the newest answer is kept, so quick typing cannot leave an older list on screen
  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++requestRef.current;
    try {
      setLoading(true);
      const res = await adminCrmService.logs(query);
      if (ticket !== requestRef.current) return;
      if (res.success) { setRows(res.data); setPagination(res.pagination); }
    } catch (err) {
      if (ticket === requestRef.current) toast.error(err.message || 'Failed to load the logs');
    } finally {
      if (ticket === requestRef.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    api.get('/admin/zones')
      .then((r) => setZones([r.data?.zones, r.data?.data, r.data].find(Array.isArray) || []))
      .catch(() => setZones([]));
    adminCrmService.logAdmins().then((r) => setAdmins(r.data || [])).catch(() => setAdmins([]));
  }, []);

  const setF = (key) => (e) => { setFilters((f) => ({ ...f, [key]: e.target.value })); setPage(1); };
  const activeFilters = [filters.kind, filters.type, filters.zoneId, filters.adminId, filters.from, filters.to].filter(Boolean).length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input value={filters.search} onChange={setF('search')} placeholder="Search by person, number, admin or what changed…"
              className="w-full pl-10 pr-9 py-3 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500" />
            {filters.search && (
              <button type="button" onClick={() => setFilters((f) => ({ ...f, search: '' }))} aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700"><FiX className="w-4 h-4" /></button>
            )}
          </div>
          <button type="button" onClick={load} title="Refresh" aria-label="Refresh"
            className="p-2.5 bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50">
            <FiRefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <span className={LABEL}>About</span>
            <select value={filters.type} onChange={setF('type')} className={FIELD}>
              <option value="">Users and vendors</option>
              <option value="user">Users only</option>
              <option value="vendor">Vendors only</option>
            </select>
          </div>
          <div>
            <span className={LABEL}>What happened</span>
            <select value={filters.kind} onChange={setF('kind')} className={FIELD}>
              {KIND_OPTIONS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </div>
          <div>
            <span className={LABEL}>Zone</span>
            <select value={filters.zoneId} onChange={setF('zoneId')} className={FIELD}>
              <option value="">All my zones</option>
              {zones.map((z) => <option key={z._id} value={z._id}>{z.name}</option>)}
            </select>
          </div>
          <div>
            <span className={LABEL}>Done by</span>
            <select value={filters.adminId} onChange={setF('adminId')} className={FIELD}>
              <option value="">Anyone</option>
              {admins.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <span className={LABEL}>From</span>
            <DmyDateInput value={filters.from} onChange={setF('from')} className={FIELD} />
          </div>
          <div>
            <span className={LABEL}>To</span>
            <DmyDateInput value={filters.to} onChange={setF('to')} className={FIELD} />
          </div>
        </div>

        {(activeFilters > 0 || debounced) && (
          <button type="button" onClick={() => { setFilters(EMPTY); setPage(1); }}
            className="flex items-center gap-1.5 text-sm font-bold text-red-600 hover:underline">
            <FiX className="w-4 h-4" /> Clear filters
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        {loading ? (
          <p className="px-5 py-16 text-center text-sm text-gray-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <FiFileText className="w-10 h-10 mx-auto text-gray-300" />
            <p className="mt-3 text-base font-bold text-gray-700">
              {activeFilters || debounced ? 'Nothing matches these filters.' : 'No calls or changes logged yet.'}
            </p>
            <p className="text-sm text-gray-500 mt-1">
              {activeFilters || debounced
                ? 'Try a wider date range.'
                : 'Calls made and details saved on the Users page will show up here.'}
            </p>
          </div>
        ) : (
          <ol className="divide-y divide-gray-100">
            {rows.map((r) => {
              const k = KIND[r.kind] || KIND.updated;
              return (
                <li key={r._id} className="px-5 py-4 hover:bg-green-50/40 transition-colors">
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center text-sm font-extrabold shrink-0">
                      {initials(r.person.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="text-sm font-bold text-gray-900">{r.person.name || '—'}</span>
                        <span className={`px-2 py-0.5 rounded text-xs font-bold ${r.type === 'vendor' ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{r.type === 'vendor' ? 'Vendor' : 'User'}</span>
                        <span className="text-sm text-gray-500">{r.person.phone}</span>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-bold ${k.cls}`}>
                          <k.Icon className="w-3 h-3" />{k.label}
                        </span>
                        {r.zone && (
                          <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                            <FiMapPin className="w-3 h-3" />{r.zone}
                          </span>
                        )}
                      </div>

                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 mt-1">
                        <FiClock className="w-3 h-3" />{when(r.at)}
                        <span className="text-gray-400">by {r.by}</span>
                        {r.calledAt && Math.abs(new Date(r.calledAt) - new Date(r.at)) > 120000 && (
                          <span className="text-gray-400">· call itself was {when(r.calledAt)}</span>
                        )}
                      </p>

                      {r.changes.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {r.changes.map((c, i) => (
                            <li key={i} className="text-sm text-gray-700 flex flex-wrap items-baseline gap-1.5">
                              <span className="font-bold text-gray-500 text-xs uppercase tracking-wide">{c.label}</span>
                              <Value text={c.from} old />
                              <FiArrowRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              <Value text={c.to} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {!loading && rows.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-4 border-t border-gray-100 bg-gray-50/60">
            <p className="text-sm text-gray-600">
              Showing <b className="text-gray-900">{(pagination.page - 1) * PAGE_SIZE + 1}–{(pagination.page - 1) * PAGE_SIZE + rows.length}</b> of <b className="text-gray-900">{pagination.total}</b>
            </p>
            <div className="flex items-center gap-2">
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
                className="px-4 py-2 border border-gray-200 bg-white rounded-lg text-sm font-bold text-gray-700 disabled:opacity-40 hover:bg-gray-50">Previous</button>
              <span className="text-sm text-gray-600 px-2">Page <b className="text-gray-900">{pagination.page}</b> of {pagination.pages}</span>
              <button onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))} disabled={page >= pagination.pages}
                className="px-4 py-2 border border-gray-200 bg-white rounded-lg text-sm font-bold text-gray-700 disabled:opacity-40 hover:bg-gray-50">Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CrmLogs;
