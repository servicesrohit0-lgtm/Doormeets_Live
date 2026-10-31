import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiX, FiPlus, FiCheck, FiLoader } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminCrmService from '../../../../services/adminCrmService';

/**
 * Add a person to the support list, or edit the support details of someone already on it.
 * Tags and priorities can be created right here, so support never has to leave the form.
 */

const label = 'block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5';
const input = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500';

const pad = (n) => String(n).padStart(2, '0');
const todayISO = () => new Date().toISOString().slice(0, 10);
/** A Date as the browser's datetime-local value, in the admin's own time, not UTC. */
const asDateTimeInput = (v) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const nowInput = () => asDateTimeInput(new Date());

/** A chip row where one or many labels can be picked, with a "+ New" box at the end. */
const ChipPicker = ({ title, items, value, multi, onChange, onCreate, creating, canCreate, emptyHint }) => {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const picked = multi ? (value || []) : (value ? [value] : []);
  const isOn = (id) => picked.includes(String(id));

  const toggle = (id) => {
    const key = String(id);
    if (!multi) return onChange(isOn(key) ? '' : key);
    onChange(isOn(key) ? picked.filter((x) => x !== key) : [...picked, key]);
  };

  const submitNew = async () => {
    const clean = name.trim();
    if (!clean) return;
    const created = await onCreate(clean);
    if (created) { toggle(created._id); setName(''); setAdding(false); }
  };

  return (
    <div>
      <span className={label}>{title}</span>
      <div className="flex flex-wrap gap-1.5">
        {items.map((t) => (
          <button key={t._id} type="button" onClick={() => toggle(t._id)}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${isOn(t._id) ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}
            style={isOn(t._id) ? { backgroundColor: t.color || '#2563eb' } : undefined}>
            {isOn(t._id) && <FiCheck className="w-3 h-3" />}{t.name}
          </button>
        ))}
        {items.length === 0 && !adding && <span className="text-sm text-gray-400 italic py-1">{emptyHint}</span>}
        {canCreate && (adding ? (
          <span className="inline-flex items-center gap-1">
            <input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitNew(); } if (e.key === 'Escape') { setAdding(false); setName(''); } }}
              placeholder="New name" className="px-2.5 py-1.5 border border-green-400 rounded-full text-sm w-32 focus:outline-none" />
            <button type="button" onClick={submitNew} disabled={creating} className="p-1 text-green-600 hover:bg-green-50 rounded-full disabled:opacity-50">
              {creating ? <FiLoader className="w-3.5 h-3.5 animate-spin" /> : <FiCheck className="w-3.5 h-3.5" />}
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-semibold border border-dashed border-gray-300 text-gray-500 hover:border-green-400 hover:text-green-600">
            <FiPlus className="w-3 h-3" /> New
          </button>
        ))}
      </div>
    </div>
  );
};

