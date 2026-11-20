import React, { useEffect, useState, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiEdit2, FiTrash2, FiX, FiImage, FiSave } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';
import OpeningPaintsCard from './OpeningPaintsCard';
import PuttyRatesCard from './PuttyRatesCard';
import VendorAddOnsCard from './VendorAddOnsCard';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';

// Painting prices in one place. Admin adds a brand, then types what 1 sq ft costs for each of its
// tiers (Economy / Premium / Luxury ...) — paint and labour together. The few extra charges (GST,
// delivery, waterproofing) sit below. Vendors pick a brand + tier per room; the estimate is just
// painted area x that rate.

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const SUGGESTED_TIERS = ['Economy', 'Premium', 'Luxury'];
const emptyForm = () => ({ _id: null, name: '', logo: '', tiers: [{ name: 'Economy', ratePerSqft: '' }, { name: 'Premium', ratePerSqft: '' }] });

const packText = (p) => `${p.size} ${p.unit} = ${p.coverageSqft} sq ft`;

/** One tier (Economy / Premium / Luxury ...) of a brand: its price, and below it what one pack covers, with its own Save. */
const TierRow = ({ brand, tier, onSaved }) => {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(() => packsToForm(tier.packs));
  const saved = tier.packs || [];

  const save = async (packs) => {
    try {
      const res = await paintingService.updateTierCoverage(brand._id, tier._id, packs);
      if (!res.success) { toast.error(res.message || 'Could not save the coverage'); return false; }
      onSaved(brand._id, tier._id, res.data?.packs || packs);
      toast.success(`${brand.name} ${tier.name}: coverage saved`);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the coverage');
      return false;
    }
  };

  return (
    <div className="px-3 py-2.5 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-gray-800">{tier.name}</span>
        <span className="font-bold text-gray-900">{inr(tier.ratePerSqft)}<span className="text-[11px] font-medium text-gray-400"> / sq ft</span></span>
      </div>
      <button type="button" onClick={() => setOpen((o) => !o)} className="mt-1 w-full text-left">
        {saved.length ? (
          <span className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400 mr-1">Coverage</span>
            {saved.map((p, i) => <span key={i} className="rounded-md bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">{packText(p)}</span>)}
            <span className="text-[10px] font-bold text-blue-600 ml-1">{open ? 'Hide' : 'Edit'}</span>
          </span>
        ) : (
          <span className="text-[11px] font-bold text-amber-600">Coverage not set — click to add (1 L covers … sq ft)</span>
        )}
      </button>
      {open && <div className="mt-2"><PacksEditor value={rows} defaultUnit="L" onChange={setRows} onSave={save} /></div>}
    </div>
  );
};

const BrandRatesPage = () => {
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null); // null = closed
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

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
    tiers: (b.tiers || []).map((t) => ({ _id: t._id, name: t.name, ratePerSqft: t.ratePerSqft, status: t.status, packs: packsToForm(t.packs) }))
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
      tiers: tiers.map((t) => ({ ...(t._id ? { _id: t._id } : {}), name: t.name.trim(), ratePerSqft: Number(t.ratePerSqft), status: t.status !== false, packs: packsForSave(t.packs) }))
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
                    <TierRow key={t._id} brand={b} tier={t} onSaved={(brandId, tierId, packs) => setBrands((list) => list.map((x) => (x._id !== brandId ? x : { ...x, tiers: x.tiers.map((y) => (y._id === tierId ? { ...y, packs } : y)) })))} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Finish rates: putty, primer and any other finish, each by coats */}
      <PuttyRatesCard />

      {/* Paint for the doors / windows deducted from walls */}
      <OpeningPaintsCard />

      {/* Add-ons the vendor puts on a quotation (Roller ...) */}
      <VendorAddOnsCard />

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
                  <div key={t._id || i} className="space-y-2">
                  <div className="flex items-center gap-2">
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
                  <PacksEditor value={t.packs || []} defaultUnit="L" onChange={(packs) => setTier(i, { packs })} />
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
