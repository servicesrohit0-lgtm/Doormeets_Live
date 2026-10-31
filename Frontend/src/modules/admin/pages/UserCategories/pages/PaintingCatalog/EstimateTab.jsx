import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2, FiImage, FiSave, FiCopy, FiCheck, FiAlertCircle } from 'react-icons/fi';
import api from '../../../../../../services/api';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';

// "Get an estimate" setup of one painting service (2BHK ...): the option groups the customer sees before
// booking the consultation (Paint type, Damage ...), a photo + finish tag + APPROXIMATE price per zone for each
// option, the typical area / hours, and the rooms the vendor measures. The prices are only an indication — the
// real bill is the vendor's quotation after the survey.

const IMG_HINT = 'Photo: 600 × 400 px (3:2), JPG/PNG, under 300 KB';
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
const uid = () => `n${Date.now()}${Math.random().toString(16).slice(2, 6)}`;
const newOption = () => ({ _key: uid(), title: '', tag: '', description: '', imageUrl: '', prices: [], isDefault: false, isActive: true, brandId: '', tierId: '' });
const newGroup = (title = '') => ({ _key: uid(), title, required: true, multiple: false, options: [newOption()] });
const newRoom = () => ({ name: '', quantity: 1, wallCount: 4, hasCeiling: true, scope: 'INTERIOR' });

const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500';

// what the saved version looks like, ignoring the client-only _key fields (used to tell if anything is unsaved)
const snapshot = (f) => JSON.stringify({ a: Number(f.areaSqft) || 0, h: Number(f.durationHours) || 0, g: (f.groups || []).map(({ _key, options, ...g }) => ({ ...g, options: (options || []).map(({ _key: k, ...o }) => o) })), r: f.rooms || [] });

const withKeys = (groups) => (groups || []).map((g) => ({ ...g, _key: g._id || uid(), options: (g.options || []).map((o) => ({ ...o, _key: o._id || uid(), brandId: o.brandId || '', tierId: o.tierId || '', imageUrl: o.imageUrl || '' })) }));

