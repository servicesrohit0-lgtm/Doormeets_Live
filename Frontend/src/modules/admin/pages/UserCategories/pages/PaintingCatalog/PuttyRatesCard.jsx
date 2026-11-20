import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiSave, FiPlus, FiTrash2 } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';

const Rate = ({ label, value, onChange }) => (
  <label className="block">
    <span className="block text-[11px] font-bold text-gray-500 mb-1">{label}</span>
    <div className="relative w-44"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
      <input type="number" min="0" step="0.5" value={value} onChange={(e) => onChange(e.target.value)} className="w-full border border-gray-200 rounded-xl pl-7 pr-12 py-2.5 text-sm outline-none focus:border-blue-500" />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-gray-400">/ sq ft</span></div>
  </label>
);

const blank = { single: '', double: '', triple: '' };
const four = (r) => (Number(r.triple) || 0) + (Number(r.single) || 0);

/** One finish: its name (fixed for Putty / Primer, editable for the ones the admin adds) and its 1 / 2 / 3 hath rates. */
const FinishBlock = ({ title, note, rates, onChange, name, onName, onRemove, packs, onPacks, onSavePacks, unit = 'L' }) => (
  <div className="border-t border-gray-100 first:border-t-0 pt-4 first:pt-0">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        {onName ? (
          <input value={name} onChange={(e) => onName(e.target.value)} placeholder="Finish name, e.g. Sealer"
            className="w-full max-w-xs border border-gray-200 rounded-xl px-3.5 py-2 text-sm font-bold outline-none focus:border-blue-500" />
        ) : (
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
        )}
        <p className="text-xs text-gray-400 mt-1">{note} 4 or more hath = the 3-hath rate + the 1-hath rate for every hath beyond the third (4 hath now = ₹{four(rates)}/sq ft).</p>
      </div>
      {onRemove && <button type="button" onClick={onRemove} className="p-2 rounded-lg text-red-400 hover:bg-red-50 shrink-0" title="Remove"><FiTrash2 className="w-4 h-4" /></button>}
    </div>
    <div className="flex flex-wrap items-end gap-4 mt-3">
      <Rate label="Single hath (1 coat)" value={rates.single} onChange={(v) => onChange({ ...rates, single: v })} />
      <Rate label="Double hath (2 coats)" value={rates.double} onChange={(v) => onChange({ ...rates, double: v })} />
      <Rate label="Triple hath (3 coats)" value={rates.triple} onChange={(v) => onChange({ ...rates, triple: v })} />
    </div>
    <div className="mt-3"><PacksEditor value={packs || []} defaultUnit={unit} onChange={onPacks} onSave={onSavePacks} /></div>
  </div>
);

/**
 * Finish rates (₹ per sq ft of the wall): Putty, Primer and any other finish the admin adds — each priced for
 * 1 / 2 / 3 hath (4 or more = the 3-hath rate + the 1-hath rate for each extra hath) — and seepage treatment.
 * The vendor picks the hath of each finish per wall with + / −.
 */
const PuttyRatesCard = () => {
  const [putty, setPutty] = useState(blank);
  const [primer, setPrimer] = useState(blank);
  const [puttyPacks, setPuttyPacks] = useState([]);
  const [primerPacks, setPrimerPacks] = useState([]);
  const [extras, setExtras] = useState([]); // { _id?, name, single, double, triple, packs, isActive }
  const [seepage, setSeepage] = useState('');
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

  const save = async () => {
    const all = [putty, primer, ...extras.filter((x) => x.name.trim())].flatMap((r) => [r.single, r.double, r.triple]).concat(seepage);
    if (all.some((v) => v === '' || Number.isNaN(Number(v)) || Number(v) < 0)) { toast.error('Enter every rate (0 or more)'); return false; }
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({
        puttySingleRate: Number(putty.single), puttyDoubleRate: Number(putty.double), puttyTripleRate: Number(putty.triple),
        primerSingleRate: Number(primer.single), primerDoubleRate: Number(primer.double), primerTripleRate: Number(primer.triple),
        seepageRatePerSqft: Number(seepage),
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

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-gray-900">Finish rates</h3>
          <p className="text-xs text-gray-400 mt-0.5">Putty, Primer and any other finish you add here. The vendor picks how many hath of each a wall gets (with + / −); wall area × the rate is added to the quotation as its own line.</p>
        </div>
        <button type="button" onClick={() => setAdding(true)}
          className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"><FiPlus /> Add finish</button>
      </div>

      <FinishBlock title="Putty" note="Put on each wall before paint." rates={putty} onChange={setPutty} packs={puttyPacks} onPacks={setPuttyPacks} onSavePacks={() => save()} unit="kg" />
      <FinishBlock title="Primer" note="First coat under the paint." rates={primer} onChange={setPrimer} packs={primerPacks} onPacks={setPrimerPacks} onSavePacks={() => save()} />
      {extras.map((x, i) => (
        <FinishBlock key={x._id || i} name={x.name} onName={(v) => setExtra(i, { name: v })} note="Another finish the vendor can add on a wall."
          rates={x} onChange={(r) => setExtra(i, { single: r.single, double: r.double, triple: r.triple })} packs={x.packs} onPacks={(p) => setExtra(i, { packs: p })} onSavePacks={() => save()}
          onRemove={() => setExtras((l) => l.filter((_, idx) => idx !== i))} />
      ))}

      <div className="border-t border-gray-100 pt-4">
        <h3 className="text-base font-bold text-gray-900">Seepage</h3>
        <p className="text-xs text-gray-400 mt-0.5">Charged on the width × height the vendor enters for each damp patch.</p>
        <div className="flex flex-wrap items-end gap-4 mt-3">
          <Rate label="Seepage treatment" value={seepage} onChange={setSeepage} />
        </div>
      </div>

      {adding && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) { setAdding(false); setNewName(''); } }}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold text-gray-900">Add finish</h3>
              <p className="text-xs text-gray-400 mt-0.5">Name it (for example Sealer or Texture). Then set its single, double and triple hath rates.</p>
            </div>
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="Finish name"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmAdd(); } }}
              className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setAdding(false); setNewName(''); }} className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50">Cancel</button>
              <button type="button" onClick={confirmAdd} className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold">Add</button>
            </div>
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button onClick={save} disabled={saving} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60"><FiSave /> {saving ? 'Saving…' : 'Save rates'}</button>
      </div>
    </div>
  );
};

export default PuttyRatesCard;
