import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2, FiCheck, FiSave, FiLoader } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';
import { Section, SaveButton, Input, Field, CoverageButton } from './ratesUi';

const blank = { single: '', double: '', triple: '' };
// Beyond 3 coats, split the count into 2s and 3s (never a leftover single coat on its own) and add
// up their rates — 4 coats = 2+2, 5 coats = 2+3, 6 coats = 3+3 — same rule the quote calculator uses.
const hathRate = (n, a, b, c) => {
  if (n <= 0) return 0;
  if (n === 1) return a;
  if (n === 2) return b;
  if (n === 3) return c;
  const q = Math.floor(n / 3);
  const rem = n % 3;
  if (rem === 0) return c * q;
  if (rem === 1) return c * (q - 1) + b * 2;
  return c * q + b;
};
const four = (r) => Math.round(hathRate(4, Number(r.single) || 0, Number(r.double) || 0, Number(r.triple) || 0) * 100) / 100;
const s = (n) => String(n ?? 0);

// A finish's rate set as the form keeps it: { single, double, triple, packs }.
const rateSetToForm = (r) => ({ single: s(r?.singleRate), double: s(r?.doubleRate), triple: s(r?.tripleRate), packs: packsToForm(r?.packs) });
const brandFinishesFromCard = (d) => {
  const condEntry = (c) => ({
    putty: { single: s(c?.putty?.singleRate), double: s(c?.putty?.doubleRate), triple: s(c?.putty?.tripleRate) },
    primer: { single: s(c?.primer?.singleRate), double: s(c?.primer?.doubleRate), triple: s(c?.primer?.tripleRate) },
    puttyPacks: packsToForm(c?.putty?.packs), primerPacks: packsToForm(c?.primer?.packs)
  });
  const bf = {};
  (d.brandFinishes || []).forEach((b) => {
    bf[String(b.brandId)] = {
      putty: { single: s(b.putty?.singleRate), double: s(b.putty?.doubleRate), triple: s(b.putty?.tripleRate) },
      primer: { single: s(b.primer?.singleRate), double: s(b.primer?.doubleRate), triple: s(b.primer?.tripleRate) },
      puttyPacks: packsToForm(b.putty?.packs), primerPacks: packsToForm(b.primer?.packs),
      fresh: condEntry(b.fresh), regular: condEntry(b.regular),
      customFinishes: (b.customFinishes || []).map((f) => ({
        _id: f._id, name: f.name, isActive: f.isActive !== false,
        rate: rateSetToForm(f.rate), fresh: rateSetToForm(f.fresh), regular: rateSetToForm(f.regular)
      }))
    };
  });
  return bf;
};

const GRID = 'grid grid-cols-2 gap-3 lg:grid-cols-[minmax(9rem,1.2fr)_repeat(3,minmax(0,1fr))_6rem_2rem] lg:items-center';

/** One finish (Putty or Primer) as a table row: its 1 / 2 / 3 coat rates and its pack coverage. */
const FinishRow = ({ title, rates, onChange, packs, onPacks, onSavePacks, unit = 'L' }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="px-5 py-3">
      <div className={GRID}>
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <p className="text-[13px] font-semibold text-gray-900">{title}</p>
        </div>
        {[['single', '1 coat'], ['double', '2 coats'], ['triple', '3 coats']].map(([key, label]) => (
          <div key={key} className="min-w-0">
            <span className="mb-1 block text-[11px] font-semibold text-gray-500">{label}</span>
            <Input aria-label={`${title} ${label}`} type="number" min="0" step="0.5" prefix="₹" value={rates[key]} onChange={(e) => onChange({ ...rates, [key]: e.target.value })} />
          </div>
        ))}
        <div className="min-w-0">
          <span className="mb-1 block text-[11px] font-semibold text-gray-500">4 coats</span>
          <p className="text-[13px] tabular-nums text-gray-500">₹{four(rates)}</p>
        </div>
        <div />
      </div>
      <div className="mt-1"><CoverageButton packs={packs} open={open} onClick={() => setOpen((o) => !o)} /></div>
      <div className={open ? 'mt-2' : 'hidden'}><PacksEditor value={packs || []} defaultUnit={unit} onChange={onPacks} onSave={onSavePacks} /></div>
    </div>
  );
};

/**
 * Finish rates (₹ per sq ft of the wall): Putty, Primer and any other finish the admin adds — each priced for
 * 1 / 2 / 3 coats (4 or more is split into 2s and 3s, e.g. 4 = 2+2, 5 = 2+3) — and seepage treatment + crack seal.
 * The vendor picks the coats of each finish, for a whole room or wall by wall, with + / −.
 */
