import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiImage, FiPlus, FiTrash2, FiSave } from 'react-icons/fi';
import api from '../../../../services/api';
import uploadToCloudinary from '../../../../utils/cloudinaryUpload';

// The customer's painting page, edited the simple way: hero text + photo, a few highlight cards and
// the heading above the property packages. The packages themselves are the Property Templates, and
// the survey fee comes from the Consultation Fee tab — nothing else to configure here.
// Saved into Settings.paintingPageConfig (the same record the customer page already reads).

const ICONS = [
  { value: 'survey', label: 'Survey / Ruler' },
  { value: 'palette', label: 'Paint / Palette' },
  { value: 'shield', label: 'Warranty / Shield' },
  { value: 'sparkles', label: 'Sparkles' }
];

const DEFAULTS = {
  isEnabled: true,
  badgeText: 'Premium Painting Services',
  heroTitle: 'Professional Painting Services',
  heroSubtitle: 'Book a professional survey and receive a detailed, room-wise quotation after our expert inspects your home.',
  heroImage: '',
  layoutsTitle: 'Select Your Property Layout',
  layoutsSubtitle: 'Choose your property. Our expert will visit, measure every room and send you an exact quotation.',
  // ── Property details page ──
  detailsBadgeText: 'Free Consultation',
  overviewTitle: 'Property Overview',
  inclusionsTitle: "What's Included in the Survey",
  inclusions: ['Site Inspection', 'Area Measurement', 'Surface Inspection', 'Paint Recommendation', 'Digital Quotation'],
  howItWorksTitle: 'How It Works',
  workflowSteps: [
    { title: 'Book Survey', description: 'Select your layout and request a site survey online.' },
    { title: 'Expert Visits Property', description: 'Our painting expert visits your address at your convenience.' },
    { title: 'Measurements Taken', description: 'Every room is measured, with doors and windows deducted.' },
    { title: 'Digital Quote', description: 'Receive a transparent, room-wise quote in your account.' },
    { title: 'Approve & Start', description: 'Approve the quote to schedule our verified painters.' }
  ],
  whyChooseTitle: 'Why Choose Doormeets Painting',
  valueProps: [
    { icon: 'verified', title: 'Experienced Professionals', description: 'Trained experts monitor execution and safety standards.' },
    { icon: 'opacity', title: 'Branded Paint Options', description: 'Genuine products from leading paint brands.' },
    { icon: 'account_balance_wallet', title: 'Transparent Pricing', description: 'Room-wise bills with the rate per sq ft.' }
  ],
  infoNoteText: 'Final pricing is calculated after measuring the actual paintable area.',
  bottomBarTitle: 'Site Inspection',
  bottomBarSubtitle: 'Usually responds within 30 mins • 45 mins inspection',
  bottomBarButtonLabel: 'Confirm & Book Survey',
  featureCards: [
    { icon: 'survey', title: 'Site Survey', description: 'Accurate wall measurements by our painting expert.' },
    { icon: 'palette', title: 'Premium Paint Brands', description: 'Choose from top paint brands at transparent per sq ft rates.' },
    { icon: 'shield', title: 'Warranty', description: 'Worry-free finish backed by platform policies.' }
  ]
};

const DETAIL_KEYS = ['detailsBadgeText', 'overviewTitle', 'inclusionsTitle', 'inclusions', 'howItWorksTitle', 'workflowSteps', 'whyChooseTitle', 'valueProps', 'infoNoteText', 'bottomBarTitle', 'bottomBarSubtitle', 'bottomBarButtonLabel'];
const DETAIL_DEFAULTS = { bannerImage: '', ...Object.fromEntries(DETAIL_KEYS.map((k) => [k, DEFAULTS[k]])) };

// A property's saved design over the defaults (lists fall back to the defaults when empty).
const designFromTemplate = (t) => {
  const saved = t?.pageDesign || {};
  const out = { ...DETAIL_DEFAULTS };
  Object.keys(DETAIL_DEFAULTS).forEach((k) => {
    const v = saved[k];
    if (Array.isArray(v)) { if (v.length) out[k] = v; } else if (typeof v === 'string' && v !== '') out[k] = v;
  });
  return out;
};

