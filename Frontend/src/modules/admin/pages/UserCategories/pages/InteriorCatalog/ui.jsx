import React, { useMemo, useState } from "react";
import { FiImage, FiPlus, FiSearch, FiX, FiCheck, FiUploadCloud } from "react-icons/fi";
import { toast } from "react-hot-toast";
import Modal from "../../components/Modal";
import { uploadToCloudinaryFull } from "../../../../../../utils/cloudinaryUpload";

// Small building blocks shared by the interior catalog tabs, so every screen looks the same.

export const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
export const idOf = (v) => (v && typeof v === "object" ? String(v._id || v.id) : v ? String(v) : "");

export const inputCls = "w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 text-sm bg-white transition";
export const labelCls = "block text-xs font-semibold text-slate-600 mb-1";
export const btnPrimary = "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition";
export const btnSecondary = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition";
export const btnGhostDanger = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-red-600 hover:bg-red-50 text-sm font-semibold transition";

export const Field = ({ label, hint, children }) => (
  <div>
    {label && <label className={labelCls}>{label}</label>}
    {children}
    {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
  </div>
);

export const SectionHeader = ({ title, description, actions }) => (
  <div className="flex items-start justify-between gap-3 flex-wrap">
    <div className="min-w-0">
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      {description && <p className="text-sm text-slate-500 mt-0.5">{description}</p>}
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
  </div>
);

export const Card = ({ className = "", children }) => (
  <div className={`bg-white border border-slate-200 rounded-xl shadow-sm ${className}`}>{children}</div>
);

export const Empty = ({ title, text, action }) => (
  <div className="border border-dashed border-slate-300 rounded-xl bg-white px-6 py-12 text-center">
    <p className="text-sm font-semibold text-slate-700">{title}</p>
    {text && <p className="text-sm text-slate-500 mt-1">{text}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Thumb = ({ src, className = "h-12 w-12" }) => (
  <div className={`${className} bg-slate-100 rounded-lg border border-slate-200 flex items-center justify-center overflow-hidden shrink-0`}>
    {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <FiImage className="w-5 h-5 text-slate-300" />}
  </div>
);

export const StatusBadge = ({ active }) => (
  <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${active !== false ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
    <span className={`w-1.5 h-1.5 rounded-full ${active !== false ? "bg-emerald-500" : "bg-slate-400"}`} />
    {active !== false ? "Active" : "Hidden"}
  </span>
);

export const Toggle = ({ checked, onChange, label }) => (
  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? "bg-indigo-600" : "bg-slate-300"}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition mt-0.5 ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
    </button>
    {label && <span className="text-sm text-slate-700">{label}</span>}
  </label>
);

export const SearchBox = ({ value, onChange, placeholder = "Search…" }) => (
  <div className="relative w-full sm:w-64">
    <FiSearch className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputCls} pl-9`} />
  </div>
);

const useUpload = () => {
  const [uploading, setUploading] = useState(false);
  const upload = async (files, folder) => {
    const list = Array.from(files || []);
    if (list.length === 0) return [];
    try {
      setUploading(true);
      const results = await Promise.all(list.map((f) => uploadToCloudinaryFull(f, folder)));
      return results.map((r) => ({ url: r.secure_url, publicId: r.public_id }));
    } catch {
      toast.error("Image upload failed");
      return [];
    } finally {
      setUploading(false);
    }
  };
  return { uploading, upload };
};

/** One image (string URL). */
export const SingleImageInput = ({ value, onChange, folder = "interior_catalog", hint }) => {
  const { uploading, upload } = useUpload();
  return (
    <div className="flex items-center gap-3">
      <Thumb src={value} className="h-16 w-16" />
      <div className="flex-1 min-w-0">
        <label className={`${btnSecondary} cursor-pointer`}>
          <FiUploadCloud className="w-4 h-4" /> {uploading ? "Uploading…" : value ? "Change image" : "Upload image"}
          <input type="file" accept="image/*" className="hidden" disabled={uploading}
            onChange={async (e) => { const [img] = await upload(e.target.files, folder); if (img) onChange(img.url); e.target.value = ""; }} />
        </label>
        {value && <button type="button" onClick={() => onChange("")} className="ml-2 text-xs font-semibold text-slate-500 hover:text-red-600">Remove</button>}
        {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
      </div>
    </div>
  );
};

/** Several images. asObjects: [{url, publicId}] (elements) instead of [url] (products). */
export const MultiImageInput = ({ value = [], onChange, folder = "interior_catalog", asObjects = false, hint }) => {
  const { uploading, upload } = useUpload();
  const urlOf = (v) => (typeof v === "string" ? v : v?.url);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {value.map((img, i) => (
          <div key={`${urlOf(img)}-${i}`} className="relative group">
            <Thumb src={urlOf(img)} className="h-16 w-20" />
            {i === 0 && <span className="absolute bottom-1 left-1 text-[9px] font-bold bg-black/60 text-white px-1 rounded">Cover</span>}
            <button type="button" onClick={() => onChange(value.filter((_, n) => n !== i))}
              className="absolute -top-1.5 -right-1.5 bg-white border border-slate-200 text-slate-600 hover:text-red-600 rounded-full p-0.5 shadow-sm">
              <FiX className="w-3 h-3" />
            </button>
          </div>
        ))}
        <label className="h-16 w-20 border-2 border-dashed border-slate-300 rounded-lg flex flex-col items-center justify-center text-slate-400 hover:border-indigo-400 hover:text-indigo-500 cursor-pointer text-[10px] font-semibold">
          <FiPlus className="w-4 h-4" />
          {uploading ? "Uploading" : "Add"}
          <input type="file" accept="image/*" multiple className="hidden" disabled={uploading}
            onChange={async (e) => {
              const imgs = await upload(e.target.files, folder);
              if (imgs.length) onChange([...value, ...(asObjects ? imgs : imgs.map((i) => i.url))]);
              e.target.value = "";
            }} />
        </label>
      </div>
      {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
    </div>
  );
};

/**
 * Search + tick list in a modal. items: [{ id, title, subtitle, image }]. onSave gets the ticked ids.
 */
export const PickerModal = ({ isOpen, onClose, title, description, items, selectedIds, onSave, saving, emptyText = "Nothing to pick yet." }) => {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(new Set());
  const [lastOpen, setLastOpen] = useState(false);
  if (isOpen && !lastOpen) {
    setLastOpen(true);
    setPicked(new Set((selectedIds || []).map(String)));
    setQuery("");
  } else if (!isOpen && lastOpen) {
    setLastOpen(false);
  }

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((it) => it.title.toLowerCase().includes(q)) : items;
  }, [items, query]);

  const toggle = (id) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title}>
      <div className="space-y-3">
        {description && <p className="text-sm text-slate-500">{description}</p>}
        <SearchBox value={query} onChange={setQuery} />
        <div className="max-h-[50vh] overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
          {shown.length === 0 && <p className="p-6 text-center text-sm text-slate-500">{items.length === 0 ? emptyText : "No match."}</p>}
          {shown.map((it) => {
            const on = picked.has(String(it.id));
            return (
              <button key={it.id} type="button" onClick={() => toggle(String(it.id))}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition ${on ? "bg-indigo-50/70" : "hover:bg-slate-50"}`}>
                <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${on ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-300 bg-white"}`}>
                  {on && <FiCheck className="w-3.5 h-3.5" />}
                </span>
                <Thumb src={it.image} className="h-10 w-10" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-800 truncate">{it.title}</span>
                  {it.subtitle && <span className="block text-xs text-slate-500 truncate">{it.subtitle}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs text-slate-500">{picked.size} selected</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
            <button type="button" disabled={saving} onClick={() => onSave(Array.from(picked))} className={btnPrimary}>{saving ? "Saving…" : "Save"}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

/** Delete confirmation (no browser confirm dialog). */
export const ConfirmModal = ({ isOpen, onClose, title, text, confirmLabel = "Delete", onConfirm, busy }) => (
  <Modal isOpen={isOpen} onClose={onClose} title={title} size="sm">
    <div className="space-y-4">
      <p className="text-sm text-slate-600">{text}</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
        <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold">
          {busy ? "Please wait…" : confirmLabel}
        </button>
      </div>
    </div>
  </Modal>
);
