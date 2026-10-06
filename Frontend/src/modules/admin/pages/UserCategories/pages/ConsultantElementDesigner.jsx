import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2, FiUpload } from 'react-icons/fi';
import { uploadToCloudinaryFull } from '../../../../../utils/cloudinaryUpload';

// Designs ONE product's page (what a customer sees after tapping the product on the room page):
// title, short description, photos, specifications, what is included and info sections.
// Price is not here - it is set in Services -> Pricing configuration.
// Controlled: the parent owns `draft`, so the live preview beside it updates as the admin types.

const inputCls = 'w-full px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 border border-gray-200 rounded-xl outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 bg-white transition-all';
const labelCls = 'block text-xs font-semibold text-gray-700 mb-1.5';

const SPEC_ICONS = [
  { value: 'material', label: 'Material' },
  { value: 'size', label: 'Size' },
  { value: 'palette', label: 'Colour' },
  { value: 'profile', label: 'Profile' },
  { value: 'surface', label: 'Surface' },
  { value: 'home', label: 'Application' },
  { value: 'warranty', label: 'Warranty' },
  { value: 'box', label: 'Other' }
];

const PRICE_UNITS = ['piece', 'set', 'sq ft', 'running ft', 'unit'];

const Card = ({ n, title, hint, action, children }) => (
  <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-5">
    <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
      <div>
        <h3 className="text-base font-bold text-gray-900 flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">{n}</span>
          {title}
        </h3>
        {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
      </div>
      {action}
    </div>
    {children}
  </div>
);

const Field = ({ label, hint, children }) => (
  <div>
    <div className="flex items-center justify-between">
      <label className={labelCls}>{label}</label>
      {hint && <span className="text-[11px] text-gray-500 mb-1.5">{hint}</span>}
    </div>
    {children}
  </div>
);

const AddButton = ({ onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1.5 shrink-0"
  >
    <FiPlus /> {children}
  </button>
);

const ConsultantElementDesigner = ({ draft, onChange }) => {
  const [uploading, setUploading] = useState(false);
  const set = (patch) => onChange(patch);

  const upload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    try {
      setUploading(true);
      const results = await Promise.all(files.map((f) => uploadToCloudinaryFull(f, 'consultant_products')));
      set({ images: [...(draft.images || []), ...results.map((r) => ({ url: r.secure_url, publicId: r.public_id }))] });
    } catch (err) {
      console.error('Element image upload failed:', err);
      toast.error('Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  const listUpdate = (key, index, patch) => {
    const list = [...(draft[key] || [])];
    list[index] = typeof list[index] === 'string' ? patch : { ...list[index], ...patch };
    set({ [key]: list });
  };
  const listRemove = (key, index) => set({ [key]: (draft[key] || []).filter((_, i) => i !== index) });

  return (
    <div className="space-y-5">
      <Card n="1" title="Title & description" hint="The product name and the short line under it.">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Product title *">
            <input className={inputCls} value={draft.name || ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. 3-Seater Sofa" />
          </Field>
          <Field label="Small tag above the title" hint="Optional">
            <input className={inputCls} value={draft.breadcrumb || ''} onChange={(e) => set({ breadcrumb: e.target.value })} placeholder="e.g. Sofa Set > Element" />
          </Field>
        </div>
        <Field label="Short description">
          <textarea rows={2} className={inputCls} value={draft.subtitle || ''} onChange={(e) => set({ subtitle: e.target.value })} placeholder="One or two lines about this product" />
        </Field>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field label="Badge" hint="Optional">
            <input className={inputCls} value={draft.badge || ''} onChange={(e) => set({ badge: e.target.value })} placeholder="e.g. Included in this design" />
          </Field>
          <Field label="Sold per">
            <select className={inputCls} value={draft.priceUnit || 'piece'} onChange={(e) => set({ priceUnit: e.target.value })}>
              {PRICE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Delivery note">
            <input className={inputCls} value={draft.deliveryNote || ''} onChange={(e) => set({ deliveryNote: e.target.value })} placeholder="e.g. Delivery & other charges included" />
          </Field>
        </div>
        <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          The price is not set here. Set it in Services → Pricing configuration → Applies to → this product.
        </p>
      </Card>

      <Card
        n="2"
        title="Photos"
        hint="The first photo is the cover. Use clear, well-lit pictures."
        action={(
          <label className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0">
            <FiUpload /> {uploading ? 'Uploading…' : 'Add photos'}
            <input type="file" accept="image/*" multiple className="hidden" onChange={upload} disabled={uploading} />
          </label>
        )}
      >
        {(draft.images || []).length === 0 ? (
          <p className="text-xs text-gray-500 py-6 text-center border border-dashed border-gray-300 rounded-xl">No photos yet.</p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
            {draft.images.map((img, i) => (
              <div key={`${img.url}-${i}`} className="relative aspect-square rounded-xl overflow-hidden border border-gray-200 group">
                <img src={img.url} alt="" className="w-full h-full object-cover" />
                {i === 0 && <span className="absolute top-1.5 left-1.5 text-[10px] font-bold bg-black/70 text-white px-1.5 py-0.5 rounded">Cover</span>}
                <button type="button" onClick={() => listRemove('images', i)} className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                  <FiTrash2 />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        n="3"
        title="Specifications"
        hint="Short facts shown as small cards, e.g. Material - WPC."
        action={<AddButton onClick={() => set({ specifications: [...(draft.specifications || []), { icon: 'box', label: '', value: '' }] })}>Add</AddButton>}
      >
        {(draft.specifications || []).length === 0 ? (
          <p className="text-xs text-gray-500 py-4 text-center border border-dashed border-gray-300 rounded-xl">None added - this section is hidden from customers.</p>
        ) : (draft.specifications || []).map((spec, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 items-center">
            <select className={`${inputCls} col-span-4 sm:col-span-3`} value={spec.icon || 'box'} onChange={(e) => listUpdate('specifications', i, { icon: e.target.value })}>
              {SPEC_ICONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <input className={`${inputCls} col-span-8 sm:col-span-4`} value={spec.label || ''} onChange={(e) => listUpdate('specifications', i, { label: e.target.value })} placeholder="Label (Material)" />
            <input className={`${inputCls} col-span-10 sm:col-span-4`} value={spec.value || ''} onChange={(e) => listUpdate('specifications', i, { value: e.target.value })} placeholder="Value (WPC)" />
            <button type="button" onClick={() => listRemove('specifications', i)} className="col-span-2 sm:col-span-1 p-2.5 rounded-xl bg-red-50 text-red-600 flex justify-center"><FiTrash2 /></button>
          </div>
        ))}
      </Card>

      <Card
        n="4"
        title="What is included"
        hint="A checklist, e.g. Product delivery."
        action={<AddButton onClick={() => set({ includedItems: [...(draft.includedItems || []), ''] })}>Add</AddButton>}
      >
        {(draft.includedItems || []).length === 0 ? (
          <p className="text-xs text-gray-500 py-4 text-center border border-dashed border-gray-300 rounded-xl">None added - this section is hidden from customers.</p>
        ) : (draft.includedItems || []).map((item, i) => (
          <div key={i} className="flex gap-2">
            <input className={inputCls} value={item} onChange={(e) => listUpdate('includedItems', i, e.target.value)} placeholder="e.g. Product delivery" />
            <button type="button" onClick={() => listRemove('includedItems', i)} className="p-2.5 rounded-xl bg-red-50 text-red-600"><FiTrash2 /></button>
          </div>
        ))}
      </Card>

      <Card
        n="5"
        title="Information sections"
        hint="Expandable notes such as care or installation."
        action={<AddButton onClick={() => set({ accordions: [...(draft.accordions || []), { title: '', content: '' }] })}>Add</AddButton>}
      >
        {(draft.accordions || []).length === 0 ? (
          <p className="text-xs text-gray-500 py-4 text-center border border-dashed border-gray-300 rounded-xl">None added - this section is hidden from customers.</p>
        ) : (draft.accordions || []).map((acc, i) => (
          <div key={i} className="rounded-xl border border-gray-200 p-3 space-y-2 bg-gray-50/60">
            <div className="flex gap-2">
              <input className={inputCls} value={acc.title || ''} onChange={(e) => listUpdate('accordions', i, { title: e.target.value })} placeholder="Title (Care details)" />
              <button type="button" onClick={() => listRemove('accordions', i)} className="p-2.5 rounded-xl bg-red-50 text-red-600"><FiTrash2 /></button>
            </div>
            <textarea rows={2} className={inputCls} value={acc.content || ''} onChange={(e) => listUpdate('accordions', i, { content: e.target.value })} placeholder="Text customers see when they open it" />
          </div>
        ))}
        <Field label="Footnote" hint="Optional - small text at the bottom">
          <input className={inputCls} value={draft.disclaimer || ''} onChange={(e) => set({ disclaimer: e.target.value })} placeholder="e.g. Actual colour may vary slightly from the screen." />
        </Field>
      </Card>
    </div>
  );
};

export default ConsultantElementDesigner;
