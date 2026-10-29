import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiActivity, FiDownload, FiRefreshCw, FiSearch, FiChevronDown, FiChevronUp, FiArrowLeft, FiUsers, FiMapPin } from 'react-icons/fi';
import { activityLogService } from '../../services/approvalService';
import useAdminRole from '../../hooks/useAdminRole';
import { isSettingsPath, settingsSections, fieldLabel, formatValue } from '../../utils/activityLabels';

/**
 * Activity Logs & Login History (Roles & Permissions, Phase 2).
 * Every change an admin makes through the admin panel (with the values before and after for edits),
 * every panel page a non-Super admin opens and every button / tab they click, and every admin login
 * attempt. Kept for one year. Also shown inside Admin Management (embedded).
 */

const OUTCOME = {
  done: { label: 'Done', cls: 'bg-green-100 text-green-700' },
  failed: { label: 'Failed', cls: 'bg-red-100 text-red-700' },
  denied: { label: 'Not allowed', cls: 'bg-gray-200 text-gray-700' },
  sent_for_approval: { label: 'Sent for approval', cls: 'bg-amber-100 text-amber-800' }
};
// what kind of row it is: a page opened, a click, or a change (named by its action)
const KIND = {
  view: { label: 'Opened page', cls: 'bg-indigo-100 text-indigo-700' },
  click: { label: 'Clicked', cls: 'bg-slate-100 text-slate-700' }
};
const ACTION = {
  create: { label: 'Created', cls: 'bg-emerald-100 text-emerald-700' },
  edit: { label: 'Edited', cls: 'bg-blue-100 text-blue-700' },
  delete: { label: 'Deleted', cls: 'bg-red-100 text-red-700' },
  approve: { label: 'Approved / rejected', cls: 'bg-purple-100 text-purple-700' },
  assign: { label: 'Assigned', cls: 'bg-cyan-100 text-cyan-700' },
  configure: { label: 'Changed settings', cls: 'bg-amber-100 text-amber-800' },
  suspend: { label: 'Suspended / activated', cls: 'bg-orange-100 text-orange-700' },
  refund: { label: 'Cancelled / refunded', cls: 'bg-rose-100 text-rose-700' },
  process: { label: 'Processed', cls: 'bg-teal-100 text-teal-700' },
  export: { label: 'Exported', cls: 'bg-gray-100 text-gray-700' }
};
const kindOf = (log) => (log.kind === 'view' || log.kind === 'click' ? log.kind : 'change');
const typeBadge = (log) => {
  const k = kindOf(log);
  if (k !== 'change') return KIND[k];
  return ACTION[log.action] || { label: 'Changed', cls: 'bg-blue-100 text-blue-700' };
};
const typeLabel = (log) => typeBadge(log).label;

const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const show = (v) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

