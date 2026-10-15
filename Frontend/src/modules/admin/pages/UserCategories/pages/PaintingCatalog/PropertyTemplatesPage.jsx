import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiEdit2, FiTrash2, FiX, FiCheck, FiImage } from 'react-icons/fi';
import api from '../../../../../../services/api';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';

// Property templates, the simple way. Admin picks a property type (2BHK ...) and lists what is in
// it: "Bedroom x2, Hall x2, Kitchen x1 ...". When a vendor opens a quote for a 2BHK customer, those
// rooms are already there — each with its walls (and a ceiling if you tick it) — and the vendor
// only has to type the sizes. Door / window sizes are subtracted from the walls by the vendor.

const PROPERTY_TYPES = ['1RK', '1BHK', '2BHK', '3BHK', '4BHK', 'Villa', 'Office', 'Shop'];
const ROOM_SUGGESTIONS = [
  { name: 'Bedroom', scope: 'INTERIOR', hasCeiling: true },
  { name: 'Hall', scope: 'INTERIOR', hasCeiling: true },
  { name: 'Kitchen', scope: 'INTERIOR', hasCeiling: true },
  { name: 'Bathroom', scope: 'INTERIOR', hasCeiling: false },
  { name: 'Dining Room', scope: 'INTERIOR', hasCeiling: true },
  { name: 'Pooja Room', scope: 'INTERIOR', hasCeiling: false },
  { name: 'Study Room', scope: 'INTERIOR', hasCeiling: true },
  { name: 'Balcony', scope: 'EXTERIOR', hasCeiling: false }
];

const emptyForm = () => ({ _id: null, name: '', propertyType: '2BHK', customType: '', published: true, thumbnailUrl: '', description: '', rooms: [] });
const newRoom = (s = {}) => ({ name: s.name || '', quantity: 1, wallCount: 4, hasCeiling: !!s.hasCeiling, scope: s.scope || 'INTERIOR' });

const summarize = (rooms = []) =>
  rooms.map((r) => `${r.quantity > 1 ? r.quantity + ' ' : ''}${r.name}${r.scope === 'BOTH' ? ' (in & out)' : ''}`).join(' · ') || 'No rooms yet';

const Stepper = ({ label, value, min = 1, max = 20, onChange }) => {
  const n = Number(value) || min;
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">{label}</p>
      <div className="h-9 flex items-center rounded-lg border border-gray-200 bg-white overflow-hidden">
        <button onClick={() => onChange(Math.max(min, n - 1))} className="w-9 h-full text-gray-500 hover:bg-gray-100 text-base font-bold" aria-label="Less">−</button>
        <span className="flex-1 text-center text-sm font-bold text-gray-900 tabular-nums">{n}</span>
        <button onClick={() => onChange(Math.min(max, n + 1))} className="w-9 h-full text-gray-500 hover:bg-gray-100 text-base font-bold" aria-label="More">+</button>
      </div>
    </div>
  );
};

