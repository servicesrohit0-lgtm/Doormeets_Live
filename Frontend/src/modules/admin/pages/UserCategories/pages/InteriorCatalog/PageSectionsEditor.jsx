import React, { useState } from 'react';
import { FiArrowUp, FiArrowDown, FiPlus, FiTrash2 } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { Field, MultiImageInput, SingleImageInput, inputCls, idOf } from './ui';
import { uploadToCloudinaryFull } from '../../../../../../utils/cloudinaryUpload';

const TYPES = [
  ['recommended_products', 'Recommended Products'],
  ['image_gallery', 'Image Gallery'],
  ['includes_excludes', "Included & What's Not Included"],
  ['before_after', 'Before & After Images'],
  ['note', 'Note'],
  ['warranty', 'Warranty'],
  ['offer_image', 'Offer Image'],
  ['reels', 'Reels']
];

const defaults = (type) => ({
  id: `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  type,
  title: Object.fromEntries(TYPES)[type],
  text: '', images: [], image: '', beforeImage: '', afterImage: '',
  included: [], excluded: [], productIds: [], reels: []
});

const ReelEditor = ({ reels = [], onChange, products = [], elements = [] }) => {
  const [uploadingIndex, setUploadingIndex] = useState(null);
  const update = (index, patch) => onChange(reels.map((reel, n) => n === index ? { ...reel, ...patch } : reel));
  const move = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= reels.length) return;
    const next = [...reels];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const upload = async (index, file) => {
    if (!file) return;
    try {
      setUploadingIndex(index);
      const result = await uploadToCloudinaryFull(file, 'interior_reels');
      update(index, { videoUrl: result.secure_url });
      toast.success('Reel uploaded');
    } catch {
      toast.error('Reel upload failed');
    } finally {
      setUploadingIndex(null);
    }
  };
  return (
    <div className="space-y-3">
      {reels.map((reel, index) => (
        <div key={reel.id || index} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
          <div className="flex gap-2">
            <input className={inputCls} value={reel.title || ''} onChange={(event) => update(index, { title: event.target.value })} placeholder="Reel title" />
            <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className="p-2 text-slate-500 disabled:opacity-30" title="Move reel up"><FiArrowUp className="w-4 h-4" /></button>
            <button type="button" disabled={index === reels.length - 1} onClick={() => move(index, 1)} className="p-2 text-slate-500 disabled:opacity-30" title="Move reel down"><FiArrowDown className="w-4 h-4" /></button>
            <button type="button" onClick={() => onChange(reels.filter((_, n) => n !== index))} className="p-2 text-red-500"><FiTrash2 className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select className={inputCls} value={reel.targetType || ''} onChange={(event) => update(index, { targetType: event.target.value, targetId: '' })}>
              <option value="">No redirect</option>
              <option value="product">Redirect to product</option>
              <option value="element">Redirect to element</option>
            </select>
            {reel.targetType === 'product' && (
              <select className={inputCls} value={reel.targetId || ''} onChange={(event) => update(index, { targetId: event.target.value })}>
                <option value="">Select product…</option>
                {products.map((product) => <option key={idOf(product)} value={idOf(product)}>{product.title}</option>)}
              </select>
            )}
            {reel.targetType === 'element' && (
              <select className={inputCls} value={reel.targetId || ''} onChange={(event) => update(index, { targetId: event.target.value })}>
                <option value="">Select element…</option>
                {elements.map((element) => <option key={idOf(element)} value={idOf(element)}>{element.name}</option>)}
              </select>
            )}
          </div>
          {!String(reel.videoUrl || '').includes('res.cloudinary.com') && (
            <input className={inputCls} value={reel.videoUrl || ''} onChange={(event) => update(index, { videoUrl: event.target.value })} placeholder="YouTube Shorts or video URL" />
          )}
          {String(reel.videoUrl || '').includes('res.cloudinary.com') && (
            String(reel.videoUrl).includes('/video/upload/')
              ? <video src={reel.videoUrl} className="h-28 w-20 rounded-lg border border-slate-200 bg-slate-100 object-cover" muted controls playsInline />
              : <img src={reel.videoUrl} alt="Reel preview" className="h-28 w-20 rounded-lg border border-slate-200 bg-slate-100 object-cover" />
          )}
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            {uploadingIndex === index ? 'Uploading…' : reel.videoUrl ? 'Change GIF / Video' : 'Upload GIF / Video'}
            <input type="file" accept="image/gif,video/*" className="hidden" disabled={uploadingIndex !== null} onChange={(event) => { upload(index, event.target.files?.[0]); event.target.value = ''; }} />
          </label>
          {reel.videoUrl && <button type="button" onClick={() => update(index, { videoUrl: '' })} className="ml-2 text-xs font-semibold text-red-600 hover:text-red-700">Remove media</button>}
        </div>
      ))}
      <button type="button" onClick={() => onChange([...reels, { id: `reel-${Date.now()}`, title: '', videoUrl: '', targetType: '', targetId: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600"><FiPlus className="w-3.5 h-3.5" /> Add reel</button>
    </div>
  );
};

const TextList = ({ value = [], onChange, placeholder }) => (
  <div className="space-y-2">
    {value.map((item, index) => (
      <div key={index} className="flex gap-2">
        <input className={inputCls} value={item} onChange={(event) => onChange(value.map((entry, n) => n === index ? event.target.value : entry))} placeholder={placeholder} />
        <button type="button" onClick={() => onChange(value.filter((_, n) => n !== index))} className="p-2 text-slate-400 hover:text-red-600"><FiTrash2 className="w-4 h-4" /></button>
      </div>
    ))}
    <button type="button" onClick={() => onChange([...value, ''])} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600"><FiPlus className="w-3.5 h-3.5" /> Add item</button>
  </div>
);

const PageSectionsEditor = ({ kind, sections = [], products = [], elements = [], currentId, onChange }) => {
  const allowedTypes = kind === 'product'
    ? TYPES.filter(([type]) => type !== 'reels')
    : kind === 'storefront'
      ? TYPES.filter(([type]) => type !== 'recommended_products')
      : TYPES.filter(([type]) => !['recommended_products', 'reels'].includes(type));
  const [addType, setAddType] = useState(allowedTypes[0][0]);
  const update = (index, patch) => onChange(sections.map((section, n) => n === index ? { ...section, ...patch } : section));
  const move = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Page sections</h4>
        <p className="text-xs text-slate-500 mt-1">Add sections and use the arrows to control the order shown to customers.</p>
      </div>

      {sections.map((section, index) => (
        <div key={section.id || index} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-800 flex-1">{TYPES.find(([type]) => type === section.type)?.[1] || section.type}</span>
            <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className="p-1.5 rounded-md hover:bg-white disabled:opacity-30" title="Move up"><FiArrowUp className="w-4 h-4" /></button>
            <button type="button" disabled={index === sections.length - 1} onClick={() => move(index, 1)} className="p-1.5 rounded-md hover:bg-white disabled:opacity-30" title="Move down"><FiArrowDown className="w-4 h-4" /></button>
            <button type="button" onClick={() => onChange(sections.filter((_, n) => n !== index))} className="p-1.5 rounded-md text-red-500 hover:bg-red-50" title="Remove section"><FiTrash2 className="w-4 h-4" /></button>
          </div>

          <Field label="Section heading"><input className={inputCls} value={section.title || ''} onChange={(event) => update(index, { title: event.target.value })} /></Field>

          {section.type === 'recommended_products' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600">Select recommended products</p>
              <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                {products.filter((product) => idOf(product) !== String(currentId)).map((product) => {
                  const productId = idOf(product);
                  const selected = (section.productIds || []).map(String).includes(productId);
                  return (
                    <label key={productId} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-slate-50">
                      <input type="checkbox" checked={selected} onChange={() => update(index, { productIds: selected ? section.productIds.filter((id) => String(id) !== productId) : [...(section.productIds || []), productId] })} />
                      <span className="text-sm text-slate-700 flex-1">{product.title}</span>
                      <span className={`text-[10px] font-bold ${selected ? 'text-emerald-600' : 'text-slate-400'}`}>{selected ? 'ON' : 'OFF'}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {section.type === 'image_gallery' && <MultiImageInput value={section.images || []} onChange={(images) => update(index, { images })} hint="Customers can swipe through these images." />}
          {section.type === 'includes_excludes' && <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><Field label="Included"><TextList value={section.included} onChange={(included) => update(index, { included })} placeholder="Included item" /></Field><Field label="Not included"><TextList value={section.excluded} onChange={(excluded) => update(index, { excluded })} placeholder="Excluded item" /></Field></div>}
          {section.type === 'before_after' && <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><Field label="Before image"><SingleImageInput value={section.beforeImage || ''} onChange={(beforeImage) => update(index, { beforeImage })} /></Field><Field label="After image"><SingleImageInput value={section.afterImage || ''} onChange={(afterImage) => update(index, { afterImage })} /></Field></div>}
          {(section.type === 'note' || section.type === 'warranty') && <Field label={section.type === 'note' ? 'Note text' : 'Warranty details'}><textarea rows={3} className={inputCls} value={section.text || ''} onChange={(event) => update(index, { text: event.target.value })} /></Field>}
          {section.type === 'offer_image' && <SingleImageInput value={section.image || ''} onChange={(image) => update(index, { image })} hint="Recommended size: 1000 × 400 px." />}
          {section.type === 'reels' && <ReelEditor reels={section.reels || []} products={products} elements={elements} onChange={(reels) => update(index, { reels })} />}
        </div>
      ))}

      <div className="flex gap-2">
        <select className={inputCls} value={addType} onChange={(event) => setAddType(event.target.value)}>{allowedTypes.map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select>
        <button type="button" onClick={() => onChange([...sections, defaults(addType)])} className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold"><FiPlus className="w-4 h-4" /> Add section</button>
      </div>
    </div>
  );
};

export default PageSectionsEditor;
