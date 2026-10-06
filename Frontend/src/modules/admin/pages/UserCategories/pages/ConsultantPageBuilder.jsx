import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { 
  FiPlus, 
  FiTrash2, 
  FiChevronUp, 
  FiChevronDown, 
  FiEye, 
  FiEyeOff, 
  FiSave, 
  FiUpload, 
  FiX, 
  FiEdit3, 
  FiLayers,
  FiTv,
  FiSun,
  FiTool,
  FiCheck,
  FiPackage,
  FiFileText
} from 'react-icons/fi';
import api from '../../../../../services/api';
import { uploadToCloudinary } from '../../../../../utils/cloudinaryUpload';
import { BLOCK_TYPES, blockMeta, newBlock } from '../../../../../components/consultant/consultantBlocks';
import ConsultantElementPageBuilderModal from './ConsultantElementPageBuilderModal';

const emptyPage = {
  conceptBadge: '',
  setTitle: '',
  dimensionNote: '',
  extraCostNote: '',
  setPrice: '',
  setMrp: '',
  priceBreakdown: [],
  estimatedTotalNote: '',
  showMaterialSampleBanner: false,
  materialSampleText: '',
  consultationFee: '',
  consultationNote: '',
  setDescription: '',
  setIncludes: [],
  setImages: [],
  blocks: []
};

const inputCls = 'w-full px-3 py-2 text-xs border border-gray-200 rounded-xl outline-none focus:border-[#0F2444] focus:ring-1 focus:ring-[#0F2444] bg-white transition-all';
const labelCls = 'block text-[11px] font-bold text-gray-700 mb-1';

const Field = ({ label, children, hint }) => (
  <div>
    <div className="flex items-center justify-between mb-1">
      <label className={labelCls}>{label}</label>
      {hint && <span className="text-[10px] text-gray-400 font-normal">{hint}</span>}
    </div>
    {children}
  </div>
);

// Uploads to Cloudinary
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
          <div key={u + i} className="relative w-20 h-20 rounded-xl overflow-hidden border border-gray-200 shadow-2xs group">
            <img src={u} alt="" className="w-full h-full object-cover" />
            <button
              type="button"
              onClick={() => onChange(value.filter((_, n) => n !== i))}
              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black transition-all cursor-pointer"
            >
              <FiX className="w-3 h-3" />
            </button>
            <span className="absolute bottom-1 left-1 bg-black/60 text-white text-[9px] px-1 rounded font-mono">
              #{i + 1}
            </span>
          </div>
        ))}
        {value.length < max && (
          <label className="w-20 h-20 rounded-xl border-2 border-dashed border-gray-300 flex flex-col items-center justify-center cursor-pointer hover:border-[#0F2444] hover:bg-gray-50 transition-all text-gray-400 hover:text-[#0F2444]">
            {uploading
              ? <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-[#0F2444]" />
              : <>
                  <FiUpload className="w-5 h-5" />
                  <span className="text-[9px] mt-1 font-semibold">Add Photo</span>
                </>}
            <input type="file" accept="image/*" multiple onChange={handleFiles} className="hidden" disabled={uploading} />
          </label>
        )}
      </div>
    </Field>
  );
};

