import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import {
  FiPlus, FiEdit, FiTrash2, FiCopy, FiSearch, FiDownload, FiArrowLeft, FiCheck, FiMinus,
  FiGlobe, FiMapPin, FiSlash, FiEye, FiTool, FiBriefcase, FiSliders, FiRefreshCw, FiChevronRight, FiClock
} from 'react-icons/fi';
import roleService from '../../services/roleService';

/**
 * Roles & Permissions (Super Admin).
 * A role = which admin pages can be opened and which actions are allowed on each, plus the zone rule.
 * The page list and the actions each page really has come from the server (the same catalog the API
 * guard enforces), so every checkbox here maps to a real, enforced right.
 */

const ZONE_SCOPES = [
  { id: 'assigned', title: 'Selected zones', desc: 'Sees only the zones you tick below', Icon: FiMapPin },
  { id: 'all', title: 'All zones', desc: 'Sees data of every zone', Icon: FiGlobe },
  { id: 'none', title: 'No zone data', desc: 'Only pages without zone data (content, settings)', Icon: FiSlash }
];
const PRESET_ICONS = { view: FiEye, operations: FiTool, manager: FiBriefcase, custom: FiSliders };
const WALLET_PERIODS = [
  { id: 'overall', label: 'Overall', desc: 'never resets' },
  { id: 'day', label: 'Per day', desc: 'fills up again every midnight' },
  { id: 'month', label: 'Per month', desc: 'fills up again on the 1st' }
];
const PERIOD_TEXT = { overall: 'overall (never resets)', day: 'per day', month: 'per month' };
const ZONE_LABEL = { all: 'All zones', assigned: 'Selected zones', none: 'No zone data' };
// "Indore, Dewas" for a selected-zones role, otherwise the rule's label
const zoneText = (role) => (role.zoneScope === 'assigned'
  ? ((role.zones || []).map((z) => z.name || z).join(', ') || 'No zone picked')
  : ZONE_LABEL[role.zoneScope] || role.zoneScope);

const toCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
const emptyRole = () => ({ _id: null, name: '', code: '', description: '', type: 'Zone Admin', isActive: true, zoneScope: 'assigned', zones: [], approvalControlEnabled: false, approvalEnabled: false, financialLimit: 0, walletLimitPeriod: 'overall', approvalActions: [], approverRoleId: null, preset: 'custom', isTemplate: false, permissions: {} });
// server list [{page, actions}] <-> editor map {page: Set}
const toMap = (list) => Object.fromEntries((list || []).map((p) => [p.page, new Set(p.actions)]));
const toList = (map) => Object.entries(map).filter(([, set]) => set.size).map(([page, set]) => ({ page, actions: [...set] }));
const countMap = (map) => Object.values(map).reduce((n, set) => n + set.size, 0);

const Section = ({ step, title, hint, children, right }) => (
  <section className="bg-white rounded-xl border border-gray-100 shadow-sm">
    <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
      <div className="flex items-center gap-3 min-w-0">
        <span className="w-7 h-7 shrink-0 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center">{step}</span>
        <div className="min-w-0">
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
          {hint && <p className="text-sm text-gray-500 mt-0.5">{hint}</p>}
        </div>
      </div>
      {right}
    </div>
    <div className="p-5">{children}</div>
  </section>
);

