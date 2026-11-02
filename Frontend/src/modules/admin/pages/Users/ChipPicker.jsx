import React, { useState } from 'react';
import { FiPlus, FiCheck, FiLoader } from 'react-icons/fi';

const label = 'block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5';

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

export default ChipPicker;
