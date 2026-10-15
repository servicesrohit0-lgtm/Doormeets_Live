import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiCheck, FiPlus, FiEdit2, FiTrash2, FiX, FiImage } from 'react-icons/fi';
import api from '../../../../../../services/api';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';

// Painting categories, managed like every other category: a list with Add / Edit / Delete. A painting
// category is created here (not picked from the other categories) and carries the property templates
// (1BHK, 2BHK ...) it offers. Put it in any combined box from Home Management; the zones set on the
// category decide who sees it.

const STATUS_OPTIONS = [['active', 'Active'], ['coming_soon', 'Coming Soon'], ['inactive', 'Inactive']];
const STATUS_STYLE = {
  active: 'bg-emerald-600 text-white',
  coming_soon: 'bg-amber-500 text-white',
  inactive: 'bg-gray-500 text-white'
};
const emptyCat = () => ({ _id: null, title: '', homeIconUrl: '', bannerImage: '', description: '', status: 'active', global: true, zoneIds: [], templateIds: [] });

const summarize = (rooms = []) =>
  rooms.map((r) => `${r.quantity > 1 ? r.quantity + ' ' : ''}${r.name}${r.scope === 'BOTH' ? ' (in & out)' : ''}`).join(' · ') || 'No rooms yet';

const ImageField = ({ label, hint, value, onPick, uploading, tall }) => (
  <div>
    <label className="block text-sm font-bold text-gray-800 mb-2">{label}</label>
    <div className="flex items-center gap-4 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
      <div className={`${tall ? 'w-24 h-16' : 'w-16 h-16'} rounded-lg border border-gray-200 bg-white overflow-hidden flex items-center justify-center text-[10px] font-bold text-gray-400 shrink-0`}>
        {value ? <img src={value} alt="" className="w-full h-full object-cover" /> : (tall ? 'No Banner' : 'No Image')}
      </div>
      <div className="min-w-0">
        <label className="inline-block px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer">
          {uploading ? 'Uploading…' : value ? 'Change file' : 'Choose File'}
          <input type="file" accept="image/*" className="hidden" onChange={onPick} />
        </label>
        <p className="text-[10px] text-gray-400 mt-1.5">{hint}</p>
      </div>
    </div>
  </div>
);

