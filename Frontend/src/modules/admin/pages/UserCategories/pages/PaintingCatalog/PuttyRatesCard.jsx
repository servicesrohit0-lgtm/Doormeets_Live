import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';
import { Section, Button, SaveButton, IconButton, Input, Field, CoverageButton, Dialog } from './ratesUi';

const blank = { single: '', double: '', triple: '' };
const four = (r) => (Number(r.triple) || 0) + (Number(r.single) || 0);

const GRID = 'grid grid-cols-2 gap-3 lg:grid-cols-[minmax(9rem,1.2fr)_repeat(3,minmax(0,1fr))_6rem_2rem] lg:items-center';

/** One finish as a table row: its name (fixed for Putty / Primer, editable for added ones), the 1 / 2 / 3 coat rates and its pack coverage. */
const FinishRow = ({ title, rates, onChange, name, onName, onRemove, packs, onPacks, onSavePacks, unit = 'L' }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="px-5 py-3">
      <div className={GRID}>
        <div className="col-span-2 min-w-0 lg:col-span-1">
          {onName
            ? <Input aria-label="Finish name" value={name} onChange={(e) => onName(e.target.value)} placeholder="e.g. Sealer" />
            : <p className="text-[13px] font-semibold text-gray-900">{title}</p>}
        </div>
        {[['single', '1 coat'], ['double', '2 coats'], ['triple', '3 coats']].map(([key, label]) => (
          <div key={key} className="min-w-0">
            <span className="mb-1 block text-[11px] text-gray-500 lg:hidden">{label}</span>
            <Input aria-label={`${title || name} ${label}`} type="number" min="0" step="0.5" prefix="₹" value={rates[key]} onChange={(e) => onChange({ ...rates, [key]: e.target.value })} />
          </div>
        ))}
        <div className="min-w-0">
          <span className="mb-1 block text-[11px] text-gray-500 lg:hidden">4 coats</span>
          <p className="text-[13px] tabular-nums text-gray-500">₹{four(rates)}</p>
        </div>
        <div>{onRemove && <IconButton danger label="Remove finish" onClick={onRemove}><FiTrash2 className="h-4 w-4" /></IconButton>}</div>
      </div>
      <div className="mt-1"><CoverageButton packs={packs} open={open} onClick={() => setOpen((o) => !o)} /></div>
      <div className={open ? 'mt-2' : 'hidden'}><PacksEditor value={packs || []} defaultUnit={unit} onChange={onPacks} onSave={onSavePacks} /></div>
    </div>
  );
};

/**
 * Finish rates (₹ per sq ft of the wall): Putty, Primer and any other finish the admin adds — each priced for
 * 1 / 2 / 3 coats (4 or more = the 3-coat rate + the 1-coat rate for each extra coat) — and seepage treatment + crack seal.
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
  const [adding, setAdding] = useState(false); // the "name this finish" popup
  const [newName, setNewName] = useState('');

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
    }).catch(() => {});
  }, []);

  const confirmAdd = () => {
    const name = newName.trim();
    if (!name) return toast.error('Enter the finish name');
    if (['putty', 'primer'].includes(name.toLowerCase()) || extras.some((x) => x.name.trim().toLowerCase() === name.toLowerCase())) return toast.error('That finish is already in the list');
    setExtras((l) => [...l, { name, single: '0', double: '0', triple: '0', packs: [], isActive: true }]);
    setNewName(''); setAdding(false);
    toast.success(`${name} added. Set its rates and save.`);
  };

  const setExtra = (i, patch) => setExtras((l) => l.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));

  const crackPerSqft = Number(crack.coverage) > 0 ? Math.round(((Number(crack.price) || 0) / Number(crack.coverage)) * 100) / 100 : 0;

  const save = async () => {
    const all = [putty, primer, ...extras.filter((x) => x.name.trim())].flatMap((r) => [r.single, r.double, r.triple]).concat(seepage, crack.price, crack.coverage, labourIn.seepage, labourIn.crack);
    if (all.some((v) => v === '' || Number.isNaN(Number(v)) || Number(v) < 0)) { toast.error('Enter every rate (0 or more)'); return false; }
    if (Number(labourIn.seepage) > Number(seepage)) { toast.error('Seepage labour cannot be more than the seepage price'); return false; }
    if (Number(labourIn.crack) > crackPerSqft) { toast.error(`Crack seal labour cannot be more than its price per sq ft (₹${crackPerSqft})`); return false; }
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
        }))
      });
      if (res.success) {
        setExtras((res.data?.extraFinishes || []).map((f) => ({ _id: f._id, name: f.name, single: String(f.singleRate), double: String(f.doubleRate), triple: String(f.tripleRate), packs: packsToForm(f.packs), isActive: f.isActive !== false })));
        toast.success('Rates and coverage saved');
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

  const closeAdd = () => { setAdding(false); setNewName(''); };

  return (
    <div className="space-y-4">
      <Section title="Finish rates"
        description="Price per sq ft of wall. 4 or more coats = the 3-coat rate + the 1-coat rate for each extra coat."
        action={<Button onClick={() => setAdding(true)}><FiPlus /> Add finish</Button>}
        flush>
        <div className={`${GRID} hidden border-b border-gray-200 bg-gray-50 px-5 py-2 text-[11px] font-medium text-gray-500 lg:grid`}>
          <span>Finish</span><span>1 coat</span><span>2 coats</span><span>3 coats</span><span>4 coats</span><span />
        </div>
        <div className="divide-y divide-gray-100">
          <FinishRow title="Putty" rates={putty} onChange={setPutty} packs={puttyPacks} onPacks={setPuttyPacks} onSavePacks={() => save()} unit="kg" />
          <FinishRow title="Primer" rates={primer} onChange={setPrimer} packs={primerPacks} onPacks={setPrimerPacks} onSavePacks={() => save()} />
          {extras.map((x, i) => (
            <FinishRow key={x._id || i} name={x.name} onName={(v) => setExtra(i, { name: v })}
              rates={x} onChange={(r) => setExtra(i, { single: r.single, double: r.double, triple: r.triple })} packs={x.packs} onPacks={(p) => setExtra(i, { packs: p })} onSavePacks={() => save()}
              onRemove={() => setExtras((l) => l.filter((_, idx) => idx !== i))} />
          ))}
        </div>
      </Section>

      <Section title="Seepage & crack seal"
        description="Charged when the vendor marks seepage on a wall and enters the damp patch and the crack-seal area."
        footer={<SaveButton saving={saving} label="Save rates" onClick={save} />}>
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

      {adding && (
        <Dialog title="Add finish" subtitle="For example Sealer or Texture. Set its rates after adding." onClose={closeAdd}
          footer={<>
            <Button variant="secondary" onClick={closeAdd}>Cancel</Button>
            <Button onClick={confirmAdd}>Add</Button>
          </>}>
          <Input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="Finish name"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmAdd(); } }} />
        </Dialog>
      )}
    </div>
  );
};

export default PuttyRatesCard;