const PuttyRatesCard = () => {
  const [putty, setPutty] = useState(blank);
  const [primer, setPrimer] = useState(blank);
  const [puttyPacks, setPuttyPacks] = useState([]);
  const [primerPacks, setPrimerPacks] = useState([]);
  const [extras, setExtras] = useState([]); // { _id?, name, single, double, triple, packs, isActive }
  const [seepage, setSeepage] = useState('');
  const [crack, setCrack] = useState({ price: '', coverage: '' }); // crack seal: ₹ per pack, and the sq ft one pack covers
  const [labourIn, setLabourIn] = useState({ seepage: '', crack: '' }); // labour inside those prices, per sq ft
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false); // briefly shown next to a save button so the admin can see it went through
  const [saveError, setSaveError] = useState('');
  const [brands, setBrands] = useState([]); // real brands from the Brands tab
  const [activeBrandId, setActiveBrandId] = useState('');
  // 'flat' = the brand's one rate (used when a wall has no Fresh/Regular rate of its own, or that
  // condition's rate is blank); 'fresh' / 'regular' = the condition-specific rate the vendor picks per wall.
  const [activeCondition, setActiveCondition] = useState('flat');
  const [brandFinishes, setBrandFinishes] = useState({}); // brandId -> { putty, primer, puttyPacks, primerPacks, fresh: {putty, primer, puttyPacks, primerPacks}, regular: {...} }

  useEffect(() => {
    paintingService.getBrands({ limit: 100 }).then((r) => {
      if (!r.success) return;
      setBrands(r.data || []);
      setActiveBrandId((id) => id || r.data?.[0]?._id || '');
    }).catch(() => {});
  }, []);

  useEffect(() => {
    paintingService.getRateCard().then((r) => {
      if (!r.success) return;
      const d = r.data || {};
      const s = (n) => String(n ?? 0);
      setPutty({ single: s(d.puttySingleRate), double: s(d.puttyDoubleRate), triple: s(d.puttyTripleRate) });
      const p1 = d.primerSingleRate || d.primerRate || 0;
      setPrimer({ single: s(p1), double: s(d.primerDoubleRate || p1 * 2), triple: s(d.primerTripleRate || p1 * 3) });
      setPuttyPacks(packsToForm(d.puttyPacks));
      setPrimerPacks(packsToForm(d.primerPacks));
      setExtras((d.extraFinishes || []).map((f) => ({ _id: f._id, name: f.name, single: s(f.singleRate), double: s(f.doubleRate), triple: s(f.tripleRate), packs: packsToForm(f.packs), isActive: f.isActive !== false })));
      setSeepage(s(d.seepageRatePerSqft));
      setCrack({ price: s(d.crackSealPrice), coverage: s(d.crackSealCoverageSqft) });
      setLabourIn({ seepage: s(d.seepageLabourRatePerSqft), crack: s(d.crackSealLabourRatePerSqft) });
      setBrandFinishes(brandFinishesFromCard(d));
    }).catch(() => {});
  }, []);

  const blankCondEntry = { putty: blank, primer: blank, puttyPacks: [], primerPacks: [] };
  const blankCustomFinish = { name: '', isActive: true, rate: blank, fresh: blank, regular: blank };
  const blankBrandEntry = { putty: blank, primer: blank, puttyPacks: [], primerPacks: [], fresh: blankCondEntry, regular: blankCondEntry, customFinishes: [] };
  const brandEntry = (id) => brandFinishes[id] || blankBrandEntry;
  const setBrandEntry = (id, patch) => setBrandFinishes((m) => ({ ...m, [id]: { ...brandEntry(id), ...patch } }));
  // Patch a field of the brand's Fresh or Regular rate set (leaves the flat rate above untouched).
  const setBrandCondEntry = (id, cond, patch) => setBrandEntry(id, { [cond]: { ...(brandEntry(id)[cond] || blankCondEntry), ...patch } });
  // Brand-wise custom finishes (e.g. a brand-specific Sealer), each with its own flat + Fresh + Regular rate.
  const setCustomFinish = (brandId, idx, patch) => {
    const list = [...(brandEntry(brandId).customFinishes || [])];
    list[idx] = { ...list[idx], ...patch };
    setBrandEntry(brandId, { customFinishes: list });
  };
  const addCustomFinish = (brandId) => {
    const list = [...(brandEntry(brandId).customFinishes || []), { ...blankCustomFinish, localId: `tmp-${Date.now()}-${Math.random()}` }];
    setBrandEntry(brandId, { customFinishes: list });
  };
  const removeCustomFinish = (brandId, idx) => {
    setBrandEntry(brandId, { customFinishes: (brandEntry(brandId).customFinishes || []).filter((_, i) => i !== idx) });
  };

  const crackPerSqft = Number(crack.coverage) > 0 ? Math.round(((Number(crack.price) || 0) / Number(crack.coverage)) * 100) / 100 : 0;

  const save = async () => {
    setSaveError('');
    const brandEntries = Object.entries(brandFinishes);
    const namedCustom = brandEntries.flatMap(([, v]) => (v.customFinishes || []).filter((f) => f.name.trim()));
    // Fresh / Regular rates are optional — left blank, they just fall back to the flat rate above —
    // so only the flat/default rates (and a blank there is 0, same as a brand never touched) are required.
    const all = [putty, primer, ...extras.filter((x) => x.name.trim()),
      ...brandEntries.flatMap(([, v]) => [v.putty, v.primer]),
      ...namedCustom.map((f) => f.rate)]
      .flatMap((r) => [r.single, r.double, r.triple]).concat(seepage, crack.price, crack.coverage, labourIn.seepage, labourIn.crack);
    const optional = [...brandEntries.flatMap(([, v]) => [v.fresh?.putty, v.fresh?.primer, v.regular?.putty, v.regular?.primer]), ...namedCustom.flatMap((f) => [f.fresh, f.regular])]
      .filter(Boolean).flatMap((r) => [r.single, r.double, r.triple]);
    const failMsg = (msg) => { setSaveError(msg); toast.error(msg); return false; };
    if (all.some((v) => v === '' || Number.isNaN(Number(v)) || Number(v) < 0)) return failMsg('Enter every rate (0 or more)');
    if (optional.some((v) => v !== '' && (Number.isNaN(Number(v)) || Number(v) < 0))) return failMsg('A Fresh/Regular rate must be 0 or more');
    if (Number(labourIn.seepage) > Number(seepage)) return failMsg('Seepage labour cannot be more than the seepage price');
    if (Number(labourIn.crack) > crackPerSqft) return failMsg(`Crack seal labour cannot be more than its price per sq ft (₹${crackPerSqft})`);
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({
        puttySingleRate: Number(putty.single), puttyDoubleRate: Number(putty.double), puttyTripleRate: Number(putty.triple),
        primerSingleRate: Number(primer.single), primerDoubleRate: Number(primer.double), primerTripleRate: Number(primer.triple),
        seepageRatePerSqft: Number(seepage),
        crackSealPrice: Number(crack.price), crackSealCoverageSqft: Number(crack.coverage),
        seepageLabourRatePerSqft: Number(labourIn.seepage), crackSealLabourRatePerSqft: Number(labourIn.crack),
        puttyPacks: packsForSave(puttyPacks), primerPacks: packsForSave(primerPacks),
        extraFinishes: extras.filter((x) => x.name.trim()).map((x) => ({
          ...(x._id ? { _id: x._id } : {}), name: x.name.trim(), singleRate: Number(x.single), doubleRate: Number(x.double), tripleRate: Number(x.triple), packs: packsForSave(x.packs), isActive: x.isActive !== false
        })),
        brandFinishes: brandEntries.map(([brandId, v]) => {
          const condPayload = (c) => ({
            putty: { singleRate: Number(c?.putty?.single) || 0, doubleRate: Number(c?.putty?.double) || 0, tripleRate: Number(c?.putty?.triple) || 0, packs: packsForSave(c?.puttyPacks) },
            primer: { singleRate: Number(c?.primer?.single) || 0, doubleRate: Number(c?.primer?.double) || 0, tripleRate: Number(c?.primer?.triple) || 0, packs: packsForSave(c?.primerPacks) }
          });
          const rateSetPayload = (r) => ({ singleRate: Number(r?.single) || 0, doubleRate: Number(r?.double) || 0, tripleRate: Number(r?.triple) || 0, packs: packsForSave(r?.packs) });
          return {
            brandId,
            putty: { singleRate: Number(v.putty.single) || 0, doubleRate: Number(v.putty.double) || 0, tripleRate: Number(v.putty.triple) || 0, packs: packsForSave(v.puttyPacks) },
            primer: { singleRate: Number(v.primer.single) || 0, doubleRate: Number(v.primer.double) || 0, tripleRate: Number(v.primer.triple) || 0, packs: packsForSave(v.primerPacks) },
            fresh: condPayload(v.fresh),
            regular: condPayload(v.regular),
            customFinishes: (v.customFinishes || []).filter((f) => f.name.trim()).map((f) => ({
              ...(f._id ? { _id: f._id } : {}),
              name: f.name.trim(), isActive: f.isActive !== false,
              rate: rateSetPayload(f.rate), fresh: rateSetPayload(f.fresh), regular: rateSetPayload(f.regular)
            }))
          };
        })
      });
      if (res.success) {
        setExtras((res.data?.extraFinishes || []).map((f) => ({ _id: f._id, name: f.name, single: String(f.singleRate), double: String(f.doubleRate), triple: String(f.tripleRate), packs: packsToForm(f.packs), isActive: f.isActive !== false })));
        setBrandFinishes(brandFinishesFromCard(res.data || {}));
        toast.success('Rates and coverage saved');
        setJustSaved(true);
        setTimeout(() => setJustSaved(false), 2500);
        return true;
      }
      toast.error(res.message || 'Could not save');
      return false;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const active = brandEntry(activeBrandId);

  return (
    <div className="space-y-4">
      {brands.length > 0 && (
        <Section title="Brand-wise putty & primer"
          description="Pick a brand to set its own putty and primer rate. The vendor picks a brand on the quote, and only that brand's rate is used — set a rate for every brand here."
          flush>
          <div className="flex flex-wrap gap-1.5 border-b border-gray-100 px-5 py-3">
            {brands.map((b) => (
              <button key={b._id} type="button" onClick={() => setActiveBrandId(b._id)}
                className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${String(activeBrandId) === String(b._id) ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                {b.name}
              </button>
            ))}
          </div>
          {activeBrandId && (
            <>
              <div className="flex flex-wrap gap-1.5 px-5 pt-3">
                {[['flat', 'Default'], ['fresh', 'Fresh'], ['regular', 'Regular']].map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setActiveCondition(key)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${activeCondition === key ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="px-5 pt-1.5 text-[11px] text-gray-400">
                {activeCondition === 'flat' ? 'Used when the vendor has not marked a wall Fresh or Regular, or that rate below is blank.'
                  : activeCondition === 'fresh' ? "The vendor's \"Fresh\" wall rate — a blank field here falls back to Default above."
                  : "The vendor's \"Regular\" wall rate — a blank field here falls back to Default above."}
              </p>
              {activeCondition === 'flat' ? (
                <div className="divide-y divide-gray-100">
                  <FinishRow title="Putty" rates={active.putty} onChange={(r) => setBrandEntry(activeBrandId, { putty: r })}
                    packs={active.puttyPacks} onPacks={(p) => setBrandEntry(activeBrandId, { puttyPacks: p })} onSavePacks={() => save()} unit="kg" />
                  <FinishRow title="Primer" rates={active.primer} onChange={(r) => setBrandEntry(activeBrandId, { primer: r })}
                    packs={active.primerPacks} onPacks={(p) => setBrandEntry(activeBrandId, { primerPacks: p })} onSavePacks={() => save()} />
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  <FinishRow title="Putty" rates={active[activeCondition].putty} onChange={(r) => setBrandCondEntry(activeBrandId, activeCondition, { putty: r })}
                    packs={active[activeCondition].puttyPacks} onPacks={(p) => setBrandCondEntry(activeBrandId, activeCondition, { puttyPacks: p })} onSavePacks={() => save()} unit="kg" />
                  <FinishRow title="Primer" rates={active[activeCondition].primer} onChange={(r) => setBrandCondEntry(activeBrandId, activeCondition, { primer: r })}
                    packs={active[activeCondition].primerPacks} onPacks={(p) => setBrandCondEntry(activeBrandId, activeCondition, { primerPacks: p })} onSavePacks={() => save()} />
                </div>
              )}

              {/* Brand-wise custom finishes (e.g. a brand-specific Sealer): added here the same way as Putty/Primer above. */}
              <div className="divide-y divide-gray-100 border-t border-gray-100">
                {(active.customFinishes || []).map((f, idx) => {
                  const rateKey = activeCondition === 'flat' ? 'rate' : activeCondition;
                  return (
                    <div key={f._id || f.localId} className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <Input aria-label="Finish name" value={f.name} onChange={(e) => setCustomFinish(activeBrandId, idx, { name: e.target.value })} placeholder="e.g. Sealer" />
                        <button type="button" onClick={save} disabled={saving} title="Save this finish"
                          className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold text-white transition-all duration-200 active:scale-95 cursor-pointer disabled:opacity-80 disabled:active:scale-100 ${justSaved ? 'bg-emerald-600 shadow-md shadow-emerald-600/25 scale-105' : 'bg-blue-600 hover:bg-blue-700'}`}>
                          {saving ? <FiLoader className="w-3.5 h-3.5 animate-spin" /> : justSaved ? <FiCheck className="w-3.5 h-3.5 animate-bounce" /> : <FiSave className="w-3.5 h-3.5" />}
                          {saving ? 'Saving…' : justSaved ? 'Saved!' : 'Save'}
                        </button>
                        <button type="button" onClick={() => removeCustomFinish(activeBrandId, idx)} className="shrink-0 rounded-lg p-2 text-red-400 hover:bg-red-50" title="Remove this finish">
                          <FiTrash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="-mx-5 mt-1">
                        <FinishRow title={f.name.trim() || 'New finish'} rates={f[rateKey]} onChange={(r) => setCustomFinish(activeBrandId, idx, { [rateKey]: r })}
                          packs={f[rateKey]?.packs} onPacks={(p) => setCustomFinish(activeBrandId, idx, { [rateKey]: { ...f[rateKey], packs: p } })} onSavePacks={() => save()} />
                      </div>
                    </div>
                  );
                })}
                <div className="px-5 py-3">
                  <button type="button" onClick={() => addCustomFinish(activeBrandId)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-bold text-blue-600 hover:bg-blue-50">
                    <FiPlus className="w-3.5 h-3.5" /> Add finish
                  </button>
                </div>
              </div>
            </>
          )}
          <div className="px-5 py-3 flex flex-wrap items-center gap-3">
            <SaveButton saving={saving} saved={justSaved} label="Save brand rates" onClick={save} />
            {justSaved && <span className="inline-flex items-center gap-1 text-[12px] font-bold text-emerald-600 animate-pulse"><FiCheck className="w-3.5 h-3.5" /> Changes saved</span>}
            {saveError && <span className="text-[12px] font-semibold text-red-600">{saveError}</span>}
          </div>
        </Section>
      )}

      <Section title="Seepage & crack seal"
        description="Charged when the vendor marks seepage on a wall and enters the damp patch and the crack-seal area."
        footer={<SaveButton saving={saving} saved={justSaved} label="Save rates" onClick={save} />}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Seepage treatment (price)">
            <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft" value={seepage} onChange={(e) => setSeepage(e.target.value)} />
          </Field>
          <Field label="Seepage labour (inside the price)">
            <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft" value={labourIn.seepage} onChange={(e) => setLabourIn((l) => ({ ...l, seepage: e.target.value }))} />
            <span className={`text-xs ${Number(labourIn.seepage) > Number(seepage) ? 'text-red-600' : 'text-gray-500'}`}>
              {Number(labourIn.seepage) > Number(seepage) ? 'Cannot be more than the price' : `Of ₹${Number(seepage) || 0}: labour ₹${Number(labourIn.seepage) || 0}, rest ₹${Math.round(((Number(seepage) || 0) - (Number(labourIn.seepage) || 0)) * 100) / 100}`}
            </span>
          </Field>
          <span className="hidden sm:block" />
          <Field label="Crack seal: price of one pack">
            <Input type="number" min="0" step="0.5" prefix="₹" value={crack.price} onChange={(e) => setCrack((c) => ({ ...c, price: e.target.value }))} />
          </Field>
          <Field label="One pack covers">
            <Input type="number" min="0" step="0.5" suffix="sq ft" value={crack.coverage} onChange={(e) => setCrack((c) => ({ ...c, coverage: e.target.value }))} />
            <span className="text-xs text-gray-500">{Number(crack.coverage) > 0 ? `Works out to ₹${crackPerSqft} per sq ft` : 'Enter the area one pack covers'}</span>
          </Field>
          <Field label="Crack seal labour (inside the price)">
            <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft" value={labourIn.crack} onChange={(e) => setLabourIn((l) => ({ ...l, crack: e.target.value }))} />
            <span className={`text-xs ${Number(labourIn.crack) > crackPerSqft ? 'text-red-600' : 'text-gray-500'}`}>
              {Number(labourIn.crack) > crackPerSqft ? `Cannot be more than ₹${crackPerSqft} per sq ft` : `Of ₹${crackPerSqft}: labour ₹${Number(labourIn.crack) || 0}, rest ₹${Math.round((crackPerSqft - (Number(labourIn.crack) || 0)) * 100) / 100}`}
            </span>
          </Field>
        </div>
      </Section>
    </div>
  );
};

export default PuttyRatesCard;
