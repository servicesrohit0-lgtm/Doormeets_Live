import React, { useEffect, useState, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiEdit2, FiTrash2, FiImage, FiCheck } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';
import OpeningPaintsCard from './OpeningPaintsCard';
import PuttyRatesCard from './PuttyRatesCard';
import VendorAddOnsCard from './VendorAddOnsCard';
import ApplicationMethodsCard from './ApplicationMethodsCard';
import ExteriorPaintsCard from './ExteriorPaintsCard';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';
import { Section, Button, IconButton, Input, Field, Switch, Coverage, CoverageButton, Empty, Dialog } from './ratesUi';

// Painting prices in one place, one tab per list. Admin adds a brand, then types what 1 sq ft of PAINT
// costs for each of its tiers (Economy / Premium / Luxury ...), says how the paint may be put on
// (Roller / Spray) and what the LABOUR costs with it — putty, primer and the paint itself, per sq ft
// per coat. The vendor earns the % of the labour set in Painting Settings; the rest is the platform's.
// Vendors pick one method for the quotation and a brand + tier per room.

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const SUGGESTED_TIERS = ['Economy', 'Premium', 'Luxury'];
const TABS = [
  { id: 'brands', label: 'Brands' },
  { id: 'finishes', label: 'Putty, primer & seepage' },
  { id: 'exterior', label: 'Exterior paints' },
  { id: 'openings', label: 'Doors & windows' },
  { id: 'addons', label: 'Add-ons' }
];
const emptyForm = () => ({
  _id: null, name: '', logo: '', description: '',
  tiers: [{ name: 'Economy', ratePerSqft: '' }, { name: 'Premium', ratePerSqft: '' }],
  applicationMethodIds: [], labour: { ratePerSqft: '' }
});

const emptyExterior = () => ({ ratePerSqft: '', labourRatePerSqft: '', packs: [] });
const exteriorToForm = (x) => (x ? { ratePerSqft: String(x.ratePerSqft ?? ''), labourRatePerSqft: String(x.labourRatePerSqft ?? ''), packs: packsToForm(x.packs) } : null);

const TIER_GRID = 'grid grid-cols-1 gap-x-4 gap-y-1 px-5 sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,2fr)]';

/** One tier (Economy / Premium / Luxury ...) of a brand: its paint rate and what one pack covers, with its own Save. */
const TierRow = ({ brand, tier, onSaved }) => {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(() => packsToForm(tier.packs));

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
    <div className="border-t border-gray-100 py-2.5">
      <div className={`${TIER_GRID} items-center`}>
        <span className="truncate text-[13px] font-medium text-gray-900">{tier.name}</span>
        <span className="text-[13px] font-semibold tabular-nums text-gray-900">{inr(tier.ratePerSqft)} <span className="text-xs font-normal text-gray-400">/ sq ft</span>
          {tier.exterior && <span className="block text-[11px] font-normal text-gray-500">Exterior {inr(tier.exterior.ratePerSqft)} · labour {inr(tier.exterior.labourRatePerSqft)}</span>}
        </span>
        <CoverageButton packs={tier.packs} open={open} onClick={() => setOpen((o) => !o)} />
      </div>
      <div className={open ? 'mt-2 px-5' : 'hidden'}><PacksEditor value={rows} defaultUnit="L" onChange={setRows} onSave={save} /></div>
    </div>
  );
};

