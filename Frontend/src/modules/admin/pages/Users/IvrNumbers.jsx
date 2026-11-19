import React, { useCallback, useEffect, useState } from 'react';
import {
  FiPlus, FiEdit2, FiTrash2, FiPhone, FiMapPin, FiUsers, FiRefreshCw, FiX, FiCheck, FiSlash, FiPhoneCall
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import adminCrmService from '../../../../services/adminCrmService';
import useAdminRole from '../../hooks/useAdminRole';

/**
 * Admin > User Management > IVR Numbers.
 *
 * An IVR number is only a line: a name, the number and the one zone it works in. Nobody signs in as
 * one. Keep all of them here, then assign calls to them on Today's Calls: the zone admin of a number's
 * zone sees the calls assigned to it, and nothing else.
 */

const FIELD = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500';
const LABEL = 'block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5';

const AssignedPeople = ({ agent, onClose }) => {
  const [data, setData] = useState(undefined); // undefined = loading
  useEffect(() => {
    let alive = true;
    adminCrmService.ivr.people(agent._id).then((r) => { if (alive) setData(r?.success ? r.data : null); });
    return () => { alive = false; };
  }, [agent._id]);
  const Section = ({ title, rows }) => (
    <div>
      <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">{title} ({rows.length})</p>
      {rows.length === 0 ? <p className="text-sm text-gray-400">None assigned.</p> : (
        <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
          {rows.map((r) => (
            <li key={r._id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="font-medium text-gray-800 truncate">{r.name || 'Unnamed'}</span>
              <span className="text-gray-600 shrink-0">{r.phone}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg my-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100">
          <div>
            <p className="text-base font-bold text-gray-900">{agent.name} ({agent.number})</p>
            <p className="text-xs text-gray-500">{agent.admin ? `Zone admin: ${agent.admin.name}` : 'No zone admin linked'}</p>
          </div>
          <button type="button" onClick={onClose} className="text-sm font-bold text-gray-500 hover:text-gray-800">Close</button>
        </div>
        <div className="p-5 space-y-4">
          {data === undefined && <p className="text-sm text-gray-500">Loading…</p>}
          {data === null && <p className="text-sm text-red-500">Could not load the assigned people.</p>}
          {data && (<><Section title="Users" rows={data.users} /><Section title="Vendors" rows={data.vendors} /></>)}
        </div>
      </div>
    </div>
  );
};

const AgentForm = ({ agent, zones, onClose, onSaved }) => {
  const editing = !!agent;
  const [form, setForm] = useState({
    name: agent?.name || '',
    number: agent?.number || '',
    zoneIds: (agent?.zones?.length ? agent.zones : (agent?.zone ? [agent.zone] : [])).map((z) => String(z._id)),
    adminId: agent?.admin?._id ? String(agent.admin._id) : '',
    isActive: agent ? agent.isActive : true
  });
  const [zoneAdmins, setZoneAdmins] = useState([]);
  const zoneKey = form.zoneIds.join(',');
  useEffect(() => {
    let alive = true;
    if (!form.zoneIds.length) { setZoneAdmins([]); return undefined; }
    adminCrmService.ivr.zoneAdmins(form.zoneIds).then((r) => { if (alive) setZoneAdmins(r?.success ? (r.data || []) : []); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneKey]);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleZone = (id) => setForm((f) => ({
    ...f,
    zoneIds: f.zoneIds.includes(id) ? f.zoneIds.filter((z) => z !== id) : [...f.zoneIds, id]
  }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error('Enter a name for this agent.');
    const digits = form.number.replace(/\D/g, '');
    const number = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
    if (!/^\d{6,15}$/.test(number)) return toast.error('Enter a numeric agent contact number (6–15 digits).');
    if (!form.zoneIds.length) return toast.error('Pick at least one zone this number works in.');

    try {
      setSaving(true);
      const payload = { name: form.name.trim(), number: form.number, zoneIds: form.zoneIds, adminId: form.adminId || null, isActive: form.isActive };
      const res = editing
        ? await adminCrmService.ivr.update(agent._id, payload)
        : await adminCrmService.ivr.create(payload);
      if (res.success) { toast.success(res.message || 'Saved'); onSaved(); }
    } catch (err) {
      toast.error(err.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
      <form onSubmit={submit} className="bg-white rounded-2xl w-full max-w-lg my-6 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-lg font-bold text-gray-900">{editing ? 'Edit call agent' : 'Add call agent'}</h3>
            <p className="text-sm text-gray-500">
              {editing ? `${agent.name} · ${agent.number}` : "Add the line, then assign calls to it on Today's Calls."}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className={LABEL}>Name *</span>
              <input className={FIELD} value={form.name} onChange={set('name')} placeholder="Rohit (line 1)" maxLength={80} />
            </div>
            <div>
              <span className={LABEL}>Provider agent contact number *</span>
              <input className={FIELD} value={form.number} onChange={set('number')} placeholder="Agent number from provider panel" inputMode="numeric" maxLength={18} />
              <span className="block text-xs text-gray-500 mt-1">Digits only, 6–15 digits. The provider IVR/DID bridge number is set separately in Settings.</span>
            </div>
          </div>

          <div>
            <span className={LABEL}>Zones * <span className="normal-case font-medium text-gray-400">(pick one or more)</span></span>
            <div className="max-h-44 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
              {zones.length === 0 && <p className="px-3 py-2.5 text-sm text-gray-400">No zones found.</p>}
              {zones.map((z) => (
                <label key={z._id} className="flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" className="w-4 h-4 accent-green-600"
                    checked={form.zoneIds.includes(String(z._id))} onChange={() => toggleZone(String(z._id))} />
                  {z.name}
                </label>
              ))}
            </div>
            <span className="block text-xs text-gray-500 mt-1">
              {form.zoneIds.length ? `${form.zoneIds.length} zone${form.zoneIds.length === 1 ? '' : 's'} selected. ` : ''}
              The admin of every selected zone will see the calls you assign to this number.
            </span>
          </div>

          <div>
            <span className={LABEL}>Zone admin <span className="normal-case font-medium text-gray-400">(whose number this is)</span></span>
            <select className={FIELD} value={form.adminId} onChange={set('adminId')} disabled={!form.zoneIds.length}>
              <option value="">{form.zoneIds.length ? 'Not linked to any admin' : 'Pick a zone first'}</option>
              {zoneAdmins.map((a) => <option key={a._id} value={a._id}>{a.name}{a.email ? ` — ${a.email}` : ''}</option>)}
              {form.adminId && !zoneAdmins.some((a) => a._id === form.adminId) && <option value={form.adminId}>{agent?.admin?.name || 'Selected admin'}</option>}
            </select>
            <span className="block text-xs text-gray-500 mt-1">
              A linked zone admin sees only the users you assign to this number, and their calls to them go out through it.
            </span>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-gray-700 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-green-600" checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />
            Switched on — calls can be assigned to it
          </label>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-60">
            {saving ? 'Saving…' : (editing ? 'Save' : 'Add number')}
          </button>
        </div>
      </form>
    </div>
  );
};

const IvrNumbers = () => {
  const { can, canDelete } = useAdminRole();
  const canCreate = can('ivr_numbers', 'create');
  const canEdit = can('ivr_numbers', 'edit');

  const [agents, setAgents] = useState([]);
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // {} = add
  const [viewing, setViewing] = useState(null); // the number whose assigned people are shown

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await adminCrmService.ivr.list();
      if (res.success) setAgents(res.data);
    } catch (err) {
      toast.error(err.message || 'Failed to load the agent numbers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.get('/admin/zones')
      .then((r) => setZones([r.data?.zones, r.data?.data, r.data].find(Array.isArray) || []))
      .catch(() => setZones([]));
  }, []);

  const remove = async (agent) => {
    const on = (agent.assignedUsers || 0) + (agent.assignedVendors || 0);
    const extra = on ? `\n\nThe ${on} person(s) with this as their default, and any calls assigned to it, go back to unassigned.` : '';
    if (!window.confirm(`Remove ${agent.name} (${agent.number})?${extra}`)) return;
    try {
      const res = await adminCrmService.ivr.remove(agent._id);
      if (res.success) { toast.success(res.message); load(); }
    } catch (err) { toast.error(err.message || 'Could not remove it'); }
  };

  const toggle = async (agent) => {
    try {
      const res = await adminCrmService.ivr.update(agent._id, { isActive: !agent.isActive });
      if (res.success) { toast.success(agent.isActive ? 'Switched off' : 'Switched on'); load(); }
    } catch (err) { toast.error(err.message || 'Could not save'); }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-600">
          Add the provider's agent contact numbers here and assign each to one or more zones. For click-to-call, assign an active agent to the call; the provider IVR/DID bridge is configured separately in Settings.
        </p>
        <div className="flex items-center gap-2">
          {canCreate && (
            <button type="button" onClick={() => setEditing({})}
              className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-lg text-sm font-bold hover:bg-green-700 shadow-sm">
              <FiPlus className="w-4 h-4" /> Add agent
            </button>
          )}
          <button type="button" onClick={load} title="Refresh" aria-label="Refresh"
            className="p-2.5 bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50">
            <FiRefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading ? (
        <p className="bg-white rounded-xl border border-gray-100 px-5 py-16 text-center text-sm text-gray-500">Loading…</p>
      ) : agents.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-100 px-5 py-16 text-center">
          <FiPhone className="w-10 h-10 mx-auto text-gray-300" />
          <p className="mt-3 text-base font-bold text-gray-700">No agent number yet.</p>
          <p className="text-sm text-gray-500 mt-1">Add one, then assign Today's Calls to it.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {agents.map((a) => (
            <div key={a._id} className={`bg-white rounded-xl border p-4 shadow-sm ${a.isActive ? 'border-gray-100' : 'border-red-200 bg-red-50/30'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-base font-bold text-gray-900 truncate">{a.name}</p>
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-700 mt-0.5">
                    <FiPhone className="w-3.5 h-3.5 text-gray-400" />{a.number}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase ${a.isActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                  {a.isActive ? 'On' : 'Off'}
                </span>
              </div>

              <div className="mt-3 space-y-1.5 text-sm">
                <p className="flex items-center gap-1.5 text-gray-600">
                  <FiMapPin className="w-3.5 h-3.5 text-gray-400" />{(a.zones?.length ? a.zones : (a.zone ? [a.zone] : [])).map((z) => z.name).join(', ') || <span className="italic text-gray-400">No zone</span>}
                </p>
                <p className="flex items-center gap-1.5 text-gray-600">
                  <FiUsers className="w-3.5 h-3.5 text-gray-400" />Zone admin: {a.admin ? <b>{a.admin.name}</b> : <span className="italic text-gray-400">not linked</span>}
                </p>
                <p className="flex items-center gap-1.5 text-gray-600">
                  <FiPhoneCall className="w-3.5 h-3.5 text-gray-400" />
                  Today: <b>{a.callsToday?.pending || 0}</b> to call · <b>{a.callsToday?.done || 0}</b> called
                </p>
                <button type="button" onClick={() => setViewing(a)} className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline text-left">
                  <FiUsers className="w-3.5 h-3.5" />
                  View assigned:  {a.assignedUsers} {a.assignedUsers === 1 ? 'user' : 'users'} · {a.assignedVendors || 0} {(a.assignedVendors || 0) === 1 ? 'vendor' : 'vendors'}
                </button>
              </div>

              <div className="mt-3 pt-3 border-t border-gray-100 flex justify-end gap-1">
                {canEdit && (
                  <button type="button" onClick={() => toggle(a)} title={a.isActive ? 'Switch off' : 'Switch on'}
                    className={`p-2 rounded-lg ${a.isActive ? 'text-red-500 hover:bg-red-50' : 'text-green-600 hover:bg-green-50'}`}>
                    {a.isActive ? <FiSlash className="w-4 h-4" /> : <FiCheck className="w-4 h-4" />}
                  </button>
                )}
                {canEdit && (
                  <button type="button" onClick={() => setEditing(a)} title="Edit"
                    className="p-2 rounded-lg text-blue-600 hover:bg-blue-50"><FiEdit2 className="w-4 h-4" /></button>
                )}
                {canDelete && (
                  <button type="button" onClick={() => remove(a)} title="Remove"
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50"><FiTrash2 className="w-4 h-4" /></button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {viewing && <AssignedPeople agent={viewing} onClose={() => setViewing(null)} />}

      {editing && (
        <AgentForm agent={editing._id ? editing : null} zones={zones}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }} />
      )}
    </div>
  );
};

export default IvrNumbers;