const PersonFormModal = ({ person, zones, labels, onLabelsChanged, canManageLabels = true, onClose, onSaved }) => {
  const zoneList = Array.isArray(zones) ? zones : [];
  const editing = !!person;
  // Opening this form is "write down this round of contact", so the support fields start empty every
  // time — what was there before is in the History at the bottom. Who they are (name, numbers, email)
  // is not a per-call detail, so it stays filled in.
  const [form, setForm] = useState(() => ({
    name: person?.name || '',
    phone: person?.phone || '',
    altPhone: person?.crm?.altPhone || '',
    email: person?.email || '',
    zoneId: '',
    serviceRequirements: [],
    subServiceRequirements: [],
    tags: [],
    priority: '',
    followUpDate: '',
    callDone: false,
    contactedAt: '',
    note: ''
  }));
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [creatingLabel, setCreatingLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const firstField = useRef(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // the service list follows the chosen zone; anything picked that the new zone does not sell is dropped
  useEffect(() => {
    let alive = true;
    setLoadingServices(true);
    adminCrmService.zoneServices(form.zoneId)
      .then((res) => {
        if (!alive) return;
        const list = res.data || [];
        setServices(list);
        const ok = new Set(list.map((s) => String(s._id)));
        const okSubs = new Set(list.flatMap((s) => (s.subServices || []).map((x) => String(x._id))));
        setForm((f) => {
          const kept = f.serviceRequirements.filter((id) => ok.has(id));
          const keptSubs = f.subServiceRequirements.filter((id) => okSubs.has(id));
          if (kept.length === f.serviceRequirements.length && keptSubs.length === f.subServiceRequirements.length) return f;
          return { ...f, serviceRequirements: kept, subServiceRequirements: keptSubs };
        });
      })
      .catch(() => alive && setServices([]))
      .finally(() => alive && setLoadingServices(false));
    return () => { alive = false; };
  }, [form.zoneId]);

  useEffect(() => { firstField.current?.focus(); }, []);

  const createLabel = (kind) => async (name) => {
    try {
      setCreatingLabel(kind);
      const res = await adminCrmService.tags.create({ name, kind });
      if (res.success) {
        if (!res.existed) toast.success(res.message);
        await onLabelsChanged();
        return res.data;
      }
    } catch (err) {
      toast.error(err.message || 'Could not create it');
    } finally {
      setCreatingLabel('');
    }
    return null;
  };

  /** Turning a category off also lets go of the services picked inside it. */
  const toggleCategory = (category) => {
    const id = String(category._id);
    const subIds = new Set((category.subServices || []).map((x) => String(x._id)));
    setForm((f) => {
      const on = f.serviceRequirements.includes(id);
      return {
        ...f,
        serviceRequirements: on ? f.serviceRequirements.filter((x) => x !== id) : [...f.serviceRequirements, id],
        subServiceRequirements: on ? f.subServiceRequirements.filter((x) => !subIds.has(x)) : f.subServiceRequirements
      };
    });
  };
  const toggleSubService = (sub) => {
    const id = String(sub._id);
    setForm((f) => ({
      ...f,
      subServiceRequirements: f.subServiceRequirements.includes(id)
        ? f.subServiceRequirements.filter((x) => x !== id)
        : [...f.subServiceRequirements, id]
    }));
  };

  const phoneDigits = useMemo(() => form.phone.replace(/\D/g, '').slice(-10), [form.phone]);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error('Enter the name.');
    if (!editing && !/^[6-9]\d{9}$/.test(phoneDigits)) return toast.error('Enter a valid 10-digit mobile number.');
    if (form.callDone && !form.contactedAt) return toast.error('Pick the date and time of the call.');
    if (form.callDone && new Date(form.contactedAt) > new Date()) return toast.error('The call cannot be in the future.');
    try {
      setSaving(true);
      const payload = {
        name: form.name.trim(),
        altPhone: form.altPhone.trim(),
        email: form.email.trim(),
        zoneId: form.zoneId || null,
        serviceRequirements: form.serviceRequirements,
        subServiceRequirements: form.subServiceRequirements,
        tags: form.tags,
        priority: form.priority || null,
        followUpDate: form.followUpDate || null,
        lastContactedAt: form.callDone ? form.contactedAt : null,
        note: form.note.trim()
      };
      const res = editing
        ? await adminCrmService.update(person._id, payload)
        : await adminCrmService.create({ ...payload, phone: phoneDigits });
      if (res.success) {
        toast.success(res.message || 'Saved');
        onSaved();
      }
    } catch (err) {
      toast.error(err.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
      <form onSubmit={submit} className="bg-white rounded-2xl w-full max-w-2xl my-6 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-lg font-bold text-gray-900">{editing ? 'Edit support details' : 'Add user'}</h3>
            <p className="text-sm text-gray-500">
              {editing ? `${person.name} · ${person.phone}` : 'Someone support should call. They move to Customers once their first job is done.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-5">
          {editing && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <b>This form starts empty each time.</b> Fill in what came out of this call and save.
              Anything you leave empty is cleared on their record — what was there before is kept in CRM Logs.
            </p>
          )}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className={label}>Name *</span>
              <input ref={firstField} className={input} value={form.name} onChange={set('name')} placeholder="Ramesh Sharma" maxLength={80} required />
            </div>
            <div>
              <span className={label}>Mobile number *</span>
              <input className={`${input} ${editing ? 'bg-gray-50 text-gray-500' : ''}`} value={editing ? person.phone : form.phone}
                onChange={set('phone')} placeholder="9876543210" inputMode="numeric" maxLength={15} disabled={editing}
                title={editing ? 'The number cannot be changed here' : undefined} />
            </div>
            <div>
              <span className={label}>Alternate number</span>
              <input className={input} value={form.altPhone} onChange={set('altPhone')} placeholder="Another number to try" inputMode="numeric" maxLength={15} />
            </div>
            <div>
              <span className={label}>Email</span>
              <input type="email" className={input} value={form.email} onChange={set('email')} placeholder="Optional" />
            </div>
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className={label}>Zone</span>
              <select className={input} value={form.zoneId} onChange={set('zoneId')}>
                <option value="">No zone</option>
                {zoneList.map((z) => <option key={z._id} value={z._id}>{z.name}</option>)}
              </select>
            </div>
            <div>
              <span className={label}>Next call on</span>
              <input type="date" className={input} value={form.followUpDate} min={editing ? undefined : todayISO()} onChange={set('followUpDate')} />
              <span className="block text-xs text-gray-500 mt-1">A reminder: the day support should ring them again.</span>
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-gray-50/70 p-3">
            <label className="flex items-center gap-2.5 cursor-pointer w-fit">
              <input type="checkbox" className="w-4 h-4 accent-green-600" checked={form.callDone}
                onChange={(e) => setForm((f) => ({
                  ...f,
                  callDone: e.target.checked,
                  // ticking it means "I just called", so the box starts at right now
                  contactedAt: e.target.checked ? (f.contactedAt || nowInput()) : f.contactedAt
                }))} />
              <span className="text-sm font-bold text-gray-800">Call done</span>
              <span className="text-xs text-gray-500">Tick it after support has already rung them</span>
            </label>
            {form.callDone && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div>
                  <span className={label}>They were called on</span>
                  <input type="datetime-local" className={input} value={form.contactedAt} max={nowInput()}
                    onChange={(e) => setForm((f) => ({ ...f, contactedAt: e.target.value }))} />
                </div>
                <button type="button" onClick={() => setForm((f) => ({ ...f, contactedAt: nowInput() }))}
                  className="px-3 py-2.5 border border-gray-200 bg-white rounded-lg text-sm font-semibold text-gray-700 hover:bg-gray-50">
                  Just now
                </button>
              </div>
            )}
          </section>

          <section>
            <span className={label}>
              Service requirement{' '}
              <span className="normal-case font-normal text-gray-400">
                {form.zoneId ? '(services of this zone) ' : ''}— pick a category to open the services inside it
              </span>
            </span>
            {loadingServices ? (
              <p className="text-sm text-gray-400 py-1">Loading services…</p>
            ) : (
              <div className="max-h-56 overflow-y-auto border border-gray-200 rounded-lg p-2 space-y-1.5">
                {services.map((s) => {
                  const id = String(s._id);
                  const on = form.serviceRequirements.includes(id);
                  const subs = s.subServices || [];
                  return (
                    <div key={id}>
                      <button type="button" onClick={() => toggleCategory(s)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-semibold border ${on ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
                        {on && <FiCheck className="w-3 h-3" />}{s.title}
                        {subs.length > 0 && <span className={on ? 'opacity-75' : 'text-gray-400'}>({subs.length})</span>}
                      </button>
                      {on && subs.length > 0 && (
                        <div className="mt-1.5 ml-4 pl-3 border-l-2 border-green-200 flex flex-wrap gap-1.5">
                          {subs.map((sub) => {
                            const subOn = form.subServiceRequirements.includes(String(sub._id));
                            return (
                              <button key={sub._id} type="button" onClick={() => toggleSubService(sub)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${subOn ? 'bg-green-100 text-green-800 border-green-400' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}>
                                {subOn && <FiCheck className="w-3 h-3" />}{sub.title}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
                {services.length === 0 && <span className="text-sm text-gray-400 italic">No active service in this zone.</span>}
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ChipPicker title="Priority" items={labels.priorities} value={form.priority} canCreate={canManageLabels}
              onChange={(v) => setForm((f) => ({ ...f, priority: v }))} onCreate={createLabel('priority')}
              creating={creatingLabel === 'priority'} emptyHint="No priority yet — create one" />
            <ChipPicker title="Tags" items={labels.tags} value={form.tags} multi canCreate={canManageLabels}
              onChange={(v) => setForm((f) => ({ ...f, tags: v }))} onCreate={createLabel('tag')}
              creating={creatingLabel === 'tag'} emptyHint="No tag yet — create one" />
          </section>

          <section>
            <span className={label}>Note for support</span>
            <textarea rows={3} maxLength={2000} className={input} value={form.note} onChange={set('note')}
              placeholder="What they asked for, when to call, anything useful before dialling." />
          </section>

        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-60">
            {saving ? 'Saving…' : (editing ? 'Save' : 'Add user')}
          </button>
        </div>
      </form>
    </div>
  );
};

export default PersonFormModal;
