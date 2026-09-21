import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2, FiChevronUp, FiChevronDown, FiEye, FiEyeOff, FiSave, FiUpload, FiX, FiEdit3, FiSmartphone } from 'react-icons/fi';
import api from '../../../../../services/api';
import { uploadToCloudinary } from '../../../../../utils/cloudinaryUpload';
import ConsultantPageRenderer from '../../../../../components/consultant/ConsultantPageRenderer';
import { BLOCK_TYPES, blockMeta, newBlock } from '../../../../../components/consultant/consultantBlocks';

const emptyPage = { setTitle: '', setPrice: '', setMrp: '', setDescription: '', setIncludes: [], setImages: [], blocks: [] };

const inputCls = 'w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 bg-white';
const labelCls = 'block text-[11px] font-semibold text-gray-500 mb-1';

const Field = ({ label, children }) => (
  <div>
    <label className={labelCls}>{label}</label>
    {children}
  </div>
);

// Uploads to Cloudinary (same helper the other admin image fields use) and returns plain URLs.
const ImageListField = ({ label, value = [], onChange, max = 10 }) => {
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, Math.max(0, max - value.length));
    e.target.value = '';
    if (!files.length) return;
    setUploading(true);
    try {
      const urls = [];
      for (const f of files) {
        if (!f.type.startsWith('image/')) { toast.error(`${f.name} is not an image`); continue; }
        if (f.size > 5 * 1024 * 1024) { toast.error(`${f.name} is over 5MB`); continue; }
        urls.push(await uploadToCloudinary(f, 'consultant_pages'));
      }
      if (urls.length) onChange([...value, ...urls]);
    } catch (err) {
      console.error('Image upload error:', err);
      toast.error('Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Field label={label}>
      <div className="flex flex-wrap gap-2">
        {value.map((u, i) => (
          <div key={u + i} className="relative w-16 h-16 rounded-lg overflow-hidden border border-gray-200">
            <img src={u} alt="" className="w-full h-full object-cover" />
            <button
              type="button"
              onClick={() => onChange(value.filter((_, n) => n !== i))}
              className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/60 text-white flex items-center justify-center"
            >
              <FiX className="w-3 h-3" />
            </button>
          </div>
        ))}
        {value.length < max && (
          <label className="w-16 h-16 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer hover:border-indigo-400">
            {uploading
              ? <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-indigo-500" />
              : <FiUpload className="w-4 h-4 text-gray-400" />}
            <input type="file" accept="image/*" multiple onChange={handleFiles} className="hidden" disabled={uploading} />
          </label>
        )}
      </div>
    </Field>
  );
};

// One line per item; kept as raw text while typing so Enter/spaces aren't eaten by trimming.
const LinesField = ({ label, value = [], onChange, placeholder }) => {
  const [text, setText] = useState(value.join('\n'));
  useEffect(() => {
    // Re-sync only when the list changes from outside (e.g. switching category), not on every keystroke.
    if (value.join('\n') !== text.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')) setText(value.join('\n'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Field label={label}>
      <textarea
        rows={4}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.split('\n').map((l) => l.trim()).filter(Boolean));
        }}
        className={`${inputCls} resize-y`}
      />
    </Field>
  );
};

const FaqField = ({ value = [], onChange }) => (
  <div className="space-y-2">
    {value.map((it, i) => (
      <div key={i} className="border border-gray-200 rounded-lg p-2 space-y-1.5 bg-gray-50">
        <input className={inputCls} placeholder="Question" value={it.q} onChange={(e) => onChange(value.map((x, n) => (n === i ? { ...x, q: e.target.value } : x)))} />
        <textarea className={`${inputCls} resize-y`} rows={2} placeholder="Answer" value={it.a} onChange={(e) => onChange(value.map((x, n) => (n === i ? { ...x, a: e.target.value } : x)))} />
        <button type="button" onClick={() => onChange(value.filter((_, n) => n !== i))} className="text-[11px] text-red-600 font-semibold">Remove</button>
      </div>
    ))}
    <button type="button" onClick={() => onChange([...value, { q: '', a: '' }])} className="text-xs font-semibold text-indigo-600 flex items-center gap-1">
      <FiPlus /> Add question
    </button>
  </div>
);