const PropertyTemplatesPage = () => {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/admin/painting/templates');
      if (res.data?.success) setTemplates(res.data.data || []);
    } catch (err) {
      toast.error('Could not load templates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const url = await uploadToCloudinary(file, 'painting_templates');
      setForm((f) => ({ ...f, thumbnailUrl: url }));
    } catch (err) {
      toast.error('Photo upload failed');
    } finally {
      setUploading(false);
    }
  };

  const openNew = () => setForm(emptyForm());
  const openEdit = (t) => {
    const known = PROPERTY_TYPES.includes(t.propertyType);
    setForm({
      _id: t._id,
      name: t.name,
      propertyType: known ? t.propertyType : (t.propertyType ? 'Other' : '2BHK'),
      customType: known ? '' : (t.propertyType || ''),
      published: t.status === 'PUBLISHED',
      thumbnailUrl: t.thumbnailUrl || '',
      description: t.description || '',
      rooms: (t.rooms || []).map((r) => ({ name: r.name, quantity: r.quantity || 1, wallCount: r.wallCount || 4, hasCeiling: !!r.hasCeiling, scope: r.scope || 'INTERIOR' }))
    });
  };

  const setRoom = (i, patch) => setForm((f) => ({ ...f, rooms: f.rooms.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) }));
  const addRoom = (s) => setForm((f) => ({ ...f, rooms: [...f.rooms, newRoom(s)] }));
  const removeRoom = (i) => setForm((f) => ({ ...f, rooms: f.rooms.filter((_, idx) => idx !== i) }));

  const totalAreas = form ? form.rooms.reduce((s, r) => s + (r.name.trim() ? Math.max(1, Number(r.quantity) || 1) * (r.scope === 'BOTH' ? 2 : 1) : 0), 0) : 0;

  const save = async () => {
    const propertyType = form.propertyType === 'Other' ? form.customType.trim() : form.propertyType;
    if (!form.name.trim()) return toast.error('Enter the template name');
    if (!propertyType) return toast.error('Choose the property type');
    const rooms = form.rooms.filter((r) => r.name.trim());
    if (rooms.length === 0) return toast.error('Add at least one room');
    const payload = {
      name: form.name.trim(),
      propertyType,
      status: form.published ? 'PUBLISHED' : 'DRAFT',
      thumbnailUrl: form.thumbnailUrl || '',
      description: form.description.trim(),
      rooms: rooms.map((r) => ({ name: r.name.trim(), quantity: Number(r.quantity) || 1, wallCount: Number(r.wallCount) || 4, hasCeiling: !!r.hasCeiling, scope: r.scope }))
    };
    try {
      setSaving(true);
      const res = form._id ? await api.put(`/admin/painting/templates/${form._id}`, payload) : await api.post('/admin/painting/templates', payload);
      if (res.data?.success) {
        toast.success(form._id ? 'Template updated' : 'Template added');
        setForm(null);
        load();
      } else {
        toast.error(res.data?.message || 'Could not save');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (t) => {
    const next = t.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
    try {
      await api.put(`/admin/painting/templates/${t._id}`, { status: next });
      setTemplates((list) => list.map((x) => (x._id === t._id ? { ...x, status: next } : x)));
    } catch (err) {
      toast.error('Could not change status');
    }
  };

  const remove = async (t) => {
    if (!window.confirm(`Delete "${t.name}"?`)) return;
    try {
      await api.delete(`/admin/painting/templates/${t._id}`);
      toast.success('Template deleted');
      load();
    } catch (err) {
      toast.error('Could not delete');
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-gray-900">Property Templates</h3>
          <p className="text-xs text-gray-400 mt-0.5 max-w-xl">
            For each property type (like 2BHK) list its rooms. When a vendor opens the quote for that property, these rooms are already
            there — they only enter the wall sizes, and door / window sizes get subtracted.
          </p>
        </div>
        <button onClick={openNew} className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold">
          <FiPlus /> Add Template
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-gray-400">Loading…</div>
      ) : templates.length === 0 ? (
        <div className="py-14 text-center">
          <p className="text-gray-700 font-bold">No templates yet</p>
          <p className="text-xs text-gray-400 mt-1">Add one for 1BHK, 2BHK, 3BHK ... Without a template vendors get a plain list of rooms to pick from.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-5">
          {templates.map((t) => (
            <div key={t._id} className="rounded-2xl border border-gray-100 p-4">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-gray-900">{t.name}</p>
                    {t.propertyType && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700">{t.propertyType}</span>}
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${t.status === 'PUBLISHED' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                      {t.status === 'PUBLISHED' ? 'Live for vendors' : 'Draft'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">{summarize(t.rooms)}</p>
                  {!t.propertyType && <p className="text-[11px] text-amber-600 mt-1">No property type set — vendors will not get this template. Edit and choose one.</p>}
                </div>
                <button onClick={() => openEdit(t)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100" title="Edit"><FiEdit2 className="w-4 h-4" /></button>
                <button onClick={() => remove(t)} className="p-2 rounded-lg text-red-500 hover:bg-red-50" title="Delete"><FiTrash2 className="w-4 h-4" /></button>
              </div>
              <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-gray-600 cursor-pointer select-none">
                <input type="checkbox" checked={t.status === 'PUBLISHED'} onChange={() => togglePublish(t)} className="accent-blue-600" />
                Show to vendors
              </label>
            </div>
          ))}
        </div>
      )}

      {form && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setForm(null); }}>
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">{form._id ? 'Edit template' : 'Add template'}</h3>
              <button onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400"><FiX /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">Template name</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. 2BHK Flat"
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">Property type (customer's)</label>
                <select
                  value={form.propertyType}
                  onChange={(e) => setForm({ ...form, propertyType: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 bg-white"
                >
                  {PROPERTY_TYPES.map((p) => <option key={p} value={p}>{p}</option>)}
                  <option value="Other">Other…</option>
                </select>
                {form.propertyType === 'Other' && (
                  <input
                    value={form.customType}
                    onChange={(e) => setForm({ ...form, customType: e.target.value })}
                    placeholder="Type exactly like the customer's property type"
                    className="mt-2 w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[96px_1fr] gap-4 items-start">
              <label className="w-24 h-20 rounded-xl border border-dashed border-gray-300 bg-gray-50 flex items-center justify-center cursor-pointer overflow-hidden hover:bg-gray-100" title="Photo shown on the customer's painting page">
                {form.thumbnailUrl ? <img src={form.thumbnailUrl} alt="" className="w-full h-full object-cover" /> : uploading ? <span className="text-[10px] text-gray-400">Uploading…</span> : <span className="flex flex-col items-center text-gray-400"><FiImage className="w-5 h-5" /><span className="text-[10px] mt-0.5">Add photo</span></span>}
                <input type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
              </label>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">Short description (customer sees this)</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="e.g. Ideal for small families, couples and guest rooms."
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                />
                {form.thumbnailUrl && <button onClick={() => setForm({ ...form, thumbnailUrl: '' })} className="mt-1 text-[11px] font-bold text-red-500 hover:underline">Remove photo</button>}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-gray-500">Rooms in this property</label>
                <span className="text-[11px] text-gray-400">Vendor gets {totalAreas} area{totalAreas === 1 ? '' : 's'} to measure</span>
              </div>

              <div className="space-y-2.5">
                {form.rooms.map((r, i) => (
                  <div key={i} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3">
                    <div className="flex items-center gap-2">
                      <input
                        value={r.name}
                        onChange={(e) => setRoom(i, { name: e.target.value })}
                        placeholder="Room name (e.g. Bedroom)"
                        className="flex-1 min-w-0 border border-gray-200 bg-white rounded-lg px-3 py-2 text-sm font-semibold outline-none focus:border-blue-500"
                      />
                      <button onClick={() => removeRoom(i)} className="p-2 rounded-lg text-red-400 hover:bg-red-50 shrink-0" title="Remove room"><FiTrash2 className="w-4 h-4" /></button>
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2.5">
                      <Stepper label="How many" value={r.quantity} min={1} max={20} onChange={(v) => setRoom(i, { quantity: v })} />
                      <Stepper label="Walls to measure" value={r.wallCount} min={1} max={12} onChange={(v) => setRoom(i, { wallCount: v })} />
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Ceiling</p>
                        <button
                          onClick={() => setRoom(i, { hasCeiling: !r.hasCeiling })}
                          className={`h-9 w-full rounded-lg text-xs font-bold border transition-colors ${r.hasCeiling ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-500 border-gray-200'}`}
                        >
                          {r.hasCeiling ? 'Included' : 'Not included'}
                        </button>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Type</p>
                        <div className="h-9 flex rounded-lg border border-gray-200 bg-white overflow-hidden">
                          {[['INTERIOR', 'Interior'], ['EXTERIOR', 'Exterior'], ['BOTH', 'Both']].map(([sc, label]) => (
                            <button
                              key={sc}
                              onClick={() => setRoom(i, { scope: sc })}
                              className={`flex-1 text-[11px] font-bold transition-colors ${r.scope === sc ? 'bg-gray-900 text-white' : 'text-gray-500'}`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
                {form.rooms.length === 0 && (
                  <div className="rounded-xl border-2 border-dashed border-gray-200 p-5 text-center text-xs text-gray-400">
                    No rooms yet. Tap a room below to add it.
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button onClick={() => addRoom()} className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"><FiPlus /> Add room</button>
                {ROOM_SUGGESTIONS.map((s) => (
                  <button key={s.name} onClick={() => addRoom(s)} className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200">+ {s.name}</button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 cursor-pointer select-none">
              <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} className="accent-blue-600" />
              Show to vendors <FiCheck className={form.published ? 'text-emerald-500' : 'text-transparent'} />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setForm(null)} className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50">Cancel</button>
              <button onClick={save} disabled={saving || uploading} className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
                {saving ? 'Saving…' : 'Save template'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PropertyTemplatesPage;