/** One brand: name, how it goes on, labour rate and switches on top; its tiers as a small table below. */
const BrandCard = ({ brand, methodName, onToggle, onEdit, onRemove, onTierSaved }) => {
  const tiers = brand.tiers || [];
  const methods = brand.applicationMethodIds || [];
  const labour = Number(brand.labour?.ratePerSqft) || 0;
  return (
    <article className="overflow-hidden rounded-lg border border-gray-200">
      <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5 ${brand.status ? '' : 'bg-gray-50'}`}>
        <div className="flex min-w-[200px] flex-1 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-white">
            {brand.logo?.url ? <img src={brand.logo.url} alt="" className="h-full w-full object-contain" /> : <span className="text-sm font-semibold text-gray-400">{brand.name.slice(0, 1).toUpperCase()}</span>}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900">{brand.name}</p>
            <p className="truncate text-xs text-gray-500">{methods.length ? methods.map((id) => methodName(id) || 'method').join(' · ') : 'Any application method'}</p>
            {brand.description && <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">{brand.description}</p>}
          </div>
        </div>
        <div>
          <p className="text-[11px] text-gray-500">Labour per coat</p>
          {labour > 0
            ? <p className="text-[13px] font-semibold tabular-nums text-gray-900">{inr(labour)} <span className="text-xs font-normal text-gray-400">/ sq ft</span></p>
            : <p className="text-[13px] font-semibold text-amber-600">Not set</p>}
        </div>
        <Switch checked={!!brand.status} onChange={() => onToggle(brand)} label={brand.status ? 'Active' : 'Hidden'} />
        <div className="flex items-center">
          <IconButton label={`Edit ${brand.name}`} onClick={() => onEdit(brand)}><FiEdit2 className="h-4 w-4" /></IconButton>
          <IconButton danger label={`Delete ${brand.name}`} onClick={() => onRemove(brand)}><FiTrash2 className="h-4 w-4" /></IconButton>
        </div>
      </div>
      {tiers.length === 0 ? (
        <p className="border-t border-gray-200 px-5 py-3 text-xs text-amber-600">No tiers yet, so vendors cannot use this brand. Edit it to add prices.</p>
      ) : (
        <div className="border-t border-gray-200">
          <div className={`${TIER_GRID} hidden bg-gray-50 py-2 text-[11px] font-medium text-gray-500 sm:grid`}>
            <span>Tier</span><span>Paint rate</span><span>Pack coverage</span>
          </div>
          {tiers.map((t) => <TierRow key={t._id} brand={brand} tier={t} onSaved={onTierSaved} />)}
        </div>
      )}
    </article>
  );
};

const BrandRatesPage = () => {
  const [tab, setTab] = useState('brands');
  const [brands, setBrands] = useState([]);
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null); // null = closed
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadBrands = useCallback(async () => {
    try {
      const res = await paintingService.getBrands({ limit: 100 });
      if (res.success) setBrands(res.data || []);
    } catch {
      toast.error('Could not load brands');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMethods = useCallback(async () => {
    try {
      const res = await paintingService.getApplicationMethods();
      if (res.success) setMethods(res.data || []);
    } catch {
      // the "Application methods" card shows its own error
    }
  }, []);

  useEffect(() => { loadBrands(); loadMethods(); }, [loadBrands, loadMethods]);

  const methodName = (id) => methods.find((m) => String(m._id) === String(id))?.name || '';

  // ── Brand form ──────────────────────────────────────────────────────────────
  const openNew = () => setForm(emptyForm());
  const openEdit = (b) => setForm({
    _id: b._id,
    name: b.name,
    logo: b.logo?.url || '',
    description: b.description || '',
    tiers: (b.tiers || []).map((t) => ({ _id: t._id, name: t.name, description: t.description || '', ratePerSqft: t.ratePerSqft, status: t.status, packs: packsToForm(t.packs), exterior: exteriorToForm(t.exterior) })),
    applicationMethodIds: (b.applicationMethodIds || []).map(String),
    labour: { ratePerSqft: b.labour?.ratePerSqft === undefined ? '' : String(b.labour.ratePerSqft) }
  });
  const closeForm = () => { if (!saving) setForm(null); };

  const toggleMethod = (id) => setForm((f) => ({
    ...f,
    applicationMethodIds: f.applicationMethodIds.includes(String(id))
      ? f.applicationMethodIds.filter((x) => x !== String(id))
      : [...f.applicationMethodIds, String(id)]
  }));
  const setLabour = (patch) => setForm((f) => ({ ...f, labour: { ...f.labour, ...patch } }));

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
    } catch {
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
    if (tiers.some((t) => t.exterior && (t.exterior.ratePerSqft === '' || !(Number(t.exterior.ratePerSqft) >= 0)))) {
      return toast.error('Enter the exterior paint rate, or remove the exterior entry');
    }
    const lab = form.labour.ratePerSqft;
    if (lab !== '' && (Number.isNaN(Number(lab)) || Number(lab) < 0)) return toast.error('Labour per sq ft must be 0 or more');
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      logo: form.logo ? { url: form.logo, publicId: '' } : { url: null, publicId: null },
      tiers: tiers.map((t) => ({
        ...(t._id ? { _id: t._id } : {}), name: t.name.trim(), description: t.description || '', ratePerSqft: Number(t.ratePerSqft), status: t.status !== false, packs: packsForSave(t.packs),
        exterior: t.exterior ? { ratePerSqft: Number(t.exterior.ratePerSqft), labourRatePerSqft: Number(t.exterior.labourRatePerSqft) || 0, packs: packsForSave(t.exterior.packs) } : null
      })),
      applicationMethodIds: form.applicationMethodIds,
      labour: { ratePerSqft: Number(form.labour.ratePerSqft) || 0 }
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
    } catch {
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

  const tierSaved = (brandId, tierId, packs) => setBrands((list) => list.map((x) => (x._id !== brandId ? x : { ...x, tiers: x.tiers.map((y) => (y._id === tierId ? { ...y, packs } : y)) })));

  // every tab stays mounted (only hidden), so switching tabs never throws away what was typed
  const panel = (id) => (tab === id ? 'space-y-4' : 'hidden');

  return (
    <div className="space-y-4">
      <div role="tablist" className="flex gap-6 overflow-x-auto border-b border-gray-200">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13px] font-semibold transition-colors ${tab === t.id ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div className={panel('brands')}>
        {/* The main category: how the paint goes on (Roller / Spray ...) */}
        <ApplicationMethodsCard onChange={() => { loadMethods(); loadBrands(); }} />

        <Section title="Paint brands"
          description="Customer pays paint (area × tier rate) plus labour (area × coats × labour rate)."
          action={<Button onClick={openNew}><FiPlus /> Add brand</Button>}
          flush={!loading && brands.length === 0}>
          {loading ? (
            <p className="py-8 text-center text-xs text-gray-400">Loading…</p>
          ) : brands.length === 0 ? (
            <Empty title="No brands yet">Add a brand with its rate per sq ft so vendors can price rooms with it.</Empty>
          ) : (
            <div className="space-y-3">
              {brands.map((b) => (
                <BrandCard key={b._id} brand={b} methodName={methodName} onToggle={toggleBrand} onEdit={openEdit} onRemove={removeBrand} onTierSaved={tierSaved} />
              ))}
            </div>
          )}
        </Section>
      </div>

      {/* Finish rates: putty, primer and any other finish, each by coats, and seepage */}
      <div className={panel('finishes')}><PuttyRatesCard /></div>

      {/* Exterior paints (their own paint + labour rate) */}
      <div className={panel('exterior')}><ExteriorPaintsCard /></div>

      {/* Paint for the doors / windows deducted from walls */}
      <div className={panel('openings')}><OpeningPaintsCard /></div>

      {/* Add-ons the vendor puts on a quotation */}
      <div className={panel('addons')}><VendorAddOnsCard /></div>

      {/* Add / edit brand */}
      {form && (
        <Dialog wide title={form._id ? 'Edit brand' : 'Add brand'} subtitle="Paint rates are per sq ft. Labour is per sq ft for one coat." onClose={closeForm}
          footer={<>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button onClick={saveBrand} disabled={saving || uploading}>{saving ? 'Saving…' : 'Save brand'}</Button>
          </>}>
          <div className="space-y-5">
            <div className="flex items-end gap-3">
              <Field label="Brand name" className="flex-1">
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Asian Paints" autoFocus />
              </Field>
              <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2 overflow-hidden rounded-lg border border-dashed border-gray-300 px-3 text-xs font-medium text-gray-600 hover:bg-gray-50" title="Logo (optional)">
                {form.logo ? <img src={form.logo} alt="" className="h-7 w-7 object-contain" /> : <FiImage className="text-gray-400" />}
                {uploading ? 'Uploading…' : form.logo ? 'Change logo' : 'Add logo'}
                <input type="file" accept="image/*" className="hidden" onChange={handleLogo} />
              </label>
            </div>

            <Field label="Description (optional)">
              <textarea rows={3} maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="About this brand. The vendor and the customer see it."
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-[13px] text-gray-900 outline-none placeholder:text-gray-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10" />
            </Field>

            <div>
              <p className="text-xs font-medium text-gray-600">Tiers and paint rate</p>
              <div className="mt-1.5 divide-y divide-gray-100 rounded-lg border border-gray-200">
                {form.tiers.map((t, i) => (
                  <div key={t._id || i} className="space-y-1 p-3">
                    <div className="flex items-center gap-2">
                      <Input aria-label="Tier name" value={t.name} onChange={(e) => setTier(i, { name: e.target.value })} placeholder="Tier name" className="flex-1" />
                      <Input aria-label="Paint rate per sq ft" type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft" value={t.ratePerSqft} onChange={(e) => setTier(i, { ratePerSqft: e.target.value })} placeholder="0" className="w-40" />
                      <IconButton danger label="Remove tier" onClick={() => removeTier(i)}><FiTrash2 className="h-4 w-4" /></IconButton>
                    </div>
                    <Coverage packs={t.packs}>
                      <PacksEditor value={t.packs || []} defaultUnit="L" onChange={(packs) => setTier(i, { packs })} />
                    </Coverage>
                    {t.exterior ? (
                      <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold text-gray-700">Exterior</p>
                          <IconButton danger label="Remove exterior" onClick={() => setTier(i, { exterior: null })}><FiTrash2 className="h-4 w-4" /></IconButton>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field label="Exterior paint rate">
                            <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft" value={t.exterior.ratePerSqft} onChange={(e) => setTier(i, { exterior: { ...t.exterior, ratePerSqft: e.target.value } })} placeholder="0" />
                          </Field>
                          <Field label="Exterior labour rate">
                            <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft per coat" value={t.exterior.labourRatePerSqft} onChange={(e) => setTier(i, { exterior: { ...t.exterior, labourRatePerSqft: e.target.value } })} placeholder="0" />
                          </Field>
                        </div>
                        <Coverage packs={t.exterior.packs}>
                          <PacksEditor value={t.exterior.packs} defaultUnit="L" onChange={(packs) => setTier(i, { exterior: { ...t.exterior, packs } })} />
                        </Coverage>
                      </div>
                    ) : (
                      <Button variant="link" small onClick={() => setTier(i, { exterior: emptyExterior() })}><FiPlus /> Add exterior</Button>
                    )}
                  </div>
                ))}
                {form.tiers.length === 0 && <p className="p-3 text-xs text-amber-600">Add at least one tier.</p>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="link" small onClick={() => addTier('')}><FiPlus /> Add tier</Button>
                {SUGGESTED_TIERS.filter((n) => !form.tiers.some((t) => t.name.toLowerCase() === n.toLowerCase())).map((n) => (
                  <Button key={n} variant="secondary" small onClick={() => addTier(n)}>+ {n}</Button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-gray-600">Application methods</p>
              {methods.length === 0 ? (
                <p className="mt-1.5 text-xs text-amber-600">None added yet. Add Roller / Spray under “Application methods”, then edit this brand.</p>
              ) : (
                <>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {methods.map((m) => {
                      const on = form.applicationMethodIds.includes(String(m._id));
                      return (
                        <button key={m._id} type="button" aria-pressed={on} onClick={() => toggleMethod(m._id)}
                          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${on ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'}`}>
                          {on && <FiCheck />} {m.name}{m.status === false ? ' (off)' : ''}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-xs text-gray-500">Select none to allow this brand with every method.</p>
                </>
              )}
            </div>

            <Field label="Labour rate">
              <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft per coat" value={form.labour.ratePerSqft} onChange={(e) => setLabour({ ratePerSqft: e.target.value })} placeholder="0" className="w-60" />
              <span className="text-xs text-gray-500">The same rate applies to putty, primer and paint, each on its own area × coats.</span>
            </Field>
          </div>
        </Dialog>
      )}
    </div>
  );
};

export default BrandRatesPage;