const downloadCsv = (name, header, rows) => {
  const csv = [header, ...rows].map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const rupees = (v) => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const moneyValue = (d) => (d.money && typeof d.value === 'number' ? rupees(d.value) : String(d.value));

const timeOnly = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
const dayOnly = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

const ActivityRow = ({ log, showAdmin = true }) => {
  const [open, setOpen] = useState(false);
  const o = OUTCOME[log.outcome] || OUTCOME.done;
  const k = kindOf(log);
  const body = log.body && typeof log.body === 'object' && !Array.isArray(log.body) ? log.body : null;
  // Settings: name the part that was changed (Login Reminder, Booking Slots ...) instead of the raw API
  const sections = k === 'change' && isSettingsPath(log.path) && body ? settingsSections(body) : [];
  const summary = sections.length
    ? `Changed settings · ${sections.slice(0, 3).join(', ')}${sections.length > 3 ? ` +${sections.length - 3} more` : ''}`
    : log.summary;
  const changes = log.changes || [];
  const sent = !changes.length && body ? Object.entries(body) : [];
  const sentTitle = log.outcome !== 'done' ? 'Tried to save'
    : sections.length ? 'Saved again with the same values (nothing actually changed)'
      : 'Details';
  return (
    <>
      <tr className="hover:bg-gray-50/60 align-top">
        {showAdmin && (
          <td className="px-4 py-3">
            <p className="text-sm font-semibold text-gray-900">{log.adminName || '—'}</p>
            <p className="text-[11px] text-gray-400">{log.roleName}</p>
          </td>
        )}
        <td className="px-4 py-3">
          <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap mb-1 ${typeBadge(log).cls}`}>{typeLabel(log)}</span>
          {log.money && <span className="inline-block ml-1 text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap mb-1 bg-green-100 text-green-800">₹ Money</span>}
          <p className="text-sm text-gray-800">{summary}</p>
          {changes.length > 0 && !open && (
            <p className="text-xs text-gray-600 mt-0.5">
              {changes.slice(0, 2).map((c) => `${fieldLabel(c.field)}: ${formatValue(c.field, c.before)} → ${formatValue(c.field, c.after)}`).join(' · ')}
              {changes.length > 2 ? ` · +${changes.length - 2} more` : ''}
            </p>
          )}
          {k !== 'change' && <p className="text-[11px] text-gray-400 font-mono break-all">{log.path}</p>}
        </td>
        <td className="px-4 py-3">{k !== 'change' ? <span className="text-xs text-gray-400">—</span> : <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${o.cls}`}>{o.label}</span>}{log.approvalRequestId && <p className="text-[10px] text-gray-400 mt-1">via approval</p>}</td>
        <td className="px-4 py-3 whitespace-nowrap">
          <p className="text-sm font-semibold text-gray-800">{timeOnly(log.createdAt)}</p>
          <p className="text-[11px] text-gray-400">{dayOnly(log.createdAt)} · {ago(log.createdAt)}</p>
        </td>
        <td className="px-4 py-3 text-right">
          <button type="button" onClick={() => setOpen((x) => !x)} className="p-1.5 text-gray-500 hover:bg-gray-100 rounded-lg" title={open ? 'Hide details' : 'Show details'}>{open ? <FiChevronUp /> : <FiChevronDown />}</button>
        </td>
      </tr>
      {open && (
        <tr className="bg-gray-50/60">
          <td colSpan={showAdmin ? 5 : 4} className="px-4 py-3 space-y-2">
            {sections.length > 0 && <p className="text-sm font-semibold text-gray-800">Settings section: {sections.join(', ')}</p>}
            {log.money && (
              <div className="rounded-lg border border-green-200 bg-white text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 border-b border-green-100 bg-green-50/60">
                  <span className="font-semibold text-gray-900">{log.money.title}{log.money.party ? ` · ${log.money.party}` : ''}</span>
                  {log.money.amount !== null && log.money.amount !== undefined && <span className="text-base font-bold text-green-800">{rupees(log.money.amount)}</span>}
                </div>
                <div className="divide-y divide-gray-100">
                  {(log.money.details || []).map((d, i) => (
                    <div key={i} className="grid grid-cols-2 gap-3 px-3 py-1.5">
                      <span className="text-gray-700">{d.label}</span>
                      <span className={`break-all ${/after/i.test(d.label) ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>{moneyValue(d)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {changes.length > 0 && (
              <div className="rounded-lg border border-gray-200 bg-white divide-y divide-gray-100 text-sm">
                <div className="grid grid-cols-3 gap-3 px-3 py-1.5 text-xs font-semibold text-gray-600"><span>What</span><span>Before</span><span>Changed to</span></div>
                {changes.map((c, i) => (
                  <div key={i} className="grid grid-cols-3 gap-3 px-3 py-1.5">
                    <span className="text-gray-800">{fieldLabel(c.field)}</span>
                    <span className="text-gray-500 break-all">{formatValue(c.field, c.before)}</span>
                    <span className="text-gray-900 font-semibold break-all">{formatValue(c.field, c.after)}</span>
                  </div>
                ))}
              </div>
            )}
            {sent.length > 0 && (
              <div className="rounded-lg border border-gray-200 bg-white text-sm">
                <p className="px-3 py-1.5 text-xs font-semibold text-gray-600 border-b border-gray-100">{sentTitle}</p>
                <div className="divide-y divide-gray-100">
                  {sent.slice(0, 40).map(([key, v]) => (
                    <div key={key} className="grid grid-cols-2 gap-3 px-3 py-1.5">
                      <span className="text-gray-800">{fieldLabel(key)}</span>
                      <span className="text-gray-900 break-all">{formatValue(key, v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {log.message && <p className="text-xs text-gray-700">Message: {log.message}</p>}
          </td>
        </tr>
      )}
    </>
  );
};

const ago = (d) => {
  if (!d) return '';
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return when(d);
};

const PersonCard = ({ p, onOpen }) => (
  <button type="button" onClick={() => onOpen(p)} className="text-left bg-white rounded-xl border border-gray-200 p-4 hover:border-blue-400 hover:shadow-sm transition-all">
    <div className="flex items-start gap-3">
      <span className="w-10 h-10 rounded-full bg-blue-50 text-blue-700 font-bold flex items-center justify-center shrink-0 uppercase">{(p.name || p.email || '?').slice(0, 1)}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="text-base font-bold text-gray-900 truncate">{p.name || p.email}</p>
          {!p.isActive && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-600">Inactive</span>}
        </div>
        <p className="text-xs text-gray-500 truncate">{p.email}</p>
        <p className="text-xs text-gray-600 mt-1 capitalize">{(p.roleName || '').toLowerCase()}</p>
        {p.zones?.length > 0 && <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1 truncate"><FiMapPin className="shrink-0" /> {p.zones.join(', ')}</p>}
      </div>
    </div>
    <div className="mt-3 grid grid-cols-3 gap-2 text-center">
      {[['Pages', p.counts?.views], ['Clicks', p.counts?.clicks], ['Changes', p.counts?.changes]].map(([k, v]) => (
        <div key={k} className="rounded-lg bg-gray-50 py-1.5">
          <p className="text-sm font-bold text-gray-900">{v || 0}</p>
          <p className="text-[11px] text-gray-500">{k}</p>
        </div>
      ))}
    </div>
    <p className="mt-2 text-xs text-gray-500">{p.lastActiveAt ? `Last active ${ago(p.lastActiveAt)}` : 'No activity yet'}{p.lastLoginAt ? ` · last login ${ago(p.lastLoginAt)}` : ''}</p>
  </button>
);

const ActivityLogs = ({ embedded = false }) => {
  const { isSuperAdmin, can, hasRole } = useAdminRole();
  const mayExport = isSuperAdmin || (hasRole && can('activity_logs', 'export'));
  const [tab, setTab] = useState('activity');
  const [filters, setFilters] = useState({ q: '', adminId: '', outcome: '', result: '', from: '', to: '', kind: '', action: '', who: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, pages: 1 });
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  // null = pick an admin first, 'all' = everyone together, otherwise the admin whose logs are open
  const [person, setPerson] = useState(null);
  const [people, setPeople] = useState([]);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const [peopleSearch, setPeopleSearch] = useState('');
  const onePerson = person && person !== 'all';

  const params = useCallback(() => {
    const p = { q: filters.q || undefined, adminId: (onePerson ? person._id : filters.adminId) || undefined, from: filters.from || undefined, to: filters.to || undefined };
    if (tab === 'activity') {
      p.outcome = filters.outcome || undefined;
      p.kind = filters.kind || undefined;
      p.action = filters.kind === 'change' ? filters.action || undefined : undefined;
      p.who = onePerson ? undefined : filters.who || undefined;
    } else p.result = filters.result || undefined;
    return p;
  }, [filters, tab, onePerson, person]);

  const load = useCallback(async () => {
    if (!person) return;
    setLoading(true);
    try {
      const res = tab === 'activity' ? await activityLogService.list({ ...params(), page }) : await activityLogService.logins({ ...params(), page });
      if (res.success) setData({ items: res.data || [], total: res.total || 0, pages: res.pages || 1 });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load the logs');
    } finally {
      setLoading(false);
    }
  }, [tab, params, page, person]);
  useEffect(() => { load(); }, [load]);
  const loadPeople = useCallback(() => {
    setPeopleLoading(true);
    activityLogService.people()
      .then((r) => { if (r.success) setPeople(r.data || []); })
      .catch((err) => toast.error(err.response?.data?.message || 'Failed to load admins'))
      .finally(() => setPeopleLoading(false));
  }, []);
  useEffect(() => { loadPeople(); }, [loadPeople]);
  const openPerson = (p) => { setPerson(p); setTab('activity'); setPage(1); setData({ items: [], total: 0, pages: 1 }); };
  const shownPeople = people.filter((p) => !peopleSearch.trim() || `${p.name} ${p.email} ${(p.zones || []).join(' ')} ${p.roleName}`.toLowerCase().includes(peopleSearch.trim().toLowerCase()));
  useEffect(() => { activityLogService.admins().then((r) => r.success && setAdmins(r.data || [])).catch(() => {}); }, []);
  // search box applies after a short pause
  useEffect(() => { const t = setTimeout(() => { setFilters((f) => (f.q === search ? f : { ...f, q: search })); setPage(1); }, 400); return () => clearTimeout(t); }, [search]);

  const setFilter = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };

  const exportCsv = async () => {
    setExporting(true);
    try {
      if (tab === 'activity') {
        const res = await activityLogService.exportAll(params());
        downloadCsv(onePerson ? `activity-${(person.name || 'admin').replace(/\W+/g, '-')}.csv` : 'admin-activity.csv', ['Time', 'Admin', 'Email', 'Role', 'Type', 'What', 'Clicked', 'Money: whose', 'Money: amount', 'Money: details', 'Method', 'Path', 'Outcome', 'Status', 'Message', 'IP', 'Changes'],
          (res.data || []).map((l) => [when(l.createdAt), l.adminName, l.adminEmail, l.roleName, typeLabel(l), l.summary, l.target || '', l.money?.party || '', l.money?.amount ?? '', (l.money?.details || []).map((d) => `${d.label}: ${moneyValue(d)}`).join(' | '), l.method, l.path, (OUTCOME[l.outcome] || {}).label || l.outcome, l.statusCode, l.message, l.ip,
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
        {embedded ? (
          <p className="text-xs text-gray-400 pt-2">Kept for one year.</p>
        ) : (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FiActivity className="text-blue-600" /> Activity Logs</h1>
            <p className="text-sm text-gray-500 mt-1">Pages opened, buttons clicked, what was created, edited or deleted, and every admin login. Kept for one year.</p>
          </div>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={person ? load : loadPeople} className="p-2 border border-gray-200 rounded-lg bg-white hover:bg-gray-50" title="Refresh"><FiRefreshCw /></button>
          {mayExport && person && (
            <button type="button" onClick={exportCsv} disabled={exporting} className="flex items-center gap-2 px-3 py-2 text-sm font-semibold border border-gray-200 bg-white text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50">
              <FiDownload /> {exporting ? 'Exporting...' : 'Export CSV'}
            </button>
          )}
        </div>
      </div>

      {!person ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
            <div className="relative sm:w-80">
              <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input value={peopleSearch} onChange={(e) => setPeopleSearch(e.target.value)} placeholder="Search admin, email or zone..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <button type="button" onClick={() => openPerson('all')} className="flex items-center gap-2 px-3 py-2 text-sm font-semibold border border-gray-200 bg-white text-gray-700 rounded-lg hover:bg-gray-50">
              <FiUsers /> See all admins together
            </button>
          </div>
          {peopleLoading ? (
            <div className="text-center py-12 text-gray-500 text-sm">Loading...</div>
          ) : shownPeople.length === 0 ? (
            <div className="text-center py-12 text-gray-400 text-sm">{people.length ? 'No admin matches this search.' : 'No zone admins yet.'}</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {shownPeople.map((p) => <PersonCard key={p._id} p={p} onOpen={openPerson} />)}
            </div>
          )}
        </div>
      ) : (
      <>
      <div className="flex items-center gap-3 flex-wrap">
        <button type="button" onClick={() => { setPerson(null); loadPeople(); }} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold border border-gray-200 bg-white text-gray-700 rounded-lg hover:bg-gray-50">
          <FiArrowLeft /> All admins
        </button>
        {onePerson ? (
          <div className="min-w-0">
            <p className="text-lg font-bold text-gray-900 leading-tight">{person.name || person.email}</p>
            <p className="text-xs text-gray-500">{person.email}{person.zones?.length ? ` · ${person.zones.join(', ')}` : ''}{person.lastActiveAt ? ` · last active ${ago(person.lastActiveAt)}` : ''}</p>
          </div>
        ) : (
          <p className="text-lg font-bold text-gray-900">All admins</p>
        )}
      </div>

      <div className="flex gap-2 border-b border-gray-200">
        {[['activity', 'Activity'], ['logins', 'Login history']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => { setTab(id); setPage(1); }}
            className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors ${tab === id ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>{label}</button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="relative lg:col-span-2">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === 'activity' ? 'Search action, page, admin...' : 'Search email, name, IP...'}
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        {!onePerson && (
          <select value={filters.adminId} onChange={(e) => setFilter('adminId', e.target.value)} className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white">
            <option value="">All admins</option>
            {admins.map((a) => <option key={a._id} value={a._id}>{a.name || a.email}</option>)}
          </select>
        )}
        {tab === 'activity' && !onePerson && (
          <select value={filters.who} onChange={(e) => setFilter('who', e.target.value)} className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white">
            <option value="">Everyone (incl. Super Admin)</option>
            <option value="others">Zone &amp; role admins only</option>
          </select>
        )}
        {tab === 'activity' && (
          <select value={filters.kind} onChange={(e) => { setFilters((f) => ({ ...f, kind: e.target.value, action: '' })); setPage(1); }} className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white">
            <option value="">All activity</option>
            <option value="view">Pages opened</option>
            <option value="click">Clicks (buttons, tabs, links)</option>
            <option value="change">Changes (create, edit, delete...)</option>
            <option value="money">Money actions (wallet, settlements, refunds)</option>
          </select>
        )}
        {tab === 'activity' && filters.kind === 'change' && (
          <select value={filters.action} onChange={(e) => setFilter('action', e.target.value)} className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white">
            <option value="">Any change</option>
            {Object.entries(ACTION).map(([id, a]) => <option key={id} value={id}>{a.label}</option>)}
          </select>
        )}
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

      {tab === 'activity' && (
        <p className="text-xs text-gray-500 leading-relaxed">
          <span className="font-semibold text-gray-700">Result</span> (only for changes): Done = the change was saved · Failed = it did not go through (error) · Not allowed = the admin has no permission for it · Sent for approval = waiting for an approver.
          {' '}Open a row (arrow on the right) to see exactly what was changed.
        </p>
      )}

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
        {tab === 'activity' ? (
          <table className="w-full min-w-[860px] text-sm">
            <thead><tr className="bg-gray-50 text-left text-xs font-semibold text-gray-600">
              {!onePerson && <th className="px-4 py-3">Admin</th>}<th className="px-4 py-3">What</th><th className="px-4 py-3" title="Did the change go through? (pages opened and clicks have no result)">Result</th><th className="px-4 py-3">Time</th><th className="px-4 py-3" />
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {!loading && data.items.map((l) => <ActivityRow key={l._id} log={l} showAdmin={!onePerson} />)}
            </tbody>
          </table>
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="bg-gray-50 text-left text-xs font-semibold text-gray-600">
              <th className="px-4 py-3">Time</th><th className="px-4 py-3">Admin</th><th className="px-4 py-3">Result</th><th className="px-4 py-3" title="The internet address the admin was using">IP address</th><th className="px-4 py-3">Device</th>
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
      </>
      )}
    </div>
  );
};

export default ActivityLogs;