const RolesPermissions = ({ editorRequest, onEditorClosed }) => {
  const [catalog, setCatalog] = useState(null);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState(null); // role being created/edited; null = list view
  const [history, setHistory] = useState([]);
  const [roleAdmins, setRoleAdmins] = useState([]);
  const [activeParent, setActiveParent] = useState(null);
  const [treeSearch, setTreeSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      // the catalog also carries the zone list, so it is read again each time (new zones show up)
      const [c, r] = await Promise.all([roleService.getCatalog(), roleService.getAll()]);
      if (c.success) setCatalog(c.data);
      if (r.success) setRoles(r.data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load roles');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // parent sidebar items in catalog order, each with its pages (rows)
  const tree = useMemo(() => {
    if (!catalog) return [];
    const groups = [];
    catalog.pages.forEach((p) => {
      let g = groups.find((x) => x.group === p.group);
      if (!g) { g = { group: p.group, parents: [] }; groups.push(g); }
      let parent = g.parents.find((x) => x.name === p.parent);
      if (!parent) { parent = { name: p.parent, pages: [] }; g.parents.push(parent); }
      parent.pages.push(p);
    });
    return groups;
  }, [catalog]);
  const allParents = useMemo(() => tree.flatMap((g) => g.parents), [tree]);

  const openEditor = async (role) => {
    if (!catalog) return;
    setActiveParent(allParents[0]?.name || null);
    setTreeSearch('');
    setHistory([]);
    setRoleAdmins([]);
    if (!role) { setDraft(emptyRole()); return; }
    try {
      const res = await roleService.getById(role._id);
      if (!res.success) throw new Error(res.message);
      const r = res.data;
      setDraft({
        ...emptyRole(), ...r,
        zones: (r.zones || []).map((z) => String(z._id || z)),
        approverRoleId: r.approverRoleId ? String(r.approverRoleId._id || r.approverRoleId) : null,
        approvalActions: r.approvalActions || [],
        permissions: toMap(r.permissions)
      });
      setHistory(r.history || []);
      setRoleAdmins(r.admins || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to open role');
    }
  };

  // The parent page (Admin Management) can ask to open "create" from its header button.
  useEffect(() => {
    if (editorRequest && catalog) openEditor(null);
  }, [editorRequest, catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeEditor = () => { setDraft(null); if (onEditorClosed) onEditorClosed(); };

  // ── permission editing (any right implies View; removing View clears the page) ──
  const setRight = (pageId, action, on) => {
    setDraft((d) => {
      const perms = { ...d.permissions };
      const set = new Set(perms[pageId] || []);
      const page = catalog.pages.find((p) => p.id === pageId);
      if (on) {
        set.add(action);
        if (page.actions.includes('view')) set.add('view');
      } else if (action === 'view') {
        set.clear();
      } else {
        set.delete(action);
      }
      perms[pageId] = set;
      return { ...d, permissions: perms, preset: 'custom' };
    });
  };
  // ── wallets (step 5): each wallet choice is the real "adjust wallet" right of its page ──
  const walletKinds = catalog?.walletKinds || [];
  const walletAvailable = (d) => walletKinds.filter((k) => catalog.pages.some((p) => p.group === k.group && d.permissions[p.id]?.size));
  const walletPicked = (d) => walletKinds.filter((k) => d.permissions[k.page]?.has(k.action));
  const setWalletRights = (d, kinds, on) => {
    const perms = { ...d.permissions };
    kinds.forEach((k) => {
      const set = new Set(perms[k.page] || []);
      if (on) { set.add(k.action); set.add('view'); } else set.delete(k.action);
      perms[k.page] = set;
    });
    return perms;
  };
  const toggleApprovalType = (typeId, on) => setDraft((d) => {
    const approvalActions = on ? (d.approvalActions || []).filter((x) => x !== typeId) : [...(d.approvalActions || []), typeId];
    if (typeId !== 'wallet') return { ...d, approvalActions };
    if (on) {
      // un-ticking "Wallet adjustments" also takes away the wallet rights it gave
      return { ...d, approvalActions, preset: 'custom', permissions: setWalletRights(d, walletPicked(d), false) };
    }
    // only one kind of wallet possible: no need to ask, give it at once
    const avail = walletAvailable(d);
    if (avail.length === 1) return { ...d, approvalActions, preset: 'custom', permissions: setWalletRights(d, avail, true) };
    return { ...d, approvalActions };
  });
  const toggleWalletKind = (kind, on) => setDraft((d) => ({ ...d, preset: 'custom', permissions: setWalletRights(d, [kind], on) }));

  const setPageAll = (page, on) => setDraft((d) => ({ ...d, preset: 'custom', permissions: { ...d.permissions, [page.id]: new Set(on ? page.actions : []) } }));
  const setParentAll = (parent, on) => setDraft((d) => {
    const perms = { ...d.permissions };
    parent.pages.forEach((p) => { perms[p.id] = new Set(on ? p.actions : []); });
    return { ...d, preset: 'custom', permissions: perms };
  });
  const applyPreset = (preset) => {
    if (countMap(draft.permissions) > 0 && preset.id !== draft.preset && !window.confirm(`Replace the current rights with the "${preset.name}" preset?`)) return;
    setDraft((d) => ({ ...d, preset: preset.id, permissions: preset.id === 'custom' ? d.permissions : toMap(preset.permissions) }));
  };
  const copyFrom = async (roleId) => {
    if (!roleId) return;
    try {
      const res = await roleService.getById(roleId);
      if (!res.success) throw new Error(res.message);
      setDraft((d) => ({ ...d, preset: 'custom', permissions: toMap(res.data.permissions) }));
      toast.success(`Rights copied from ${res.data.name}. Check the zone access too.`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to copy rights');
    }
  };

  const save = async () => {
    const name = draft.name.trim();
    if (!name) return toast.error('Role name is required.');
    const code = toCode(draft.code || name);
    if (!code) return toast.error('Role code is required.');
    if (draft.zoneScope === 'assigned' && !draft.zones.length) return toast.error('Tick at least one zone in step 2 (Zone access).');
    if (draft.approvalEnabled && !(draft.approvalActions || []).length) return toast.error('Step 5: tick at least one kind of action that needs approval.');
    if (draft.approvalEnabled && (draft.approvalActions || []).includes('wallet') && !walletPicked(draft).length) {
      return toast.error(walletAvailable(draft).length
        ? 'Step 5: pick which wallets this role can adjust (customer / vendor / shop owner).'
        : 'Step 5: Wallet adjustments needs the Users, Vendors or Shop Owners pages in step 4 first.');
    }
    if (countMap(draft.permissions) === 0 && !window.confirm('This role has no rights yet, so its admins will see no pages. Save anyway?')) return;
    setSaving(true);
    try {
      const body = { name, code, description: draft.description, type: draft.type, isActive: draft.isActive, zoneScope: draft.zoneScope, zones: draft.zoneScope === 'assigned' ? draft.zones : [], approvalControlEnabled: !!draft.approvalControlEnabled, approvalEnabled: !!draft.approvalEnabled, financialLimit: Number(draft.financialLimit || 0), walletLimitPeriod: draft.walletLimitPeriod || 'overall', approvalActions: draft.approvalEnabled ? (draft.approvalActions || []) : [], approverRoleId: draft.approvalEnabled ? (draft.approverRoleId || null) : null, preset: draft.preset, isTemplate: draft.isTemplate, permissions: toList(draft.permissions) };
      const res = draft._id ? await roleService.update(draft._id, body) : await roleService.create(body);
      if (!res.success) throw new Error(res.message);
      toast.success(res.message || 'Role saved');
      closeEditor();
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to save role');
    } finally {
      setSaving(false);
    }
  };

  // ── list actions ──
  const duplicate = async (role) => {
    try {
      const res = await roleService.duplicate(role._id);
      if (!res.success) throw new Error(res.message);
      toast.success(res.message);
      await load();
      openEditor(res.data);
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to copy role'); }
  };
  const toggle = async (role) => {
    if (role.isActive && role.adminCount > 0 && !window.confirm(`${role.adminCount} admin(s) use "${role.name}". Deactivating it removes their access to every page. Continue?`)) return;
    try {
      const res = await roleService.toggleStatus(role._id);
      if (!res.success) throw new Error(res.message);
      toast.success(res.message);
      load();
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to change status'); }
  };
  const remove = async (role) => {
    if (!window.confirm(`Delete role "${role.name}"? This cannot be undone.`)) return;
    try {
      const res = await roleService.remove(role._id);
      if (!res.success) throw new Error(res.message);
      toast.success('Role deleted');
      load();
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to delete role'); }
  };
  const exportCsv = () => {
    const titleOf = (id) => { const p = catalog?.pages.find((x) => x.id === id); return p ? (p.child ? `${p.parent} > ${p.child}` : p.parent) : id; };
    const rows = [['Role', 'Code', 'Type', 'Status', 'Zone access', 'Admins', 'Rights', 'Permissions']].concat(roles.map((r) => [
      r.name, r.code, r.type, r.isActive ? 'Active' : 'Inactive', zoneText(r), r.adminCount, r.rights,
      (r.permissions || []).map((p) => `${titleOf(p.page)}: ${p.actions.join('/')}`).join(' | ')
    ]));
    const csv = rows.map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'doormeets-roles.csv'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (loading && !catalog) return <div className="text-center py-12 text-gray-500 text-base">Loading...</div>;
  if (!catalog) return <div className="text-center py-12 text-gray-500 text-base">Could not load the permission list. Refresh to try again.</div>;

  // ───────────────────────────── LIST ─────────────────────────────
  if (!draft) {
    const q = search.trim().toLowerCase();
    const shown = roles.filter((r) => !q || `${r.name} ${r.code} ${r.type} ${r.description}`.toLowerCase().includes(q));
    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search roles..." className="w-full pl-9 pr-3 py-2 text-base border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white" />
          </div>
          <div className="flex gap-2 sm:ml-auto">
            <button onClick={exportCsv} disabled={!roles.length} className="flex items-center gap-2 px-3 py-2 text-base font-semibold border border-gray-200 bg-white text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50"><FiDownload /> Export CSV</button>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
          <table className="w-full min-w-[820px] text-base">
            <thead>
              <tr className="bg-gray-50 text-left text-sm font-semibold text-gray-600">
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Zone access</th>
                <th className="px-4 py-3 text-center">Rights</th>
                <th className="px-4 py-3 text-center">Admins</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((r) => (
                <tr key={r._id} className="hover:bg-gray-50/60">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-gray-900">{r.name}</p>
                    <p className="text-[11px] text-gray-400">{r.code}{r.description ? ` · ${r.description}` : ''}</p>
                    {r.approvalEnabled && (
                      <p className="text-[11px] text-amber-700 mt-0.5">
                        Needs approval above ₹{Number(r.financialLimit || 0).toLocaleString('en-IN')} · approver {r.approverRoleId?.name || 'Super Admin'}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-700">{r.type}</td>
                  <td className="px-4 py-3 text-gray-700 max-w-[220px]">{zoneText(r)}</td>
                  <td className="px-4 py-3 text-center font-semibold text-gray-800">{r.rights}</td>
                  <td className="px-4 py-3 text-center text-gray-700">{r.adminCount}</td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${r.isActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{r.isActive ? 'Active' : 'Inactive'}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => openEditor(r)} title="Edit" className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg"><FiEdit /></button>
                      <button onClick={() => duplicate(r)} title="Copy" className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg"><FiCopy /></button>
                      <button onClick={() => toggle(r)} className={`text-sm px-2.5 py-1.5 rounded-lg font-medium ${r.isActive ? 'bg-red-50 text-red-600 hover:bg-red-100' : 'bg-green-50 text-green-600 hover:bg-green-100'}`}>{r.isActive ? 'Deactivate' : 'Activate'}</button>
                      <button onClick={() => remove(r)} disabled={r.adminCount > 0} title={r.adminCount > 0 ? 'Give its admins another role first' : 'Delete'} className="p-2 text-red-500 hover:bg-red-50 rounded-lg disabled:opacity-30 disabled:hover:bg-transparent"><FiTrash2 /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-gray-400 text-base">{roles.length ? 'No role matches your search.' : 'No roles yet. Create a role, then give it to admins in the Administrators tab.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ───────────────────────────── EDITOR ─────────────────────────────
  const parent = allParents.find((p) => p.name === activeParent) || allParents[0];
  const tq = treeSearch.trim().toLowerCase();
  const parentRights = (pa) => pa.pages.reduce((n, p) => n + (draft.permissions[p.id]?.size || 0), 0);
  const parentTotal = (pa) => pa.pages.reduce((n, p) => n + p.actions.length, 0);
  const usedActions = catalog.actions.filter((a) => parent?.pages.some((p) => p.actions.includes(a.id)));
  const totalRights = countMap(draft.permissions);
  const pagesWithAccess = Object.values(draft.permissions).filter((s) => s.size).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={closeEditor} className="p-2 border border-gray-200 rounded-lg bg-white hover:bg-gray-50" title="Back to roles"><FiArrowLeft /></button>
        <div>
          <h2 className="text-xl font-bold text-gray-900">{draft._id ? 'Edit Role' : 'Create Role'}</h2>
          <p className="text-sm text-gray-500">Pick the zones, the pages this role can open and what it can do on each. Then give the role to an admin in the Administrators tab.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <Section step={1} title="Basic information">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="block text-sm font-semibold text-gray-700 mb-1">Role name *</span>
                <input value={draft.name} maxLength={80} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value, code: d._id || d.codeTouched ? d.code : toCode(e.target.value) }))} placeholder="Zone Support Executive" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </label>
              <label className="block">
                <span className="block text-sm font-semibold text-gray-700 mb-1">Role code *</span>
                <div className="flex gap-2">
                  <input value={draft.code} maxLength={40} onChange={(e) => setDraft((d) => ({ ...d, code: toCode(e.target.value), codeTouched: true }))} placeholder="ZONE_SUPPORT" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base font-mono focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  <button type="button" title="Make from the name" onClick={() => setDraft((d) => ({ ...d, code: toCode(d.name) }))} className="px-3 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50"><FiRefreshCw className="w-4 h-4" /></button>
                </div>
              </label>
              <label className="block sm:col-span-2">
                <span className="block text-sm font-semibold text-gray-700 mb-1">Description</span>
                <textarea value={draft.description} maxLength={500} rows={2} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} placeholder="What this role is for..." className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </label>
              <label className="block">
                <span className="block text-sm font-semibold text-gray-700 mb-1">Role type</span>
                <select value={draft.type} onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value }))} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                  {catalog.roleTypes.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
              <div>
                <span className="block text-sm font-semibold text-gray-700 mb-1">Status</span>
                <button type="button" onClick={() => setDraft((d) => ({ ...d, isActive: !d.isActive }))} className="flex items-center gap-2 py-2">
                  <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${draft.isActive ? 'bg-blue-600' : 'bg-gray-300'}`}>
                    <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${draft.isActive ? 'translate-x-4' : 'translate-x-1'}`} />
                  </span>
                  <span className="text-base text-gray-700">{draft.isActive ? 'Active' : 'Inactive (its admins see nothing)'}</span>
                </button>
              </div>
              <div className="sm:col-span-2 flex items-start justify-between gap-3 p-3 rounded-lg border border-gray-200 bg-gray-50">
                <div>
                  <span className="block text-sm font-semibold text-gray-800">Approval Control</span>
                  <span className="block text-sm text-gray-500 mt-0.5">
                    {draft.approvalControlEnabled
                      ? 'ON — vendor / KYC / category / brand approvals by these admins apply at once, no Super Admin review.'
                      : 'OFF — these approvals go to the Super Admin for review first (Pending Proposals).'}
                  </span>
                </div>
                <button type="button" onClick={() => setDraft((d) => ({ ...d, approvalControlEnabled: !d.approvalControlEnabled }))} className="shrink-0 mt-0.5" aria-label="Approval Control">
                  <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${draft.approvalControlEnabled ? 'bg-blue-600' : 'bg-gray-300'}`}>
                    <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${draft.approvalControlEnabled ? 'translate-x-4' : 'translate-x-1'}`} />
                  </span>
                </button>
              </div>
            </div>
          </Section>
        </div>

        <div className="space-y-4">
          <Section step={2} title="Zone access">
            <div className="space-y-2">
              {ZONE_SCOPES.map((z) => (
                <button key={z.id} type="button" onClick={() => setDraft((d) => ({ ...d, zoneScope: z.id }))}
                  className={`w-full text-left flex items-start gap-3 p-3 rounded-lg border transition-colors ${draft.zoneScope === z.id ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                  <z.Icon className={`w-4 h-4 mt-0.5 ${draft.zoneScope === z.id ? 'text-blue-600' : 'text-gray-400'}`} />
                  <span><span className="block text-base font-semibold text-gray-800">{z.title}</span><span className="block text-sm text-gray-500">{z.desc}</span></span>
                </button>
              ))}
            </div>
            {draft.zoneScope === 'assigned' && (
              <div className="mt-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-semibold text-gray-700">Zones * <span className="font-normal text-gray-500">({draft.zones.length} selected)</span></span>
                  {(catalog.zones || []).length > 0 && (
                    <button type="button" className="text-[11px] font-semibold text-blue-600 hover:underline"
                      onClick={() => setDraft((d) => ({ ...d, zones: d.zones.length === catalog.zones.length ? [] : catalog.zones.map((z) => String(z._id)) }))}>
                      {draft.zones.length === (catalog.zones || []).length ? 'Clear' : 'Select all'}
                    </button>
                  )}
                </div>
                <div className="max-h-56 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
                  {(catalog.zones || []).map((z) => {
                    const id = String(z._id);
                    const on = draft.zones.includes(id);
                    return (
                      <label key={id} className={`flex items-center gap-2 px-3 py-2 text-base cursor-pointer ${on ? 'bg-blue-50/60' : 'hover:bg-gray-50'}`}>
                        <input type="checkbox" checked={on} className="w-4 h-4 accent-blue-600"
                          onChange={() => setDraft((d) => ({ ...d, zones: on ? d.zones.filter((x) => x !== id) : [...d.zones, id] }))} />
                        <span className="text-gray-800">{z.name}</span>
                        {!z.isActive && <span className="ml-auto text-[10px] text-gray-400">inactive</span>}
                      </label>
                    );
                  })}
                  {(catalog.zones || []).length === 0 && <p className="px-3 py-3 text-sm text-red-500">No zones found. Create one under Zone Management first.</p>}
                </div>
                <p className="text-[11px] text-gray-500 mt-1.5">Every admin with this role sees only bookings, vendors, users and payments of these zones.</p>
              </div>
            )}
          </Section>
        </div>
      </div>

      <Section step={3} title="Start from a preset" hint="Optional. A preset fills the rights below; you can change them after.">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {catalog.presets.map((p) => {
            const Icon = PRESET_ICONS[p.id] || FiSliders;
            return (
              <button key={p.id} type="button" onClick={() => applyPreset(p)}
                className={`text-left p-3 rounded-lg border transition-colors ${draft.preset === p.id ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                <span className="flex items-center gap-2 text-base font-semibold text-gray-800"><Icon className="text-blue-600" /> {p.name}</span>
                <span className="block text-sm text-gray-500 mt-1">{p.desc}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section step={4} title="Menu & permissions" hint="Left: the admin sidebar. Right: what this role can do on each page. A dash means the page has no such action."
        right={(
          <select value="" onChange={(e) => copyFrom(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700 max-w-[180px]">
            <option value="">Copy from role…</option>
            {roles.filter((r) => r._id !== draft._id).map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}
          </select>
        )}>
        <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4">
          <aside className="lg:border-r lg:border-gray-100 lg:pr-3">
            <div className="relative mb-2">
              <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
              <input value={treeSearch} onChange={(e) => setTreeSearch(e.target.value)} placeholder="Search pages..." className="w-full pl-8 pr-2 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div className="max-h-[220px] lg:max-h-[520px] overflow-y-auto space-y-3 pr-1">
              {tree.map((g) => {
                const parents = g.parents.filter((pa) => !tq || `${pa.name} ${pa.pages.map((p) => p.child || '').join(' ')}`.toLowerCase().includes(tq));
                if (!parents.length) return null;
                return (
                  <div key={g.group}>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 px-2 mb-1">{g.group}</p>
                    {parents.map((pa) => {
                      const got = parentRights(pa);
                      const active = parent?.name === pa.name;
                      return (
                        <button key={pa.name} type="button" onClick={() => setActiveParent(pa.name)}
                          className={`w-full flex items-center gap-2 px-2 py-2 rounded-lg text-left text-sm ${active ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-gray-700 hover:bg-gray-50'}`}>
                          <span className="truncate flex-1">{pa.name}</span>
                          {got > 0 && <span className={`shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${got === parentTotal(pa) ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>{got}/{parentTotal(pa)}</span>}
                          <FiChevronRight className="w-3.5 h-3.5 shrink-0 text-gray-300" />
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </aside>

          {parent && (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <p className="text-base font-bold text-gray-900">{parent.name}</p>
                  <p className="text-sm text-gray-500">{parent.pages.length > 1 || parent.pages[0].child ? `${parent.pages.length} page(s) in this menu` : 'One page'}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setParentAll(parent, true)} className="flex items-center gap-1 px-3 py-1.5 text-sm font-semibold bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100"><FiCheck /> Select all</button>
                  <button type="button" onClick={() => setParentAll(parent, false)} className="flex items-center gap-1 px-3 py-1.5 text-sm font-semibold bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"><FiMinus /> Clear</button>
                </div>
              </div>
              <div className="overflow-x-auto border border-gray-100 rounded-lg">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-gray-600">
                      <th className="text-left font-semibold px-3 py-2.5 min-w-[170px]">Page</th>
                      {usedActions.map((a) => <th key={a.id} className="font-semibold px-2 py-2.5 text-center whitespace-nowrap">{a.label}</th>)}
                      <th className="font-semibold px-2 py-2.5 text-center">All</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {parent.pages.map((p) => {
                      const set = draft.permissions[p.id] || new Set();
                      const full = p.actions.every((a) => set.has(a));
                      return (
                        <tr key={p.id} className="hover:bg-gray-50/60">
                          <td className="px-3 py-2.5 font-medium text-gray-800">
                            {p.child || p.parent}
                            {p.hints && (
                              <span className="block text-[11px] font-normal text-gray-500">
                                {Object.entries(p.hints).map(([a, h]) => `${catalog.actions.find((x) => x.id === a)?.label || a} = ${h}`).join(' · ')}
                              </span>
                            )}
                          </td>
                          {usedActions.map((a) => (
                            <td key={a.id} className="px-2 py-2.5 text-center">
                              {p.actions.includes(a.id)
                                ? <input type="checkbox" checked={set.has(a.id)} onChange={(e) => setRight(p.id, a.id, e.target.checked)} aria-label={`${p.child || p.parent} ${a.label}`} title={p.hints?.[a.id]} className="w-4 h-4 text-blue-600 rounded border-gray-300 cursor-pointer" />
                                : <span className="text-gray-300">—</span>}
                            </td>
                          ))}
                          <td className="px-2 py-2.5 text-center">
                            <input type="checkbox" checked={full} onChange={(e) => setPageAll(p, e.target.checked)} aria-label={`${p.child || p.parent} all`} className="w-4 h-4 text-blue-600 rounded border-gray-300 cursor-pointer" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-gray-400 mt-2">Any right on a page also gives View on it. Removing View removes every right on that page.</p>
            </div>
          )}
        </div>
      </Section>

      <Section step={5} title="Approval & limits" hint="Optional. Money and sensitive actions of this role can wait for another role's approval (maker-checker).">
        <div className="space-y-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 mt-0.5 accent-blue-600" checked={!!draft.approvalEnabled}
              onChange={(e) => setDraft((d) => ({ ...d, approvalEnabled: e.target.checked }))} />
            <span>
              <span className="block text-base font-semibold text-gray-800">Some actions of this role need approval</span>
              <span className="block text-sm text-gray-500">The action is not done at once: it goes to the approver below and runs only after they approve it.</span>
            </span>
          </label>

          {draft.approvalEnabled && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2">
                <span className="block text-sm font-semibold text-gray-700 mb-1.5">Which actions need approval *</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(catalog.approvalTypes || []).map((t) => {
                    const on = (draft.approvalActions || []).includes(t.id);
                    return (
                      <label key={t.id} className={`flex items-start gap-2 p-3 rounded-lg border cursor-pointer ${on ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                        <input type="checkbox" className="w-4 h-4 mt-0.5 accent-blue-600" checked={on}
                          onChange={() => toggleApprovalType(t.id, on)} />
                        <span>
                          <span className="block text-base font-semibold text-gray-800">{t.label}{t.money ? '' : ' (always)'}</span>
                          <span className="block text-[11px] text-gray-500">{t.desc}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {(draft.approvalActions || []).includes('wallet') && (() => {
                  const avail = walletAvailable(draft);
                  const picked = walletPicked(draft).map((k) => k.id);
                  return (
                    <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                      <span className="block text-sm font-semibold text-gray-800">Which wallets can this role adjust? *</span>
                      {avail.length === 0 && (
                        <p className="text-sm text-red-600 mt-1">Give this role the Users, Vendors or Shop Owners pages in step 4 first.</p>
                      )}
                      {avail.length === 1 && (
                        <p className="text-sm text-gray-700 mt-1">
                          <FiCheck className="inline text-green-600 mr-1" />{avail[0].label} (this role only has {avail[0].group.replace(' Management', '').toLowerCase()} pages, so only this wallet)
                        </p>
                      )}
                      {avail.length > 1 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {walletKinds.map((k) => {
                            const can = avail.some((a) => a.id === k.id);
                            const on = picked.includes(k.id);
                            return (
                              <label key={k.id} title={can ? '' : `Give the ${k.group.replace(' Management', '')} pages in step 4 first`}
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm ${!can ? 'opacity-40 cursor-not-allowed border-gray-200 bg-white' : on ? 'border-blue-500 bg-white font-semibold cursor-pointer' : 'border-gray-200 bg-white cursor-pointer hover:bg-gray-50'}`}>
                                <input type="checkbox" className="w-4 h-4 accent-blue-600" disabled={!can} checked={on} onChange={() => toggleWalletKind(k, !on)} />
                                {k.label}
                              </label>
                            );
                          })}
                        </div>
                      )}
                      {picked.length > 0 && (
                        <p className="text-[11px] text-gray-500 mt-2">
                          Its admins get an Adjust wallet button for these. Together they can adjust up to ₹{Number(draft.financialLimit || 0).toLocaleString('en-IN')} {PERIOD_TEXT[draft.walletLimitPeriod || 'overall']}; after that each change goes for approval.
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div className="space-y-3">
                <label className="block">
                  <span className="block text-sm font-semibold text-gray-700 mb-1">Money limit (₹)</span>
                  <input type="number" min="0" step="1" value={draft.financialLimit ?? 0}
                    onChange={(e) => setDraft((d) => ({ ...d, financialLimit: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  <span className="block text-[11px] text-gray-500 mt-1">
                    Refunds and payouts: each one up to ₹{Number(draft.financialLimit || 0).toLocaleString('en-IN')} is done at once, above it needs approval. 0 = every amount needs approval.
                  </span>
                </label>
                {(draft.approvalActions || []).includes('wallet') && (
                  <div>
                    <span className="block text-sm font-semibold text-gray-700 mb-1">Wallet limit counts</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {WALLET_PERIODS.map((w) => {
                        const on = (draft.walletLimitPeriod || 'overall') === w.id;
                        return (
                          <button key={w.id} type="button" onClick={() => setDraft((d) => ({ ...d, walletLimitPeriod: w.id }))}
                            className={`px-2 py-2 rounded-lg border text-center ${on ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
                            <span className="block text-sm font-semibold">{w.label}</span>
                            <span className="block text-[10px] text-gray-500 leading-tight">{w.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                    <span className="block text-[11px] text-gray-500 mt-1">
                      All wallet changes of one admin (customer + vendor + shop owner) add up to ₹{Number(draft.financialLimit || 0).toLocaleString('en-IN')} {PERIOD_TEXT[draft.walletLimitPeriod || 'overall']}. A change bigger than what is left goes for approval in full.
                    </span>
                  </div>
                )}
                <label className="block">
                  <span className="block text-sm font-semibold text-gray-700 mb-1">Who approves</span>
                  <select value={draft.approverRoleId || ''} onChange={(e) => setDraft((d) => ({ ...d, approverRoleId: e.target.value || null }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                    <option value="">Super Admin only</option>
                    {roles.filter((r) => r._id !== draft._id).map((r) => (
                      <option key={r._id} value={r._id}>{r.name}{r.isActive ? '' : ' (inactive)'} — {zoneText(r)}</option>
                    ))}
                  </select>
                  <span className="block text-[11px] text-gray-500 mt-1">
                    An admin of this role in the same zone approves; the Super Admin can always approve. If the amount is above the approver's own limit, it goes one level up.
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>
      </Section>

      <Section step={6} title="Save role">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg bg-blue-50 border border-blue-100 p-4 text-base text-gray-700 space-y-1">
            <p className="font-bold text-gray-900">{draft.name || 'Unnamed role'}</p>
            <p>{draft.type} · {draft.isActive ? 'Active' : 'Inactive'}</p>
            <p>Zones: {draft.zoneScope === 'assigned'
              ? ((catalog.zones || []).filter((z) => draft.zones.includes(String(z._id))).map((z) => z.name).join(', ') || <span className="text-red-600">none picked yet</span>)
              : ZONE_LABEL[draft.zoneScope]}</p>
            <p>Pages: <b>{pagesWithAccess}</b> · Rights: <b>{totalRights}</b></p>
            <p>Approvals: {draft.approvalControlEnabled ? 'apply directly' : 'Super Admin review'}</p>
            {walletPicked(draft).length > 0 && (
              <p>Wallets it can adjust: <b>{walletPicked(draft).map((k) => k.label.replace(' wallet', '')).join(', ')}</b>
                {draft.approvalEnabled && (draft.approvalActions || []).includes('wallet')
                  ? ` · ₹${Number(draft.financialLimit || 0).toLocaleString('en-IN')} in total ${PERIOD_TEXT[draft.walletLimitPeriod || 'overall']}, then approval`
                  : ' · no limit (Wallet adjustments is not under approval)'}</p>
            )}
            <p>Maker-checker: {draft.approvalEnabled
              ? `${(catalog.approvalTypes || []).filter((t) => (draft.approvalActions || []).includes(t.id)).map((t) => t.label).join(', ') || 'nothing ticked'} · limit ₹${Number(draft.financialLimit || 0).toLocaleString('en-IN')} · approver ${roles.find((r) => r._id === draft.approverRoleId)?.name || 'Super Admin'}`
              : 'off'}</p>
            {draft._id && <p>Used by {roleAdmins.length} admin(s){roleAdmins.length ? `: ${roleAdmins.map((a) => a.name).join(', ')}` : ''}</p>}
          </div>
          <div className="flex flex-col justify-between gap-3">
            {history.length > 0 && (
              <div className="text-sm text-gray-600 max-h-28 overflow-y-auto space-y-1">
                <p className="font-semibold text-gray-700 flex items-center gap-1"><FiClock /> Recent changes</p>
                {history.map((h, i) => <p key={i}>{new Date(h.at).toLocaleString()} — {h.byName ? `${h.byName}: ` : ''}{h.change}</p>)}
              </div>
            )}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={closeEditor} className="px-4 py-2 border border-gray-200 text-gray-700 text-base font-medium rounded-lg hover:bg-gray-50">Cancel</button>
              <button type="button" onClick={save} disabled={saving} className="px-5 py-2 bg-blue-600 text-white text-base font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-60">{saving ? 'Saving...' : (draft._id ? 'Save changes' : 'Create role')}</button>
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
};

export default RolesPermissions;
