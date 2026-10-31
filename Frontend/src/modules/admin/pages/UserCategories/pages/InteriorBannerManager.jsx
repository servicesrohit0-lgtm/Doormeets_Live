import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { adminInteriorBannerService } from '../../../../../services/imageBoxService';
import { serviceService } from '../../../../../services/catalogService';

// The big banner(s) at the top of the customer Interior page (/user/interior): background photo,
// small tag, heading, line, button text and 3 badges. Managed right on the Interior Storefront page.

const BADGE_ICONS = ['shield', 'truck', 'tool', 'clock', 'star', 'leaf', 'home'];
const EMPTY = {
  tag: 'PREMIUM INTERIORS',
  headline: '',
  subheadline: '',
  imageUrl: '',
  ctaText: 'Book a Consultation',
  isActive: true,
  priority: 0,
  zoneIds: [],
  targetCategoryId: null,
  consultationPrice: 49,
  features: [
    { icon: 'shield', title: '1-Year Warranty' },
    { icon: 'truck', title: '2-Day Delivery' },
    { icon: 'tool', title: 'Professional Installation' }
  ]
};
const idOf = (v) => (v && typeof v === 'object' ? String(v._id || v.id || '') : (v ? String(v) : ''));

const inputCls = 'w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500';

const InteriorBannerManager = ({ onChanged }) => {
  const [banners, setBanners] = useState([]);
  const [form, setForm] = useState(null); // null = closed
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminInteriorBannerService.getAll();
      const list = res?.data || res?.banners || [];
      setBanners(Array.isArray(list) ? list : []);
    } catch {
      setBanners([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const changed = () => { load(); onChanged?.(); };

  const open = (b) => {
    setEditingId(b ? b._id : null);
    if (!b) {
      setForm({ ...EMPTY, priority: banners.length + 1, features: EMPTY.features.map((f) => ({ ...f })) });
      return;
    }
    setForm({
      tag: b.tag || '',
      headline: b.headline || '',
      subheadline: b.subheadline || '',
      imageUrl: b.imageUrl || '',
      ctaText: b.ctaText || '',
      isActive: b.isActive !== false,
      priority: b.priority || 0,
      zoneIds: (b.zoneIds || []).map(idOf).filter(Boolean),
      targetCategoryId: idOf(b.targetCategoryId) || null,
      consultationPrice: b.consultationPrice || 49,
      features: (b.features && b.features.length ? b.features : EMPTY.features).map((f) => ({ ...f }))
    });
  };

  const upload = async (file) => {
    if (!file) return;
    try {
      setBusy(true);
      const r = await serviceService.uploadImage(file, 'Doormeets/interior-banners');
      if (r && r.success && r.imageUrl) setForm((f) => ({ ...f, imageUrl: r.imageUrl }));
      else toast.error('Photo upload failed');
    } catch {
      toast.error('Photo upload failed');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!form.imageUrl) return toast.error('Add a background photo');
    if (!form.headline.trim()) return toast.error('Enter a heading');
    const payload = {
      ...form,
      tag: form.tag.trim(),
      headline: form.headline.trim(),
      subheadline: form.subheadline.trim(),
      ctaText: form.ctaText.trim(),
      features: form.features.filter((f) => String(f.title || '').trim())
    };
    try {
      setBusy(true);
      const res = editingId
        ? await adminInteriorBannerService.update(editingId, payload)
        : await adminInteriorBannerService.create(payload);
      if (res && res.success === false) throw new Error(res.message);
      toast.success('Banner saved');
      setForm(null);
      changed();
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Could not save the banner');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (b) => {
    try {
      await adminInteriorBannerService.update(b._id, { isActive: !(b.isActive !== false) });
      changed();
    } catch {
      toast.error('Could not change the banner');
    }
  };

  const remove = async (b) => {
    if (!window.confirm(`Delete the banner "${b.headline}"?`)) return;
    try {
      await adminInteriorBannerService.remove(b._id);
      toast.success('Banner deleted');
      changed();
    } catch {
      toast.error('Could not delete the banner');
    }
  };

  const setFeature = (i, patch) =>
    setForm((x) => ({ ...x, features: x.features.map((ft, idx) => (idx === i ? { ...ft, ...patch } : ft)) }));

  return (
    <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
        <div>
          <h2 className="text-sm font-black text-gray-900">1. Top banner</h2>
          <p className="text-xs text-gray-500 mt-0.5 max-w-2xl">
            The big banner at the top of the Interior page: background photo, small tag, heading, line, button text and 3 badges.
            With more than one banner they slide automatically.
          </p>
        </div>
        <button type="button" onClick={() => open(null)} className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">
          + Add banner
        </button>
      </div>

      {banners.length === 0 ? (
        <p className="text-xs text-gray-500 text-center py-6 border border-dashed border-gray-300 rounded-xl">
          No banner yet - the page shows room photos until you add one.
        </p>
      ) : (
        <div className="space-y-2">
          {banners.map((b) => (
            <div key={b._id} className="flex items-center gap-3 rounded-xl border border-gray-200 p-3">
              <div className="w-24 h-14 rounded-lg bg-gray-100 overflow-hidden shrink-0">
                {b.imageUrl ? <img src={b.imageUrl} alt="" className="w-full h-full object-cover" /> : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-gray-900 truncate">{b.headline}</p>
                <p className="text-[11px] text-gray-500 truncate">{b.tag} - {b.subheadline}</p>
              </div>
              <button type="button" onClick={() => toggle(b)} className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${b.isActive !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                {b.isActive !== false ? 'Visible' : 'Hidden'}
              </button>
              <button type="button" onClick={() => open(b)} className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">Edit</button>
              <button type="button" onClick={() => remove(b)} className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 text-xs font-bold">Delete</button>
            </div>
          ))}
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4" onClick={() => setForm(null)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-gray-100 sticky top-0 bg-white">
              <h3 className="text-base font-bold text-gray-900">{editingId ? 'Edit banner' : 'Add banner'}</h3>
              <button type="button" onClick={() => setForm(null)} className="px-2 py-1 rounded-lg hover:bg-gray-100">Close</button>
            </div>

            <div className="p-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Background photo *</label>
                <div className="flex items-center gap-3">
                  <div className="w-28 h-16 rounded-lg bg-gray-100 overflow-hidden shrink-0">
                    {form.imageUrl ? <img src={form.imageUrl} alt="" className="w-full h-full object-cover" /> : null}
                  </div>
                  <label className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer">
                    {busy ? 'Please wait...' : (form.imageUrl ? 'Change photo' : 'Upload photo')}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { upload(e.target.files && e.target.files[0]); e.target.value = ''; }} />
                  </label>
                </div>
                <p className="text-[11px] text-gray-500 mt-1">Use a wide photo (about 1200 x 500). A light fade covers its left side so the text stays readable.</p>
              </div>

              {[['tag', 'Small tag', 'PREMIUM INTERIORS'], ['headline', 'Heading *', 'Walls that define you'], ['subheadline', 'Line under the heading', 'Stylish. Durable. Hassle-free.'], ['ctaText', 'Button text', 'Book a Consultation']].map(([k, label, ph]) => (
                <div key={k}>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">{label}</label>
                  <input value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder={ph} className={inputCls} />
                </div>
              ))}

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Badges under the button (up to 3)</label>
                <div className="space-y-2">
                  {form.features.map((f, i) => (
                    <div key={i} className="grid grid-cols-12 gap-2">
                      {String(f.icon).startsWith('http') ? (
                        <div className="col-span-4 px-2 py-2.5 text-[11px] text-gray-500 border border-gray-200 rounded-xl bg-gray-50 flex items-center gap-1">
                          <img src={f.icon} alt="" className="w-4 h-4" /> Custom
                        </div>
                      ) : (
                        <select value={f.icon} onChange={(e) => setFeature(i, { icon: e.target.value })} className="col-span-4 px-2 py-2.5 text-sm border border-gray-200 rounded-xl bg-white">
                          {BADGE_ICONS.map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      )}
                      <input value={f.title} maxLength={30} onChange={(e) => setFeature(i, { title: e.target.value })} placeholder="e.g. 1-Year Warranty" className={`col-span-8 ${inputCls}`} />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-gray-100 flex justify-end gap-2 sticky bottom-0 bg-white">
              <button type="button" onClick={() => setForm(null)} className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
              <button type="button" onClick={save} disabled={busy} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold disabled:opacity-50">
                {busy ? 'Saving...' : 'Save banner'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InteriorBannerManager;