const Label = ({ children }) => <label className="block text-xs font-bold text-gray-500 mb-1.5">{children}</label>;
const inputCls = 'w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 bg-white';

const PaintingPageTab = () => {
  const [full, setFull] = useState({});
  const [cfg, setCfg] = useState(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useState('home'); // 'home' | 'details'
  const [templates, setTemplates] = useState([]);
  const [tplId, setTplId] = useState('');
  const [design, setDesign] = useState(DETAIL_DEFAULTS);
  const [photoField, setPhotoField] = useState(''); // which photo is uploading: 'bannerImage' | 'thumbnailUrl'
  const [thumb, setThumb] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/admin/settings');
      const saved = res.data?.settings?.paintingPageConfig || {};
      setFull(saved);
      setCfg({
        ...DEFAULTS,
        ...Object.fromEntries(Object.entries(saved).filter(([k, v]) => k in DEFAULTS && v !== '' && v !== undefined && v !== null)),
        featureCards: saved.featureCards?.length ? saved.featureCards : DEFAULTS.featureCards,
        inclusions: saved.inclusions?.length ? saved.inclusions : DEFAULTS.inclusions,
        workflowSteps: saved.workflowSteps?.length ? saved.workflowSteps : DEFAULTS.workflowSteps,
        valueProps: saved.valueProps?.length ? saved.valueProps : DEFAULTS.valueProps
      });
    } catch (err) {
      toast.error('Could not load the page settings');
    } finally {
      setLoading(false);
    }
  }, []);
  const loadTemplates = useCallback(async () => {
    try {
      const res = await api.get('/admin/painting/templates');
      const list = (res.data?.data || []).filter((t) => t.status !== 'ARCHIVED');
      setTemplates(list);
      setTplId((cur) => (list.some((t) => t._id === cur) ? cur : (list[0]?._id || '')));
    } catch (err) {
      /* the home-page tab does not need templates */
    }
  }, []);
  useEffect(() => { load(); loadTemplates(); }, [load, loadTemplates]);

  const tpl = templates.find((t) => t._id === tplId) || null;
  // Switching property loads that property's own design.
  useEffect(() => {
    setDesign(designFromTemplate(tpl));
    setThumb(tpl?.thumbnailUrl || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tplId, templates]);

  const cur = mode === 'details' ? design : cfg;
  const setCur = mode === 'details' ? setDesign : setCfg;

  const set = (patch) => setCur((c) => ({ ...c, ...patch }));
  const setList = (key, i, patch) => setCur((c) => ({ ...c, [key]: c[key].map((x, idx) => (idx === i ? { ...x, ...patch } : x)) }));
  const addTo = (key, item, max = 10) => setCur((c) => (c[key].length >= max ? c : { ...c, [key]: [...c[key], item] }));
  const removeFrom = (key, i) => setCur((c) => ({ ...c, [key]: c[key].filter((_, idx) => idx !== i) }));
  const setCard = (i, patch) => setCfg((c) => ({ ...c, featureCards: c.featureCards.map((f, idx) => (idx === i ? { ...f, ...patch } : f)) }));

  const handleImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const url = await uploadToCloudinary(file, 'painting_page');
      set({ heroImage: url });
    } catch (err) {
      toast.error('Photo upload failed');
    } finally {
      setUploading(false);
    }
  };

  // Property photos: 'bannerImage' (details screen) or 'thumbnailUrl' (card on the painting page).
  const handlePropertyPhoto = (field) => async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setPhotoField(field);
      const url = await uploadToCloudinary(file, 'painting_templates');
      if (field === 'bannerImage') setDesign((d) => ({ ...d, bannerImage: url })); else setThumb(url);
    } catch (err) {
      toast.error('Photo upload failed');
    } finally {
      setPhotoField('');
    }
  };

  const saveDesign = async () => {
    if (!tpl) return toast.error('Add a property template first');
    try {
      setSaving(true);
      const res = await api.put(`/admin/painting/templates/${tpl._id}`, { pageDesign: design, thumbnailUrl: thumb });
      if (res.data?.success) { toast.success(`${tpl.name} page saved`); loadTemplates(); } else toast.error('Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    try {
      setSaving(true);
      // Keep every other saved field (inclusions, workflow steps ...) — only these are replaced.
      const res = await api.put('/admin/settings', { paintingPageConfig: { ...full, ...cfg, featureCards: cfg.featureCards.filter((f) => f.title.trim()), inclusions: cfg.inclusions.map((x) => x.trim()).filter(Boolean), workflowSteps: cfg.workflowSteps.filter((x) => x.title.trim()), valueProps: cfg.valueProps.filter((x) => x.title.trim()) } });
      if (res.data?.success) { toast.success('Painting page saved'); load(); } else toast.error('Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center text-sm text-gray-400">Loading…</div>;

  const cards = cfg.featureCards.filter((f) => f.title.trim());

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-6 items-start">
      {/* Form */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-gray-900">Painting Page</h3>
            <p className="text-xs text-gray-400 mt-0.5">What customers see when they open Painting. Packages come from Property Templates.</p>
          </div>
          <button onClick={mode === 'details' ? saveDesign : save} disabled={saving || uploading || !!photoField} className="shrink-0 flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
            <FiSave /> {saving ? 'Saving…' : 'Save'}
          </button>
        </div>

        <div className="inline-flex rounded-xl border border-gray-200 p-1 bg-gray-50">
          {[['home', 'Painting page'], ['details', 'Property details page']].map(([id, label]) => (
            <button key={id} onClick={() => setMode(id)} className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${mode === id ? 'bg-white shadow text-gray-900' : 'text-gray-500'}`}>{label}</button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 cursor-pointer select-none">
          <input type="checkbox" checked={cfg.isEnabled !== false} onChange={(e) => set({ isEnabled: e.target.checked })} className="accent-blue-600" />
          Painting page is live
        </label>

        {mode === 'home' && (<>
        {/* Hero */}
        <section className="space-y-4">
          <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">Top banner</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><Label>Small badge</Label><input className={inputCls} value={cfg.badgeText} onChange={(e) => set({ badgeText: e.target.value })} /></div>
            <div><Label>Headline</Label><input className={inputCls} value={cfg.heroTitle} onChange={(e) => set({ heroTitle: e.target.value })} /></div>
          </div>
          <div><Label>Sub text</Label><textarea rows={2} className={inputCls} value={cfg.heroSubtitle} onChange={(e) => set({ heroSubtitle: e.target.value })} /></div>
          <div>
            <Label>Banner photo (used when a category has no banner of its own — set a category's banner in Categories → Edit)</Label>
            <div className="flex items-center gap-3">
              <div className="w-24 h-16 rounded-xl border border-gray-200 bg-gray-50 overflow-hidden flex items-center justify-center shrink-0">
                {cfg.heroImage ? <img src={cfg.heroImage} alt="" className="w-full h-full object-cover" /> : <FiImage className="text-gray-300 w-6 h-6" />}
              </div>
              <label className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50 cursor-pointer">
                {uploading ? 'Uploading…' : cfg.heroImage ? 'Change photo' : 'Upload photo'}
                <input type="file" accept="image/*" className="hidden" onChange={handleImage} />
              </label>
              {cfg.heroImage && <button onClick={() => set({ heroImage: '' })} className="text-xs font-bold text-red-500 hover:underline">Use default</button>}
            </div>
          </div>
        </section>

        {/* Highlights */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">Highlight cards</p>
            {cfg.featureCards.length < 4 && (
              <button onClick={() => set({ featureCards: [...cfg.featureCards, { icon: 'sparkles', title: '', description: '' }] })} className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"><FiPlus /> Add card</button>
            )}
          </div>
          {cfg.featureCards.map((f, i) => (
            <div key={i} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 grid grid-cols-1 sm:grid-cols-[150px_1fr_auto] gap-2.5 items-start">
              <select value={f.icon} onChange={(e) => setCard(i, { icon: e.target.value })} className="border border-gray-200 rounded-lg px-2.5 py-2 text-xs bg-white outline-none focus:border-blue-500">
                {ICONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <div className="space-y-2">
                <input value={f.title} onChange={(e) => setCard(i, { title: e.target.value })} placeholder="Title" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold outline-none focus:border-blue-500 bg-white" />
                <input value={f.description} onChange={(e) => setCard(i, { description: e.target.value })} placeholder="One line description" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-blue-500 bg-white" />
              </div>
              <button onClick={() => set({ featureCards: cfg.featureCards.filter((_, idx) => idx !== i) })} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </section>

        {/* Packages heading */}
        <section className="space-y-4">
          <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">Above the property packages</p>
          <div><Label>Heading</Label><input className={inputCls} value={cfg.layoutsTitle} onChange={(e) => set({ layoutsTitle: e.target.value })} /></div>
          <div><Label>Sub text</Label><input className={inputCls} value={cfg.layoutsSubtitle} onChange={(e) => set({ layoutsSubtitle: e.target.value })} /></div>
        </section>
        </>)}

        {mode === 'details' && (
          <>
            {templates.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">
                Add a property (like 2BHK) in <b>Property Templates</b> first — then design its page here.
              </div>
            ) : (
            <>
            <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-4 space-y-3">
              <div>
                <Label>Design the page of</Label>
                <select value={tplId} onChange={(e) => setTplId(e.target.value)} className={inputCls}>
                  {templates.map((t) => <option key={t._id} value={t._id}>{t.name}{t.propertyType ? ` · ${t.propertyType}` : ''}{t.status === 'PUBLISHED' ? '' : ' (draft)'}</option>)}
                </select>
                <p className="text-[11px] text-gray-400 mt-1.5">Each property has its own page. Changes below are saved for this property only.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label>Banner photo (top of this page)</Label>
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-14 rounded-lg border border-gray-200 bg-white overflow-hidden flex items-center justify-center shrink-0">
                      {(design.bannerImage || thumb) ? <img src={design.bannerImage || thumb} alt="" className="w-full h-full object-cover" /> : <FiImage className="text-gray-300 w-5 h-5" />}
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer text-center">
                        {photoField === 'bannerImage' ? 'Uploading…' : design.bannerImage ? 'Change' : 'Upload'}
                        <input type="file" accept="image/*" className="hidden" onChange={handlePropertyPhoto('bannerImage')} />
                      </label>
                      {design.bannerImage && <button onClick={() => setDesign((d) => ({ ...d, bannerImage: '' }))} className="text-[11px] font-bold text-red-500 hover:underline">Use card photo</button>}
                    </div>
                  </div>
                </div>
                <div>
                  <Label>Card photo (on the painting page)</Label>
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-14 rounded-lg border border-gray-200 bg-white overflow-hidden flex items-center justify-center shrink-0">
                      {thumb ? <img src={thumb} alt="" className="w-full h-full object-cover" /> : <FiImage className="text-gray-300 w-5 h-5" />}
                    </div>
                    <label className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer text-center">
                      {photoField === 'thumbnailUrl' ? 'Uploading…' : thumb ? 'Change' : 'Upload'}
                      <input type="file" accept="image/*" className="hidden" onChange={handlePropertyPhoto('thumbnailUrl')} />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <section className="space-y-4">
              <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">Badge &amp; headings</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><Label>Badge on the photo (when survey is free)</Label><input className={inputCls} value={cur.detailsBadgeText} onChange={(e) => set({ detailsBadgeText: e.target.value })} /></div>
                <div><Label>Rooms heading</Label><input className={inputCls} value={cur.overviewTitle} onChange={(e) => set({ overviewTitle: e.target.value })} /></div>
                <div><Label>"Why choose" heading</Label><input className={inputCls} value={cur.whyChooseTitle} onChange={(e) => set({ whyChooseTitle: e.target.value })} /></div>
                <div><Label>"What's included" heading</Label><input className={inputCls} value={cur.inclusionsTitle} onChange={(e) => set({ inclusionsTitle: e.target.value })} /></div>
                <div><Label>"How it works" heading</Label><input className={inputCls} value={cur.howItWorksTitle} onChange={(e) => set({ howItWorksTitle: e.target.value })} /></div>
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">Why choose us</p>
                <button onClick={() => addTo('valueProps', { icon: 'verified', title: '', description: '' }, 6)} className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"><FiPlus /> Add</button>
              </div>
              {cur.valueProps.map((v, i) => (
                <div key={i} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 flex gap-2.5 items-start">
                  <div className="flex-1 space-y-2">
                    <input value={v.title} onChange={(e) => setList('valueProps', i, { title: e.target.value })} placeholder="Title" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold outline-none focus:border-blue-500 bg-white" />
                    <input value={v.description} onChange={(e) => setList('valueProps', i, { description: e.target.value })} placeholder="One line description" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-blue-500 bg-white" />
                  </div>
                  <button onClick={() => removeFrom('valueProps', i)} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">What the survey includes</p>
                <button onClick={() => addTo('inclusions', '', 12)} className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"><FiPlus /> Add</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {cur.inclusions.map((t, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input value={t} onChange={(e) => setCur((c) => ({ ...c, inclusions: c.inclusions.map((x, idx) => (idx === i ? e.target.value : x)) }))} placeholder="e.g. Area Measurement" className="flex-1 min-w-0 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white" />
                    <button onClick={() => removeFrom('inclusions', i)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50"><FiTrash2 className="w-4 h-4" /></button>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">How it works (steps)</p>
                <button onClick={() => addTo('workflowSteps', { title: '', description: '' }, 8)} className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"><FiPlus /> Add step</button>
              </div>
              {cur.workflowSteps.map((w, i) => (
                <div key={i} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 flex gap-2.5 items-start">
                  <span className="w-6 h-6 rounded-full bg-[#B33A35] text-white text-xs font-black flex items-center justify-center shrink-0 mt-1.5">{i + 1}</span>
                  <div className="flex-1 space-y-2">
                    <input value={w.title} onChange={(e) => setList('workflowSteps', i, { title: e.target.value })} placeholder="Step title" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold outline-none focus:border-blue-500 bg-white" />
                    <input value={w.description} onChange={(e) => setList('workflowSteps', i, { description: e.target.value })} placeholder="One line description" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-blue-500 bg-white" />
                  </div>
                  <button onClick={() => removeFrom('workflowSteps', i)} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </section>

            <section className="space-y-4">
              <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">Note &amp; bottom bar</p>
              <div><Label>Pricing note</Label><textarea rows={2} className={inputCls} value={cur.infoNoteText} onChange={(e) => set({ infoNoteText: e.target.value })} /></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><Label>Bar title (when survey is free)</Label><input className={inputCls} value={cur.bottomBarTitle} onChange={(e) => set({ bottomBarTitle: e.target.value })} /></div>
                <div><Label>Bar small text</Label><input className={inputCls} value={cur.bottomBarSubtitle} onChange={(e) => set({ bottomBarSubtitle: e.target.value })} /></div>
                <div className="sm:col-span-2"><Label>Button text</Label><input className={inputCls} value={cur.bottomBarButtonLabel} onChange={(e) => set({ bottomBarButtonLabel: e.target.value })} /></div>
              </div>
            </section>
            </>
            )}
          </>
        )}
      </div>

      {/* Live preview */}
      <div className="xl:sticky xl:top-4">
        <p className="text-[11px] font-black uppercase tracking-wider text-gray-400 mb-2 px-1">Preview</p>
        {mode === 'details' ? (
        <div className="rounded-3xl border-[6px] border-gray-900 bg-white overflow-hidden shadow-lg">
          <div className="relative h-36 bg-gray-800 overflow-hidden">
            {(design.bannerImage || thumb) && <img src={design.bannerImage || thumb} alt="" className="absolute inset-0 w-full h-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-black/10" />
            <div className="absolute bottom-3 left-3 right-3 text-white">
              <div className="flex gap-1.5 mb-1.5">
                <span className="px-2 py-0.5 rounded-full bg-white text-[#B33A35] text-[8px] font-black uppercase">{cur.detailsBadgeText}</span>
                <span className="px-2 py-0.5 rounded-full bg-[#B33A35] text-white text-[8px] font-black uppercase">{tpl?.propertyType || 'Property'}</span>
              </div>
              <p className="text-lg font-black leading-tight">{tpl?.name || 'Your property'}</p>
            </div>
          </div>
          <div className="p-4 space-y-4 max-h-[420px] overflow-y-auto">
            <div>
              <p className="text-sm font-black text-gray-900">{cur.overviewTitle}</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">{((tpl?.rooms || []).length ? tpl.rooms.map((r) => `${r.quantity > 1 ? r.quantity + ' ' : ''}${r.name}`) : ['2 Bedroom', '1 Hall']).map((r) => <div key={r} className="rounded-lg border border-gray-200 px-2 py-1.5 text-[10px] font-semibold text-gray-600">{r}</div>)}</div>
            </div>
            <div>
              <p className="text-sm font-black text-gray-900">{cur.whyChooseTitle}</p>
              <div className="mt-2 space-y-1.5">{cur.valueProps.filter((v) => v.title.trim()).map((v, i) => <div key={i} className="rounded-lg bg-[#FBEEED] px-2.5 py-1.5"><p className="text-[10px] font-bold text-gray-900">{v.title}</p><p className="text-[9px] text-gray-500">{v.description}</p></div>)}</div>
            </div>
            <div>
              <p className="text-sm font-black text-gray-900">{cur.inclusionsTitle}</p>
              <div className="mt-2 flex flex-wrap gap-1">{cur.inclusions.filter((x) => x.trim()).map((x, i) => <span key={i} className="px-2 py-1 rounded-full bg-gray-100 text-[9px] font-semibold text-gray-600">{x}</span>)}</div>
            </div>
            <div>
              <p className="text-sm font-black text-gray-900">{cur.howItWorksTitle}</p>
              <div className="mt-2 space-y-2">{cur.workflowSteps.filter((w) => w.title.trim()).map((w, i) => <div key={i} className="flex gap-2"><span className="w-4 h-4 rounded-full bg-[#B33A35] text-white text-[8px] font-black flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span><div><p className="text-[10px] font-bold text-gray-900">{w.title}</p><p className="text-[9px] text-gray-500">{w.description}</p></div></div>)}</div>
            </div>
            <p className="text-[9px] text-gray-400 italic">{cur.infoNoteText}</p>
          </div>
          <div className="p-3 border-t border-gray-100 bg-white text-center">
            <p className="text-[10px] font-bold text-gray-800">{cur.bottomBarTitle}</p>
            <p className="text-[9px] text-gray-400">{cur.bottomBarSubtitle}</p>
            <div className="mt-2 py-2 rounded-full bg-[#B33A35] text-white text-[10px] font-bold">{cur.bottomBarButtonLabel}</div>
          </div>
        </div>
        ) : (
        <div className="rounded-3xl border-[6px] border-gray-900 bg-[#FAFAFA] overflow-hidden shadow-lg">
          <div className="p-4 space-y-3 bg-gradient-to-b from-[#FBEEED] to-white">
            <span className="inline-block px-2.5 py-1 rounded-full bg-white border border-[#B33A35]/20 text-[#B33A35] text-[9px] font-black uppercase tracking-wider">{cfg.badgeText || ' '}</span>
            <h4 className="text-xl font-black text-gray-900 leading-tight">{cfg.heroTitle}</h4>
            <p className="text-[11px] text-gray-500 leading-relaxed">{cfg.heroSubtitle}</p>
            <div className="h-28 rounded-2xl overflow-hidden bg-gray-200">
              <img src={cfg.heroImage || '/assets/painting-hero.png'} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            </div>
            <div className="inline-block px-4 py-2 rounded-full bg-[#B33A35] text-white text-[11px] font-bold">Book Survey</div>
          </div>
          <div className="p-4 space-y-2 bg-white">
            {cards.map((f, i) => (
              <div key={i} className="flex gap-2.5 p-2.5 rounded-xl border border-gray-100">
                <div className="w-8 h-8 rounded-lg bg-[#FBEEED] shrink-0" />
                <div className="min-w-0"><p className="text-[11px] font-bold text-gray-900">{f.title}</p><p className="text-[10px] text-gray-500 leading-snug">{f.description}</p></div>
              </div>
            ))}
          </div>
          <div className="p-4 bg-[#FAFAFA] text-center">
            <p className="text-sm font-black text-gray-900">{cfg.layoutsTitle}</p>
            <p className="text-[10px] text-gray-500 mt-1">{cfg.layoutsSubtitle}</p>
            <div className="mt-3 h-14 rounded-xl border border-dashed border-gray-300 flex items-center justify-center text-[10px] text-gray-400">Property packages appear here</div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

export default PaintingPageTab;