const PaintingCategoriesTab = () => {
  const [cats, setCats] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null); // null = closed
  const [uploadingField, setUploadingField] = useState('');
  const [saving, setSaving] = useState(false);
  const [templateId, setTemplateId] = useState(null); // the Painting category-template (User Categories → Management)
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([api.get('/admin/painting/categories'), api.get('/admin/painting/templates')]);
      setCats(c.data?.data || []);
      setTemplates((t.data?.data || []).filter((x) => x.status !== 'ARCHIVED'));
    } catch (err) {
      toast.error('Could not load categories');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.get('/admin/category-templates')
      .then((r) => {
        const list = r.data?.templates || r.data?.data || [];
        setTemplateId(list.find((t) => t.code === 'PAINTING')?._id || null);
      })
      .catch(() => {});
  }, []);

  const loadZones = async () => {
    if (zones.length) return;
    const z = await api.get('/admin/zones').catch(() => null);
    setZones((z?.data?.zones || z?.data?.data || []).filter((x) => x.isActive !== false));
  };

  const openAdd = async () => { await loadZones(); setFormError(''); setForm(emptyCat()); };

  const openEdit = async (row) => {
    try {
      await loadZones();
      setFormError('');
      const res = await api.get(`/admin/categories/${row._id}`);
      const c = res.data?.category || {};
      const zoneIds = (c.zoneIds || []).map((x) => String(x._id || x));
      setForm({
        _id: row._id, title: c.title || row.title, homeIconUrl: c.homeIconUrl || '', bannerImage: c.bannerImage || '',
        description: c.description || '', status: c.status || row.status, global: zoneIds.length === 0, zoneIds, templateIds: row.templateIds || []
      });
    } catch (err) {
      toast.error('Could not open the category');
    }
  };

  const pickImage = (field) => async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingField(field);
      const url = await uploadToCloudinary(file, 'painting_categories');
      setForm((f) => ({ ...f, [field]: url }));
    } catch (err) {
      toast.error('Upload failed');
    } finally {
      setUploadingField('');
    }
  };

  const save = async () => {
    const f = form;
    if (!f.title.trim() || f.title.trim().length < 2) return toast.error('Enter the category title');
    if (!f.global && f.zoneIds.length === 0) return toast.error('Choose at least one zone, or tick Global');
    const body = {
      title: f.title.trim(),
      homeIconUrl: f.homeIconUrl || null,
      bannerImage: f.bannerImage || null,
      description: f.description.trim() || null,
      status: f.status,
      zoneIds: f.global ? [] : f.zoneIds
    };
    try {
      setSaving(true);
      let id = f._id;
      if (id) {
        await api.put(`/admin/categories/${id}`, body);
      } else {
        // A painting category needs no sub-categories or brands — brand rates replace them.
        const res = await api.post('/admin/categories', {
          ...body, ...(templateId ? { templateId } : {}), showOnHome: true, hasSubCategory: false, hasBrands: false, hasBrand: false, enableBrands: false, brandRequired: false
        });
        id = res.data?.category?._id || res.data?.category?.id || res.data?.data?._id;
      }
      if (!id) throw new Error('The category was not created');
      await api.put(`/admin/painting/categories/${id}`, { templateIds: f.templateIds });
      toast.success(f._id ? 'Category updated' : 'Category added');
      setForm(null);
      load();
    } catch (err) {
      let msg = err.response?.data?.message || err.response?.data?.errors?.map((x) => x.msg).join(', ') || err.message || 'Could not save the category';
      if (/already exists/i.test(msg)) {
        msg = `A category named "${f.title.trim()}" already exists (maybe an old one). Use a different title, or delete the old one from User Categories → Categories first.`;
      }
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (row, status) => {
    try {
      await api.put(`/admin/categories/${row._id}`, { status });
      setCats((list) => list.map((c) => (c._id === row._id ? { ...c, status } : c)));
    } catch (err) {
      toast.error('Could not change the status');
    }
  };

  // Same delete as User Categories: the category, its services and prices go, and customers stop seeing it.
  const remove = async (row) => {
    if (!window.confirm(`Delete "${row.title}"? Customers will no longer see it, and its survey fee is removed.`)) return;
    try {
      await api.delete(`/admin/categories/${row._id}`);
      toast.success('Category deleted');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete the category');
    }
  };

  const toggleTemplate = (id) => setForm((f) => ({ ...f, templateIds: f.templateIds.includes(id) ? f.templateIds.filter((x) => x !== id) : [...f.templateIds, id] }));

  if (loading) return <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center text-sm text-gray-400">Loading…</div>;

  const templateName = (id) => templates.find((t) => t._id === id)?.name;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-gray-900">Painting Categories</h3>
          <p className="text-xs text-gray-400 mt-0.5 max-w-2xl">
            {cats.length} categor{cats.length === 1 ? 'y' : 'ies'}. Each one offers the properties you tick for it. Add it to a combined box from Home Management like any other category.
          </p>
        </div>
        <button onClick={openAdd} className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold">
          <FiPlus /> Add Category
        </button>
      </div>

      {cats.length === 0 ? (
        <div className="py-14 text-center">
          <p className="text-gray-700 font-bold">No painting category yet</p>
          <p className="text-xs text-gray-400 mt-1">Click "Add Category", set its zones and tick the properties it offers.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-100">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-gray-500 bg-gray-50 border-b border-gray-100">
                <th className="px-4 py-3 w-10">#</th>
                <th className="px-2 py-3 w-16">Icon</th>
                <th className="px-2 py-3">Name</th>
                <th className="px-2 py-3">Zones</th>
                <th className="px-2 py-3">Properties</th>
                <th className="px-2 py-3 w-40">Status</th>
                <th className="px-4 py-3 w-24 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {cats.map((c, i) => (
                <tr key={c._id} className="hover:bg-gray-50/60">
                  <td className="px-4 py-3 text-gray-500">{i + 1}</td>
                  <td className="px-2 py-3">
                    <div className="w-10 h-10 rounded-lg border border-gray-100 bg-gray-50 overflow-hidden flex items-center justify-center">
                      {c.icon ? <img src={c.icon} alt="" className="w-full h-full object-cover" /> : <FiImage className="text-gray-300" />}
                    </div>
                  </td>
                  <td className="px-2 py-3">
                    <p className="font-bold text-gray-900">{c.title}</p>
                    <p className="text-[11px] text-gray-400">{c.slug}</p>
                  </td>
                  <td className="px-2 py-3 text-xs text-gray-600">
                    {c.zones.length ? c.zones.map((z) => <span key={z} className="inline-block mr-1 mb-1 px-2 py-0.5 rounded-full bg-gray-100 font-semibold">{z}</span>) : <span className="text-gray-400">All zones</span>}
                  </td>
                  <td className="px-2 py-3 text-xs">
                    {c.templateIds.length === 0
                      ? <span className="text-amber-600 font-semibold">None assigned</span>
                      : c.templateIds.map((id) => templateName(id)).filter(Boolean).map((n) => <span key={n} className="inline-block mr-1 mb-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold">{n}</span>)}
                  </td>
                  <td className="px-2 py-3">
                    <select
                      value={c.status}
                      onChange={(e) => setStatus(c, e.target.value)}
                      className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-bold uppercase cursor-pointer outline-none ${STATUS_STYLE[c.status] || STATUS_STYLE.inactive}`}
                    >
                      {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v} className="text-gray-900 bg-white">{l}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button onClick={() => openEdit(c)} className="p-2 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100" title="Edit"><FiEdit2 className="w-4 h-4" /></button>
                      <button onClick={() => remove(c)} className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100" title="Delete"><FiTrash2 className="w-4 h-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setForm(null); }}>
          <div className="bg-white rounded-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-rose-50/40 sticky top-0 z-10">
              <h3 className="text-lg font-bold text-gray-900">{form._id ? 'Edit Category' : 'Add Category'}</h3>
              <button onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400"><FiX /></button>
            </div>
            <div className="p-6 space-y-5">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-bold text-gray-800">Title</label>
                  <span className="text-[11px] text-gray-400">{form.title.length}/50</span>
                </div>
                <input
                  value={form.title}
                  maxLength={50}
                  onChange={(e) => { setFormError(''); setForm({ ...form, title: e.target.value }); }}
                  placeholder="e.g. Painting, Home Painting"
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-blue-500"
                  autoFocus
                />
              </div>

              <ImageField label="Category Icon / Image" hint="Recommended size: 256 × 256 px (1:1). PNG, JPG, SVG up to 2MB." value={form.homeIconUrl} uploading={uploadingField === 'homeIconUrl'} onPick={pickImage('homeIconUrl')} />
              <ImageField label="Banner / Cover Image (for category page)" hint="Recommended size: 1000 × 400 px. Shown as cover on category page." value={form.bannerImage} uploading={uploadingField === 'bannerImage'} onPick={pickImage('bannerImage')} tall />

              <div>
                <label className="block text-sm font-bold text-gray-800 mb-2">Description (shown on category page)</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="e.g. Our painting services provide premium quality with certified experts..."
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-blue-500"
                />
              </div>

              <div className="rounded-2xl border border-purple-100 bg-purple-50/40 p-4 space-y-3">
                <p className="text-sm font-bold text-gray-900">📍 Zone Specificity (Geofencing)</p>
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                  <input type="checkbox" checked={form.global} onChange={(e) => setForm({ ...form, global: e.target.checked, zoneIds: e.target.checked ? [] : form.zoneIds })} className="accent-purple-600" />
                  Global / All Zones (no geofence restriction)
                </label>
                {!form.global && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pt-1">
                    {zones.map((z) => {
                      const id = String(z._id || z.id);
                      const on = form.zoneIds.includes(id);
                      return (
                        <label key={id} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                          <input type="checkbox" checked={on} onChange={() => setForm({ ...form, zoneIds: on ? form.zoneIds.filter((x) => x !== id) : [...form.zoneIds, id] })} className="accent-purple-600" />
                          {z.name}
                        </label>
                      );
                    })}
                    {zones.length === 0 && <p className="text-xs text-gray-400">No zones found.</p>}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-800 mb-2">Properties this category offers</label>
                {templates.length === 0 ? (
                  <p className="text-xs text-amber-600">No templates yet — add them in the Property Templates tab first.</p>
                ) : (
                  <div className="space-y-2">
                    {templates.map((t) => {
                      const on = form.templateIds.includes(t._id);
                      return (
                        <button
                          key={t._id}
                          type="button"
                          onClick={() => toggleTemplate(t._id)}
                          className={`w-full text-left rounded-xl border-2 px-3.5 py-3 flex items-start gap-3 transition-colors ${on ? 'border-blue-600 bg-blue-50/40' : 'border-gray-100 hover:border-gray-200'}`}
                        >
                          <span className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${on ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 bg-white'}`}>
                            {on && <FiCheck className="w-3.5 h-3.5" />}
                          </span>
                          <span className="min-w-0">
                            <span className="font-bold text-sm text-gray-900">{t.name}</span>
                            {t.propertyType && <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700">{t.propertyType}</span>}
                            {t.status !== 'PUBLISHED' && <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-500">Draft</span>}
                            <span className="block text-xs text-gray-500 mt-0.5">{summarize(t.rooms)}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-800 mb-2">Category Status</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-white outline-none focus:border-blue-500">
                  {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>

              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{formError}</div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setForm(null)} className="px-5 py-2.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50">Cancel</button>
                <button onClick={save} disabled={saving || !!uploadingField} className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
                  {saving ? 'Saving…' : form._id ? 'Save Category' : 'Add Category'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PaintingCategoriesTab;
