import React, { useState } from 'react';
import { FiX, FiPlus, FiTrash2, FiCheck, FiEdit2 } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminCrmService from '../../../../services/adminCrmService';

/** Rename, recolour and remove the tags and priorities used across the support lists. */

const COLORS = ['#dc2626', '#ea580c', '#d97706', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777', '#4b5563'];

const Row = ({ item, kind, onChanged, canDelete }) => {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [color, setColor] = useState(item.color || '#2563eb');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) return toast.error('Name cannot be empty.');
    try {
      setBusy(true);
      const res = await adminCrmService.tags.update(item._id, { name: name.trim(), color });
      if (res.success) { toast.success('Saved'); setEditing(false); await onChanged(); }
    } catch (err) { toast.error(err.message || 'Could not save'); }
    finally { setBusy(false); }
  };

  const remove = async (force = false) => {
    try {
      setBusy(true);
      const res = await adminCrmService.tags.remove(item._id, force);
      if (res.success) { toast.success(res.message); await onChanged(); }
    } catch (err) {
      if (err.code === 'IN_USE' && window.confirm(`${err.message}\n\nIt will be taken off them.`)) return remove(true);
      toast.error(err.message || 'Could not delete');
    } finally { setBusy(false); }
  };

  if (editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-gray-50 border-b border-gray-100">
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }}
          className="px-2 py-1 border border-gray-200 rounded-lg text-sm w-40 focus:outline-none focus:ring-2 focus:ring-green-500/25" />
        <div className="flex gap-1">
          {COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} aria-label={`colour ${c}`}
              className={`w-5 h-5 rounded-full border-2 ${color === c ? 'border-gray-800' : 'border-transparent'}`} style={{ backgroundColor: c }} />
          ))}
        </div>
        <button type="button" onClick={save} disabled={busy} className="ml-auto px-3 py-1 bg-green-600 text-white rounded-lg text-xs font-bold disabled:opacity-50">Save</button>
        <button type="button" onClick={() => setEditing(false)} className="px-2 py-1 text-xs text-gray-500">Cancel</button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-100 hover:bg-gray-50/70">
      <span className="inline-flex items-center px-3 py-1.5 rounded-full text-sm font-semibold text-white" style={{ backgroundColor: item.color || '#2563eb' }}>
        {item.name}
      </span>
      <span className="text-xs text-gray-400">{kind}</span>
      <div className="ml-auto flex gap-1">
        <button type="button" onClick={() => setEditing(true)} title="Rename" className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"><FiEdit2 className="w-3.5 h-3.5" /></button>
        {canDelete && (
          <button type="button" onClick={() => remove(false)} disabled={busy} title="Delete" className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg disabled:opacity-40"><FiTrash2 className="w-3.5 h-3.5" /></button>
        )}
      </div>
    </div>
  );
};

const Section = ({ title, hint, kind, items, onChanged, canDelete }) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      setBusy(true);
      const res = await adminCrmService.tags.create({ name: name.trim(), kind });
      if (res.success) { toast.success(res.message); setName(''); await onChanged(); }
    } catch (err) { toast.error(err.message || 'Could not create it'); }
    finally { setBusy(false); }
  };

  return (
    <section className="border border-gray-200 rounded-xl overflow-hidden">
      <div className="px-3 py-2 bg-gray-50 border-b border-gray-100">
        <p className="text-sm font-bold text-gray-800">{title}</p>
        <p className="text-xs text-gray-500">{hint}</p>
      </div>
      <div className="max-h-52 overflow-y-auto">
        {items.map((t) => <Row key={t._id} item={t} kind={kind} onChanged={onChanged} canDelete={canDelete} />)}
        {items.length === 0 && <p className="px-3 py-5 text-sm text-gray-400 italic">Nothing here yet.</p>}
      </div>
      <form onSubmit={add} className="flex gap-2 px-3 py-2 bg-gray-50/60">
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={kind === 'priority' ? 'e.g. Hot' : kind === 'source' ? 'e.g. Instagram' : 'e.g. Call back'}
          className="flex-1 px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500/25" />
        <button type="submit" disabled={busy || !name.trim()} className="flex items-center gap-1 px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-bold disabled:opacity-50">
          <FiPlus className="w-3.5 h-3.5" /> Add
        </button>
      </form>
    </section>
  );
};

const TagManagerModal = ({ labels, onChanged, onClose, canDelete = true }) => (
  <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
    <div className="bg-white rounded-2xl w-full max-w-3xl my-6 shadow-2xl">
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
        <div>
          <h3 className="text-lg font-bold text-gray-900">Tags, priorities &amp; sources</h3>
          <p className="text-sm text-gray-500">Used on both the Users and Customers lists.</p>
        </div>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
      </div>
      <div className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Section title="Sources" hint="Where the person came from. One per person." kind="source" items={labels.sources || []} onChanged={onChanged} canDelete={canDelete} />
        <Section title="Priorities" hint="How urgent the call is. One per person." kind="priority" items={labels.priorities} onChanged={onChanged} canDelete={canDelete} />
        <Section title="Tags" hint="Free labels. A person can have many." kind="tag" items={labels.tags} onChanged={onChanged} canDelete={canDelete} />
        <Section title="Cities" hint="City labels for people." kind="city" items={labels.cities || []} onChanged={onChanged} canDelete={canDelete} />
      </div>
      <div className="flex justify-end px-5 py-4 border-t border-gray-100">
        <button type="button" onClick={onClose} className="flex items-center gap-1.5 px-5 py-2 bg-gray-900 text-white text-sm font-semibold rounded-lg hover:bg-gray-800">
          <FiCheck className="w-4 h-4" /> Done
        </button>
      </div>
    </div>
  </div>
);

export default TagManagerModal;
