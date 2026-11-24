import React, { useRef, useContext, createContext } from 'react';
import { createPortal } from 'react-dom';
import { FiCheck, FiUploadCloud, FiFileText, FiChevronDown, FiArrowRight, FiArrowLeft } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { fileToDataUrl } from '../../../../utils/imageCompression';
import LogoLoader from '../../../../components/common/LogoLoader';

export const BRAND = '#B33A35';
export const BRAND_DARK = '#9E2E2A';

// toast.error is silenced app-wide, so errors are shown with this
export const showError = (msg) => toast(msg, { icon: '❌' });

export const isPdf = (url) => typeof url === 'string' && (url.startsWith('data:application/pdf') || /\.pdf($|\?)/i.test(url) || url.includes('/raw/upload/'));

/** a label above a field, with an optional tag and an error line */
export const Field = ({ label, optional, hint, error, right, children }) => (
  <div>
    {label && (
      <label className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        <span>{label}</span>
        {right || (optional && <span className="text-[10px] font-normal normal-case text-gray-400">Optional</span>)}
      </label>
    )}
    {children}
    {hint && !error && <p className="mt-1 text-[11px] text-gray-400">{hint}</p>}
    {error && <p className="mt-1 text-[11px] font-medium text-red-500">{error}</p>}
  </div>
);

const shell = 'relative rounded-2xl border border-gray-200 bg-white transition-all focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35]';

/** single line input with an optional icon / prefix on the left */
// a required field that was left empty / wrong turns red
const shellOf = (invalid) => (invalid ? 'relative rounded-2xl border border-red-500 bg-red-50/40 ring-1 ring-red-500 transition-all' : shell);

export const TextInput = ({ icon: Icon, prefix, invalid, className = '', inputClassName = '', ...props }) => (
  <div className={`${shellOf(invalid)} ${className}`}>
    {(Icon || prefix) && (
      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-gray-400">
        {Icon && <Icon className="h-4 w-4" />}
        {prefix && <span className="border-r border-gray-200 pr-3 text-sm font-medium text-gray-500">{prefix}</span>}
      </div>
    )}
    <input
      {...props}
      className={`block w-full border-0 bg-transparent py-3 pr-4 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0 disabled:text-gray-500 ${prefix ? 'pl-16' : Icon ? 'pl-11' : 'pl-4'} ${inputClassName}`}
    />
  </div>
);

export const TextArea = ({ invalid, className = '', ...props }) => (
  <div className={`${shellOf(invalid)} ${className}`}>
    <textarea
      {...props}
      className="block w-full resize-none border-0 bg-transparent px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0"
    />
  </div>
);

/** native dropdown, styled to match */
export const SelectBox = ({ icon: Icon, value, onChange, placeholder, options, disabled, invalid }) => (
  <div className={shellOf(invalid)}>
    {Icon && <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-gray-400"><Icon className="h-4 w-4" /></div>}
    <select
      value={value || ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={`block w-full appearance-none border-0 bg-transparent py-3 pr-10 text-sm focus:outline-none focus:ring-0 ${Icon ? 'pl-11' : 'pl-4'} ${value ? 'text-gray-900' : 'text-gray-400'}`}
    >
      <option value="" disabled>{placeholder}</option>
      {options.map((o) => <option key={o.value} value={o.value} className="text-gray-900">{o.label}</option>)}
    </select>
    <FiChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
  </div>
);

/** a photo / PDF picker with a preview; `value` is a data URL (just chosen) or a stored link */
export const FileBox = ({ label, value, onChange, optional, error, accept = 'image/*,application/pdf', hint }) => {
  const ref = useRef(null);
  const pick = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) return showError('File size must be less than 15MB');
    try { onChange(await fileToDataUrl(file)); } catch { showError('Could not read the file'); }
  };
  return (
    <Field label={label} optional={optional} error={error} hint={hint}>
      <button
        type="button"
        onClick={() => ref.current && ref.current.click()}
        className={`flex w-full items-center gap-3 rounded-2xl border border-dashed p-3 text-left transition-all active:scale-[0.99] ${error ? 'border-red-300 bg-red-50/40' : value ? 'border-emerald-300 bg-emerald-50/40' : 'border-gray-300 bg-white hover:border-[#B33A35]'}`}
      >
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-100 text-gray-400">
          {value && !isPdf(value) ? <img src={value} alt="" className="h-full w-full object-cover" /> : value ? <FiFileText className="h-6 w-6 text-[#B33A35]" /> : <FiUploadCloud className="h-6 w-6" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-800">{value ? 'Uploaded' : 'Tap to upload'}</p>
          <p className="text-[11px] text-gray-500">{value ? 'Tap to change' : 'Photo or PDF, up to 15MB'}</p>
        </div>
        {value && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white"><FiCheck className="h-3.5 w-3.5 stroke-[3]" /></span>}
      </button>
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={pick} />
    </Field>
  );
};

export const PrimaryButton = ({ loading, children, ...props }) => (
  <button
    {...props}
    disabled={loading || props.disabled}
    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-semibold text-white shadow-lg shadow-[#B33A35]/20 transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
    style={{ backgroundColor: BRAND }}
  >
    {loading ? <LogoLoader fullScreen={false} inline size="w-5 h-5" /> : <>{children}<FiArrowRight /></>}
  </button>
);

export const BackButton = ({ onClick }) => (
  <button type="button" onClick={onClick} className="flex items-center gap-1.5 py-2 text-xs font-semibold text-gray-500 hover:text-gray-800">
    <FiArrowLeft className="h-3.5 w-3.5" /> Back
  </button>
);

/** the title block every page starts with */
export const PageHead = ({ title, subtitle }) => (
  <div className="mb-5">
    <h2 className="text-xl font-bold tracking-tight text-gray-900">{title}</h2>
    {subtitle && <p className="mt-1 text-xs leading-relaxed text-gray-500">{subtitle}</p>}
  </div>
);

/** the bar fixed at the bottom of the page; each page puts its Back / Next buttons into it */
export const FooterContext = createContext(null);
export const StepFooter = ({ onBack, children }) => {
  const node = useContext(FooterContext);
  if (!node) return null;
  return createPortal(
    <div className="mx-auto flex w-full max-w-xl items-center gap-3">
      {onBack && (
        <button type="button" onClick={onBack} className="flex h-[52px] shrink-0 items-center gap-1.5 rounded-2xl border border-gray-200 bg-white px-5 text-sm font-semibold text-gray-600 transition-all active:scale-[0.97]">
          <FiArrowLeft className="h-4 w-4" /> Back
        </button>
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>,
    node
  );
};