const BreakdownIconField = ({ item, onChange }) => {
  const [uploading, setUploading] = useState(false);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, SVG, WebP)');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Icon file size must be under 2MB');
      return;
    }
    setUploading(true);
    try {
      const url = await uploadToCloudinary(file, 'consultant_icons');
      onChange({ iconUrl: url });
      toast.success('Icon uploaded successfully');
    } catch (err) {
      console.error('Icon upload error:', err);
      toast.error('Failed to upload icon');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className={labelCls}>Icon Style / Upload</label>
        {item.iconUrl ? (
          <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
            Custom Icon Active
          </span>
        ) : (
          <span className="text-[10px] text-gray-400 font-normal">Preset or Upload</span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {item.iconUrl ? (
          <div className="relative w-9 h-9 rounded-xl bg-white border border-emerald-300 shadow-2xs flex items-center justify-center p-1 shrink-0">
            <img src={item.iconUrl} alt="Uploaded Icon" className="w-full h-full object-contain" />
            <button
              type="button"
              onClick={() => onChange({ iconUrl: '' })}
              title="Remove custom icon"
              className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center hover:bg-red-600 transition-all cursor-pointer shadow-xs"
            >
              <FiX className="w-2.5 h-2.5" />
            </button>
          </div>
        ) : (
          <label className="h-9 px-3 rounded-xl border border-dashed border-gray-300 bg-white hover:border-[#0F2444] hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer text-gray-600 hover:text-[#0F2444] transition-all text-xs font-bold shrink-0">
            {uploading ? (
              <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-[#0F2444]" />
            ) : (
              <>
                <FiUpload className="w-3.5 h-3.5 text-indigo-600" />
                <span className="text-[11px]">Upload</span>
              </>
            )}
            <input type="file" accept="image/*" onChange={handleUpload} className="hidden" disabled={uploading} />
          </label>
        )}

        <select
          className={inputCls}
          value={item.icon || 'base'}
          onChange={(e) => onChange({ icon: e.target.value })}
        >
          <option value="base">🪟 Base Wall / Panel</option>
          <option value="tv">📺 TV Unit / Screen</option>
          <option value="led">💡 Warm LED / Lighting</option>
          <option value="install">🔧 Installation / Finishing</option>
          <option value="sofa">🛋️ Seating / Sofa</option>
          <option value="custom">⭐ Custom Component</option>
        </select>
      </div>
    </div>
  );
};

const FaqField = ({ value = [], onChange }) => (
  <div className="space-y-2">
    {value.map((it, i) => (
      <div key={i} className="border border-gray-200 rounded-xl p-3 space-y-2 bg-gray-50/60">
        <input className={inputCls} placeholder="Question (e.g. How long does installation take?)" value={it.q} onChange={(e) => onChange(value.map((x, n) => (n === i ? { ...x, q: e.target.value } : x)))} />
        <textarea className={`${inputCls} resize-y`} rows={2} placeholder="Answer details..." value={it.a} onChange={(e) => onChange(value.map((x, n) => (n === i ? { ...x, a: e.target.value } : x)))} />
        <button type="button" onClick={() => onChange(value.filter((_, n) => n !== i))} className="text-[11px] text-red-600 font-bold hover:underline">Remove FAQ</button>
      </div>
    ))}
    <button type="button" onClick={() => onChange([...value, { q: '', a: '' }])} className="text-xs font-bold text-[#0F2444] hover:underline flex items-center gap-1">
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border capitalize ${d.align === a ? 'bg-[#0F2444] text-white border-[#0F2444]' : 'bg-white text-gray-600 border-gray-200'}`}>{a}</button>
              ))}
            </div>
          </Field>
        </div>
      );
    case 'text':
      return <Field label="Paragraph"><textarea className={`${inputCls} resize-y`} rows={4} value={d.text || ''} onChange={(e) => set({ text: e.target.value })} /></Field>;
    case 'image':
      return (
        <div className="space-y-3">
          <ImageListField label="Image" value={d.url ? [d.url] : []} onChange={(v) => set({ url: v[v.length - 1] || '' })} max={1} />
          <Field label="Caption"><input className={inputCls} value={d.caption || ''} onChange={(e) => set({ caption: e.target.value })} /></Field>
        </div>
      );
    case 'features':
      return (
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Key Highlights (one per line)">
            <textarea
              rows={4}
              className={`${inputCls} resize-y`}
              value={(d.items || []).join('\n')}
              onChange={(e) => set({ items: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean) })}
              placeholder={'10-Year Warranty\nPremium HDHMR Material\nZero-mess Installation'}
            />
          </Field>
        </div>
      );
    case 'faq':
      return (
        <div className="space-y-3">
          <Field label="Section Title"><input className={inputCls} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} /></Field>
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

// ── MAIN CONSULTANT PAGE BUILDER ──────────────────────────────────────────────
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
  const [selectedElementForBuilder, setSelectedElementForBuilder] = useState(null);

  // Fetch categories
  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/admin/categories');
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

  // Load page and products data for selected category
  const load = useCallback(async () => {
    if (!categoryId) return;
    setLoading(true);
    try {
      const [pageRes, prodRes] = await Promise.all([
        api.get(`/admin/consultant-pages/${categoryId}`),
        api.get('/admin/consultant-products', { params: { categoryId, isActive: true, limit: 100 } })
      ]);
      const p = pageRes.data.data || {};
      const activeCat = categories.find((c) => c._id === categoryId);

      const conceptBadge = p.conceptBadge || '';
      const dimensionNote = p.dimensionNote || '';
      const extraCostNote = p.extraCostNote || '';
      const materialSampleText = p.materialSampleText || '';
      const estimatedTotalNote = p.estimatedTotalNote || '';
      const consultationNote = p.consultationNote || '';
      const priceBreakdown = Array.isArray(p.priceBreakdown) ? p.priceBreakdown : [];

      setPage({
        conceptBadge,
        setTitle: p.setTitle || activeCat?.title || activeCat?.name || '',
        dimensionNote,
        extraCostNote,
        setPrice: (p.setPrice !== undefined && p.setPrice !== null && p.setPrice !== 0) ? p.setPrice : '',
        setMrp: (p.setMrp !== undefined && p.setMrp !== null && p.setMrp !== 0) ? p.setMrp : '',
        priceBreakdown,
        estimatedTotalNote,
        showMaterialSampleBanner: !!p.showMaterialSampleBanner,
        materialSampleText,
        consultationFee: (p.consultationFee !== undefined && p.consultationFee !== null && p.consultationFee !== 0) ? p.consultationFee : '',
        consultationNote,
        setDescription: p.setDescription || '',
        setIncludes: p.setIncludes || [],
        setImages: (p.setImages && p.setImages.length > 0) ? p.setImages : (activeCat?.image || activeCat?.icon ? [activeCat.image || activeCat.icon] : []),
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
  }, [categoryId, categories]);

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

  // Price Breakdown item helpers
  const addBreakdownItem = () => {
    const newItem = { title: '', subtitle: '', icon: 'base', iconUrl: '', price: 0, isIncluded: false };
    update({ priceBreakdown: [...(page.priceBreakdown || []), newItem] });
  };
  const updateBreakdownItem = (index, patch) => {
    const list = [...(page.priceBreakdown || [])];
    list[index] = { ...list[index], ...patch };
    update({ priceBreakdown: list });
  };
  const removeBreakdownItem = (index) => {
    const list = (page.priceBreakdown || []).filter((_, i) => i !== index);
    update({ priceBreakdown: list });
  };

  const save = async () => {
    try {
      setSaving(true);
      const res = await api.put(`/admin/consultant-pages/${categoryId}`, {
        conceptBadge: page.conceptBadge || '',
        setTitle: page.setTitle || '',
        dimensionNote: page.dimensionNote || '',
        extraCostNote: page.extraCostNote || '',
        setPrice: Number(page.setPrice) || 0,
        setMrp: Number(page.setMrp) || 0,
        priceBreakdown: page.priceBreakdown || [],
        estimatedTotalNote: page.estimatedTotalNote || '',
        showMaterialSampleBanner: !!page.showMaterialSampleBanner,
        materialSampleText: page.materialSampleText || '',
        consultationFee: Number(page.consultationFee) || 0,
        consultationNote: page.consultationNote || '',
        setDescription: page.setDescription || '',
        setIncludes: page.setIncludes || [],
        setImages: page.setImages || [],
        blocks: page.blocks || []
      });
      if (res.data.success) {
        toast.success('Page builder configuration saved successfully!');
        setDirty(false);
      }
    } catch (e) {
      console.error('Save consultant page error:', e);
      toast.error(e.response?.data?.message || 'Failed to save page');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveElementFromBuilder = async (data) => {
    if (!categoryId) throw new Error('Category is required');
    const payload = {
      ...data,
      categoryId
    };
    const res = data._id
      ? await api.put(`/admin/consultant-products/${data._id}`, payload)
      : await api.post('/admin/consultant-products', payload);
    if (res.data.success) {
      // Reload products
      const prodRes = await api.get('/admin/consultant-products', { params: { categoryId, isActive: true, limit: 100 } });
      setProducts(prodRes.data.data || []);
    } else {
      throw new Error(res.data.message || 'Failed to save element');
    }
  };

  if (categories.length === 0) {
    return <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-sm text-gray-500">Create a category for this template first.</div>;
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="sticky top-2 z-30 bg-white/95 backdrop-blur rounded-3xl border border-gray-200 shadow-md p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-[280px]">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-black">
            <FiLayers className="w-5 h-5" />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400">
              Select Category To Design
            </label>
            <select
              value={categoryId}
              onChange={(e) => {
                if (dirty && !window.confirm('You have unsaved changes. Switch category and discard them?')) return;
                setCategoryId(e.target.value);
              }}
              className="font-bold text-gray-900 bg-transparent text-sm outline-none cursor-pointer hover:text-indigo-600 transition-colors"
            >
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.title || c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {dirty && (
            <span className="text-xs font-bold text-amber-600 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-full animate-pulse">
              ● Unsaved Changes
            </span>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="px-6 py-2.5 bg-[#0F2444] hover:bg-[#0A1A33] text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer disabled:opacity-50"
          >
            <FiSave className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Publish / Save Changes'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#0F2444]" />
        </div>
      ) : (
        <div className="space-y-5">
          
          {/* ───────── How this page is built ───────── */}
          <div className="rounded-3xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 to-white p-5">
            <p className="text-sm font-black text-gray-900">How this page works</p>
            <p className="text-xs text-gray-500 mt-1">
              Fill the five sections below from top to bottom — they appear on the customer&apos;s phone in the same order. Press
              <span className="font-bold text-gray-700"> Publish / Save Changes</span> when done; customers see nothing new until you save.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-3">
              {[
                ['1', 'Hero & title', 'Photos, name, starting price', 'bg-indigo-600'],
                ['2', 'Price details', 'Itemised list and total note', 'bg-emerald-600'],
                ['3', 'Products', 'Pulled from the Products step', 'bg-purple-600'],
                ['4', 'Fee & samples', 'Consultation fee, sample badge', 'bg-blue-600'],
                ['5', 'FAQ / Highlights', 'Extra information blocks', 'bg-pink-600']
              ].map(([n, t, d, c]) => (
                <div key={n} className="rounded-2xl bg-white border border-gray-200 p-2.5 flex items-start gap-2">
                  <span className={`w-5 h-5 shrink-0 rounded-full ${c} text-white text-[10px] font-black flex items-center justify-center`}>{n}</span>
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold text-gray-800 leading-tight">{t}</span>
                    <span className="block text-[10px] text-gray-400 leading-tight mt-0.5">{d}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* ───────── Editor Panels ───────── */}

          {/* 1. Header & Concept Branding */}
          <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
                  1. Hero Concept & Banner Images
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  The first thing customers see: a photo carousel, the concept name and its starting price.
                </p>
              </div>
            </div>

            <ImageListField
              label="Carousel Slides (Upload up to 5 high-res photos)"
              value={page.setImages}
              onChange={(setImages) => update({ setImages })}
              max={5}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              <Field label="Concept Tag / Badge" hint="Small label above the title (optional)">
                <input
                  className={inputCls}
                  placeholder="e.g. COMPLETE WALL CONCEPT"
                  value={page.conceptBadge}
                  onChange={(e) => update({ conceptBadge: e.target.value })}
                />
              </Field>

              <Field label="Main Concept Title" hint="Large heading">
                <input
                  className={inputCls}
                  placeholder="e.g. Fluted Oak TV Wall"
                  value={page.setTitle}
                  onChange={(e) => update({ setTitle: e.target.value })}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Starting Price (₹)" hint="Shown as Starts at; 0 hides it">
                <input
                  type="number"
                  className={inputCls}
                  placeholder="0"
                  value={page.setPrice}
                  onChange={(e) => update({ setPrice: e.target.value })}
                />
              </Field>

              <Field label="Dimension / Scope Note" hint="Shown next to the price">
                <input
                  className={inputCls}
                  placeholder="e.g. for up to 8 × 10 ft wall"
                  value={page.dimensionNote}
                  onChange={(e) => update({ dimensionNote: e.target.value })}
                />
              </Field>

              <Field label="Extra Costs Note" hint="Shown under the price">
                <input
                  className={inputCls}
                  placeholder="e.g. TV unit & LED lighting cost extra"
                  value={page.extraCostNote}
                  onChange={(e) => update({ extraCostNote: e.target.value })}
                />
              </Field>
            </div>
          </div>

          {/* 2. Price Details Breakdown Editor */}
          <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                  2. Price Details Breakdown
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Configure the itemized components list shown on the detail page.
                </p>
              </div>

              <button
                type="button"
                onClick={addBreakdownItem}
                className="px-3 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <FiPlus /> Add Component
              </button>
            </div>

            <div className="space-y-3">
              {(!page.priceBreakdown || page.priceBreakdown.length === 0) ? (
                <div className="p-5 rounded-2xl bg-gray-50 border border-dashed border-gray-200 text-center space-y-1">
                  <p className="text-xs font-bold text-gray-700">No price breakdown components added</p>
                  <p className="text-[11px] text-gray-400">Click <strong>"+ Add Component"</strong> above if you want to display an itemized breakdown.</p>
                </div>
              ) : (
                page.priceBreakdown.map((item, idx) => (
                <div key={idx} className="p-3.5 rounded-2xl border border-gray-200 bg-gray-50/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-gray-600 uppercase tracking-wider">
                      Component #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeBreakdownItem(idx)}
                      className="text-red-500 hover:text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <FiTrash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className={labelCls}>Item Title</label>
                      <input
                        className={inputCls}
                        placeholder="e.g. 2-Seater Sofa"
                        value={item.title}
                        onChange={(e) => updateBreakdownItem(idx, { title: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Subtitle / Specs</label>
                      <input
                        className={inputCls}
                        placeholder="e.g. Premium velvet finish"
                        value={item.subtitle}
                        onChange={(e) => updateBreakdownItem(idx, { subtitle: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-6">
                      <BreakdownIconField
                        item={item}
                        onChange={(patch) => updateBreakdownItem(idx, patch)}
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label className={labelCls}>Price (₹)</label>
                      <input
                        type="number"
                        disabled={item.isIncluded}
                        className={`${inputCls} ${item.isIncluded ? 'opacity-40 bg-gray-100' : ''}`}
                        placeholder="0"
                        value={item.price}
                        onChange={(e) => updateBreakdownItem(idx, { price: e.target.value })}
                      />
                    </div>

                    <div className="md:col-span-3 pb-2.5">
                      <label className="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!item.isIncluded}
                          onChange={(e) => updateBreakdownItem(idx, { isIncluded: e.target.checked, price: e.target.checked ? 0 : item.price })}
                          className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <span>Mark as "Included"</span>
                      </label>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

            <Field label="Estimated Total Disclaimer / Note">
              <input
                className={inputCls}
                placeholder="e.g. Final price confirmed after the site visit"
                value={page.estimatedTotalNote}
                onChange={(e) => update({ estimatedTotalNote: e.target.value })}
              />
            </Field>
          </div>

          {/* 3. Explore Element Products (Dynamic Products from Products Tab) */}
          <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-600" />
                  3. Explore Element Products ({products.length})
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Individual elements (e.g. 2-Seater Sofa, 3-Seater Sofa, Fluted Panel) dynamically pulled from the Products tab.
                </p>
              </div>
            </div>

            {products.length === 0 ? (
              <div className="p-6 rounded-2xl bg-gray-50 border border-dashed border-gray-300 text-center space-y-2">
                <FiPackage className="w-8 h-8 text-gray-400 mx-auto" />
                <p className="text-xs font-bold text-gray-700">No dynamic products added yet</p>
                <p className="text-[11px] text-gray-400">
                  Switch to the <strong>"Products"</strong> tab above to add items like 2-Seater Sofa, 3-Seater Sofa, etc.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {products.map((p) => (
                  <div key={p._id} className="rounded-2xl border border-gray-200 overflow-hidden bg-white shadow-2xs flex flex-col justify-between">
                    <div>
                      <div className="aspect-[16/10] bg-gray-100 overflow-hidden">
                        <img src={p.images?.[0]?.url || 'https://via.placeholder.com/150'} alt={p.name} className="w-full h-full object-cover" />
                      </div>
                      <div className="p-2.5 space-y-0.5">
                        <p className="text-xs font-bold text-[#0F2444] truncate">{p.name}</p>
                        <p className="text-[10px] font-bold text-gray-500">
                          {p.price > 0 ? `+ ₹${p.price.toLocaleString('en-IN')}` : 'Included'}
                        </p>
                      </div>
                    </div>
                    <div className="p-2 pt-0">
                      <button
                        type="button"
                        onClick={() => setSelectedElementForBuilder(p)}
                        className="w-full py-1 px-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        <FiLayers className="w-3 h-3" /> 🎨 Element Page Builder
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Consultation Booking Bar & Material Samples */}
          <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                  4. Material Samples & Consultation Fee
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  The sticky &quot;Book at-home Consultation&quot; bar at the bottom of the customer page.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="Consultation Fee (₹)" hint="Shown on the Book bar">
                <input
                  type="number"
                  className={inputCls}
                  placeholder="0"
                  value={page.consultationFee}
                  onChange={(e) => update({ consultationFee: e.target.value })}
                />
                <p className="text-[10px] text-amber-600 mt-1">
                  Keep this equal to the fee set in Services → Pricing — that is the amount actually charged at booking.
                </p>
              </Field>
              <Field label="Consultation Note / Badge" hint="Short text beside the fee (optional)">
                <input
                  className={inputCls}
                  placeholder="e.g. One-time visit charge"
                  value={page.consultationNote}
                  onChange={(e) => update({ consultationNote: e.target.value })}
                />
              </Field>
            </div>

            <div className="pt-2 flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-gray-50 border border-gray-200">
              <div>
                <p className="text-xs font-bold text-gray-800">Show "Touch & feel material samples" card</p>
                <p className="text-[10px] text-gray-400">Displays samples assurance badge before checkout</p>
              </div>
              <input
                type="checkbox"
                checked={page.showMaterialSampleBanner}
                onChange={(e) => update({ showMaterialSampleBanner: e.target.checked })}
                className="w-5 h-5 rounded text-[#0F2444] focus:ring-[#0F2444] cursor-pointer"
              />
            </div>

            {page.showMaterialSampleBanner && (
              <Field label="Material Sample Banner Text">
                <input
                  className={inputCls}
                  placeholder="e.g. Touch & feel material samples at home"
                  value={page.materialSampleText}
                  onChange={(e) => update({ materialSampleText: e.target.value })}
                />
              </Field>
            )}
          </div>

          {/* 5. Additional Blocks (FAQ, Features) */}
          <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-pink-600" />
                  5. Additional Content Blocks (FAQ / Highlights)
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Extra information at the bottom of the page. Customers currently see <span className="font-semibold text-gray-600">FAQ</span> and <span className="font-semibold text-gray-600">Highlights</span> blocks. Use the arrows to reorder and the eye to hide a block.
                </p>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAddOpen((v) => !v)}
                  className="px-3.5 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FiPlus /> Add Block
                </button>
                {addOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white border border-gray-200 rounded-2xl shadow-xl z-20 p-2 max-h-80 overflow-y-auto">
                    {BLOCK_TYPES.filter(t => t.type === 'faq' || t.type === 'features' || t.type === 'text').map((t) => (
                      <button
                        key={t.type}
                        type="button"
                        onClick={() => addBlock(t.type)}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-gray-50 cursor-pointer"
                      >
                        <p className="text-xs font-bold text-gray-800">{t.label}</p>
                        <p className="text-[10px] text-gray-400">{t.hint}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {page.blocks.length === 0 && (
              <div className="p-5 rounded-2xl bg-gray-50 border border-dashed border-gray-200 text-center space-y-1">
                <p className="text-xs font-bold text-gray-700">No extra blocks yet</p>
                <p className="text-[11px] text-gray-400">Click <strong>&quot;+ Add Block&quot;</strong> to add a FAQ or a Highlights list.</p>
              </div>
            )}

            {page.blocks.map((b, i) => {
              const open = openId === b.id;
              return (
                <div key={b.id} className={`border rounded-2xl ${b.enabled ? 'border-gray-200 bg-white' : 'border-dashed border-gray-300 opacity-70 bg-gray-50'}`}>
                  <div className="flex items-center gap-2 px-4 py-3">
                    <button type="button" onClick={() => setOpenId(open ? null : b.id)} className="flex-1 min-w-0 text-left cursor-pointer">
                      <p className="text-xs font-bold text-gray-800">{i + 1}. {blockMeta(b.type)?.label || b.type}</p>
                      {blockSummary(b) && <p className="text-[11px] text-gray-400 truncate">{blockSummary(b)}</p>}
                    </button>
                    <button type="button" title="Edit" onClick={() => setOpenId(open ? null : b.id)} className="p-1.5 rounded hover:bg-gray-100 text-gray-500 cursor-pointer"><FiEdit3 className="w-4 h-4" /></button>
                    <button type="button" title={b.enabled ? 'Hide' : 'Show'} onClick={() => updateBlock(b.id, { enabled: !b.enabled })} className="p-1.5 rounded hover:bg-gray-100 text-gray-500 cursor-pointer">
                      {b.enabled ? <FiEye className="w-4 h-4" /> : <FiEyeOff className="w-4 h-4" />}
                    </button>
                    <button type="button" disabled={i === 0} onClick={() => moveBlock(i, -1)} className="p-1.5 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30 cursor-pointer"><FiChevronUp className="w-4 h-4" /></button>
                    <button type="button" disabled={i === page.blocks.length - 1} onClick={() => moveBlock(i, 1)} className="p-1.5 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30 cursor-pointer"><FiChevronDown className="w-4 h-4" /></button>
                    <button
                      type="button"
                      title="Delete"
                      onClick={() => { if (window.confirm('Delete this block?')) update({ blocks: page.blocks.filter((x) => x.id !== b.id) }); }}
                      className="p-1.5 rounded hover:bg-red-50 text-red-500 cursor-pointer"
                    ><FiTrash2 className="w-4 h-4" /></button>
                  </div>
                  {open && (
                    <div className="border-t border-gray-100 p-4 bg-gray-50/60 rounded-b-2xl">
                      <BlockEditor block={b} onData={(data) => updateBlock(b.id, { data })} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

        </div>
      )}

      {/* Full Dynamic Element Page Builder Modal */}
      <ConsultantElementPageBuilderModal
        isOpen={!!selectedElementForBuilder}
        onClose={() => setSelectedElementForBuilder(null)}
        product={selectedElementForBuilder}
        categoryName={page?.setTitle || categories.find((c) => c._id === categoryId)?.title || 'Design Concept'}
        onSave={handleSaveElementFromBuilder}
      />
    </div>
  );
};

export default ConsultantPageBuilder;