const EstimateTab = ({ templateId }) => {
  const [services, setServices] = useState([]);
  const [zones, setZones] = useState([]);
  const [brands, setBrands] = useState([]);
  const [serviceId, setServiceId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const [previewZone, setPreviewZone] = useState('');
  const [form, setForm] = useState({ areaSqft: '', durationHours: '', groups: [], rooms: [] });
  const [savedSnap, setSavedSnap] = useState('');
  const [savedAt, setSavedAt] = useState(null);

  // painting services (not the internal survey one) + zones + brands
  useEffect(() => {
    (async () => {
      try {
        const [s, c, z, b] = await Promise.all([
          api.get('/admin/services'),
          api.get('/admin/categories'),
          api.get('/admin/zones').catch(() => null),
          api.get('/admin/painting/brands', { params: { limit: 100 } }).catch(() => null)
        ]);
        const catIds = new Set((c.data?.categories || c.data?.data || [])
          .filter((x) => String(x.templateId?._id || x.templateId || '') === String(templateId))
          .map((x) => String(x.id || x._id)));
        const list = (s.data?.services || []).filter((x) => catIds.has(String(x.categoryId?._id || x.categoryId)) && !/site survey/i.test(x.title || ''));
        setServices(list);
        setZones((z?.data?.zones || z?.data?.data || []).filter((x) => x.isActive !== false));
        setBrands(b?.data?.data || []);
        if (list[0]) setServiceId(String(list[0]._id));
      } catch (e) {
        toast.error('Could not load the services');
      } finally {
        setLoading(false);
      }
    })();
  }, [templateId]);

  const load = useCallback(async (id) => {
    if (!id) return;
    try {
      const r = await api.get(`/admin/painting/estimate/${id}`);
      const d = r.data?.data || {};
      const loaded = { areaSqft: d.areaSqft || '', durationHours: d.durationHours || '', groups: withKeys(d.groups), rooms: (d.rooms || []).map((x) => ({ ...x })) };
      setForm(loaded);
      setSavedSnap(snapshot(loaded));
      setSavedAt(null);
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not load this service');
    }
  }, []);
  useEffect(() => { load(serviceId); }, [serviceId, load]);
  useEffect(() => { if (!previewZone && zones[0]) setPreviewZone(String(zones[0]._id || zones[0].id)); }, [zones, previewZone]);

  const setGroup = (gi, patch) => setForm((f) => ({ ...f, groups: f.groups.map((g, i) => (i === gi ? { ...g, ...patch } : g)) }));
  const setOption = (gi, oi, patch) => setForm((f) => ({
    ...f,
    groups: f.groups.map((g, i) => (i !== gi ? g : {
      ...g,
      options: g.options.map((o, j) => {
        if (j === oi) return { ...o, ...patch };
        // single-choice group: only one default
        return patch.isDefault && !g.multiple ? { ...o, isDefault: false } : o;
      })
    }))
  }));
  const priceOf = (o, zid) => { const p = (o.prices || []).find((x) => String(x.zoneId) === String(zid)); return p ? p.price : ''; };
  const setPrice = (gi, oi, zid, value) => {
    const o = form.groups[gi].options[oi];
    const rest = (o.prices || []).filter((x) => String(x.zoneId) !== String(zid));
    setOption(gi, oi, { prices: value === '' ? rest : [...rest, { zoneId: zid, price: Number(value) }] });
  };
  const fillAllZones = (gi, oi) => {
    const o = form.groups[gi].options[oi];
    const first = (o.prices || [])[0]?.price;
    if (first === undefined) return toast.error('Type the price for one zone first');
    setOption(gi, oi, { prices: zones.map((z) => ({ zoneId: String(z._id || z.id), price: first })) });
  };

  const pickImage = (gi, oi) => async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(`${gi}-${oi}`);
      setOption(gi, oi, { imageUrl: await uploadToCloudinary(file, 'painting_estimate') });
    } catch (err) {
      toast.error('Photo upload failed');
    } finally {
      setUploading('');
    }
  };

  const save = async () => {
    for (const g of form.groups) {
      if (!g.title.trim()) return toast.error('Every group needs a title');
      if (g.options.some((o) => !o.title.trim())) return toast.error(`Every option in "${g.title}" needs a title`);
    }
    const body = {
      areaSqft: Number(form.areaSqft) || 0,
      durationHours: Number(form.durationHours) || 0,
      groups: form.groups.map((g) => ({
        ...(g._id ? { _id: g._id } : {}), title: g.title, required: g.required, multiple: g.multiple,
        options: g.options.map((o) => ({ ...(o._id ? { _id: o._id } : {}), title: o.title, tag: o.tag, description: o.description, imageUrl: o.imageUrl, prices: o.prices, isDefault: o.isDefault, isActive: o.isActive, brandId: o.brandId || null, tierId: o.tierId || null }))
      })),
      rooms: form.rooms
    };
    try {
      setSaving(true);
      const r = await api.put(`/admin/painting/estimate/${serviceId}`, body);
      toast.success('Estimate saved');
      const d = r.data?.data || {};
      const next = { ...form, groups: withKeys(d.groups) };
      setForm(next);
      setSavedSnap(snapshot(next));
      setSavedAt(new Date());
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    if (!copyFrom) return;
    if (!window.confirm('Replace this service\'s option groups with the copied ones?')) return;
    try {
      await api.post(`/admin/painting/estimate/${serviceId}/copy-from/${copyFrom}`);
      toast.success('Copied');
      setCopyFrom('');
      load(serviceId);
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not copy');
    }
  };

  // customer preview for one zone: default options + their sum
  const preview = useMemo(() => {
    const groups = form.groups.map((g) => ({
      ...g,
      options: g.options.filter((o) => o.isActive !== false && o.title && priceOf(o, previewZone) !== '')
    })).filter((g) => g.options.length);
    const total = groups.filter((g) => g.required).reduce((sum, g) => {
      const pick = g.options.find((o) => o.isDefault) || g.options[0];
      return sum + Number(priceOf(pick, previewZone) || 0);
    }, 0);
    const okRequired = form.groups.filter((g) => g.required).every((g) => groups.some((x) => x._key === g._key));
    return { groups, total, okRequired };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.groups, previewZone]);

  const dirty = snapshot(form) !== savedSnap;

  // zones where customers will see this service: every required group has a shown option with a price there
  const offeredZones = zones.filter((z) => {
    const zid = String(z._id || z.id);
    const req = form.groups.filter((g) => g.required);
    return req.length > 0 && req.every((g) => g.options.some((o) => o.isActive !== false && o.title && priceOf(o, zid) !== ''));
  });

  if (loading) return <div className="p-10 text-center text-sm text-gray-400">Loading…</div>;
  if (services.length === 0) {
    return (
      <div className="bg-white border border-gray-200 rounded-2xl p-8 text-center text-sm text-gray-500">
        No painting service yet. Add a category, a sub-category and a service (for example "2BHK") in the tabs on the left first, then set its estimate here.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
      <div className="space-y-5">
        {/* service + basics */}
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label className="block text-xs font-bold text-gray-500 mb-1">Service</label>
              <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={inputCls}>
                {services.map((s) => <option key={s._id} value={s._id}>{s.title}</option>)}
              </select>
            </div>
            <div className="w-36">
              <label className="block text-xs font-bold text-gray-500 mb-1">Typical area (sq ft)</label>
              <input type="number" min="0" value={form.areaSqft} onChange={(e) => setForm({ ...form, areaSqft: e.target.value })} placeholder="1000" className={inputCls} />
            </div>
            <div className="w-32">
              <label className="block text-xs font-bold text-gray-500 mb-1">Hours</label>
              <input type="number" min="0" value={form.durationHours} onChange={(e) => setForm({ ...form, durationHours: e.target.value })} placeholder="18" className={inputCls} />
            </div>
            <button type="button" onClick={save} disabled={saving} className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold flex items-center gap-2 disabled:opacity-60">
              <FiSave /> {saving ? 'Saving…' : 'Save estimate'}
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px]">
              <label className="block text-[11px] font-bold text-gray-400 mb-1">Copy option groups from another service</label>
              <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} className={inputCls}>
                <option value="">Choose a service…</option>
                {services.filter((s) => String(s._id) !== serviceId).map((s) => <option key={s._id} value={s._id}>{s.title}</option>)}
              </select>
            </div>
            <button type="button" onClick={copy} disabled={!copyFrom} className="px-4 py-2 rounded-lg border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 flex items-center gap-1.5"><FiCopy /> Copy</button>
          </div>
          <p className="text-[11px] text-gray-400">These prices are only an approximate indication shown to the customer. The final price is the vendor's quotation after the survey.</p>
          <p className={`text-xs font-bold ${offeredZones.length ? 'text-emerald-700' : 'text-amber-700'}`}>
            {offeredZones.length
              ? `Customers see this service in: ${offeredZones.map((z) => z.name).join(', ')}`
              : 'Not shown to customers yet — add a required group with a price for at least one zone, then save.'}
          </p>
        </div>

        {/* groups */}
        {form.groups.map((g, gi) => (
          <div key={g._key} className="bg-white border border-gray-100 rounded-2xl shadow-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <input value={g.title} onChange={(e) => setGroup(gi, { title: e.target.value })} placeholder="Group title, e.g. Select paint type" className={`${inputCls} flex-1 min-w-[200px] font-bold`} />
              <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600"><input type="checkbox" checked={g.required} onChange={(e) => setGroup(gi, { required: e.target.checked })} className="accent-blue-600" /> Required</label>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600"><input type="checkbox" checked={g.multiple} onChange={(e) => setGroup(gi, { multiple: e.target.checked })} className="accent-blue-600" /> Pick many</label>
              <button type="button" onClick={() => setForm((f) => ({ ...f, groups: f.groups.filter((_, i) => i !== gi) }))} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Delete group"><FiTrash2 /></button>
            </div>

            <div className="space-y-3">
              {g.options.map((o, oi) => (
                <div key={o._key} className={`border rounded-xl p-3 ${o.isActive ? 'border-gray-200' : 'border-dashed border-gray-300 bg-gray-50/60'}`}>
                  <div className="flex flex-wrap gap-3">
                    <label className="w-24 h-20 shrink-0 rounded-lg border border-dashed border-gray-300 flex items-center justify-center cursor-pointer overflow-hidden hover:bg-gray-50" title={IMG_HINT}>
                      {o.imageUrl ? <img src={o.imageUrl} alt="" className="w-full h-full object-cover" /> : uploading === `${gi}-${oi}` ? <span className="text-[10px] text-gray-400">…</span> : <FiImage className="text-gray-400" />}
                      <input type="file" accept="image/*" className="hidden" onChange={pickImage(gi, oi)} />
                    </label>
                    <div className="flex-1 min-w-[200px] grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input value={o.title} onChange={(e) => setOption(gi, oi, { title: e.target.value })} placeholder="Option title, e.g. Economy (non-washable)" className={inputCls} />
                      <input value={o.tag} onChange={(e) => setOption(gi, oi, { tag: e.target.value })} placeholder="Tag, e.g. Slightly smooth" className={inputCls} />
                      <select
                        value={o.brandId}
                        onChange={(e) => setOption(gi, oi, { brandId: e.target.value, tierId: '' })}
                        className={inputCls}
                        title="Optional: the vendor quote starts with this brand & tier"
                      >
                        <option value="">Vendor quote brand (optional)</option>
                        {brands.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
                      </select>
                      <select value={o.tierId} onChange={(e) => setOption(gi, oi, { tierId: e.target.value })} disabled={!o.brandId} className={inputCls}>
                        <option value="">Tier (optional)</option>
                        {(brands.find((b) => String(b._id) === String(o.brandId))?.tiers || []).map((t) => <option key={t._id} value={t._id}>{t.name} · ₹{t.ratePerSqft}/sq ft</option>)}
                      </select>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 text-xs">
                      <label className="flex items-center gap-1 font-semibold text-gray-600"><input type={g.multiple ? 'checkbox' : 'radio'} checked={o.isDefault} onChange={(e) => setOption(gi, oi, { isDefault: g.multiple ? e.target.checked : true })} className="accent-blue-600" /> Default</label>
                      <label className="flex items-center gap-1 font-semibold text-gray-600"><input type="checkbox" checked={o.isActive} onChange={(e) => setOption(gi, oi, { isActive: e.target.checked })} className="accent-blue-600" /> Show</label>
                      <button type="button" onClick={() => setGroup(gi, { options: g.options.filter((_, j) => j !== oi) })} className="text-red-400 hover:text-red-600 flex items-center gap-1"><FiTrash2 /> Remove</button>
                    </div>
                  </div>

                  {/* zone-wise approximate price */}
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Approx. price per zone (empty = not offered in that zone)</span>
                      <button type="button" onClick={() => fillAllZones(gi, oi)} className="text-[11px] font-bold text-blue-600 hover:underline">Copy first price to all zones</button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                      {zones.map((z) => {
                        const zid = String(z._id || z.id);
                        return (
                          <div key={zid} className="flex items-center gap-1.5 border border-gray-200 rounded-lg px-2 py-1">
                            <span className="text-[11px] font-semibold text-gray-500 truncate flex-1" title={z.name}>{z.name}</span>
                            <span className="text-gray-400 text-xs">₹</span>
                            <input type="number" min="0" value={priceOf(o, zid)} onChange={(e) => setPrice(gi, oi, zid, e.target.value)} className="w-20 text-sm text-right outline-none" />
                          </div>
                        );
                      })}
                      {zones.length === 0 && <p className="text-xs text-gray-400">No zones found.</p>}
                    </div>
                  </div>
                </div>
              ))}
              <button type="button" onClick={() => setGroup(gi, { options: [...g.options, newOption()] })} className="text-xs font-bold text-blue-600 flex items-center gap-1"><FiPlus /> Add option</button>
            </div>
          </div>
        ))}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setForm((f) => ({ ...f, groups: [...f.groups, newGroup('Select paint type')] }))} className="px-4 py-2 rounded-xl border border-dashed border-gray-300 text-sm font-bold text-gray-600 hover:bg-gray-50 flex items-center gap-1.5"><FiPlus /> Add group</button>
        </div>

        {/* survey rooms */}
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-5 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-gray-900">Rooms for the vendor survey</h3>
            <p className="text-[11px] text-gray-400">The vendor's measuring form starts with these rooms (he can add or remove). Leave empty to let him add rooms himself.</p>
          </div>
          {form.rooms.map((r, i) => (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_70px_70px_90px_110px_32px] gap-2 items-center">
              <input value={r.name} onChange={(e) => setForm((f) => ({ ...f, rooms: f.rooms.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))} placeholder="Room, e.g. Bedroom" className={`${inputCls} col-span-2 sm:col-span-1`} />
              <input type="number" min="1" value={r.quantity} onChange={(e) => setForm((f) => ({ ...f, rooms: f.rooms.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)) }))} title="How many" className={inputCls} />
              <input type="number" min="1" value={r.wallCount} onChange={(e) => setForm((f) => ({ ...f, rooms: f.rooms.map((x, j) => (j === i ? { ...x, wallCount: e.target.value } : x)) }))} title="Walls" className={inputCls} />
              <label className="flex items-center gap-1 text-xs font-semibold text-gray-600"><input type="checkbox" checked={r.hasCeiling} onChange={(e) => setForm((f) => ({ ...f, rooms: f.rooms.map((x, j) => (j === i ? { ...x, hasCeiling: e.target.checked } : x)) }))} className="accent-blue-600" /> Ceiling</label>
              <select value={r.scope} onChange={(e) => setForm((f) => ({ ...f, rooms: f.rooms.map((x, j) => (j === i ? { ...x, scope: e.target.value } : x)) }))} className={inputCls}>
                <option value="INTERIOR">Interior</option><option value="EXTERIOR">Exterior</option><option value="BOTH">Both</option>
              </select>
              <button type="button" onClick={() => setForm((f) => ({ ...f, rooms: f.rooms.filter((_, j) => j !== i) }))} className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg"><FiTrash2 /></button>
            </div>
          ))}
          <p className="text-[10px] text-gray-400">Columns: room · how many · walls · ceiling · interior/exterior</p>
          <button type="button" onClick={() => setForm((f) => ({ ...f, rooms: [...f.rooms, newRoom()] }))} className="text-xs font-bold text-blue-600 flex items-center gap-1"><FiPlus /> Add room</button>
        </div>

        {/* always-visible save bar: says whether what you see is saved */}
        <div className="sticky bottom-3 z-20">
          <div className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-lg ${dirty ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}`}>
            <div className="flex items-center gap-2 text-sm font-bold">
              {dirty
                ? (<><FiAlertCircle className="text-amber-600" /><span className="text-amber-800">Unsaved changes — click Save</span></>)
                : (<><FiCheck className="text-emerald-600" /><span className="text-emerald-800">All changes saved{savedAt ? ` · ${savedAt.toLocaleTimeString()}` : ''}</span></>)}
            </div>
            <button type="button" onClick={save} disabled={saving || !dirty} className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold flex items-center gap-2 disabled:opacity-50">
              <FiSave /> {saving ? 'Saving…' : 'Save estimate'}
            </button>
          </div>
        </div>
      </div>

      {/* customer preview */}
      <aside className="xl:sticky xl:top-4 space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-black text-gray-500 uppercase tracking-wider">Customer preview</h3>
          <select value={previewZone} onChange={(e) => setPreviewZone(e.target.value)} className="text-xs border border-gray-200 rounded-lg px-2 py-1">
            {zones.map((z) => <option key={z._id || z.id} value={String(z._id || z.id)}>{z.name}</option>)}
          </select>
        </div>
        <div className="mx-auto w-full max-w-[360px] rounded-[28px] border-[6px] border-gray-800 bg-white shadow-xl overflow-hidden">
          <div className="px-4 pt-4 pb-3 border-b border-gray-100">
            <p className="text-sm font-black text-gray-900">{services.find((s) => String(s._id) === serviceId)?.title}</p>
            <p className="text-[11px] text-gray-500">{preview.okRequired && preview.groups.length ? `Starts at ${inr(preview.total)}` : 'Not offered in this zone'}{form.durationHours ? ` · ${form.durationHours} hrs` : ''}</p>
          </div>
          <div className="px-4 py-3 space-y-4 max-h-[420px] overflow-y-auto">
            {preview.groups.map((g) => (
              <div key={g._key}>
                <p className="text-xs font-black text-gray-800 mb-1.5">{g.title}</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {g.options.map((o) => (
                    <div key={o._key} className={`w-[110px] shrink-0 rounded-lg border p-1.5 ${o.isDefault ? 'border-blue-500 bg-blue-50/40' : 'border-gray-200'}`}>
                      <div className="h-14 rounded bg-gray-100 overflow-hidden">{o.imageUrl && <img src={o.imageUrl} alt="" className="w-full h-full object-cover" />}</div>
                      {o.tag && <span className="inline-block mt-1 text-[9px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">{o.tag}</span>}
                      <p className="text-[11px] font-semibold text-gray-800 leading-tight mt-1">{o.title}</p>
                      <p className="text-[11px] font-black text-gray-900 flex items-center justify-between">{inr(priceOf(o, previewZone))}{o.isDefault && <FiCheck className="text-blue-600" />}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {preview.groups.length === 0 && <p className="text-xs text-gray-400 text-center py-6">Add groups and prices to see the preview.</p>}
          </div>
          <div className="px-4 py-2.5 bg-emerald-50 text-[11px] font-semibold text-emerald-700">Your estimate is {inr(preview.total)}</div>
          <div className="p-3"><div className="w-full py-2.5 rounded-xl bg-gray-900 text-white text-xs font-bold text-center">Book Consultation at ₹fee</div></div>
        </div>
        <p className="text-[10px] text-gray-400 text-center">{IMG_HINT}</p>
      </aside>
    </div>
  );
};

export default EstimateTab;
