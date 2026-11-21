import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FiSearch, FiPhone, FiPhoneCall, FiMail, FiMapPin, FiDownload, FiTag, FiEdit2, FiRefreshCw, FiFilter, FiX,
  FiChevronDown, FiUserCheck, FiUserPlus, FiHeadphones, FiBriefcase, FiUploadCloud
} from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import adminCrmService from '../../../../services/adminCrmService';
import useAdminRole from '../../hooks/useAdminRole';
import TagManagerModal from '../Users/TagManagerModal';
import VendorSupportForm from './VendorSupportForm';

/**
 * The customer-support list for vendors, used by both Signup Vendors and Active Vendors.
 *
 *   segment "signups" — no booking of theirs is completed yet
 *   segment "active"  — at least one is
 *
 * The same screen as Users / Customers, with the columns a vendor needs: the services they offer,
 * whether they are approved, and how many jobs they have done.
 */

const PAGE_SIZE = 20;
const SORTS = [
  { id: 'recent', label: 'Newest first' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'name', label: 'Name A–Z' },
  { id: 'followup', label: 'Next call date' },
  { id: 'priority', label: 'Priority' },
  { id: 'contacted', label: 'Recently called' },
  { id: 'jobs', label: 'Most jobs done' }
];
const FOLLOW_UPS = [
  { id: '', label: 'Any next-call date' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Due today' },
  { id: 'week', label: 'Due this week' },
  { id: 'none', label: 'No date set' }
];
const CALLED = [
  { id: '', label: 'Called any time' },
  { id: 'today', label: 'Called today' },
  { id: 'week', label: 'Called in the last 7 days' },
  { id: 'never', label: 'Never called' }
];
const APPROVAL = {
  approved: 'bg-green-50 text-green-700 border-green-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  suspended: 'bg-red-50 text-red-700 border-red-200'
};
const EMPTY_FILTERS = {
  search: '', zoneId: '', approval: '', priority: '', tags: [], service: '', followUp: '', called: '',
  ivr: '', isActive: '', from: '', to: '', sort: 'recent'
};

const FIELD = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500';
const FILTER_LABEL = 'block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1';

const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '');
// a next call with no time (older ones, and sheet uploads) is stored at midnight UTC: show the day only
const followText = (d) => {
  if (!d) return '';
  const x = new Date(d);
  const dayOnly = x.getUTCHours() === 0 && x.getUTCMinutes() === 0;
  return dayOnly ? shortDate(d) : `${shortDate(d)}, ${x.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
};
const dialHref = (phone) => `tel:+91${String(phone || '').replace(/\D/g, '').slice(-10)}`;
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
const AVATARS = ['bg-emerald-100 text-emerald-700', 'bg-blue-100 text-blue-700', 'bg-purple-100 text-purple-700', 'bg-amber-100 text-amber-700', 'bg-rose-100 text-rose-700', 'bg-cyan-100 text-cyan-700'];
const avatarColor = (id) => { const s = String(id || ''); return AVATARS[(s.charCodeAt(s.length - 1) || 0) % AVATARS.length]; };

const dueText = (date) => {
  if (!date) return null;
  const start = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const diff = Math.round((start(date) - start(new Date())) / 86400000);
  if (diff === 0) return { text: 'Today', cls: 'text-amber-800 bg-amber-100 border-amber-300' };
  if (diff < 0) return { text: `${-diff} day${-diff === 1 ? '' : 's'} overdue`, cls: 'text-red-800 bg-red-100 border-red-300' };
  return { text: `in ${diff} day${diff === 1 ? '' : 's'}`, cls: 'text-gray-700 bg-gray-100 border-gray-300' };
};

const Chip = ({ children, color }) => (
  <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold text-white whitespace-nowrap" style={{ backgroundColor: color || '#2563eb' }}>{children}</span>
);

const VendorLeads = ({ segment }) => {
  const isActive = segment === 'active';
  const permPage = isActive ? 'vendor_active' : 'vendor_signups';
  const { can, canDelete, hasPermission } = useAdminRole();
  const canEdit = can(permPage, 'edit');
  const canExport = can(permPage, 'export');
  const canSeePlan = can('call_plan', 'view');

  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, pages: 1 });
  const [counts, setCounts] = useState({ signups: 0, active: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [debounced, setDebounced] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [zones, setZones] = useState([]);
  const [services, setServices] = useState([]);
  const [labels, setLabels] = useState({ tags: [], priorities: [] });
  const [ivrAgents, setIvrAgents] = useState([]);
  const [expanded, setExpanded] = useState(null);
  const [picked, setPicked] = useState([]);
  const [assigning, setAssigning] = useState(false);
  const [formVendor, setFormVendor] = useState(null);
  const [managingTags, setManagingTags] = useState(false);
  const [sheetOn, setSheetOn] = useState(false);
  useEffect(() => { adminCrmService.sheetStatus().then((r) => setSheetOn(!!(r?.vendorsConfigured ?? r?.configured))).catch(() => {}); }, []);
  const sheetOne = async (v) => {
    try { await adminCrmService.sheetSyncVendor(v._id); toast.success(`${v.name || 'Vendor'} updated in the Google Sheet`); }
    catch (err) { toast(err.message || 'Could not update the Google Sheet', { icon: '❌' }); }
  };
  const sheetAll = async () => {
    if (!window.confirm('Write every vendor to the "Vendors" tab of the Google Sheet now? Rows already there are updated, nothing is deleted. No documents or bank details are sent.')) return;
    try {
      toast.loading('Writing the Google Sheet…', { id: 'vendor-sheet' });
      const r = await adminCrmService.sheetPushAllVendors();
      toast.success(r?.message || 'Google Sheet updated', { id: 'vendor-sheet' });
    } catch (err) { toast(err.message || 'Could not write the Google Sheet', { id: 'vendor-sheet', icon: '❌' }); }
  };
  const [todayLeft, setTodayLeft] = useState(null);

  // typing starts a new search, which always starts at page 1; both are set together so the list is fetched once
  useEffect(() => {
    const t = setTimeout(() => { setDebounced(filters.search); setPage(1); }, 450);
    return () => clearTimeout(t);
  }, [filters.search]);

  const query = useMemo(() => {
    const q = { segment, page, limit: PAGE_SIZE, sort: filters.sort };
    if (debounced.trim()) q.search = debounced.trim();
    ['zoneId', 'approval', 'priority', 'service', 'followUp', 'called', 'ivr', 'isActive', 'from', 'to'].forEach((k) => { if (filters[k]) q[k] = filters[k]; });
    if (filters.tags.length) q.tags = filters.tags.join(',');
    return q;
  }, [segment, page, filters, debounced]);

  const loadLabels = useCallback(async () => {
    try {
      const res = await adminCrmService.tags.list();
      if (res.success) setLabels(res.data);
    } catch { /* the page still works without labels */ }
  }, []);

  // only the newest answer is kept, so quick typing cannot leave an older list on screen
  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++requestRef.current;
    try {
      setLoading(true);
      const [list, stats] = await Promise.all([
        adminCrmService.vendors.list(query),
        adminCrmService.vendors.stats(query).catch(() => null)
      ]);
      if (ticket !== requestRef.current) return;
      if (list.success) { setRows(list.data); setPagination(list.pagination); }
      if (stats?.success) setCounts(stats.data);
    } catch (err) {
      if (ticket === requestRef.current) toast.error(err.message || 'Failed to load the vendors');
    } finally {
      if (ticket === requestRef.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadLabels(); }, [loadLabels]);
  useEffect(() => { setPage(1); setPicked([]); }, [segment]);
  useEffect(() => { setPicked([]); }, [query]);

  useEffect(() => {
    api.get('/admin/zones')
      .then((r) => setZones([r.data?.zones, r.data?.data, r.data].find(Array.isArray) || []))
      .catch(() => setZones([]));
    adminCrmService.zoneServices().then((r) => setServices(r.data || [])).catch(() => setServices([]));
    adminCrmService.ivr.list().then((r) => setIvrAgents(r.data || [])).catch(() => setIvrAgents([]));
  }, []);

  // how many vendors are still to ring today, for the button
  useEffect(() => {
    if (!canSeePlan) return;
    adminCrmService.callPlan.summary().then((r) => setTodayLeft(r.data?.vendor ?? 0)).catch(() => setTodayLeft(null));
  }, [canSeePlan, rows]);

  const activeFilterCount = useMemo(() => {
    const f = filters;
    return ['zoneId', 'approval', 'priority', 'service', 'followUp', 'called', 'ivr', 'isActive', 'from', 'to'].filter((k) => f[k]).length + (f.tags.length ? 1 : 0);
  }, [filters]);

  const setF = (key) => (e) => { setFilters((f) => ({ ...f, [key]: e.target.value })); setPage(1); };
  const patchFilters = (fn) => { setFilters(fn); setPage(1); };

  // Calls go through the IVR: the assigned agent's phone rings first, then the vendor is connected.
  const [callingId, setCallingId] = useState('');
  const call = async (vendor) => {
    if (callingId) return;
    setCallingId(vendor._id);
    try {
      const res = await adminCrmService.vendors.call(vendor._id);
      if (!res.success) throw new Error(res.message || 'Could not start the call');
      toast.success(res.message || 'Call started. Answer on the agent phone first.');
    } catch (err) {
      toast.error(err.message || 'Could not start the call');
      return;
    } finally {
      setCallingId('');
    }
    try {
      await adminCrmService.vendors.markContacted(vendor._id);
      setRows((list) => list.map((r) => (r._id === vendor._id ? { ...r, crm: { ...r.crm, lastContactedAt: new Date().toISOString() } } : r)));
    } catch { /* the call still happened; the stamp is a nicety */ }
  };

  const exportList = async () => {
    try {
      toast.loading('Building the file…', { id: 'vendor-export' });
      await adminCrmService.vendors.exportList({ ...query, page: undefined, limit: undefined });
      toast.success('Downloaded', { id: 'vendor-export' });
    } catch (err) { toast.error(err.message || 'Could not download', { id: 'vendor-export' }); }
  };

  const togglePick = (id) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const allPicked = rows.length > 0 && rows.every((r) => picked.includes(String(r._id)));

  const assignToIvr = async (agentId) => {
    if (!picked.length) return;
    const agent = ivrAgents.find((a) => String(a._id) === String(agentId));
    if (!window.confirm(`Point ${picked.length} vendor(s) at ${agent ? `${agent.name} (${agent.number})` : 'nobody'}?`)) return;
    try {
      setAssigning(true);
      const res = await adminCrmService.ivr.assignVendors(picked, agentId || null);
      if (res.success) { toast.success(res.message); setPicked([]); load(); }
    } catch (err) {
      toast.error(err.message || 'Could not assign them');
    } finally {
      setAssigning(false);
    }
  };

  const SegmentTab = ({ to, icon, label, hint, n, active, show }) => {
    const Icon = icon;
    if (!show) return null;
    return (
      <Link to={to}
        className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 transition-all min-w-[210px] ${active ? 'border-green-600 bg-green-50 shadow-sm' : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'}`}>
        <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${active ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-500'}`}><Icon className="w-5 h-5" /></span>
        <span className="min-w-0">
          <span className="flex items-baseline gap-2">
            <span className={`text-base font-bold ${active ? 'text-green-800' : 'text-gray-800'}`}>{label}</span>
            <span className={`text-lg font-extrabold ${active ? 'text-green-700' : 'text-gray-400'}`}>{n}</span>
          </span>
          <span className="block text-xs text-gray-500 leading-tight">{hint}</span>
        </span>
      </Link>
    );
  };

  const colCount = 8 + (canEdit ? 1 : 0);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 space-y-4">
        <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
          <div className="flex flex-wrap gap-2">
            <SegmentTab to="/admin/vendors/signups" icon={FiUserPlus} label="Signup Vendors" hint="No completed job yet" n={counts.signups} active={!isActive} show={hasPermission('view_vendor_signups')} />
            <SegmentTab to="/admin/vendors/active" icon={FiUserCheck} label="Active Vendors" hint="At least one job done" n={counts.active} active={isActive} show={hasPermission('view_vendor_active')} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSeePlan && (
              <Link to="/admin/users/call-plan?type=vendor"
                className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 shadow-sm">
                <FiPhoneCall className="w-4 h-4" /> Today&apos;s calls
                {todayLeft !== null && <span className="px-1.5 py-0.5 rounded-full bg-white text-green-700 text-xs">{todayLeft}</span>}
              </Link>
            )}
            {canEdit && (
              <button type="button" onClick={() => setManagingTags(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-bold hover:bg-gray-50">
                <FiTag className="w-4 h-4" /> Tags
              </button>
            )}
            {canExport && (
              <button type="button" onClick={exportList} disabled={!pagination.total}
                className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-bold hover:bg-gray-50 disabled:opacity-50">
                <FiDownload className="w-4 h-4" /> Export
              </button>
            )}
            {canExport && sheetOn && (
              <button type="button" onClick={sheetAll} title="Fill the Vendors tab of the Google Sheet"
                className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-bold hover:bg-gray-50">
                <FiUploadCloud className="w-4 h-4" /> Google Sheet
              </button>
            )}
            <button type="button" onClick={load} title="Refresh" aria-label="Refresh"
              className="p-2.5 bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50">
              <FiRefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input value={filters.search} onChange={setF('search')} placeholder="Search by name, business, number, email or note…"
              className="w-full pl-10 pr-9 py-3 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500" />
            {filters.search && (
              <button type="button" onClick={() => setFilters((f) => ({ ...f, search: '' }))} aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700"><FiX className="w-4 h-4" /></button>
            )}
          </div>
          <select value={filters.sort} onChange={setF('sort')} className={`${FIELD} sm:w-52 py-3`}>
            {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <button type="button" onClick={() => setShowFilters((v) => !v)}
            className={`flex items-center justify-center gap-2 px-4 py-3 rounded-lg text-sm font-bold border transition-colors ${activeFilterCount ? 'bg-green-50 border-green-400 text-green-700' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
            <FiFilter className="w-4 h-4" /> Filters
            {activeFilterCount > 0 && <span className="px-1.5 py-0.5 rounded-full bg-green-600 text-white text-xs">{activeFilterCount}</span>}
          </button>
        </div>

        {showFilters && (
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <span className={FILTER_LABEL}>Zone</span>
                <select value={filters.zoneId} onChange={setF('zoneId')} className={FIELD}>
                  <option value="">All zones</option>
                  {zones.map((z) => <option key={z._id} value={z._id}>{z.name}</option>)}
                </select>
              </div>
              <div>
                <span className={FILTER_LABEL}>Approval</span>
                <select value={filters.approval} onChange={setF('approval')} className={FIELD}>
                  <option value="">Any</option>
                  <option value="pending">Pending approval</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
              <div>
                <span className={FILTER_LABEL}>Service</span>
                <select value={filters.service} onChange={setF('service')} className={FIELD}>
                  <option value="">Any service</option>
                  {services.map((s) => <option key={s._id} value={s._id}>{s.title}</option>)}
                </select>
              </div>
              <div>
                <span className={FILTER_LABEL}>Priority</span>
                <select value={filters.priority} onChange={setF('priority')} className={FIELD}>
                  <option value="">Any priority</option>
                  {labels.priorities.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <span className={FILTER_LABEL}>Next call</span>
                <select value={filters.followUp} onChange={setF('followUp')} className={FIELD}>
                  {FOLLOW_UPS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </div>
              <div>
                <span className={FILTER_LABEL}>Calls made</span>
                <select value={filters.called} onChange={setF('called')} className={FIELD}>
                  {CALLED.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <span className={FILTER_LABEL}>Agent number</span>
                <select value={filters.ivr} onChange={setF('ivr')} className={FIELD}>
                  <option value="">Any</option>
                  <option value="none">Not pointed at a number</option>
                  {ivrAgents.map((a) => <option key={a._id} value={a._id}>{a.name} ({a.number})</option>)}
                </select>
              </div>
              <div>
                <span className={FILTER_LABEL}>Account status</span>
                <select value={filters.isActive} onChange={setF('isActive')} className={FIELD}>
                  <option value="">Any status</option>
                  <option value="true">Active only</option>
                  <option value="false">Blocked only</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <span className={FILTER_LABEL}>Joined between</span>
                <div className="flex items-center gap-2">
                  <input type="date" value={filters.from} onChange={setF('from')} title="From" className={FIELD} />
                  <input type="date" value={filters.to} onChange={setF('to')} title="To" className={FIELD} />
                </div>
              </div>
            </div>

            {labels.tags.length > 0 && (
              <div>
                <span className={FILTER_LABEL}>Tags</span>
                <div className="flex flex-wrap items-center gap-2">
                  {labels.tags.map((t) => {
                    const on = filters.tags.includes(String(t._id));
                    return (
                      <button key={t._id} type="button"
                        onClick={() => patchFilters((f) => ({ ...f, tags: on ? f.tags.filter((x) => x !== String(t._id)) : [...f.tags, String(t._id)] }))}
                        className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${on ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}
                        style={on ? { backgroundColor: t.color || '#2563eb' } : undefined}>{t.name}</button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeFilterCount > 0 && (
              <button type="button" onClick={() => patchFilters((f) => ({ ...EMPTY_FILTERS, search: f.search, sort: f.sort }))}
                className="flex items-center gap-1.5 text-sm font-bold text-red-600 hover:underline"><FiX className="w-4 h-4" /> Clear all filters</button>
            )}
          </div>
        )}
      </div>

      {picked.length > 0 && canEdit && (
        <div className="bg-green-600 text-white rounded-xl px-4 py-3 shadow-sm flex flex-wrap items-center gap-3">
          <span className="text-sm font-bold">{picked.length} selected</span>
          <span className="inline-flex items-center gap-2 text-sm"><FiHeadphones className="w-4 h-4" /> Point them at:</span>
          <select defaultValue="" disabled={assigning}
            onChange={(e) => { const v = e.target.value; e.target.value = ''; if (v) assignToIvr(v === 'none' ? '' : v); }}
            className="px-3 py-2 rounded-lg text-sm text-gray-800 font-semibold focus:outline-none">
            <option value="">Choose an agent number…</option>
            {ivrAgents.filter((a) => a.isActive).map((a) => (
              <option key={a._id} value={a._id}>{a.name} ({a.number}){a.zone?.name ? ` · ${a.zone.name}` : ''}</option>
            ))}
          </select>
          {ivrAgents.length === 0 && <span className="text-sm opacity-90">Add an agent number first.</span>}
          <button type="button" onClick={() => setPicked([])} className="ml-auto text-sm font-bold underline">Clear</button>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-gray-100 bg-gray-50 text-xs font-bold text-gray-600 uppercase tracking-wide">
                {canEdit && (
                  <th className="px-5 py-4 w-10">
                    <input type="checkbox" className="w-4 h-4 accent-green-600" checked={allPicked}
                      onChange={() => setPicked(allPicked ? [] : rows.map((r) => String(r._id)))} aria-label="Select everyone on this page" />
                  </th>
                )}
                <th className="px-5 py-4">Vendor</th>
                <th className="px-5 py-4">Phone</th>
                <th className="px-5 py-4">Zone &amp; services</th>
                <th className="px-5 py-4">Labels</th>
                <th className="px-5 py-4" title="When support should ring them again">Next call</th>
                <th className="px-5 py-4">Jobs</th>
                <th className="px-5 py-4">Status</th>
                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={colCount} className="px-5 py-16 text-center text-sm text-gray-500">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={colCount} className="px-5 py-16 text-center">
                  <FiBriefcase className="w-10 h-10 mx-auto text-gray-300" />
                  <p className="mt-3 text-base font-bold text-gray-700">
                    {activeFilterCount || debounced ? 'Nobody matches these filters.' : isActive ? 'No active vendor yet.' : 'No signup vendor.'}
                  </p>
                  {(activeFilterCount > 0 || debounced) && (
                    <button type="button" onClick={() => patchFilters(() => EMPTY_FILTERS)} className="mt-3 text-sm font-bold text-green-700 hover:underline">Clear the filters</button>
                  )}
                </td></tr>
              ) : rows.map((v) => {
                const due = dueText(v.crm.followUpDate);
                const open = expanded === v._id;
                return (
                  <React.Fragment key={v._id}>
                    <tr className={`transition-colors align-top ${picked.includes(String(v._id)) ? 'bg-green-50' : 'hover:bg-green-50/40'}`}>
                      {canEdit && (
                        <td className="px-5 py-4">
                          <input type="checkbox" className="w-4 h-4 accent-green-600" checked={picked.includes(String(v._id))}
                            onChange={() => togglePick(String(v._id))} aria-label={`Select ${v.name}`} />
                        </td>
                      )}
                      <td className="px-5 py-4">
                        <div className="flex items-start gap-3">
                          <span className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-extrabold shrink-0 ${avatarColor(v._id)}`}>{initials(v.businessName || v.name)}</span>
                          <div className="min-w-0">
                            <p className="font-bold text-gray-900 text-sm truncate max-w-[190px]" title={v.businessName || v.name}>{v.businessName || v.name || '—'}</p>
                            {v.businessName && <p className="text-xs text-gray-500 truncate max-w-[190px]">{v.name}</p>}
                            <span className={`inline-block mt-1 px-2 py-0.5 rounded border text-xs font-semibold capitalize ${APPROVAL[v.approvalStatus] || APPROVAL.pending}`}>{v.approvalStatus}</span>
                            {v.email && (
                              <p className="flex items-center gap-1.5 text-xs text-gray-500 mt-1 truncate max-w-[190px]" title={v.email}><FiMail className="w-3.5 h-3.5 shrink-0" />{v.email}</p>
                            )}
                            <p className="text-xs text-gray-400 mt-0.5">Joined {shortDate(v.createdAt)}</p>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <button type="button" onClick={() => call(v)} disabled={callingId === v._id}
                          className="flex items-center gap-2 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 shadow-sm disabled:opacity-60 disabled:cursor-wait">
                          <FiPhoneCall className="w-4 h-4" /> {v.phone}
                        </button>
                        {v.altPhone && (
                          <a href={dialHref(v.altPhone)} className="flex items-center gap-1.5 mt-1.5 text-xs font-medium text-gray-600 hover:text-green-700"><FiPhone className="w-3.5 h-3.5" /> {v.altPhone}</a>
                        )}
                        <p className={`text-xs mt-1 ${v.crm.lastContactedAt ? 'text-gray-500' : 'text-orange-600 font-semibold'}`}
                          title={v.crm.lastContactedAt ? new Date(v.crm.lastContactedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : undefined}>
                          {v.crm.lastContactedAt
                            ? `Called ${new Date(v.crm.lastContactedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}`
                            : 'Never called'}
                        </p>
                        {v.crm.ivr ? (
                          <p className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-700"
                            title={v.crm.ivr.kind === 'call' ? 'The agent number their next call is assigned to' : 'Default agent number: used when their call is planned'}>
                            <FiHeadphones className="w-3 h-3" />
                            {v.crm.ivr.name} ({v.crm.ivr.number})
                            <span className="font-normal text-blue-500">
                              {v.crm.ivr.kind === 'call' && v.crm.ivr.date
                                ? `· call ${new Date(`${v.crm.ivr.date}T12:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' })}`
                                : '· default'}
                            </span>
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-gray-400 italic">No agent number</p>
                        )}
                      </td>

                      <td className="px-5 py-4 max-w-[230px]">
                        {v.zones.length > 0 ? (
                          <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-800"><FiMapPin className="w-4 h-4 text-gray-400 shrink-0" />{v.zones.map((z) => z.name).join(', ')}</p>
                        ) : <p className="text-sm text-gray-400 italic">No zone</p>}
                        {v.services.length > 0 ? (
                          <p className="text-xs text-gray-600 mt-1 line-clamp-2" title={v.services.map((s) => s.title).join(', ')}>{v.services.map((s) => s.title).join(', ')}</p>
                        ) : <p className="text-xs text-gray-400 italic mt-1">No services listed</p>}
                        {v.crm.note && (
                          <button type="button" onClick={() => setExpanded(open ? null : v._id)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline">
                            {open ? 'Hide note' : 'Show note'} <FiChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
                          </button>
                        )}
                      </td>

                      <td className="px-5 py-4 max-w-[190px]">
                        <div className="flex flex-wrap gap-1.5">
                          {v.crm.priority && <Chip color={v.crm.priority.color}>{v.crm.priority.name}</Chip>}
                          {v.crm.tags.map((t) => <Chip key={t._id} color={t.color}>{t.name}</Chip>)}
                          {!v.crm.priority && v.crm.tags.length === 0 && <span className="text-sm text-gray-400 italic">—</span>}
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        {due ? (
                          <>
                            <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold border ${due.cls}`}>{due.text}</span>
                            <p className="text-xs text-gray-500 mt-1">{followText(v.crm.followUpDate)}</p>
                          </>
                        ) : <span className="text-sm text-gray-400 italic">Not set</span>}
                      </td>

                      <td className="px-5 py-4">
                        <p className="text-sm font-bold text-gray-900">{v.stats.completedBookings} completed</p>
                        <p className="text-xs text-gray-600 mt-0.5">{v.stats.totalBookings} total</p>
                        {v.stats.lastBookingAt && <p className="text-xs text-gray-400 mt-0.5">Last {shortDate(v.stats.lastBookingAt)}</p>}
                      </td>

                      <td className="px-5 py-4">
                        <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wide ${v.isActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{v.isActive ? 'Active' : 'Blocked'}</span>
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-1">
                          {canExport && sheetOn && (
                            <button type="button" onClick={() => sheetOne(v)} title="Sync to Google Sheet" aria-label="Sync to Google Sheet"
                              className="p-2 rounded-lg text-green-600 hover:bg-green-50 transition-colors"><FiUploadCloud className="w-4 h-4" /></button>
                          )}
                          {canEdit && (
                            <button type="button" onClick={() => setFormVendor(v)} title="Edit support details" aria-label="Edit support details"
                              className="p-2 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors"><FiEdit2 className="w-4 h-4" /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-blue-50/50">
                        <td colSpan={colCount} className="px-5 py-3 text-sm text-gray-700 whitespace-pre-wrap">
                          <span className="font-bold text-gray-500 uppercase text-xs mr-2">Note</span>{v.crm.note}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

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

      {formVendor && (
        <VendorSupportForm vendor={formVendor} labels={labels} canManageLabels={canEdit} onLabelsChanged={loadLabels}
          onClose={() => setFormVendor(null)} onSaved={() => { setFormVendor(null); load(); }} />
      )}
      {managingTags && (
        <TagManagerModal labels={labels} canDelete={canDelete}
          onChanged={async () => { await loadLabels(); load(); }} onClose={() => setManagingTags(false)} />
      )}
    </div>
  );
};

export default VendorLeads;