const BlockEditor = ({ block, onData }) => {
  const d = block.data || {};
  const set = (patch) => onData({ ...d, ...patch });
  switch (block.type) {
    case 'banner':
      return (
        <div className="space-y-3">
          <ImageListField label="Banner images (slides)" value={d.images} onChange={(images) => set({ images })} max={10} />
          <Field label="Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Subtitle"><input className={inputCls} value={d.subtitle || ''} onChange={(e) => set({ subtitle: e.target.value })} /></Field>
        </div>
      );
    case 'heading':
      return (
        <div className="space-y-3">
          <Field label="Heading text"><input className={inputCls} value={d.text || ''} onChange={(e) => set({ text: e.target.value })} /></Field>
          <Field label="Alignment">
            <div className="flex gap-2">
              {['left', 'center'].map((a) => (
                <button key={a} type="button" onClick={() => set({ align: a })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border capitalize ${d.align === a ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-200'}`}>{a}</button>
              ))}
            </div>
          </Field>
        </div>
      );
    case 'text':
      return <Field label="Paragraph"><textarea className={`${inputCls} resize-y`} rows={5} value={d.text || ''} onChange={(e) => set({ text: e.target.value })} /></Field>;
    case 'image':
      return (
        <div className="space-y-3">
          <ImageListField label="Image" value={d.url ? [d.url] : []} onChange={(v) => set({ url: v[v.length - 1] || '' })} max={1} />
          <Field label="Caption"><input className={inputCls} value={d.caption || ''} onChange={(e) => set({ caption: e.target.value })} /></Field>
        </div>
      );
    case 'gallery':
      return (
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
          <ImageListField label="Images" value={d.images} onChange={(images) => set({ images })} max={20} />
        </div>
      );
    case 'video':
      return (
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="YouTube or direct video URL (https://…)"><input className={inputCls} value={d.url || ''} onChange={(e) => set({ url: e.target.value })} /></Field>
        </div>
      );
    case 'set_price':
      return (
        <div className="space-y-2">
          <Field label="Button label"><input className={inputCls} value={d.ctaLabel || ''} onChange={(e) => set({ ctaLabel: e.target.value })} /></Field>
          <p className="text-[11px] text-gray-400">Price, images and details come from the “Complete Set Pricing” panel above.</p>
        </div>
      );
    case 'products':
      return (
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Subtitle"><input className={inputCls} value={d.subtitle || ''} onChange={(e) => set({ subtitle: e.target.value })} /></Field>
          <Field label="Columns (wide screens)">
            <div className="flex gap-2">
              {[2, 3].map((n) => (
                <button key={n} type="button" onClick={() => set({ columns: n })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${Number(d.columns) === n ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-200'}`}>{n}</button>
              ))}
            </div>
          </Field>
          <p className="text-[11px] text-gray-400">Shows this category’s active products (add them in the Products tab).</p>
        </div>
      );
    case 'features':
      return (
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
          <LinesField label="Points (one per line)" value={d.items} onChange={(items) => set({ items })} />
        </div>
      );
    case 'faq':
      return (
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
          <FaqField value={d.items} onChange={(items) => set({ items })} />
        </div>
      );
    case 'spacer':
      return (
        <Field label={`Height: ${d.height || 16}px`}>
          <input type="range" min="4" max="120" value={d.height || 16} onChange={(e) => set({ height: Number(e.target.value) })} className="w-full" />
        </Field>
      );
    default:
      return null;
  }
};

const blockSummary = (b) => {
  const d = b.data || {};
  return d.title || d.text || d.caption || d.ctaLabel || '';
};

// Admin "Page Builder" for an IMAGE_CONSULTANT category: the complete-set price + a free-form list
// of blocks, with a live phone-width preview rendered by the very component customers see.
const ConsultantPageBuilder = ({ filterTemplateId }) => {
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(emptyPage);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/admin/categories');
        // /admin/categories returns `id` (not `_id`); normalise so the category id is never undefined.
        const all = (res.data.categories || res.data.data || []).map((c) => ({ ...c, _id: c._id || c.id }));
        const scoped = filterTemplateId
          ? all.filter((c) => String(c.templateId || c.template || '') === String(filterTemplateId))
          : all;
        setCategories(scoped);
        setCategoryId((prev) => prev || scoped[0]?._id || '');
      } catch (e) {
        console.error('Error fetching categories:', e);
      }
    })();
  }, [filterTemplateId]);

  const load = useCallback(async () => {
    if (!categoryId) return;
    setLoading(true);
    try {
      const [pageRes, prodRes] = await Promise.all([
        api.get(`/admin/consultant-pages/${categoryId}`),
        api.get('/admin/consultant-products', { params: { categoryId, isActive: true, limit: 100 } })
      ]);
      const p = pageRes.data.data || {};
      setPage({
        setTitle: p.setTitle || '',
        setPrice: p.setPrice || '',
        setMrp: p.setMrp || '',
        setDescription: p.setDescription || '',
        setIncludes: p.setIncludes || [],
        setImages: p.setImages || [],
        blocks: p.blocks || []
      });
      setProducts(prodRes.data.data || []);
      setDirty(false);
      setOpenId(null);
    } catch (e) {
      console.error('Error loading consultant page:', e);
      toast.error('Failed to load page');
    } finally {
      setLoading(false);
    }
  }, [categoryId]);

  useEffect(() => { load(); }, [load]);

  const update = (patch) => { setPage((p) => ({ ...p, ...patch })); setDirty(true); };
  const updateBlock = (id, patch) => update({ blocks: page.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const moveBlock = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= page.blocks.length) return;
    const blocks = [...page.blocks];
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    update({ blocks });
  };
  const addBlock = (type) => {
    const b = newBlock(type);
    update({ blocks: [...page.blocks, b] });
    setOpenId(b.id);
    setAddOpen(false);
  };

  const save = async () => {
    try {
      setSaving(true);
      const res = await api.put(`/admin/consultant-pages/${categoryId}`, { setTitle: page.setTitle, setDescription: page.setDescription, setIncludes: page.setIncludes, setImages: page.setImages, blocks: page.blocks });
      if (res.data.success) {
        toast.success('Page saved');
        setDirty(false);
      }
    } catch (e) {
      console.error('Save consultant page error:', e);
      toast.error(e.response?.data?.message || 'Failed to save page');
    } finally {
      setSaving(false);
    }
  };

  // Preview reads the same shape the public endpoint returns (numbers, not the form's '' strings).
  const previewPage = useMemo(() => ({
    ...page,
    setPrice: Number(page.setPrice) || 0,
    setMrp: Number(page.setMrp) || 0
  }), [page]);

  if (categories.length === 0) {
    return <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-sm text-gray-500">Create a category for this template first.</div>;
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-[220px]">
          <label className={labelCls}>Category</label>
          <select
            value={categoryId}
            onChange={(e) => {
              if (dirty && !window.confirm('You have unsaved changes. Switch category and discard them?')) return;
              setCategoryId(e.target.value);
            }}
            className={inputCls}
          >
            {categories.map((c) => <option key={c._id} value={c._id}>{c.title || c.name}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-3">
          {dirty && <span className="text-[11px] font-semibold text-amber-600">Unsaved changes</span>}
          <button
            type="button"
            onClick={save}
            disabled={saving || !dirty}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold flex items-center gap-2 disabled:opacity-50"
          >
            <FiSave /> {saving ? 'Saving…' : 'Save Page'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600" /></div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start">
          {/* ───────── Editor ───────── */}
          <div className="space-y-4 min-w-0">
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Complete Set Details</h3>
                <p className="text-[11px] text-gray-400 mt-0.5">Name, description and pictures of the whole set. Shown for reference only — customers pay just the consultation booking.</p>
              </div>
              <Field label="Set name"><input className={inputCls} placeholder="e.g. 3+2 Sofa Set" value={page.setTitle} onChange={(e) => update({ setTitle: e.target.value })} /></Field>
              <p className="text-[11px] text-gray-500 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2">
                Set price: <strong>{Number(page.setPrice) > 0 ? `₹${Number(page.setPrice).toLocaleString('en-IN')} (default)` : 'not set'}</strong> — prices (zone-wise) are managed in the <strong>Pricing</strong> tab.
              </p>
              <Field label="Description"><textarea rows={3} className={`${inputCls} resize-y`} value={page.setDescription} onChange={(e) => update({ setDescription: e.target.value })} /></Field>
              <LinesField label="What's included (one per line)" value={page.setIncludes} onChange={(setIncludes) => update({ setIncludes })} placeholder={'1 × 3-seater sofa\n1 × 2-seater sofa'} />
              <ImageListField label="Set images" value={page.setImages} onChange={(setImages) => update({ setImages })} max={10} />
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Page Blocks</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {page.blocks.length === 0
                      ? 'Empty — customers see the default layout (set offer + products). Add blocks to design your own page.'
                      : 'Shown to customers top to bottom.'}
                  </p>
                </div>
                <div className="relative">
                  <button type="button" onClick={() => setAddOpen((v) => !v)} className="px-3.5 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-bold flex items-center gap-1.5">
                    <FiPlus /> Add block
                  </button>
                  {addOpen && (
                    <div className="absolute right-0 mt-2 w-64 bg-white border border-gray-200 rounded-xl shadow-lg z-20 p-1.5 max-h-80 overflow-y-auto">
                      {BLOCK_TYPES.map((t) => (
                        <button key={t.type} type="button" onClick={() => addBlock(t.type)} className="w-full text-left px-3 py-2 rounded-lg hover:bg-gray-50">
                          <p className="text-xs font-bold text-gray-800">{t.label}</p>
                          <p className="text-[10px] text-gray-400">{t.hint}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {page.blocks.map((b, i) => {
                const open = openId === b.id;
                return (
                  <div key={b.id} className={`border rounded-xl ${b.enabled ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-70'}`}>
                    <div className="flex items-center gap-2 px-3 py-2.5">
                      <button type="button" onClick={() => setOpenId(open ? null : b.id)} className="flex-1 min-w-0 text-left">
                        <p className="text-xs font-bold text-gray-800">{i + 1}. {blockMeta(b.type)?.label || b.type}</p>
                        {blockSummary(b) && <p className="text-[11px] text-gray-400 truncate">{blockSummary(b)}</p>}
                      </button>
                      <button type="button" title="Edit" onClick={() => setOpenId(open ? null : b.id)} className="p-1.5 rounded hover:bg-gray-100 text-gray-500"><FiEdit3 className="w-4 h-4" /></button>
                      <button type="button" title={b.enabled ? 'Hide' : 'Show'} onClick={() => updateBlock(b.id, { enabled: !b.enabled })} className="p-1.5 rounded hover:bg-gray-100 text-gray-500">
                        {b.enabled ? <FiEye className="w-4 h-4" /> : <FiEyeOff className="w-4 h-4" />}
                      </button>
                      <button type="button" disabled={i === 0} onClick={() => moveBlock(i, -1)} className="p-1.5 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30"><FiChevronUp className="w-4 h-4" /></button>
                      <button type="button" disabled={i === page.blocks.length - 1} onClick={() => moveBlock(i, 1)} className="p-1.5 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30"><FiChevronDown className="w-4 h-4" /></button>
                      <button
                        type="button"
                        title="Delete"
                        onClick={() => { if (window.confirm('Delete this block?')) update({ blocks: page.blocks.filter((x) => x.id !== b.id) }); }}
                        className="p-1.5 rounded hover:bg-red-50 text-red-500"
                      ><FiTrash2 className="w-4 h-4" /></button>
                    </div>
                    {open && (
                      <div className="border-t border-gray-100 p-4 bg-gray-50/60 rounded-b-xl">
                        <BlockEditor block={b} onData={(data) => updateBlock(b.id, { data })} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ───────── Live preview ───────── */}
          <div className="xl:sticky xl:top-4">
            <div className="flex items-center gap-2 text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">
              <FiSmartphone /> Live customer preview
            </div>
            <div className="mx-auto w-full max-w-[400px] bg-gray-50 border border-gray-200 rounded-[28px] p-3 shadow-sm">
              <div className="bg-white rounded-2xl p-3 max-h-[80vh] overflow-y-auto">
                <ConsultantPageRenderer page={previewPage} products={products} standalone />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ConsultantPageBuilder;
