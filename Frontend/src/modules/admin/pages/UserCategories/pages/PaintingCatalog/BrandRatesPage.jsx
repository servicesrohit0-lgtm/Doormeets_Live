import React, { useEffect, useState, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiEdit2, FiTrash2, FiX, FiImage, FiSave } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';
import OpeningPaintsCard from './OpeningPaintsCard';
import AdvancePercentCard from './AdvancePercentCard';

// Painting prices in one place. Admin adds a brand, then types what 1 sq ft costs for each of its
// tiers (Economy / Premium / Luxury ...) — paint and labour together. The few extra charges (GST,
// delivery, waterproofing) sit below. Vendors pick a brand + tier per room; the estimate is just
// painted area x that rate.

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const SUGGESTED_TIERS = ['Economy', 'Premium', 'Luxury'];
const emptyForm = () => ({ _id: null, name: '', logo: '', tiers: [{ name: 'Economy', ratePerSqft: '' }, { name: 'Premium', ratePerSqft: '' }] });

const BrandRatesPage = () => {
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null); // null = closed
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Add-ons (Putty, Primer ...): optional extras the customer ticks before the final bill, priced per sq ft.
  const [addOns, setAddOns] = useState([]);
  const [addOnsSaving, setAddOnsSaving] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => { if (res.success) setAddOns((res.data?.addOns || []).map((a) => ({ ...a }))); })
      .catch(() => toast.error('Could not load add-ons'));
  }, []);

  const setAddOn = (i, patch) => setAddOns((list) => list.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const saveAddOns = async () => {
    const rows = addOns.filter((a) => String(a.name || '').trim());
    if (rows.some((a) => a.pricePerSqft === '' || Number(a.pricePerSqft) < 0 || Number.isNaN(Number(a.pricePerSqft)))) {
      return toast.error('Enter the price per sq ft for every add-on');
    }
    try {
      setAddOnsSaving(true);
      const res = await paintingService.updateRateCard({
        addOns: rows.map((a) => ({
          ...(a._id ? { _id: a._id } : {}),
          name: a.name.trim(),
          description: a.description || '',
          pricePerSqft: Number(a.pricePerSqft),
          isActive: a.isActive !== false
        }))
      });
      if (res.success) {
        setAddOns((res.data?.addOns || []).map((a) => ({ ...a })));
        toast.success('Add-ons saved');
      } else {
        toast.error(res.message || 'Could not save add-ons');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save add-ons');
    } finally {
      setAddOnsSaving(false);
    }
  };


  const loadBrands = useCallback(async () => {
    try {
      const res = await paintingService.getBrands({ limit: 100 });
      if (res.success) setBrands(res.data || []);
    } catch (err) {
      toast.error('Could not load brands');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadBrands(); }, [loadBrands]);

  // ── Brand form ──────────────────────────────────────────────────────────────
  const openNew = () => setForm(emptyForm());
  const openEdit = (b) => setForm({
    _id: b._id,
    name: b.name,
    logo: b.logo?.url || '',
    tiers: (b.tiers || []).map((t) => ({ _id: t._id, name: t.name, ratePerSqft: t.ratePerSqft, status: t.status }))
  });

  const setTier = (i, patch) => setForm((f) => ({ ...f, tiers: f.tiers.map((t, idx) => (idx === i ? { ...t, ...patch } : t)) }));
  const addTier = (name = '') => setForm((f) => ({ ...f, tiers: [...f.tiers, { name, ratePerSqft: '' }] }));
  const removeTier = (i) => setForm((f) => ({ ...f, tiers: f.tiers.filter((_, idx) => idx !== i) }));

  const handleLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const url = await uploadToCloudinary(file, 'painting_brands');
      setForm((f) => ({ ...f, logo: url }));
    } catch (err) {
      toast.error('Logo upload failed');
    } finally {
      setUploading(false);
    }
  };

  const saveBrand = async () => {
    if (!form.name.trim()) return toast.error('Enter the brand name');
    const tiers = form.tiers.filter((t) => t.name.trim());
    if (tiers.length === 0) return toast.error('Add at least one tier with its price per sq ft');
    if (tiers.some((t) => t.ratePerSqft === '' || Number(t.ratePerSqft) < 0 || Number.isNaN(Number(t.ratePerSqft)))) {
      return toast.error('Enter the price per sq ft for every tier');
    }
    const payload = {
      name: form.name.trim(),
      logo: form.logo ? { url: form.logo, publicId: '' } : { url: null, publicId: null },
      tiers: tiers.map((t) => ({ ...(t._id ? { _id: t._id } : {}), name: t.name.trim(), ratePerSqft: Number(t.ratePerSqft), status: t.status !== false }))
    };
    try {
      setSaving(true);
      const res = form._id ? await paintingService.updateBrand(form._id, payload) : await paintingService.createBrand(payload);
      if (res.success) {
        toast.success(form._id ? 'Brand updated' : 'Brand added');
        setForm(null);
        loadBrands();
      } else {
        toast.error(res.message || 'Could not save the brand');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the brand');
    } finally {
      setSaving(false);
    }
  };

  const toggleBrand = async (b) => {
    try {
      await paintingService.updateBrandStatus(b._id, !b.status);
      setBrands((list) => list.map((x) => (x._id === b._id ? { ...x, status: !b.status } : x)));
    } catch (err) {
      toast.error('Could not change status');
    }
  };

  const removeBrand = async (b) => {
    if (!window.confirm(`Delete ${b.name}? Vendors will no longer see it.`)) return;
    try {
      const res = await paintingService.deleteBrand(b._id);
      if (res.success) { toast.success('Brand deleted'); loadBrands(); } else toast.error(res.message || 'Could not delete');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete');
    }
  };

  const example = (() => {
    const t = brands.flatMap((b) => (b.tiers || []).map((x) => ({ brand: b.name, ...x })))[0];
    return t ? `Example: 100 sq ft with ${t.brand} ${t.name} = ${inr(100 * t.ratePerSqft)}` : 'Add a brand and its price per sq ft to see an example here.';
  })();

  return (
    <div className="space-y-6">
      {/* Brands */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <div className="flex items-start justify-between gap-3 mb-1">
          <div>
            <h3 className="text-base font-bold text-gray-900">Paint Brands &amp; Rates</h3>
            <p className="text-xs text-gray-400 mt-0.5">Add a brand and what 1 sq ft costs for each of its tiers (paint + labour together).</p>
          </div>
          <button onClick={openNew} className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold">
            <FiPlus /> Add Brand
          </button>
        </div>
        <p className="text-[11px] text-blue-600 bg-blue-50 border border-blue-100 rounded-lg px-3 py-1.5 mt-3 inline-block">{example}</p>

        {loading ? (
          <div className="py-12 text-center text-sm text-gray-400">Loading…</div>
        ) : brands.length === 0 ? (
          <div className="py-14 text-center">
            <p className="text-gray-700 font-bold">No brands yet</p>
            <p className="text-xs text-gray-400 mt-1">Click "Add Brand" and set its price per sq ft — vendors can then price rooms with it.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
            {brands.map((b) => (
              <div key={b._id} className={`rounded-2xl border p-4 ${b.status ? 'border-gray-100' : 'border-gray-100 bg-gray-50 opacity-70'}`}>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-center overflow-hidden shrink-0">
                    {b.logo?.url ? <img src={b.logo.url} alt="" className="w-full h-full object-contain" /> : <FiImage className="text-gray-300" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-gray-900 truncate">{b.name}</p>
                    <p className="text-[11px] text-gray-400">{(b.tiers || []).length} tier{(b.tiers || []).length === 1 ? '' : 's'}</p>
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 cursor-pointer select-none">
                    <input type="checkbox" checked={!!b.status} onChange={() => toggleBrand(b)} className="accent-blue-600" /> Active
                  </label>
                  <button onClick={() => openEdit(b)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100" title="Edit"><FiEdit2 className="w-4 h-4" /></button>
                  <button onClick={() => removeBrand(b)} className="p-2 rounded-lg text-red-500 hover:bg-red-50" title="Delete"><FiTrash2 className="w-4 h-4" /></button>
                </div>
                <div className="mt-3 divide-y divide-gray-100 border border-gray-100 rounded-xl overflow-hidden">
                  {(b.tiers || []).length === 0 && <p className="px-3 py-2.5 text-xs text-amber-600">No tiers yet — vendors can't use this brand. Click edit to add prices.</p>}
                  {(b.tiers || []).map((t) => (
                    <div key={t._id} className="flex items-center justify-between px-3 py-2.5 text-sm">
                      <span className="font-semibold text-gray-800">{t.name}</span>
                      <span className="font-bold text-gray-900">{inr(t.ratePerSqft)}<span className="text-[11px] font-medium text-gray-400"> / sq ft</span></span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add-ons the customer can tick before the final bill */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <div className="flex items-start justify-between gap-3 mb-1">
          <div>
            <h3 className="text-base font-bold text-gray-900">Add-ons (Putty, Primer …)</h3>
            <p className="text-xs text-gray-400 mt-0.5">The customer sees these before the final bill and ticks the ones they want. Each is charged per sq ft of the painted area.</p>
          </div>
          <button onClick={() => setAddOns((list) => [...list, { name: '', description: '', pricePerSqft: '', isActive: true }])} className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold">
            <FiPlus /> Add item
          </button>
        </div>

        {addOns.length === 0 ? (
          <p className="py-8 text-center text-xs text-gray-400">No add-ons yet. Click "Add item" (for example Putty ₹8 per sq ft) — customers then see it before their final bill.</p>
        ) : (
          <div className="mt-4 space-y-2">
            {addOns.map((a, i) => (
              <div key={a._id || i} className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 ${a.isActive !== false ? 'border-gray-100' : 'border-gray-100 bg-gray-50 opacity-70'}`}>
                <input
                  value={a.name}
                  onChange={(e) => setAddOn(i, { name: e.target.value })}
                  placeholder="Name, e.g. Putty"
                  className="flex-1 min-w-[140px] border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                />
                <input
                  value={a.description || ''}
                  onChange={(e) => setAddOn(i, { description: e.target.value })}
                  placeholder="Short note (optional)"
                  className="flex-1 min-w-[140px] border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                />
                <div className="relative w-36">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
                  <input
                    type="number" min="0" step="0.5"
                    value={a.pricePerSqft}
                    onChange={(e) => setAddOn(i, { pricePerSqft: e.target.value })}
                    placeholder="per sq ft"
                    className="w-full border border-gray-200 rounded-xl pl-7 pr-3 py-2.5 text-sm outline-none focus:border-blue-500"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 cursor-pointer select-none">
                  <input type="checkbox" checked={a.isActive !== false} onChange={(e) => setAddOn(i, { isActive: e.target.checked })} className="accent-blue-600" /> Show
                </label>
                <button onClick={() => setAddOns((list) => list.filter((_, idx) => idx !== i))} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        )}

        <div className="flex justify-end mt-4">
          <button onClick={saveAddOns} disabled={addOnsSaving} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
            <FiSave /> {addOnsSaving ? 'Saving…' : 'Save add-ons'}
          </button>
        </div>
      </div>

      {/* Advance the customer pays right after confirming a quotation */}
      <AdvancePercentCard />

      {/* Paint for the doors / windows deducted from walls */}
      <OpeningPaintsCard />

      {/* Add / edit brand */}
      {form && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setForm(null); }}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">{form._id ? 'Edit brand' : 'Add brand'}</h3>
              <button onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400"><FiX /></button>
            </div>

            <div className="flex items-end gap-3">
              <div className="flex-1">
                <label className="block text-xs font-bold text-gray-500 mb-1.5">Brand name</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Asian Paints"
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                  autoFocus
                />
              </div>
              <label className="w-12 h-12 rounded-xl border border-dashed border-gray-300 flex items-center justify-center cursor-pointer overflow-hidden shrink-0 hover:bg-gray-50" title="Logo (optional)">
                {form.logo ? <img src={form.logo} alt="" className="w-full h-full object-contain" /> : uploading ? <span className="text-[10px] text-gray-400">…</span> : <FiImage className="text-gray-400" />}
                <input type="file" accept="image/*" className="hidden" onChange={handleLogo} />
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-gray-500">Price per sq ft for each tier</label>
              </div>
              <div className="space-y-2">
                {form.tiers.map((t, i) => (
                  <div key={t._id || i} className="flex items-center gap-2">
                    <input
                      value={t.name}
                      onChange={(e) => setTier(i, { name: e.target.value })}
                      placeholder="Tier name"
                      className="flex-1 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                    />
                    <div className="relative w-36">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
                      <input
                        type="number" min="0" step="0.5"
                        value={t.ratePerSqft}
                        onChange={(e) => setTier(i, { ratePerSqft: e.target.value })}
                        placeholder="per sq ft"
                        className="w-full border border-gray-200 rounded-xl pl-7 pr-3 py-2.5 text-sm outline-none focus:border-blue-500"
                      />
                    </div>
                    <button onClick={() => removeTier(i)} className="p-2 rounded-lg text-red-400 hover:bg-red-50" title="Remove"><FiTrash2 className="w-4 h-4" /></button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button onClick={() => addTier('')} className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"><FiPlus /> Add tier</button>
                {SUGGESTED_TIERS.filter((n) => !form.tiers.some((t) => t.name.toLowerCase() === n.toLowerCase())).map((n) => (
                  <button key={n} onClick={() => addTier(n)} className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200">+ {n}</button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setForm(null)} className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50">Cancel</button>
              <button onClick={saveBrand} disabled={saving || uploading} className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60">
                {saving ? 'Saving…' : 'Save brand'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BrandRatesPage;
