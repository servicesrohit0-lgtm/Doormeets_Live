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
import ConsultantElementDesigner from './ConsultantElementDesigner';
import ConsultantPreviewPanel from './ConsultantPreviewPanel';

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
  productsTitle: '',
  productsDescription: '',
  consultationFee: '',
  consultationNote: '',
  setDescription: '',
  setIncludes: [],
  setImages: [],
  blocks: []
};

const inputCls = 'w-full px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 border border-gray-200 rounded-xl outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 bg-white transition-all';
const labelCls = 'block text-xs font-semibold text-gray-700 mb-1.5';

const Field = ({ label, children, hint }) => (
  <div>
    <div className="flex items-center justify-between mb-1">
      <label className={labelCls}>{label}</label>
      {hint && <span className="text-[11px] text-gray-500 font-normal">{hint}</span>}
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
          <span className="text-[11px] text-gray-500 font-normal">Preset or Upload</span>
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
const ConsultantPageBuilder = ({ filterTemplateId, zones = [] }) => {
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(emptyPage);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [addOpen, setAddOpen] = useState(false);

  // What is being designed: the room page, or one product's page (picked in the second dropdown).
  const [designTarget, setDesignTarget] = useState('page'); // 'page' | productId
  const [elementDraft, setElementDraft] = useState(null);
  const [elementDirty, setElementDirty] = useState(false);
  const [elementSaving, setElementSaving] = useState(false);
  // Zone-resolved prices from the customer API, so the preview shows what customers actually see.
  const [previewZoneId, setPreviewZoneId] = useState('');
  const [pricePreview, setPricePreview] = useState(null);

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
        // ?category=<id> (from the Interior Storefront page) opens straight on that category.
        const wanted = new URLSearchParams(window.location.search).get('category');
        setCategoryId((prev) => prev || (scoped.find((c) => String(c._id) === wanted)?._id) || scoped[0]?._id || '');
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
        productsTitle: p.productsTitle || '',
        productsDescription: p.productsDescription || '',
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

  // Changing the category always goes back to designing that category's room page.
  useEffect(() => { setDesignTarget('page'); setElementDraft(null); setElementDirty(false); }, [categoryId]);

  const loadPricePreview = useCallback(async () => {
    if (!categoryId) return;
    try {
      const res = await api.get('/public/consultant-page', { params: { categoryId, zoneId: previewZoneId || undefined } });
      setPricePreview(res.data?.data || null);
    } catch {
      setPricePreview(null);
    }
  }, [categoryId, previewZoneId]);
  useEffect(() => { loadPricePreview(); }, [loadPricePreview]);

  const categoryZones = (() => {
    const cat = categories.find((c) => c._id === categoryId);
    const ids = (cat?.zoneIds || []).map(String);
    return (ids.length ? zones.filter((z) => ids.includes(String(z._id || z.id))) : zones).map((z) => ({ _id: z._id || z.id, name: z.name }));
  })();

  const chooseTarget = (value) => {
    const unsaved = designTarget === 'page' ? dirty : elementDirty;
    if (unsaved && !window.confirm('You have unsaved changes. Switch and discard them?')) return;
    if (value === 'page') {
      setDesignTarget('page');
      setElementDraft(null);
      setElementDirty(false);
      return;
    }
    const prod = products.find((p) => String(p._id) === String(value));
    if (!prod) return;
    setDesignTarget(String(prod._id));
    setElementDraft({
      _id: prod._id,
      name: prod.name || '',
      subtitle: prod.subtitle || '',
      breadcrumb: prod.breadcrumb || '',
      badge: prod.badge || '',
      priceUnit: prod.priceUnit || 'piece',
      deliveryNote: prod.deliveryNote || '',
      images: prod.images || [],
      specifications: prod.specifications || [],
      includedItems: prod.includedItems || [],
      accordions: prod.accordions || [],
      disclaimer: prod.disclaimer || '',
      price: prod.price || 0
    });
    setElementDirty(false);
  };

  const updateElement = (patch) => {
    setElementDraft((d) => ({ ...d, ...patch }));
    setElementDirty(true);
  };

  const saveElement = async () => {
    if (!elementDraft?.name?.trim()) { toast.error('Product title is required'); return; }
    try {
      setElementSaving(true);
      // Only design fields are sent; price, flags and anything not sent are kept as stored by the API.
      const res = await api.put(`/admin/consultant-products/${elementDraft._id}`, {
        categoryId,
        name: elementDraft.name.trim(),
        subtitle: elementDraft.subtitle || '',
        breadcrumb: elementDraft.breadcrumb || '',
        badge: elementDraft.badge || '',
        priceUnit: elementDraft.priceUnit || 'piece',
        deliveryNote: elementDraft.deliveryNote || '',
        images: elementDraft.images || [],
        specifications: elementDraft.specifications || [],
        includedItems: (elementDraft.includedItems || []).filter((i) => String(i).trim()),
        accordions: (elementDraft.accordions || []).filter((a) => a.title || a.content),
        disclaimer: elementDraft.disclaimer || ''
      });
      if (res.data.success) {
        toast.success('Product page saved');
        setElementDirty(false);
        const prodRes = await api.get('/admin/consultant-products', { params: { categoryId, isActive: true, limit: 100 } });
        setProducts(prodRes.data.data || []);
        loadPricePreview();
      }
    } catch (e) {
      console.error('Save element error:', e);
      toast.error(e.response?.data?.message || 'Failed to save the product page');
    } finally {
      setElementSaving(false);
    }
  };

  const save = async () => {
    try {
      setSaving(true);
      // setPrice / setMrp / consultationFee are deliberately NOT sent: prices are owned by Services ->
      // Pricing configuration, and re-sending the values loaded earlier would overwrite a price saved
      // there after this page was opened. The server leaves fields that are not sent untouched.
      const res = await api.put(`/admin/consultant-pages/${categoryId}`, {
        conceptBadge: page.conceptBadge || '',
        setTitle: page.setTitle || '',
        dimensionNote: page.dimensionNote || '',
        extraCostNote: page.extraCostNote || '',
        priceBreakdown: page.priceBreakdown || [],
        estimatedTotalNote: page.estimatedTotalNote || '',
        showMaterialSampleBanner: !!page.showMaterialSampleBanner,
        materialSampleText: page.materialSampleText || '',
        productsTitle: page.productsTitle || '',
        productsDescription: page.productsDescription || '',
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
          <div className="pl-4 ml-1 border-l border-gray-200">
            <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400">
              Design
            </label>
            <select
              value={designTarget}
              onChange={(e) => chooseTarget(e.target.value)}
              className="font-bold text-gray-900 bg-transparent text-sm outline-none cursor-pointer hover:text-indigo-600 transition-colors max-w-[220px]"
            >
              <option value="page">Room page</option>
              {products.length > 0 && (
                <optgroup label="Products">
                  {products.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {(designTarget === 'page' ? dirty : elementDirty) && (
            <span className="text-xs font-bold text-amber-600 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-full animate-pulse">
              ● Unsaved Changes
            </span>
          )}
          <button
            type="button"
            onClick={designTarget === 'page' ? save : saveElement}
            disabled={designTarget === 'page' ? saving : elementSaving}
            className="px-6 py-2.5 bg-[#0F2444] hover:bg-[#0A1A33] text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer disabled:opacity-50"
          >
            <FiSave className="w-4 h-4" />
            <span>{(designTarget === 'page' ? saving : elementSaving) ? 'Saving...' : (designTarget === 'page' ? 'Publish / Save Changes' : 'Save product page')}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#0F2444]" />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-6 items-start">
        <div className="space-y-5 min-w-0">
          {designTarget !== 'page' && elementDraft ? (
            <ConsultantElementDesigner draft={elementDraft} onChange={updateElement} />
          ) : (
          <>
          
          {/* ───────── How this page is built ───────── */}
          <div className="rounded-3xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 to-white p-5">
            <p className="text-sm font-black text-gray-900">How this page works</p>
            <p className="text-xs text-gray-500 mt-1">
              Fill the sections below from top to bottom — they appear on the customer&apos;s phone in the same order. Press
              <span className="font-bold text-gray-700"> Publish / Save Changes</span> when done; customers see nothing new until you save.
            </p>
            <p className="mt-3 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              Starting price, consultation fee and product prices are not set here. Set them in one place: Services → Pricing configuration.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
              {[
                ['1', 'Hero & title', 'Photos, name, starting price', 'bg-indigo-600'],
                                ['2', 'Products', 'Pulled from the Products step', 'bg-purple-600'],
                ['3', 'Samples & note', 'Consultation note, sample badge', 'bg-blue-600'],
                ['4', 'FAQ / Highlights', 'Extra information blocks', 'bg-pink-600']
              ].map(([n, t, d, c]) => (
                <div key={n} className="rounded-2xl bg-white border border-gray-200 p-2.5 flex items-start gap-2">
                  <span className={`w-5 h-5 shrink-0 rounded-full ${c} text-white text-[10px] font-black flex items-center justify-center`}>{n}</span>
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold text-gray-800 leading-tight">{t}</span>
                    <span className="block text-[11px] text-gray-500 leading-tight mt-0.5">{d}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* ───────── Editor Panels ───────── */}

          {/* 1. Header & Concept Branding */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">1</span>
                  Hero Concept & Banner Images
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  The first thing customers see: a photo carousel and the concept name. The starting price comes from Services → Pricing.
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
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

          {/* 3. Explore Element Products (Dynamic Products from Products Tab) */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-purple-600 text-white text-xs font-bold flex items-center justify-center shrink-0">2</span>
                  Explore Element Products ({products.length})
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  Individual elements (e.g. 2-Seater Sofa, 3-Seater Sofa, Fluted Panel) dynamically pulled from the Products tab.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <Field label="Heading" hint="Shown above the products">
                <input
                  className={inputCls}
                  placeholder="Explore Element Images"
                  value={page.productsTitle}
                  onChange={(e) => update({ productsTitle: e.target.value })}
                />
              </Field>
              <Field label="Description" hint="Short text under the heading (optional)">
                <textarea
                  rows={2}
                  className={inputCls}
                  placeholder="e.g. Pick the pieces you like - your consultant will confirm what suits your home."
                  value={page.productsDescription}
                  onChange={(e) => update({ productsDescription: e.target.value })}
                />
              </Field>
            </div>

            {products.length === 0 ? (
              <div className="p-6 rounded-2xl bg-gray-50 border border-dashed border-gray-300 text-center space-y-2">
                <FiPackage className="w-8 h-8 text-gray-400 mx-auto" />
                <p className="text-xs font-bold text-gray-700">No dynamic products added yet</p>
                <p className="text-xs text-gray-500">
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
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Consultation Booking Bar & Material Samples */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">3</span>
                  Material Samples & Consultation Note
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  The sticky &quot;Book at-home Consultation&quot; bar at the bottom of the customer page.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="Consultation Note / Badge" hint="Short text beside the fee (optional)">
                <input
                  className={inputCls}
                  placeholder="e.g. One-time visit charge"
                  value={page.consultationNote}
                  onChange={(e) => update({ consultationNote: e.target.value })}
                />
              </Field>
            </div>

            <div className="pt-2 flex items-center justify-between gap-4 p-3.5 rounded-xl bg-gray-50 border border-gray-200">
              <div>
                <p className="text-xs font-bold text-gray-800">Show "Touch & feel material samples" card</p>
                <p className="text-[11px] text-gray-500">Displays samples assurance badge before checkout</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!!page.showMaterialSampleBanner}
                onClick={() => update({ showMaterialSampleBanner: !page.showMaterialSampleBanner })}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${page.showMaterialSampleBanner ? 'bg-indigo-600' : 'bg-gray-300'}`}
              >
                <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${page.showMaterialSampleBanner ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </button>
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
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-pink-600 text-white text-xs font-bold flex items-center justify-center shrink-0">4</span>
                  Additional Content Blocks (FAQ / Highlights)
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  Extra content at the bottom of the page — banner, heading, text, image, highlights, FAQ or spacing. Everything you add here is shown to customers in this order. Use the arrows to reorder and the eye to hide a block.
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
                    {BLOCK_TYPES.filter(t => ['banner', 'heading', 'text', 'image', 'features', 'faq', 'spacer'].includes(t.type)).map((t) => (
                      <button
                        key={t.type}
                        type="button"
                        onClick={() => addBlock(t.type)}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-gray-50 cursor-pointer"
                      >
                        <p className="text-xs font-bold text-gray-800">{t.label}</p>
                        <p className="text-[11px] text-gray-500">{t.hint}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {page.blocks.length === 0 && (
              <div className="p-5 rounded-2xl bg-gray-50 border border-dashed border-gray-200 text-center space-y-1">
                <p className="text-xs font-bold text-gray-700">No extra blocks yet</p>
                <p className="text-xs text-gray-500">Click <strong>&quot;+ Add Block&quot;</strong> to add text, an image, a FAQ or a Highlights list.</p>
              </div>
            )}

            {page.blocks.map((b, i) => {
              const open = openId === b.id;
              return (
                <div key={b.id} className={`border rounded-2xl ${b.enabled ? 'border-gray-200 bg-white' : 'border-dashed border-gray-300 opacity-70 bg-gray-50'}`}>
                  <div className="flex items-center gap-2 px-4 py-3">
                    <button type="button" onClick={() => setOpenId(open ? null : b.id)} className="flex-1 min-w-0 text-left cursor-pointer">
                      <p className="text-xs font-bold text-gray-800">{i + 1}. {blockMeta(b.type)?.label || b.type}</p>
                      {blockSummary(b) && <p className="text-xs text-gray-500 truncate">{blockSummary(b)}</p>}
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

          </>
          )}
        </div>

        {/* Live preview of the customer screen (same components the app uses) */}
        <div className="xl:sticky xl:top-28">
          <ConsultantPreviewPanel
            mode={designTarget !== 'page' && elementDraft ? 'element' : 'page'}
            title={designTarget !== 'page' && elementDraft ? 'Product page preview' : 'Room page preview'}
            page={{
              ...page,
              setPrice: Number(pricePreview?.page?.setPrice ?? page.setPrice) || 0,
              setMrp: Number(pricePreview?.page?.setMrp ?? page.setMrp) || 0,
              consultationFee: Number(pricePreview?.page?.consultationFee ?? page.consultationFee) || 0
            }}
            products={(() => {
              const live = pricePreview?.products;
              if (!Array.isArray(live)) return products;
              const byId = new Map(live.map((p) => [String(p._id), p]));
              return products
                .filter((p) => byId.has(String(p._id)))
                .map((p) => ({ ...p, price: byId.get(String(p._id)).price, mrp: byId.get(String(p._id)).mrp }));
            })()}
            element={elementDraft ? {
              ...elementDraft,
              price: Number((pricePreview?.products || []).find((p) => String(p._id) === String(elementDraft._id))?.price ?? elementDraft.price) || 0
            } : null}
            categoryName={page.setTitle || categories.find((c) => c._id === categoryId)?.title || 'Design'}
            zones={categoryZones}
            zoneId={previewZoneId}
            onZoneChange={setPreviewZoneId}
          />
        </div>
        </div>
      )}
    </div>
  );
};

export default ConsultantPageBuilder;
