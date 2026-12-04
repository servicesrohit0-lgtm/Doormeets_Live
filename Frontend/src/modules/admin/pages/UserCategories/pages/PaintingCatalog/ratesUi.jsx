import React, { useState } from 'react';
import { FiCheck, FiChevronDown, FiLoader, FiSave, FiX } from 'react-icons/fi';

/**
 * The building blocks of Catalog > Painting > Quote Rates, so every list on the page looks and behaves
 * the same: a section card, buttons, labelled inputs, an on/off switch, the collapsible pack coverage
 * and a dialog.
 */

export const Section = ({ title, description, action, footer, children, flush = false }) => (
  <section className="rounded-xl border border-gray-200 bg-white">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-5 py-4">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-gray-500">{description}</p>}
      </div>
      {action}
    </header>
    <div className={flush ? '' : 'p-5'}>{children}</div>
    {footer && <footer className="flex items-center justify-end gap-3 rounded-b-xl border-t border-gray-200 bg-gray-50 px-5 py-3">{footer}</footer>}
  </section>
);

const VARIANTS = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700 border border-transparent',
  secondary: 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50',
  link: 'border border-transparent text-blue-600 hover:bg-blue-50'
};

export const Button = ({ variant = 'primary', small = false, className = '', type = 'button', children, ...props }) => (
  <button type={type} {...props}
    className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-semibold transition-all duration-150 active:scale-95 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${small ? 'h-8 px-3 text-xs' : 'h-9 px-4 text-[13px]'} ${VARIANTS[variant]} ${className}`}>
    {children}
  </button>
);

export const SaveButton = ({ saving, saved = false, label = 'Save changes', className = '', ...props }) => (
  <Button
    {...props}
    disabled={saving || props.disabled}
    className={`${saved ? '!bg-emerald-600 hover:!bg-emerald-700 shadow-md shadow-emerald-600/25 scale-[1.03]' : ''} ${className}`}
  >
    {saving ? (
      <><FiLoader className="w-3.5 h-3.5 animate-spin" /> Saving…</>
    ) : saved ? (
      <><FiCheck className="w-4 h-4 animate-bounce" /> Saved!</>
    ) : (
      <><FiSave className="w-3.5 h-3.5" /> {label}</>
    )}
  </Button>
);

export const IconButton = ({ danger = false, label, children, ...props }) => (
  <button type="button" title={label} aria-label={label} {...props}
    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors ${danger ? 'hover:bg-red-50 hover:text-red-600' : 'hover:bg-gray-100 hover:text-gray-700'}`}>
    {children}
  </button>
);

/** A text or number input, optionally with a prefix (₹) or a unit after it (/ sq ft). */
export const Input = ({ prefix, suffix, className = '', ...props }) => (
  <span className={`flex h-9 min-w-0 items-center rounded-lg border border-gray-300 bg-white transition focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/10 ${className}`}>
    {prefix && <span className="pl-3 text-[13px] text-gray-400">{prefix}</span>}
    <input {...props} className={`h-full w-full min-w-0 bg-transparent text-[13px] text-gray-900 outline-none placeholder:text-gray-400 ${prefix ? 'pl-1.5' : 'pl-3'} ${suffix ? 'pr-1.5' : 'pr-3'}`} />
    {suffix && <span className="shrink-0 whitespace-nowrap pr-3 text-xs text-gray-400">{suffix}</span>}
  </span>
);

export const Field = ({ label, className = '', children }) => (
  <label className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
    <span className="text-xs font-medium text-gray-600">{label}</span>
    {children}
  </label>
);

export const Switch = ({ checked, onChange, label }) => (
  <label className="inline-flex shrink-0 cursor-pointer select-none items-center gap-2">
    <input type="checkbox" className="peer sr-only" checked={checked} onChange={onChange} />
    <span className="relative h-5 w-9 rounded-full bg-gray-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-emerald-500 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500/40" />
    {label && <span className="text-xs font-medium text-gray-600">{label}</span>}
  </label>
);

const packText = (p) => `${p.size} ${p.unit} = ${p.coverageSqft} sq ft`;

/** The "what one pack covers" summary of a material. */
const coverageText = (packs) => {
  const done = (packs || []).filter((p) => Number(p.size) > 0 && Number(p.coverageSqft) > 0);
  return done.length ? done.map(packText).join(', ') : '';
};

export const CoverageButton = ({ packs, open, onClick }) => {
  const text = coverageText(packs);
  return (
    <button type="button" onClick={onClick} aria-expanded={open}
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md py-1 text-left text-xs font-medium hover:underline">
      <span className={`truncate ${text ? 'text-gray-600' : 'text-amber-600'}`}>{text || 'Add pack coverage'}</span>
      <FiChevronDown className={`shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
};

/**
 * Pack coverage folded to one line; opening it shows the editor (`children`). The editor stays mounted
 * while folded, so what was typed (and its "unsaved" mark) is not lost.
 */
export const Coverage = ({ packs, children, className = '' }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className={`min-w-0 ${className}`}>
      <CoverageButton packs={packs} open={open} onClick={() => setOpen((o) => !o)} />
      <div className={open ? 'mt-2' : 'hidden'}>{children}</div>
    </div>
  );
};

export const Empty = ({ title, children }) => (
  <div className="px-5 py-10 text-center">
    <p className="text-[13px] font-semibold text-gray-700">{title}</p>
    {children && <p className="mt-1 text-xs text-gray-500">{children}</p>}
  </div>
);

export const Dialog = ({ title, subtitle, onClose, footer, children, wide = false }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-xl bg-white shadow-2xl ${wide ? 'max-w-xl' : 'max-w-sm'}`}>
      <header className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
        <div>
          <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p>}
        </div>
        <IconButton label="Close" onClick={onClose}><FiX /></IconButton>
      </header>
      <div className="overflow-y-auto p-5">{children}</div>
      <footer className="flex justify-end gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3">{footer}</footer>
    </div>
  </div>
);
