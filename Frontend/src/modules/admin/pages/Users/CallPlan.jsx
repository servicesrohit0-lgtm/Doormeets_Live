import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FiPhoneCall, FiPhone, FiUploadCloud, FiDownload, FiRefreshCw, FiCheck, FiSlash, FiRotateCcw, FiSearch, FiX,
  FiMapPin, FiCalendar, FiFile, FiLoader, FiAlertTriangle, FiCheckCircle, FiUsers, FiBriefcase, FiHeadphones
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminCrmService from '../../../../services/adminCrmService';
import useAdminRole from '../../hooks/useAdminRole';
import CustomerFollowUpModal from './CustomerFollowUpModal';
import VendorSupportForm from '../Vendors/VendorSupportForm';
import DmyDateInput from './DmyDateInput';

/**
 * Admin > User Management > Today's Calls.
 *
 * Who to ring today, as two lists: Users and Vendors. The admin uploads one sheet per list (from the
 * tab they are on) with a Date against each person: a row dated today opens here, any other date waits
 * in the date-wise list, which shows how many calls fall on each day. A call
 * that is marked done leaves the To call list, and the person's record says when they were rung.
 * The Super Admin ticks calls and assigns them to an IVR number; the zone admin of that number's
 * zone sees the calls assigned to it. A call assigned to no number is seen by the Super Admin only.
 */

const PAGE_SIZE = 25;
const FIELD = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500';

// Doormeets runs in India, so a "day" is a day in India whatever the browser's clock says
const IST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
const todayKey = () => IST.format(new Date());
const shiftDay = (key, days) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const longDay = (key) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const shortDay = (key) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const niceDay = (key) => {
  const t = todayKey();
  if (key === t) return 'Today';
  if (key === shiftDay(t, 1)) return 'Tomorrow';
  if (key === shiftDay(t, -1)) return 'Yesterday';
  return longDay(key);
};
const dialHref = (phone) => `tel:+91${String(phone || '').replace(/\D/g, '').slice(-10)}`;
// a phone can dial a tel: link; a computer cannot, and Chrome would ask for an app to open it with
const IS_PHONE = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
const copyNumber = async (phone) => {
  const ten = String(phone || '').replace(/\D/g, '').slice(-10);
  try { await navigator.clipboard.writeText(ten); toast.success(`${ten} copied`); }
  catch { toast.error('Could not copy the number'); }
};
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
const when = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit' });
const dateOnly = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const fullWhen = (d) => d ? new Date(d).toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not recorded';

