import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FiSearch, FiPhone, FiPhoneCall, FiMail, FiMapPin, FiPlus, FiUploadCloud, FiDownload, FiTag,
  FiEdit2, FiTrash2, FiSlash, FiCheck, FiCreditCard, FiRefreshCw, FiFilter, FiX, FiUser,
  FiChevronDown, FiUsers, FiUserCheck, FiHeadphones
} from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import adminCrmService from '../../../../services/adminCrmService';
import { adminUserService } from '../../../../services/adminUserService';
import useAdminRole from '../../hooks/useAdminRole';
import EditUserModal from './EditUserModal';
import AdjustUserWalletModal from './AdjustUserWalletModal';
import PersonFormModal from './PersonFormModal';
import BulkImportModal from './BulkImportModal';
import TagManagerModal from './TagManagerModal';
import DmyDateInput from './DmyDateInput';

/**
 * The customer-support list, used by both Admin > Users and Admin > Customers.
 *
 *   segment "users"     — nobody has finished a job for them yet
 *   segment "customers" — at least one of their bookings is completed
 *
 * The two pages are the same table with a different segment, so support learns one screen.
 */

const PAGE_SIZE_OPTIONS = [20, 30, 40, 50, 100, 200];
const DEFAULT_PAGE_SIZE = 20;
const SOURCE = {
  app: { label: 'Signed up', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  admin: { label: 'Added by admin', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  import: { label: 'Excel import', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
};
const SORTS = [
  { id: 'recent', label: 'Newest first' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'name', label: 'Name A–Z' },
  { id: 'followup', label: 'Next call date' },
  { id: 'priority', label: 'Priority' },
  { id: 'contacted', label: 'Recently called' },
  { id: 'bookings', label: 'Most bookings' },
  { id: 'spent', label: 'Highest spend' }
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
  { id: 'today', label: "Called today" },
  { id: 'week', label: 'Called in the last 7 days' },
  { id: 'never', label: 'Never called' }
];

const EMPTY_FILTERS = {
  search: '', zoneId: '', priority: '', leadSource: '', tags: [], service: '', followUp: '',
  isActive: '', source: '', called: '', from: '', to: '', sort: 'recent'
};

const FIELD = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500';
const FILTER_LABEL = 'block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1';

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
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
const AVATAR_COLORS = ['bg-emerald-100 text-emerald-700', 'bg-blue-100 text-blue-700', 'bg-purple-100 text-purple-700',
  'bg-amber-100 text-amber-700', 'bg-rose-100 text-rose-700', 'bg-cyan-100 text-cyan-700'];
const avatarColor = (id) => {
  const s = String(id || '');
  return AVATAR_COLORS[(s.charCodeAt(s.length - 1) || 0) % AVATAR_COLORS.length];
};

/** "3 days overdue" / "Today" / "in 5 days", so support can see the urgency at a glance. */
const dueText = (date) => {
  if (!date) return null;
  const day = 24 * 3600 * 1000;
  const start = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const diff = Math.round((start(date) - start(new Date())) / day);
  if (diff === 0) return { text: 'Today', cls: 'text-amber-800 bg-amber-100 border-amber-300' };
  if (diff < 0) return { text: `${-diff} day${-diff === 1 ? '' : 's'} overdue`, cls: 'text-red-800 bg-red-100 border-red-300' };
  return { text: `in ${diff} day${diff === 1 ? '' : 's'}`, cls: 'text-gray-700 bg-gray-100 border-gray-300' };
};

const Chip = ({ children, color }) => (
  <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold text-white whitespace-nowrap"
    style={{ backgroundColor: color || '#2563eb' }}>{children}</span>
);

const PeopleList = ({ segment }) => {
  const isCustomers = segment === 'customers';
  // The support layer — call tracking, tags, priority, requirement, call-back — belongs to the Users
  // list, where there is still something to win. Customers is the plain record of who bought what.
  const showSupport = !isCustomers;
  const permPage = isCustomers ? 'users_customers' : 'users_all';
  const { can, canDelete, isSuperAdmin } = useAdminRole();
  const canCreate = can('users_all', 'create');
  const canEdit = can(permPage, 'edit');
  const canSuspend = can(permPage, 'suspend');
  const canWallet = can(permPage, 'process');
  const canExport = can(permPage, 'export');
  const canSeePlan = can('call_plan', 'view');

  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, pages: 1 });
  const [counts, setCounts] = useState({ users: 0, customers: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    try {
      const saved = parseInt(localStorage.getItem('admin_crm_page_size'), 10);
      if (saved && saved >= 1 && saved <= 200) return saved;
    } catch {}
    return DEFAULT_PAGE_SIZE;
  });
  const [isCustomSize, setIsCustomSize] = useState(() => !PAGE_SIZE_OPTIONS.includes(pageSize));

  const handlePageSizeChange = (newSize) => {
    const val = Math.min(200, Math.max(1, parseInt(newSize, 10) || DEFAULT_PAGE_SIZE));
    setPageSize(val);
    setPage(1);
    try {
      localStorage.setItem('admin_crm_page_size', String(val));
    } catch {}
  };

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [debounced, setDebounced] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [zones, setZones] = useState([]);
  const [services, setServices] = useState([]);
  const [labels, setLabels] = useState({ tags: [], priorities: [], sources: [] });
  const [expanded, setExpanded] = useState(null);
  const [picked, setPicked] = useState([]);       // people ticked for a bulk action
  const [ivrAgents, setIvrAgents] = useState([]);
  const [assigning, setAssigning] = useState(false);
  const [todayLeft, setTodayLeft] = useState(null); // users still to ring today

  // modals
  const [formPerson, setFormPerson] = useState(null); // {} = add, person = edit
  const [profilePerson, setProfilePerson] = useState(null);
  const [walletPerson, setWalletPerson] = useState(null);
  const [importing, setImporting] = useState(false);
  const [managingTags, setManagingTags] = useState(false);
  const [exportMenu, setExportMenu] = useState(false);
  const [sheetOn, setSheetOn] = useState(false);
  useEffect(() => { adminCrmService.sheetStatus().then((r) => setSheetOn(!!r?.configured)).catch(() => {}); }, []);

  // Typing starts a new search, which always starts at page 1. Both are set together so the list is
  // fetched once, for the right page — asking for "page 5 of the new search" first showed an empty table.
  useEffect(() => {
    const t = setTimeout(() => { setDebounced(filters.search); setPage(1); }, 450);
    return () => clearTimeout(t);
  }, [filters.search]);

  const query = useMemo(() => {
    const q = { segment, page, limit: pageSize, sort: filters.sort };
    if (debounced.trim()) q.search = debounced.trim();
    if (filters.zoneId) q.zoneId = filters.zoneId;
    if (filters.priority) q.priority = filters.priority;
    if (filters.leadSource) q.leadSource = filters.leadSource;
    if (filters.tags.length) q.tags = filters.tags.join(',');
    if (filters.service) q.service = filters.service;
    if (filters.followUp) q.followUp = filters.followUp;
    if (filters.isActive) q.isActive = filters.isActive;
    if (filters.source) q.source = filters.source;
    if (filters.called) q.called = filters.called;
    if (filters.from) q.from = filters.from;
    if (filters.to) q.to = filters.to;
    return q;
  }, [segment, page, pageSize, filters, debounced]);

  const loadLabels = useCallback(async () => {
    try {
      const res = await adminCrmService.tags.list();
      if (res.success) setLabels(res.data);
    } catch { /* the page still works without labels */ }
  }, []);

  // While typing, several requests are in the air at once. Without this guard a slow earlier answer
  // can land last and replace the right list, which looks exactly like "search is not working".
  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++requestRef.current;
    try {
      setLoading(true);
      const [list, stats] = await Promise.all([
        adminCrmService.list(query),
        adminCrmService.stats(query).catch(() => null)
      ]);
      if (ticket !== requestRef.current) return; // a newer search has already answered
      if (list.success) { setRows(list.data); setPagination(list.pagination); }
      if (stats?.success) setCounts(stats.data);
    } catch (err) {
      if (ticket === requestRef.current) toast.error(err.message || 'Failed to load the list');
    } finally {
      if (ticket === requestRef.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadLabels(); }, [loadLabels]);
  useEffect(() => { setPage(1); }, [segment]);

  useEffect(() => {
    // the zones endpoint answers { success, count, zones }; others in this app use { data }
    api.get('/admin/zones')
      .then((r) => setZones([r.data?.zones, r.data?.data, r.data].find(Array.isArray) || []))
      .catch(() => setZones([]));
    adminCrmService.zoneServices().then((r) => setServices(r.data || [])).catch(() => setServices([]));
    adminCrmService.ivr.list().then((r) => setIvrAgents(r.data || [])).catch(() => setIvrAgents([]));
  }, []);

  // how many users are still to ring today, for the Today's calls button
  useEffect(() => {
    if (!canSeePlan || !showSupport) return;
    adminCrmService.callPlan.summary().then((r) => setTodayLeft(r.data?.user ?? 0)).catch(() => setTodayLeft(null));
  }, [canSeePlan, showSupport, rows]);

  // a new page or a new search means the old ticks no longer point at what is on screen
  useEffect(() => { setPicked([]); }, [query]);

  const togglePick = (id) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const allOnPagePicked = rows.length > 0 && rows.every((r) => picked.includes(String(r._id)));
  const togglePage = () => setPicked(allOnPagePicked ? [] : rows.map((r) => String(r._id)));

  /** Point everyone ticked at one IVR number, or clear the number from them. */
  const assignToIvr = async (agentId) => {
    if (!picked.length) return;
    const agent = ivrAgents.find((a) => String(a._id) === String(agentId));
    const what = agent ? `${agent.name} (${agent.number})` : 'nobody';
    if (!window.confirm(`Point ${picked.length} person(s) at ${what}?`)) return;
    try {
      setAssigning(true);
      const res = await adminCrmService.ivr.assign(picked, agentId || null);
      if (res.success) { toast.success(res.message); setPicked([]); load(); }
    } catch (err) {
      toast.error(err.message || 'Could not assign them');
    } finally {
      setAssigning(false);
    }
  };

  const activeFilterCount = useMemo(() => {
    const f = filters;
    return [f.zoneId, f.priority, f.leadSource, f.service, f.followUp, f.isActive, f.source, f.called, f.from, f.to].filter(Boolean).length
      + (f.tags.length ? 1 : 0);
  }, [filters]);

  const setF = (key) => (e) => { setFilters((f) => ({ ...f, [key]: e.target.value })); setPage(1); };
  const patchFilters = (fn) => { setFilters(fn); setPage(1); };

  // Calls go through the IVR: the assigned agent's phone rings first, then the customer is connected.
  const [callingId, setCallingId] = useState('');
  const call = async (person) => {
    if (callingId) return;
    setCallingId(person._id);
    try {
      const res = await adminCrmService.callPerson(person._id);
      if (!res.success) throw new Error(res.message || 'Could not start the call');
      toast.success(res.message || 'Call started. Answer on the agent phone first.');
    } catch (err) {
      toast.error(err.message || 'Could not start the call');
      return;
    } finally {
      setCallingId('');
    }
    try {
      await adminCrmService.markContacted(person._id);
      setRows((list) => list.map((r) => (r._id === person._id ? { ...r, crm: { ...r.crm, lastContactedAt: new Date().toISOString() } } : r)));
    } catch { /* the call still happened; the stamp is a nicety */ }
  };

  const toggleStatus = async (person) => {
    if (!window.confirm(`${person.isActive ? 'Block' : 'Activate'} ${person.name}?`)) return;
    try {
      const res = await adminUserService.toggleUserStatus(person._id, !person.isActive);
      if (res.success) {
        toast.success(res.message);
        setRows((list) => list.map((r) => (r._id === person._id ? { ...r, isActive: !person.isActive } : r)));
      }
    } catch (err) { toast.error(err.message || 'Could not change the status'); }
  };

  const remove = async (person) => {
    if (!window.confirm(`Delete ${person.name}? This cannot be undone.`)) return;
    try {
      const res = await adminUserService.deleteUser(person._id);
      if (res.success) { toast.success(res.message); load(); }
    } catch (err) { toast.error(err.message || 'Could not delete'); }
  };

  const exportList = async (mode) => {
    setExportMenu(false);
    try {
      toast.loading('Building the file…', { id: 'crm-export' });
      const r = await adminCrmService.exportList({ ...query, page: undefined, limit: undefined, mode });
      if (mode === 'latest' && r?.rows === 0) toast.success('Nothing new: no one was added or changed since the last export.', { id: 'crm-export' });
      else toast.success(mode === 'latest' ? `Downloaded ${r?.rows ?? ''} new / changed`.trim() : 'Downloaded', { id: 'crm-export' });
      if (mode === 'latest') load();
    } catch (err) { toast.error(err.message || 'Could not download', { id: 'crm-export' }); }
  };
  // count everyone on screen as already shared (e.g. a sheet you sent before this feature existed)
  const markListShared = async () => {
    setExportMenu(false);
    if (!window.confirm('Mark everyone in this list as already shared? The Latest info export will then only have people added or changed from now on.')) return;
    try {
      const r = await adminCrmService.markExported({ ...query, page: undefined, limit: undefined });
      toast.success(r?.message || 'Marked'); load();
    } catch (err) { toast.error(err.message || 'Could not mark the list'); }
  };
  const sheetOne = async (person) => {
    try { await adminCrmService.sheetSync(person._id); toast.success(`${person.name} updated in the Google Sheet`); }
    catch (err) { toast.error(err.message || 'Could not update the Google Sheet'); }
  };
  const sheetAll = async () => {
    setExportMenu(false);
    if (!window.confirm('Write every user and customer to the Google Sheet now? Rows already there are updated, nothing is deleted.')) return;
    try {
      toast.loading('Writing the Google Sheet…', { id: 'crm-sheet' });
      const r = await adminCrmService.sheetPushAll();
      toast.success(r?.message || 'Google Sheet updated', { id: 'crm-sheet' });
    } catch (err) { toast.error(err.message || 'Could not write the Google Sheet', { id: 'crm-sheet' }); }
  };
  const syncOne = async (person) => {
    try { await adminCrmService.sync(person._id); toast.success(`${person.name} will be in the next Latest info export`); load(); }
    catch (err) { toast.error(err.message || 'Could not sync'); }
  };

  const SegmentTab = ({ to, icon, label, hint, n, active }) => {
    const Icon = icon;
    return (
    <Link to={to}
      className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 transition-all min-w-[210px] ${active
        ? 'border-green-600 bg-green-50 shadow-sm'
        : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'}`}>
      <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${active ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
        <Icon className="w-5 h-5" />
      </span>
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

  const Action = ({ onClick, title, icon, tone }) => {
    const Icon = icon;
    return (
      <button type="button" onClick={onClick} title={title} aria-label={title}
        className={`p-2 rounded-lg transition-colors ${tone}`}>
        <Icon className="w-4 h-4" />
      </button>
    );
  };

  const colCount = (isCustomers ? 5 : 7) + (showSupport && canEdit ? 1 : 0);

  return (
    <div className="space-y-4">
      {/* which list, and what to do with it */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 space-y-4">
        <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
          <div className="flex flex-wrap gap-2">
            <SegmentTab to="/admin/users/all" icon={FiUsers} label="Users" hint="No completed job yet" n={counts.users} active={!isCustomers} />
            <SegmentTab to="/admin/users/customers" icon={FiUserCheck} label="Customers" hint="At least one job done" n={counts.customers} active={isCustomers} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canCreate && !isCustomers && (
              <>
                <button type="button" onClick={() => setFormPerson({})}
                  className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 shadow-sm">
                  <FiPlus className="w-4 h-4" /> Add user
                </button>
                <button type="button" onClick={() => setImporting(true)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-bold hover:bg-gray-50">
                  <FiUploadCloud className="w-4 h-4" /> Bulk upload
                </button>
              </>
            )}
            {canEdit && showSupport && (
              <button type="button" onClick={() => setManagingTags(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-bold hover:bg-gray-50">
                <FiTag className="w-4 h-4" /> Tags
              </button>
            )}
            {canExport && (
              <div className="relative">
                <button type="button" onClick={() => setExportMenu((v) => !v)} disabled={!pagination.total}
                  className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-bold hover:bg-gray-50 disabled:opacity-50">
                  <FiDownload className="w-4 h-4" /> Export <FiChevronDown className="w-4 h-4" />
                </button>
                {exportMenu && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setExportMenu(false)} />
                    <div className="absolute right-0 z-40 mt-2 w-72 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg">
                      <button type="button" onClick={() => exportList('latest')} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-gray-50">
                        <span className="block text-sm font-bold text-gray-900">Latest info</span>
                        <span className="block text-xs text-gray-500">Only people added or changed since the last export</span>
                      </button>
                      <button type="button" onClick={() => exportList('all')} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-gray-50">
                        <span className="block text-sm font-bold text-gray-900">Export all</span>
                        <span className="block text-xs text-gray-500">Everyone in this list</span>
                      </button>
                      <div className="my-1 border-t border-gray-100" />
                      {sheetOn && (
                        <button type="button" onClick={sheetAll} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-gray-50">
                          <span className="block text-sm font-bold text-gray-900">Push everyone to Google Sheet</span>
                          <span className="block text-xs text-gray-500">Fills the sheet (Type: User / Customer)</span>
                        </button>
                      )}
                      <button type="button" onClick={markListShared} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-gray-50">
                        <span className="block text-sm font-bold text-gray-700">Mark this list as already shared</span>
                        <span className="block text-xs text-gray-500">Start fresh: Latest info then has only new changes</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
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
            <input value={filters.search} onChange={setF('search')} placeholder="Search by name, number, email or note…"
              className="w-full pl-10 pr-9 py-3 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500" />
            {filters.search && (
              <button type="button" onClick={() => setFilters((f) => ({ ...f, search: '' }))} aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700">
                <FiX className="w-4 h-4" />
              </button>
            )}
          </div>
          <select value={filters.sort} onChange={setF('sort')} className={`${FIELD} sm:w-52 py-3`}>
            {SORTS.filter((s) => isCustomers || !['bookings', 'spent'].includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <div className="flex items-center gap-1.5">
            <select
              value={PAGE_SIZE_OPTIONS.includes(pageSize) && !isCustomSize ? pageSize : 'custom'}
              onChange={(e) => {
                if (e.target.value === 'custom') {
                  setIsCustomSize(true);
                } else {
                  setIsCustomSize(false);
                  handlePageSizeChange(e.target.value);
                }
              }}
              className={`${FIELD} sm:w-36 py-3 font-semibold cursor-pointer`}
              title="Items per page"
            >
              <option value={20}>20 per page</option>
              <option value={30}>30 per page</option>
              <option value={40}>40 per page</option>
              <option value={50}>50 per page</option>
              <option value={100}>100 per page</option>
              <option value={200}>200 per page</option>
              <option value="custom">Custom qty...</option>
            </select>
            {isCustomSize && (
              <input
                type="number"
                min="1"
                max="200"
                placeholder="Qty"
                defaultValue={pageSize}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handlePageSizeChange(e.target.value);
                }}
                onBlur={(e) => handlePageSizeChange(e.target.value)}
                className="w-20 px-2 py-3 bg-white border border-gray-200 rounded-lg text-sm font-bold text-gray-700 text-center focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500 shadow-sm"
                title="Type number (1-200) and press Enter"
              />
            )}
          </div>
          {showSupport && canSeePlan && (
            <Link to="/admin/users/call-plan" title="Who is still to be called today"
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg text-sm font-bold border transition-colors whitespace-nowrap bg-green-600 border-green-600 text-white hover:bg-green-700">
              <FiPhoneCall className="w-4 h-4" /> Today&apos;s calls
              {todayLeft !== null && <span className="px-1.5 py-0.5 rounded-full bg-white text-green-700 text-xs">{todayLeft}</span>}
            </Link>
          )}
          <button type="button" onClick={() => setShowFilters((v) => !v)}
            className={`flex items-center justify-center gap-2 px-4 py-3 rounded-lg text-sm font-bold border transition-colors ${activeFilterCount ? 'bg-green-50 border-green-400 text-green-700' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
            <FiFilter className="w-4 h-4" /> Filters
            {activeFilterCount > 0 && <span className="px-1.5 py-0.5 rounded-full bg-green-600 text-white text-xs">{activeFilterCount}</span>}
          </button>
        </div>

        {showFilters && (
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {showSupport && (
                <>
                  <div>
                    <span className={FILTER_LABEL}>Zone</span>
                    <select value={filters.zoneId} onChange={setF('zoneId')} className={FIELD}>
                      <option value="">All zones</option>
                      <option value="none">No zone assigned</option>
                      {zones.map((z) => <option key={z._id} value={z._id}>{z.name}</option>)}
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
                    <span className={FILTER_LABEL}>Source</span>
                    <select value={filters.leadSource} onChange={setF('leadSource')} className={FIELD}>
                      <option value="">Any source</option>
                      {(labels.sources || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <span className={FILTER_LABEL}>Service requirement</span>
                    <select value={filters.service} onChange={setF('service')} className={FIELD}>
                      <option value="">Any service</option>
                      {services.map((s) => ((s.subServices || []).length === 0
                        ? <option key={s._id} value={s._id}>{s.title}</option>
                        : (
                          <optgroup key={s._id} label={s.title}>
                            <option value={s._id}>{s.title} — all</option>
                            {s.subServices.map((sub) => <option key={sub._id} value={sub._id}>{sub.title}</option>)}
                          </optgroup>
                        )))}
                    </select>
                  </div>
                  <div>
                        <span className={FILTER_LABEL}>Next call</span>
                    <select value={filters.followUp} onChange={setF('followUp')} className={FIELD}>
                      {FOLLOW_UPS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </select>
                  </div>
                </>
              )}
              <div>
                <span className={FILTER_LABEL}>Account status</span>
                <select value={filters.isActive} onChange={setF('isActive')} className={FIELD}>
                  <option value="">Any status</option>
                  <option value="true">Active only</option>
                  <option value="false">Blocked only</option>
                </select>
              </div>
              {showSupport && (
                <div>
                  <span className={FILTER_LABEL}>How they were added</span>
                  <select value={filters.source} onChange={setF('source')} className={FIELD}>
                    <option value="">Any way</option>
                    <option value="app">Signed up themselves</option>
                    <option value="admin">Added by admin</option>
                    <option value="import">Excel import</option>
                  </select>
                </div>
              )}
              <div>
                <span className={FILTER_LABEL}>Added between</span>
                <div className="flex items-center gap-2">
                  <DmyDateInput value={filters.from} onChange={setF('from')} title="From" className={FIELD} />
                  <DmyDateInput value={filters.to} onChange={setF('to')} title="To" className={FIELD} />
                </div>
              </div>
              {showSupport && (
                <div>
                  <span className={FILTER_LABEL}>Calls made</span>
                  <select value={filters.called} onChange={setF('called')} className={FIELD}>
                    {CALLED.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </div>
              )}
            </div>

            {showSupport && labels.tags.length > 0 && (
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
                className="flex items-center gap-1.5 text-sm font-bold text-red-600 hover:underline">
                <FiX className="w-4 h-4" /> Clear all filters
              </button>
            )}
          </div>
        )}
      </div>

      {showSupport && picked.length > 0 && canEdit && (
        <div className="bg-green-600 text-white rounded-xl px-4 py-3 shadow-sm flex flex-wrap items-center gap-3">
          <span className="text-sm font-bold">{picked.length} selected</span>
          <span className="inline-flex items-center gap-2 text-sm">
            <FiHeadphones className="w-4 h-4" /> Point them at:
          </span>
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

      {/* the list */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-gray-100 bg-gray-50 text-xs font-bold text-gray-600 uppercase tracking-wide">
                {showSupport && canEdit && (
                  <th className="px-5 py-4 w-10">
                    <input type="checkbox" className="w-4 h-4 accent-green-600" checked={allOnPagePicked}
                      onChange={togglePage} aria-label="Select everyone on this page" />
                  </th>
                )}
                <th className="px-5 py-4">Person</th>
                <th className="px-5 py-4">Phone</th>
                {showSupport && <th className="px-5 py-4">Zone &amp; requirement</th>}
                {showSupport && <th className="px-5 py-4">Labels</th>}
                {showSupport && <th className="px-5 py-4" title="When support should ring them again">Next call</th>}
                {isCustomers && <th className="px-5 py-4">Bookings</th>}
                <th className="px-5 py-4">Status</th>
                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={colCount} className="px-5 py-16 text-center text-sm text-gray-500">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={colCount} className="px-5 py-16 text-center">
                  <FiUser className="w-10 h-10 mx-auto text-gray-300" />
                  <p className="mt-3 text-base font-bold text-gray-700">
                    {activeFilterCount || debounced ? 'Nobody matches these filters.' : isCustomers ? 'No customer yet.' : 'No user yet.'}
                  </p>
                  {!isCustomers && canCreate && !activeFilterCount && !debounced && (
                    <p className="text-sm text-gray-500 mt-1">Use “Add user” or “Bulk upload” to build the call list.</p>
                  )}
                  {(activeFilterCount > 0 || debounced) && (
                    <button type="button" onClick={() => patchFilters(() => EMPTY_FILTERS)} className="mt-3 text-sm font-bold text-green-700 hover:underline">
                      Clear the filters
                    </button>
                  )}
                </td></tr>
              ) : rows.map((p) => {
                const due = dueText(p.crm.followUpDate);
                const src = SOURCE[p.crm.source] || SOURCE.app;
                const open = expanded === p._id;
                return (
                  <React.Fragment key={p._id}>
                    <tr className={`transition-colors align-top ${picked.includes(String(p._id)) ? 'bg-green-50' : 'hover:bg-green-50/40'}`}>
                      {showSupport && canEdit && (
                        <td className="px-5 py-4">
                          <input type="checkbox" className="w-4 h-4 accent-green-600" checked={picked.includes(String(p._id))}
                            onChange={() => togglePick(String(p._id))} aria-label={`Select ${p.name}`} />
                        </td>
                      )}
                      <td className="px-5 py-4">
                        <div className="flex items-start gap-3">
                          <span className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-extrabold shrink-0 ${avatarColor(p._id)}`}>
                            {initials(p.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="font-bold text-gray-900 text-sm truncate max-w-[190px]" title={p.name}>{p.name || '—'}</p>
                            {showSupport && <span className={`inline-block mt-1 px-2 py-0.5 rounded border text-xs font-semibold ${src.cls}`}>{src.label}</span>}
                            {p.email && (
                              <p className="flex items-center gap-1.5 text-xs text-gray-500 mt-1 truncate max-w-[190px]" title={p.email}>
                                <FiMail className="w-3.5 h-3.5 shrink-0" />{p.email}
                              </p>
                            )}
                            <p className="text-xs text-gray-400 mt-0.5">Joined {shortDate(p.createdAt)}</p>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        {showSupport ? (
                          <>
                            <button type="button" onClick={() => call(p)} disabled={callingId === p._id}
                              className="flex items-center gap-2 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 shadow-sm disabled:opacity-60 disabled:cursor-wait">
                              <FiPhoneCall className="w-4 h-4" /> {p.phone}
                            </button>
                            {p.crm.altPhone && (
                              <a href={dialHref(p.crm.altPhone)} className="flex items-center gap-1.5 mt-1.5 text-xs font-medium text-gray-600 hover:text-green-700">
                                <FiPhone className="w-3.5 h-3.5" /> {p.crm.altPhone}
                              </a>
                            )}
                            <p className={`text-xs mt-1 ${p.crm.lastContactedAt ? 'text-gray-500' : 'text-orange-600 font-semibold'}`}
                              title={p.crm.lastContactedAt ? new Date(p.crm.lastContactedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : undefined}>
                              {p.crm.lastContactedAt
                                ? `Called ${new Date(p.crm.lastContactedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}`
                                : 'Never called'}
                            </p>
                            {p.crm.ivr ? (
                              <p className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-700"
                                title={p.crm.ivr.kind === 'call' ? "The agent number their next call is assigned to" : 'Default agent number: used when their call is planned'}>
                                <FiHeadphones className="w-3 h-3" />
                                {p.crm.ivr.name} ({p.crm.ivr.number})
                                <span className="font-normal text-blue-500">
                                  {p.crm.ivr.kind === 'call' && p.crm.ivr.date
                                    ? `· call ${new Date(`${p.crm.ivr.date}T12:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' })}`
                                    : '· default'}
                                </span>
                              </p>
                            ) : (
                              <p className="mt-1.5 text-xs text-gray-400 italic">No agent number</p>
                            )}
                            {p.crm.assigned && (
                              <p className="mt-1 text-xs text-gray-600" title="Zone admin this user is assigned to, and the zone of that agent number">
                                Assigned to <b className="text-gray-800">{p.crm.assigned.admin || 'no zone admin linked'}</b>
                                {p.crm.assigned.zones?.length ? <span className="text-gray-500"> · {p.crm.assigned.zones.join(', ')}</span> : null}
                              </p>
                            )}
                          </>
                        ) : (
                          <a href={dialHref(p.phone)} className="flex items-center gap-2 text-sm font-semibold text-gray-800 hover:text-green-700">
                            <FiPhone className="w-4 h-4 text-gray-400" /> {p.phone}
                          </a>
                        )}
                      </td>

                      {showSupport && (
                      <td className="px-5 py-4 max-w-[230px]">
                        {p.crm.zone?.name ? (
                          <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-800">
                            <FiMapPin className="w-4 h-4 text-gray-400 shrink-0" />{p.crm.zone.name}
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${p.crm.zoneSource === 'auto' ? 'bg-blue-50 text-blue-600' : 'bg-gray-100 text-gray-500'}`}>
                              {p.crm.zoneSource === 'auto' ? 'GPS' : 'Manual'}
                            </span>
                          </p>
                        ) : (
                          <p className="text-sm text-gray-400 italic">No zone</p>
                        )}
                        {p.crm.serviceRequirements.length > 0 ? (
                          <p className="text-xs text-gray-700 mt-1 line-clamp-2" title={p.crm.serviceRequirements.map((s) => s.title).join(', ')}>
                            {p.crm.serviceRequirements.map((s) => s.title).join(', ')}
                          </p>
                        ) : (
                          <p className="text-xs text-gray-400 italic mt-1">No requirement noted</p>
                        )}
                        {(p.crm.subServiceRequirements || []).length > 0 && (
                          <p className="text-xs text-gray-500 mt-0.5 line-clamp-2" title={p.crm.subServiceRequirements.map((s) => s.title).join(', ')}>
                            ↳ {p.crm.subServiceRequirements.map((s) => s.title).join(', ')}
                          </p>
                        )}
                        {p.crm.note && (
                          <button type="button" onClick={() => setExpanded(open ? null : p._id)}
                            className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline">
                            {open ? 'Hide note' : 'Show note'} <FiChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
                          </button>
                        )}
                      </td>
                      )}

                      {showSupport && (
                      <td className="px-5 py-4 max-w-[190px]">
                        <div className="flex flex-wrap gap-1.5">
                          {p.crm.priority && <Chip color={p.crm.priority.color}>{p.crm.priority.name}</Chip>}
                          {p.crm.leadSource && <Chip color={p.crm.leadSource.color}>Source: {p.crm.leadSource.name}</Chip>}
                          {p.crm.tags.map((t) => <Chip key={t._id} color={t.color}>{t.name}</Chip>)}
                          {!p.crm.priority && !p.crm.leadSource && p.crm.tags.length === 0 && <span className="text-sm text-gray-400 italic">—</span>}
                        </div>
                      </td>
                      )}

                      {showSupport && (
                      <td className="px-5 py-4">
                        {due ? (
                          <>
                            <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold border ${due.cls}`}>{due.text}</span>
                            <p className="text-xs text-gray-500 mt-1">{followText(p.crm.followUpDate)}</p>
                          </>
                        ) : (
                          <span className="text-sm text-gray-400 italic">Not set</span>
                        )}
                      </td>
                      )}

                      {isCustomers && (
                        <td className="px-5 py-4">
                          <p className="text-sm font-bold text-gray-900">{p.stats.completedBookings} completed</p>
                          <p className="text-xs text-gray-600 mt-0.5">{p.stats.totalBookings} total · <span className="font-semibold text-green-700">{rupees(p.stats.totalSpent)}</span></p>
                          {p.stats.lastBookingAt && <p className="text-xs text-gray-400 mt-0.5">Last {shortDate(p.stats.lastBookingAt)}</p>}
                        </td>
                      )}

                      <td className="px-5 py-4">
                        <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wide ${p.isActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                          {p.isActive ? 'Active' : 'Blocked'}
                        </span>
                        {canExport && p.crm.exportState !== 'shared' && (
                          <span className={`mt-1 block w-fit rounded-full px-2 py-0.5 text-[10px] font-bold ${p.crm.exportState === 'changed' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}
                            title="Goes in the next Latest info export">{p.crm.exportState === 'changed' ? 'Changed since export' : 'New for export'}</span>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-1">
                          {canEdit && showSupport && <Action onClick={() => setFormPerson(p)} title="Edit support details" icon={FiEdit2} tone="text-blue-600 hover:bg-blue-50" />}
                          {canExport && sheetOn && <Action onClick={() => sheetOne(p)} title="Sync to Google Sheet (Type: User / Customer)" icon={FiUploadCloud} tone="text-green-600 hover:bg-green-50" />}
                          {canExport && p.crm.exportState === 'shared' && <Action onClick={() => syncOne(p)} title="Sync: put in the next Latest info export" icon={FiRefreshCw} tone="text-amber-600 hover:bg-amber-50" />}
                          {canEdit && <Action onClick={() => setProfilePerson(p)} title="Edit profile" icon={showSupport ? FiUser : FiEdit2} tone={showSupport ? 'text-gray-500 hover:bg-gray-100' : 'text-blue-600 hover:bg-blue-50'} />}
                          {canWallet && <Action onClick={() => setWalletPerson(p)} title="Adjust wallet" icon={FiCreditCard} tone="text-green-600 hover:bg-green-50" />}
                          {canSuspend && (
                            <Action onClick={() => toggleStatus(p)} title={p.isActive ? 'Block' : 'Activate'} icon={p.isActive ? FiSlash : FiCheck}
                              tone={p.isActive ? 'text-red-500 hover:bg-red-50' : 'text-green-600 hover:bg-green-50'} />
                          )}
                          {canDelete && <Action onClick={() => remove(p)} title="Delete" icon={FiTrash2} tone="text-red-500 hover:bg-red-50" />}
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-blue-50/50">
                        <td colSpan={colCount} className="px-5 py-3 text-sm text-gray-700 whitespace-pre-wrap">
                          <span className="font-bold text-gray-500 uppercase text-xs mr-2">Note</span>{p.crm.note}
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
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-5 py-4 border-t border-gray-100 bg-gray-50/60">
            <div className="flex items-center gap-3 flex-wrap">
              <p className="text-sm text-gray-600">
                Showing <b className="text-gray-900">{pagination.total === 0 ? 0 : (pagination.page - 1) * pageSize + 1}–{Math.min(pagination.total, (pagination.page - 1) * pageSize + rows.length)}</b> of <b className="text-gray-900">{pagination.total}</b>
              </p>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-gray-500">Per page:</span>
                <select
                  value={PAGE_SIZE_OPTIONS.includes(pageSize) && !isCustomSize ? pageSize : 'custom'}
                  onChange={(e) => {
                    if (e.target.value === 'custom') {
                      setIsCustomSize(true);
                    } else {
                      setIsCustomSize(false);
                      handlePageSizeChange(e.target.value);
                    }
                  }}
                  className="px-2 py-1 bg-white border border-gray-200 rounded-lg text-xs font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500 cursor-pointer shadow-sm"
                >
                  <option value={20}>20</option>
                  <option value={30}>30</option>
                  <option value={40}>40</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                  <option value="custom">Custom...</option>
                </select>
                {isCustomSize && (
                  <input
                    type="number"
                    min="1"
                    max="200"
                    placeholder="1-200"
                    defaultValue={pageSize}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handlePageSizeChange(e.target.value);
                    }}
                    onBlur={(e) => handlePageSizeChange(e.target.value)}
                    className="w-16 px-2 py-1 bg-white border border-gray-200 rounded-lg text-xs font-bold text-gray-700 text-center focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500 shadow-sm"
                    title="Type number (1-200) and press Enter"
                  />
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
                className="px-4 py-2 border border-gray-200 bg-white rounded-lg text-sm font-bold text-gray-700 disabled:opacity-40 hover:bg-gray-50 shadow-sm transition-all">Previous</button>
              <span className="text-sm text-gray-600 px-2">Page <b className="text-gray-900">{pagination.page}</b> of {pagination.pages}</span>
              <button onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))} disabled={page >= pagination.pages}
                className="px-4 py-2 border border-gray-200 bg-white rounded-lg text-sm font-bold text-gray-700 disabled:opacity-40 hover:bg-gray-50 shadow-sm transition-all">Next</button>
            </div>
          </div>
        )}
      </div>

      {formPerson && (
        <PersonFormModal
          person={formPerson._id ? formPerson : null}
          zones={zones}
          labels={labels}
          canManageLabels={canEdit}
          onLabelsChanged={loadLabels}
          onClose={() => setFormPerson(null)}
          onSaved={() => { setFormPerson(null); load(); }}
        />
      )}
      {profilePerson && (
        <EditUserModal user={profilePerson} walletLocked={!isSuperAdmin}
          onClose={() => setProfilePerson(null)}
          onSaved={() => { setProfilePerson(null); load(); }} />
      )}
      {walletPerson && (
        <AdjustUserWalletModal user={walletPerson}
          onClose={() => setWalletPerson(null)}
          onDone={() => { setWalletPerson(null); load(); }} />
      )}
      {importing && <BulkImportModal onClose={() => setImporting(false)} onDone={load} />}
      {managingTags && (
        <TagManagerModal labels={labels} canDelete={canDelete}
          onChanged={async () => { await loadLabels(); load(); }}
          onClose={() => setManagingTags(false)} />
      )}
    </div>
  );
};

export default PeopleList;
