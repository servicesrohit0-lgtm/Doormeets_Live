import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiChevronDown, FiSearch, FiCheck } from 'react-icons/fi';

// A filter dropdown that always opens downward inside its own scrolling panel (max ~288px high) with a search
// box once the list is long. The browser's native <select> list grows as tall as the list and can run off the
// top of the screen when there are many options.
const FilterDropdown = ({ value, onChange, options, className = '', searchAfter = 8 }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const current = options.find((o) => String(o.value) === String(value));
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? options.filter((o) => String(o.label).toLowerCase().includes(needle)) : options;
  }, [options, q]);

  return (
    <div ref={ref} className={`relative w-full ${className}`}>
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); setQ(''); }}
        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 shadow-xs cursor-pointer flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        <span className="truncate text-left">{current ? current.label : 'Select…'}</span>
        <FiChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
          {options.length > searchAfter && (
            <div className="p-2 border-b border-slate-100 relative">
              <FiSearch className="w-3.5 h-3.5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search…"
                className="w-full pl-8 pr-2 py-1.5 text-xs rounded-lg border border-slate-200 outline-none focus:border-blue-500"
              />
            </div>
          )}
          <div className="max-h-72 overflow-y-auto py-1">
            {shown.map((o) => {
              const on = String(o.value) === String(value);
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => { onChange(o.value); setOpen(false); }}
                  className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 ${on ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-700 font-medium'}`}
                >
                  <span className="truncate">{o.label}</span>
                  {on && <FiCheck className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
            {shown.length === 0 && <p className="px-3 py-3 text-xs text-slate-400">No match</p>}
          </div>
        </div>
      )}
    </div>
  );
};

export default FilterDropdown;