const STATUS = {
  pending: { label: 'To call', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  done: { label: 'Called', cls: 'bg-green-100 text-green-700 border-green-300' },
  skipped: { label: 'Skipped', cls: 'bg-gray-100 text-gray-600 border-gray-300' }
};
const TYPE = {
  user: { label: 'Users', one: 'user', Icon: FiUsers },
  vendor: { label: 'Vendors', one: 'vendor', Icon: FiBriefcase }
};

// ── the Excel upload ─────────────────────────────────────────────────────────

const UploadModal = ({ date, type, onClose, onDone }) => {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [dragging, setDragging] = useState(false);
  const [createMissing, setCreateMissing] = useState(true);
  const picker = useRef(null);

  const send = (f, mode, create = createMissing) => adminCrmService.callPlan.import(f, { mode, defaultDate: date, defaultType: type, createMissing: create });

  const pick = async (chosen) => {
    if (!chosen) return;
    if (!/\.(xlsx|xlsm|csv)$/i.test(chosen.name)) return toast.error('Choose an .xlsx or .csv file.');
    setFile(chosen); setPreview(null); setResult(null);
    try {
      setBusy('preview');
      const res = await send(chosen, 'preview');
      if (res.success) setPreview(res.data);
    } catch (err) { toast.error(err.message || 'Could not read the file'); setFile(null); }
    finally { setBusy(''); }
  };

  const toggleCreate = async (on) => {
    setCreateMissing(on);
    if (!file) return;
    try {
      setBusy('preview');
      const res = await send(file, 'preview', on);
      if (res.success) setPreview(res.data);
    } catch (err) { toast.error(err.message || 'Could not read the file'); }
    finally { setBusy(''); }
  };

  const commit = async () => {
    try {
      setBusy('commit');
      const res = await send(file, 'commit');
      if (res.success) { setResult(res.data); toast.success(res.message); onDone(); }
    } catch (err) { toast.error(err.message || 'Could not save the plan'); }
    finally { setBusy(''); }
  };

  const s = result?.summary || preview?.summary;
  const problems = preview?.problemRows || [];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
      <div className="bg-white rounded-2xl w-full max-w-3xl my-6 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-lg font-bold text-gray-900">Upload {TYPE[type].label.toLowerCase()} call plan</h3>
            <p className="text-sm text-gray-500">Every row in this file goes on the <b>{TYPE[type].label}</b> list. Each row says who to ring and on which day.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-4">
          {!result && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3 flex items-start justify-between gap-3">
              <div className="text-sm text-gray-700 leading-relaxed">
                <p className="font-bold text-gray-900">The sheet needs a Phone and a Date.</p>
                <p>A name alone cannot find anyone, so every row needs the <b>phone number</b>.</p>
                <p>A row dated <b>today</b> lands on today&apos;s list; any other date waits for its day.</p>
                <p className="text-gray-500 mt-0.5">
                  A row with no date goes on <b>{niceDay(date)}</b>.
                  {type === 'vendor' ? ' Vendors register in the app, so a vendor has to have signed up already.' : ' Want to call vendors? Upload from the Vendors tab.'}
                </p>
              </div>
              <button type="button" onClick={() => adminCrmService.callPlan.downloadTemplate(type).catch((e) => toast.error(e.message))}
                className="shrink-0 flex items-center gap-2 px-4 py-2.5 bg-white border border-blue-200 text-blue-700 rounded-lg text-sm font-bold hover:bg-blue-50">
                <FiDownload className="w-4 h-4" /> Sample file
              </button>
            </div>
          )}

          {!result && (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
              onClick={() => picker.current?.click()}
              className={`rounded-xl border-2 border-dashed px-4 py-8 text-center cursor-pointer transition-colors ${dragging ? 'border-green-500 bg-green-50' : 'border-gray-200 hover:border-green-400 hover:bg-gray-50'}`}>
              <input ref={picker} type="file" accept=".xlsx,.xlsm,.csv" className="hidden"
                onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
              {busy === 'preview' ? (
                <p className="flex items-center justify-center gap-2 text-sm text-gray-600"><FiLoader className="w-4 h-4 animate-spin" /> Reading the file…</p>
              ) : file ? (
                <p className="flex items-center justify-center gap-2 text-sm font-semibold text-gray-800">
                  <FiFile className="w-4 h-4 text-green-600" /> {file.name}
                  <span className="font-normal text-gray-400">· click to choose another</span>
                </p>
              ) : (
                <>
                  <FiUploadCloud className="w-7 h-7 mx-auto text-gray-400" />
                  <p className="mt-2 text-base font-semibold text-gray-700">Drop the Excel file here, or click to choose</p>
                  <p className="text-xs text-gray-400 mt-0.5">.xlsx or .csv · up to 8 MB · 5000 rows</p>
                </>
              )}
            </div>
          )}

          {!result && (
            <label className="flex items-start gap-2.5 text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <input type="checkbox" className="mt-0.5 w-4 h-4 accent-green-600" checked={createMissing} onChange={(e) => toggleCreate(e.target.checked)} />
              <span>
                Add users who are not on the Users list yet
                <span className="block text-xs text-gray-500">A user row with a number we do not have, and a name, is added as a new person. Vendors are never added.</span>
              </span>
            </label>
          )}

          {s && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  [s.rows, 'Rows read', 'border-gray-200 text-gray-700'],
                  [result ? s.added : s.plan, result ? 'Planned' : 'Will be planned', 'border-green-200 bg-green-50 text-green-800'],
                  [s.today, "On today's list", 'border-blue-200 bg-blue-50 text-blue-800'],
                  [s.skip, 'Skipped', 'border-red-200 bg-red-50 text-red-800']
                ].map(([n, title, cls]) => (
                  <div key={title} className={`rounded-xl border px-3 py-2 ${cls}`}>
                    <p className="text-2xl font-bold leading-tight">{n}</p>
                    <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{title}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 text-sm">
                {s.newPeople > 0 && <span className="px-3 py-1.5 rounded-lg bg-purple-50 border border-purple-200 text-purple-800"><b>{result ? s.created : s.newPeople}</b> new {s.newPeople === 1 ? 'person' : 'people'} added</span>}
              </div>

              {s.noZone > 0 && (
                <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">
                  <b>{s.noZone}</b> call{s.noZone === 1 ? ' has' : 's have'} no zone, so only you will see {s.noZone === 1 ? 'it' : 'them'}. Add a Zone column to put them in a zone admin&apos;s list.
                </p>
              )}

              {s.byDate?.some((d) => d.date < todayKey()) && (
                <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
                  <b>{s.byDate.filter((d) => d.date < todayKey()).reduce((n, d) => n + d.n, 0)}</b> call(s) are dated in the past, so they will not show on today&apos;s list. Check the date column: if Excel is on US settings, <b>04/11/2026</b> is read as 11 April, not 4 November. Format the Date column as Text and type DD/MM/YYYY, or leave the date empty to use today.
                </p>
              )}

              {s.byDate?.length > 0 && (
                <div className="rounded-xl border border-gray-200 px-3 py-2.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1.5">Spread over the days</p>
                  <div className="flex flex-wrap gap-2">
                    {s.byDate.map((d) => (
                      <span key={d.date} className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${d.date === todayKey() ? 'bg-green-100 text-green-800 border-green-300' : 'bg-gray-50 text-gray-700 border-gray-200'}`}>
                        {niceDay(d.date)}: {d.n}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {s.truncated && (
                <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">Only the first 5000 rows were read. Split the file and upload the rest after.</p>
              )}

              {!result && problems.length > 0 && (
                <details className="border border-red-200 rounded-xl bg-red-50/50">
                  <summary className="px-3 py-2.5 text-sm font-bold text-red-700 cursor-pointer flex items-center gap-1.5">
                    <FiAlertTriangle className="w-3.5 h-3.5" /> {problems.length} row{problems.length === 1 ? '' : 's'} could not be used
                  </summary>
                  <div className="max-h-44 overflow-auto px-3 pb-2 space-y-1">
                    {problems.map((p, i) => (
                      <p key={i} className="text-xs text-gray-700">
                        <b>Line {p.line}</b> {p.name || p.phone ? `(${[p.name, p.phone].filter(Boolean).join(' · ')})` : ''} — {p.problems.join('; ')}
                      </p>
                    ))}
                  </div>
                </details>
              )}

              {result && (
                <p className="flex items-center gap-2 text-sm font-semibold text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2.5">
                  <FiCheckCircle className="w-4 h-4" /> Done. The list behind this window is already updated.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">
            {result ? 'Close' : 'Cancel'}
          </button>
          {!result && (
            <button type="button" onClick={commit} disabled={!preview || busy !== '' || preview.summary.plan === 0}
              className="px-5 py-2 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-50">
              {busy === 'commit' ? 'Saving…' : preview ? `Plan ${preview.summary.plan} call(s)` : 'Choose a file first'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ── the page ─────────────────────────────────────────────────────────────────

const CallPlan = () => {
  const { can } = useAdminRole();
  const canUpload = can('call_plan', 'create');
  const canAssign = can('call_plan', 'edit');

  const [params, setParams] = useSearchParams();
  const type = params.get('type') === 'vendor' ? 'vendor' : 'user';
  const setType = (t) => setParams(t === 'user' ? {} : { type: t }, { replace: true });

  const [date, setDate] = useState(todayKey());
  const [status, setStatus] = useState('pending'); // the To call list is what opens
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ pending: 0, done: 0, skipped: 0 });
  const [byZone, setByZone] = useState([]);
  const [typeCounts, setTypeCounts] = useState({ user: 0, vendor: 0 });
  const [pagination, setPagination] = useState({ page: 1, total: 0, pages: 1 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [agents, setAgents] = useState([]);
  const [agentId, setAgentId] = useState('');
  const [days, setDays] = useState({ schedule: [], upcoming: [], overdue: [] });
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [formFor, setFormFor] = useState(null); // the row whose call form (the same one as Add / Edit user) is open
  const [callDetailsFor, setCallDetailsFor] = useState(null);
  const [callHistory, setCallHistory] = useState({ loading: false, calls: [] }); // every call ever made to the person in the open "details" window
  useEffect(() => {
    if (!callDetailsFor) return undefined;
    let alive = true;
    setCallHistory({ loading: true, calls: [] });
    const load = callDetailsFor.type === 'vendor' ? adminCrmService.vendors.history : adminCrmService.history;
    load(callDetailsFor.person._id)
      .then((res) => { if (alive) setCallHistory({ loading: false, calls: (res.data || []).filter((h) => h.kind === 'call') }); })
      .catch(() => { if (alive) setCallHistory({ loading: false, calls: [] }); });
    return () => { alive = false; };
  }, [callDetailsFor]);
  const [callingId, setCallingId] = useState('');
  // the call in progress: { entry, phase: 'connecting' | 'calling', startedAt }. The form opens only when the admin says it ended.
  const [liveCall, setLiveCall] = useState(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (liveCall?.phase !== 'calling') return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [liveCall?.phase]);
  const [labels, setLabels] = useState({ tags: [], priorities: [], sources: [] });
  const [ticked, setTicked] = useState(() => new Set()); // call ids ticked for assigning
  const [target, setTarget] = useState('');               // the IVR number to give them to
  const [assigning, setAssigning] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search); setPage(1); }, 450);
    return () => clearTimeout(t);
  }, [search]);

  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++requestRef.current;
    try {
      setLoading(true);
      const q = { type, date, status, page, limit: PAGE_SIZE };
      if (agentId) q.ivrAgentId = agentId;
      if (debounced.trim()) q.search = debounced.trim();
      const res = await adminCrmService.callPlan.list(q);
      if (ticket !== requestRef.current) return;
      if (res.success) {
        setRows(res.data); setSummary(res.summary); setByZone(res.byZone || []);
        setTypeCounts(res.typeCounts); setPagination(res.pagination);
      }
    } catch (err) {
      if (ticket === requestRef.current) toast.error(err.message || 'Failed to load the calls');
    } finally {
      if (ticket === requestRef.current) setLoading(false);
    }
  }, [type, date, status, page, agentId, debounced]);

  const loadDays = useCallback(async () => {
    try {
      const res = await adminCrmService.callPlan.days(type);
      if (res.success) setDays({ schedule: res.schedule || [], upcoming: res.upcoming, overdue: res.overdue });
    } catch { setDays({ schedule: [], upcoming: [], overdue: [] }); }
  }, [type]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadDays(); }, [loadDays]);
  useEffect(() => { setPage(1); setFormFor(null); }, [type, date, status, agentId]);
  // a tick means "this call, on this list": a new list starts with nothing ticked
  useEffect(() => { setTicked(new Set()); }, [type, date, status, agentId, page, debounced]);
  useEffect(() => {
    adminCrmService.ivr.list().then((r) => setAgents((r.data || []).filter((a) => a.isActive))).catch(() => setAgents([]));
  }, []);

  const toggleTick = (id) => setTicked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allTicked = rows.length > 0 && rows.every((r) => ticked.has(r._id));
  const toggleAll = () => setTicked(allTicked ? new Set() : new Set(rows.map((r) => r._id)));

  const assign = async (ivrId) => {
    if (!ticked.size) return;
    try {
      setAssigning(true);
      const res = await adminCrmService.callPlan.assign([...ticked], ivrId);
      if (res.success) { toast.success(res.message); setTicked(new Set()); setTarget(''); refresh(); }
    } catch (err) { toast.error(err.message || 'Could not assign the calls'); }
    finally { setAssigning(false); }
  };

  const refresh = () => { load(); loadDays(); };

  const mark = async (entry, next, extra = {}) => {
    try {
      const res = await adminCrmService.callPlan.update(entry._id, { status: next, ...extra });
      if (res.success) {
        toast.success(next === 'skipped' ? 'Skipped' : 'Back on the list');
        refresh();
      }
    } catch (err) { toast.error(err.message || 'Could not save'); }
  };

  const loadLabels = useCallback(async () => {
    try {
      const res = await adminCrmService.tags.list();
      if (res.success) setLabels({ tags: [], priorities: [], sources: [], ...res.data });
    } catch { /* the form still works without labels */ }
  }, []);
  useEffect(() => { loadLabels(); }, [loadLabels]);


  const callPlannedPerson = async (entry) => {
    // a call already marked Called/Skipped can be rung again, still agent first, through the IVR
    if (entry.status !== 'pending') {
      if (callingId) return;
      try {
        setCallingId(entry._id);
        const res = entry.type === 'vendor'
          ? await adminCrmService.vendors.call(entry.person._id, entry.agent?._id)
          : await adminCrmService.callPerson(entry.person._id, entry.agent?._id);
        if (!res.success) throw new Error(res.message || 'Could not start the call');
        toast.success(res.message || 'Call started. Answer on the agent phone first.');
      } catch (err) {
        toast.error(err.message || 'Could not start the call');
      } finally {
        setCallingId('');
      }
      return;
    }

    if (!entry.agent) {
      toast.error('No agent is assigned. Assign an agent to start a connected call.');
      return;
    }

    if (liveCall) {
      toast.error('Finish the call in progress first.');
      return;
    }

    try {
      setCallingId(entry._id);
      const clickedAt = Date.now(); // the call time that gets recorded: the moment the number was tapped
      setLiveCall({ entry, phase: 'connecting', startedAt: clickedAt, clickedAt });
      const result = await adminCrmService.callPlan.initiateCall(entry._id);
      if (!result.success) throw new Error(result.message || 'Could not start the call');
      setLiveCall({ entry, phase: 'calling', startedAt: Date.now(), clickedAt, message: result.message });
    } catch (err) {
      setLiveCall(null);
      toast.error(err.message || 'Could not start the call');
    } finally {
      setCallingId('');
    }
  };

  // "Call ended": close the panel and open the form to note what was talked about
  const endLiveCall = () => {
    const entry = liveCall?.entry;
    const clickedAt = liveCall?.clickedAt;
    setLiveCall(null);
    if (entry) setFormFor({ ...entry, callStartedAt: new Date(clickedAt || Date.now()).toISOString() });
  };

  // the form saved the person; if "Call done" was ticked, the call also leaves the To call list
  const formSaved = async (info) => {
    const entry = formFor;
    setFormFor(null);
    if (entry && info?.callDone) {
      try { await adminCrmService.callPlan.update(entry._id, { status: 'done', alreadyLogged: true }); }
      catch (err) { toast.error(err.message || 'Saved, but the call could not be moved to Called'); }
    }
    refresh();
  };

  const isToday = date === todayKey();
  const label = (r) => r.person.businessName || r.person.name || '—';

  const StatusTab = ({ id, n, title, cls, activeCls }) => (
    <button type="button" onClick={() => setStatus(id)}
      className={`text-left rounded-xl border-2 px-4 py-2.5 transition-all min-w-[120px] ${status === id ? `${activeCls} shadow-sm` : `${cls} hover:shadow-sm`}`}>
      <p className="text-2xl font-bold leading-tight">{n}</p>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{title}</p>
    </button>
  );

  const TypeTab = ({ id }) => {
    const t = TYPE[id];
    const Icon = t.Icon;
    const on = type === id;
    return (
      <button type="button" onClick={() => setType(id)}
        className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 transition-all min-w-[190px] ${on ? 'border-green-600 bg-green-50 shadow-sm' : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'}`}>
        <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${on ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-500'}`}><Icon className="w-5 h-5" /></span>
        <span className="text-left">
          <span className={`block text-base font-bold ${on ? 'text-green-800' : 'text-gray-800'}`}>{t.label}</span>
          <span className="block text-xs text-gray-500">{typeCounts[id]} to call {isToday ? 'today' : `on ${shortDay(date)}`}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 space-y-4">
        <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
          <div className="flex flex-wrap gap-2">
            <TypeTab id="user" />
            <TypeTab id="vendor" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canUpload && (
              <button type="button" onClick={() => setUploading(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 shadow-sm">
                <FiUploadCloud className="w-4 h-4" /> Upload plan
              </button>
            )}
            <button type="button" onClick={refresh} title="Refresh" aria-label="Refresh"
              className="p-2.5 bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50">
              <FiRefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setDate((d) => shiftDay(d, -1))} aria-label="Previous day"
            className="px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-gray-700 hover:bg-gray-50">←</button>
          <div className="relative">
            <FiCalendar className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 pointer-events-none" />
            <DmyDateInput value={date} onChange={(e) => setDate(e.target.value || todayKey())}
              className="pl-9 pr-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm font-semibold text-gray-800 min-w-[9.5rem]" />
          </div>
          <button type="button" onClick={() => setDate((d) => shiftDay(d, 1))} aria-label="Next day"
            className="px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-gray-700 hover:bg-gray-50">→</button>
          <button type="button" onClick={() => setDate(todayKey())}
            className={`px-4 py-2.5 rounded-lg text-sm font-bold border ${isToday ? 'bg-green-600 border-green-600 text-white' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}>Today</button>
          <span className="text-lg font-bold text-gray-900 ml-1">{niceDay(date)}</span>
          {isToday && <span className="text-sm text-gray-500">· {longDay(date)}</span>}
        </div>

        <div className="flex flex-wrap items-stretch gap-2">
          <StatusTab id="pending" n={summary.pending} title="To call" cls="border-amber-200 bg-amber-50 text-amber-800" activeCls="border-amber-500 bg-amber-100 text-amber-900" />
          <StatusTab id="done" n={summary.done} title="Called" cls="border-green-200 bg-green-50 text-green-800" activeCls="border-green-600 bg-green-100 text-green-900" />
          <StatusTab id="skipped" n={summary.skipped} title="Skipped" cls="border-gray-200 bg-white text-gray-700" activeCls="border-gray-500 bg-gray-100 text-gray-900" />
          {byZone.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 ml-1">
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">To call by zone</span>
              {byZone.map((z) => (
                <span key={z.zone} className="px-2.5 py-1 rounded-full text-xs font-semibold bg-gray-50 border border-gray-200 text-gray-700">{z.zone}: <b>{z.n}</b></span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or number…"
              className="w-full pl-10 pr-9 py-2.5 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500" />
            {search && (
              <button type="button" onClick={() => setSearch('')} aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700"><FiX className="w-4 h-4" /></button>
            )}
          </div>
          {agents.length > 0 && (
            <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className={`${FIELD} sm:w-56`}>
              <option value="">Any agent number</option>
              <option value="none">Not assigned</option>
              {agents.map((a) => <option key={a._id} value={a._id}>{a.name} ({a.number})</option>)}
            </select>
          )}
        </div>
      </div>

      {days.schedule.length > 0 && (
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 space-y-3">
          <p className="text-sm font-bold text-gray-900">
            Calls by date <span className="font-normal text-gray-500">— {TYPE[type].label.toLowerCase()} planned for each day. Click a date to open it.</span>
          </p>
          {!days.schedule.some((d) => d.date === todayKey()) && (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Nothing is planned for today. The days below have calls.
            </p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
            {days.schedule.map((d) => {
              const tag = d.date === todayKey() ? 'Today' : d.date < todayKey() ? (d.pending > 0 ? 'Missed' : 'Past') : 'Coming up';
              const on = date === d.date;
              const tone = on ? 'border-green-600 bg-green-50 ring-2 ring-green-500/20'
                : tag === 'Missed' ? 'border-red-200 bg-red-50/60 hover:bg-red-50'
                  : tag === 'Today' ? 'border-green-300 bg-white hover:bg-green-50/50'
                    : 'border-gray-200 bg-white hover:bg-gray-50';
              return (
                <button key={d.date} type="button" onClick={() => { setDate(d.date); setStatus('pending'); }}
                  className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${tone}`}>
                  <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{tag}</p>
                  <p className="text-sm font-bold text-gray-900">{shortDay(d.date)}</p>
                  <p className="text-2xl font-bold leading-tight text-gray-900">{d.total}</p>
                  <p className="text-xs text-gray-500">{d.pending} to call · {d.done} called</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {canAssign && ticked.size > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-green-300 bg-green-50 px-4 py-3 shadow-md">
          <p className="text-sm font-bold text-green-900">{ticked.size} call{ticked.size === 1 ? '' : 's'} ticked</p>
          <select value={target} onChange={(e) => setTarget(e.target.value)} className={`${FIELD} sm:w-64`} aria-label="Agent number to assign to">
            <option value="">Pick an agent number…</option>
            {agents.map((a) => <option key={a._id} value={a._id}>{a.name} ({a.number}){(a.zones?.length || a.zone) ? ` · ${(a.zones?.length ? a.zones : [a.zone]).map((z) => z.name).join(', ')}` : ''}</option>)}
          </select>
          <button type="button" disabled={!target || assigning} onClick={() => assign(target)}
            className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 disabled:opacity-50">
            <FiHeadphones className="w-4 h-4" /> {assigning ? 'Assigning…' : 'Assign'}
          </button>
          <button type="button" disabled={assigning} onClick={() => assign(null)}
            className="px-3 py-2.5 text-sm font-semibold text-gray-700 border border-gray-200 bg-white rounded-lg hover:bg-gray-50 disabled:opacity-50">Unassign</button>
          <button type="button" onClick={() => setTicked(new Set())} className="px-2 py-2.5 text-sm text-gray-600 hover:underline">Clear</button>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        {canAssign && !loading && rows.length > 0 && (
          <label className="flex items-center gap-2.5 px-5 py-2.5 border-b border-gray-100 bg-gray-50/60 text-xs font-bold uppercase tracking-wide text-gray-500 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-green-600" checked={allTicked} onChange={toggleAll} />
            Tick all on this page to assign them to an agent number
          </label>
        )}
        {loading ? (
          <p className="px-5 py-16 text-center text-sm text-gray-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="px-5 py-16 text-center">
            {status === 'pending' && summary.done > 0 && summary.pending === 0 ? (
              <>
                <FiCheckCircle className="w-10 h-10 mx-auto text-green-500" />
                <p className="mt-3 text-base font-bold text-gray-800">All done for {isToday ? 'today' : niceDay(date).toLowerCase()}.</p>
                <p className="text-sm text-gray-500 mt-1">{summary.done} call{summary.done === 1 ? '' : 's'} made.{' '}
                  <button type="button" onClick={() => setStatus('done')} className="font-bold text-green-700 hover:underline">See who was called</button></p>
              </>
            ) : (
              <>
                <FiPhoneCall className="w-10 h-10 mx-auto text-gray-300" />
                <p className="mt-3 text-base font-bold text-gray-700">
                  {status === 'pending' ? `No ${TYPE[type].one} calls to make on ${niceDay(date).toLowerCase()}.` : `Nobody ${status === 'done' ? 'called' : 'skipped'} on ${niceDay(date).toLowerCase()}.`}
                </p>
                <p className="text-sm text-gray-500 mt-1">{canUpload ? 'Upload a plan, or pick another day.' : 'Pick another day.'}</p>
              </>
            )}
          </div>
        ) : (
          <ol className="divide-y divide-gray-100">
            {rows.map((r) => {
              const st = STATUS[r.status] || STATUS.pending;
              return (
                <li key={r._id} className={`px-5 py-4 transition-colors ${r.status === 'pending' ? 'hover:bg-green-50/40' : 'bg-gray-50/40'}`}>
                  <div className="flex flex-wrap items-start gap-3">
                    {canAssign && (
                      <input type="checkbox" className="w-4 h-4 mt-3 accent-green-600 shrink-0" checked={ticked.has(r._id)}
                        onChange={() => toggleTick(r._id)} aria-label={`Tick ${label(r)}`} />
                    )}
                    <span className="w-10 h-10 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center text-sm font-extrabold shrink-0">{initials(label(r))}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="text-sm font-bold text-gray-900">{label(r)}</span>
                        {r.type === 'vendor' && r.person.businessName && r.person.name && <span className="text-xs text-gray-500">{r.person.name}</span>}
                        <span className={`px-2.5 py-0.5 rounded-full border text-xs font-bold ${st.cls}`}>{st.label}</span>
                        {r.type === 'vendor' && r.person.approvalStatus && (
                          <span className={`px-2 py-0.5 rounded border text-xs font-semibold capitalize ${r.person.approvalStatus === 'approved' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>{r.person.approvalStatus}</span>
                        )}
                        {r.zones.length > 0 && <span className="inline-flex items-center gap-1 text-xs text-gray-500"><FiMapPin className="w-3 h-3" />{r.zones.join(', ')}</span>}
                        {r.agent
                          ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700"><FiHeadphones className="w-3 h-3" />{r.agent.name} ({r.agent.number})</span>
                          : canAssign && <span className="text-xs text-gray-400 italic">Not assigned</span>}
                      </div>

                      {r.services.length > 0 && <p className="text-xs text-gray-600 mt-1">{r.services.map((s) => s.title).join(', ')}</p>}
                      {(r.note || r.person.note) && <p className="text-xs text-gray-600 mt-1 whitespace-pre-wrap"><span className="font-bold text-gray-400 uppercase">Note </span>{r.note || r.person.note}</p>}
                      {r.person.altPhone && (
                        <a href={IS_PHONE ? dialHref(r.person.altPhone) : undefined} onClick={() => { if (!IS_PHONE) copyNumber(r.person.altPhone); }} className="cursor-pointer inline-flex items-center gap-1 text-xs text-gray-500 hover:text-green-700 mt-1"><FiPhone className="w-3 h-3" /> also {r.person.altPhone}</a>
                      )}
                      {r.status === 'done' && r.doneAt && (
                        <p className="flex items-center gap-1 text-xs text-green-700 mt-1"><FiCheck className="w-3 h-3" /> Called {when(r.doneAt)}</p>
                      )}
                      {(r.lastCall?.calledAt || r.person.lastContactedAt || r.person.followUpDate) && (
                        <button type="button" onClick={() => setCallDetailsFor(r)}
                          className="mt-2 w-full rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2 text-left text-xs text-gray-700 hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-400/30">
                          <span className="font-bold text-blue-900">Previous call details</span>
                          <span className="block mt-1"><b>Last call:</b> {when(r.lastCall?.calledAt || r.person.lastContactedAt)}{r.callCount > 0 && <> · <b>{r.callCount}</b> call{r.callCount === 1 ? '' : 's'} so far</>} <span className="text-blue-700 underline">{r.callCount > 1 ? 'View all calls' : 'View details'}</span></span>
                          <span className="block"><b>Next follow-up:</b> {r.person.followUpDate ? dateOnly(r.person.followUpDate) : 'Not scheduled'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* tick to open the follow-up / call details form for this person, without placing a call */}
                      <label title="Tick to add call details and the next follow-up" className="flex items-center cursor-pointer p-1">
                        <input type="checkbox" className="w-4 h-4 accent-green-600 cursor-pointer" checked={false}
                          onChange={() => setFormFor({ ...r, callStartedAt: new Date().toISOString() })}
                          aria-label={`Add follow-up for ${label(r)}`} />
                      </label>
                      <button type="button" disabled={callingId === r._id} onClick={() => callPlannedPerson(r)}
                        title={r.status === 'pending' && r.agent ? 'Start a call through this assigned agent' : 'Call or copy the number'}
                        className="flex items-center gap-2 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 shadow-sm cursor-pointer disabled:opacity-60 disabled:cursor-wait">
                        {callingId === r._id ? <FiLoader className="w-4 h-4 animate-spin" /> : <FiPhoneCall className="w-4 h-4" />} {r.person.phone}
                      </button>
                      {r.status === 'pending' ? (
                        <>
                          <button type="button" onClick={() => mark(r, 'skipped')} title="Skip this call" aria-label="Skip this call"
                            className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 border border-gray-200"><FiSlash className="w-4 h-4" /></button>
                        </>
                      ) : (
                        <button type="button" onClick={() => mark(r, 'pending')} title="Put back on the list" aria-label="Put back on the list"
                          className="p-2 rounded-lg text-blue-600 hover:bg-blue-50 border border-gray-200"><FiRotateCcw className="w-4 h-4" /></button>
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

      {callDetailsFor && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setCallDetailsFor(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="call-history-title" className="my-auto w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-6 py-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-blue-600">Previous call</p>
                <h2 id="call-history-title" className="mt-1 text-xl font-bold text-gray-900">{label(callDetailsFor)}</h2>
                <p className="mt-1 text-sm text-gray-500">{callDetailsFor.person.phone}</p>
              </div>
              <button type="button" onClick={() => setCallDetailsFor(null)} aria-label="Close call details" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><FiX className="h-5 w-5" /></button>
            </div>
            <div className="grid gap-4 p-6 md:grid-cols-2">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Call information</p>
                <dl className="mt-3 space-y-3 text-sm">
                  <div><dt className="text-gray-500">Last called</dt><dd className="font-semibold text-gray-900">{fullWhen(callDetailsFor.lastCall?.calledAt || callDetailsFor.person.lastContactedAt)}</dd></div>
                  <div><dt className="text-gray-500">Recorded by</dt><dd className="font-semibold text-gray-900">{callDetailsFor.lastCall?.adminName || 'Admin details unavailable'}</dd></div>
                  <div><dt className="text-gray-500">Next follow-up</dt><dd className="font-semibold text-gray-900">{callDetailsFor.person.followUpDate ? fullWhen(callDetailsFor.person.followUpDate) : 'Not scheduled'}</dd></div>
                  {callDetailsFor.agent && <div><dt className="text-gray-500">Assigned IVR</dt><dd className="font-semibold text-gray-900">{callDetailsFor.agent.name} · {callDetailsFor.agent.number}</dd></div>}
                </dl>
              </div>
              <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-blue-800">
                  All calls{!callHistory.loading && callHistory.calls.length > 0 ? ` (${callHistory.calls.length})` : ''} · what was discussed
                </p>
                {callHistory.loading ? (
                  <p className="mt-3 flex items-center gap-2 text-sm text-gray-500"><FiLoader className="w-4 h-4 animate-spin" /> Loading the call history…</p>
                ) : callHistory.calls.length > 0 ? (
                  <ol className="mt-3 max-h-96 space-y-3 overflow-y-auto pr-1">
                    {callHistory.calls.map((c, idx) => (
                      <li key={c._id} className="rounded-lg border border-blue-100 bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs">
                          <span className="font-bold text-gray-800">#{callHistory.calls.length - idx} · {fullWhen(c.calledAt || c.at)}</span>
                          <span className="text-gray-500">by {c.by || 'Admin'}</span>
                        </div>
                        {c.changes?.length ? (
                          <div className="mt-2 space-y-1.5">
                            {c.changes.map((change, i) => (
                              <p key={`${change.field || change.label}-${i}`} className="text-sm text-gray-800 break-words">
                                <span className="text-xs font-bold text-gray-500">{change.label || 'Detail'}: </span>
                                <span className="whitespace-pre-wrap">{change.to || '—'}</span>
                              </p>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-2 text-sm text-gray-400">No details were saved for this call.</p>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : callDetailsFor.person.note ? (
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm text-gray-800">{callDetailsFor.person.note}</p>
                ) : (
                  <p className="mt-3 text-sm text-gray-500">No call notes were saved for this person.</p>
                )}
              </div>
            </div>
            <div className="flex justify-end border-t border-gray-100 px-6 py-4">
              <button type="button" onClick={() => setCallDetailsFor(null)} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800">Close</button>
            </div>
          </section>
        </div>
      )}

      {formFor && formFor.type === 'user' && (
        <CustomerFollowUpModal callStartedAt={formFor.callStartedAt} person={formFor.person} zoneNames={formFor.zones || []} labels={labels}
          onClose={() => setFormFor(null)} onSaved={formSaved} />
      )}
      {formFor && formFor.type === 'vendor' && (
        <VendorSupportForm callMode callStartedAt={formFor.callStartedAt} vendor={formFor.person} labels={labels} canManageLabels={can('vendor_signups', 'edit') || can('vendor_active', 'edit')}
          onLabelsChanged={loadLabels} onClose={() => setFormFor(null)} onSaved={formSaved} />
      )}
      {liveCall && (() => {
        const secs = Math.max(0, Math.floor((Date.now() - liveCall.startedAt) / 1000));
        const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
        const connecting = liveCall.phase === 'connecting';
        const who = liveCall.entry.person.businessName || liveCall.entry.person.name || liveCall.entry.person.phone;
        return (
          <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[70] bg-white border border-gray-200 rounded-2xl shadow-2xl p-4">
            <div className="flex items-center gap-3">
              <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${connecting ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
                {connecting ? <FiLoader className="w-5 h-5 animate-spin" /> : <FiPhoneCall className="w-5 h-5 animate-pulse" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-gray-900">{connecting ? 'Connecting…' : 'Calling…'}</p>
                <p className="text-sm text-gray-600 truncate">{who} · {liveCall.entry.person.phone}</p>
              </div>
              {!connecting && <span className="text-sm font-mono font-bold text-gray-700">{clock}</span>}
            </div>
            <p className="mt-2 text-xs text-gray-500">
              {connecting
                ? 'Starting the call. Keep your phone ready.'
                : `Answer your agent phone${liveCall.entry.agent?.name ? ` (${liveCall.entry.agent.name})` : ''}; ${who} is connected after that. When the call is over, tick the box to note what was said.`}
            </p>
            <div className="mt-3 flex gap-2">
              <label className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-bold ${connecting ? 'opacity-50 cursor-not-allowed border-gray-200 text-gray-500' : 'cursor-pointer border-green-300 bg-green-50 text-green-800 hover:bg-green-100'}`}>
                <input type="checkbox" className="w-4 h-4 accent-green-600" disabled={connecting} checked={false} onChange={endLiveCall} />
                Call ended — tick to add details
              </label>
              <button type="button" onClick={() => setLiveCall(null)}
                className="px-3 py-2 border border-gray-200 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-50">Dismiss</button>
            </div>
          </div>
        );
      })()}

      {uploading && <UploadModal date={date} type={type} onClose={() => setUploading(false)} onDone={refresh} />}
    </div>
  );
};

export default CallPlan;
