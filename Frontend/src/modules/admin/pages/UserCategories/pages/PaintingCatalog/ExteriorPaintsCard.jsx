import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import ExteriorColors from './ExteriorColors';
import * as paintingService from '../../../../services/paintingService';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';
import { Section, Button, SaveButton, IconButton, Input, Field, Switch, Coverage, Empty } from './ratesUi';

/**
 * Paint for the OUTSIDE of a building, kept apart from the interior brands: the vendor adds an
 * "Exterior" block to a quotation (front / back / side sizes) and picks one of these paints.
 * Two rates per sq ft: the paint itself, and the painter's labour (charged per coat).
 * Putty and primer outside use the interior rates, so they are not repeated here.
 */
const toForm = (p) => ({
  _id: p._id, name: p.name || '', description: p.description || '',
  ratePerSqft: p.ratePerSqft === undefined ? '' : String(p.ratePerSqft),
  labourRatePerSqft: p.labourRatePerSqft === undefined ? '' : String(p.labourRatePerSqft),
  packs: packsToForm(p.packs), colors: p.colors || [], status: p.status !== false
});

const ExteriorPaintsCard = () => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);

  const load = async () => {
    try {
      const res = await paintingService.getExteriorPaints();
      if (res.success) setRows((res.data || []).map(toForm));
    } catch {
      toast.error('Could not load the exterior paints');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const setRow = (i, patch) => setRows((l) => l.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));

  const save = async (i, changed) => {
    const p = changed || rows[i];
    if (!p.name.trim()) return toast.error('Enter the paint name');
    const rate = Number(p.ratePerSqft);
    const labour = Number(p.labourRatePerSqft);
    if (p.ratePerSqft === '' || Number.isNaN(rate) || rate < 0) return toast.error('Enter the paint rate per sq ft');
    if (p.labourRatePerSqft === '' || Number.isNaN(labour) || labour < 0) return toast.error('Enter the labour rate per sq ft');
    const payload = {
      name: p.name.trim(), description: p.description || '',
      ratePerSqft: rate, labourRatePerSqft: labour, packs: packsForSave(p.packs), colors: p.colors || [], status: p.status !== false
    };
    try {
      setSavingId(p._id || `new-${i}`);
      const res = p._id ? await paintingService.updateExteriorPaint(p._id, payload) : await paintingService.createExteriorPaint(payload);
      if (res.success) { toast.success(`${payload.name} saved`); load(); }
      else toast.error(res.message || 'Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSavingId(null);
    }
  };

  // a colour is saved at once on a paint that already exists; a new paint keeps it until it is saved
  const setColors = (i, colors) => {
    const next = { ...rows[i], colors };
    setRow(i, { colors });
    if (next._id) save(i, next);
    else toast.success('Now save the paint to keep its colours');
  };

  const remove = async (i) => {
    const p = rows[i];
    if (!p._id) return setRows((l) => l.filter((_, idx) => idx !== i));
    if (!window.confirm(`Delete "${p.name}"? Vendors will no longer see it. Quotations already made keep their rates.`)) return;
    try {
      const res = await paintingService.deleteExteriorPaint(p._id);
      if (res.success) { toast.success('Deleted'); load(); } else toast.error(res.message || 'Could not delete');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete');
    }
  };

  return (
    <Section title="Exterior paints"
      description="For the outside of the building, each with its own colours. Putty and primer outside use the interior rates."
      action={<Button onClick={() => setRows((l) => [...l, { name: '', description: '', ratePerSqft: '', labourRatePerSqft: '', packs: [], colors: [], status: true }])}><FiPlus /> Add exterior paint</Button>}
      flush={!loading && rows.length === 0}>
      {loading ? (
        <p className="py-8 text-center text-xs text-gray-400">Loading…</p>
      ) : rows.length === 0 ? (
        <Empty title="No exterior paint yet">Add one with its paint rate and labour rate per sq ft.</Empty>
      ) : (
        <div className="space-y-3">
          {rows.map((p, i) => (
            <article key={p._id || `new-${i}`} className="rounded-lg border border-gray-200">
              <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_10rem_13rem]">
                <Field label="Paint name">
                  <Input value={p.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="e.g. Apex Exterior" />
                </Field>
                <Field label="Short note (optional)">
                  <Input value={p.description} onChange={(e) => setRow(i, { description: e.target.value })} placeholder="e.g. Weather proof" />
                </Field>
                <Field label="Paint rate">
                  <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft" value={p.ratePerSqft} onChange={(e) => setRow(i, { ratePerSqft: e.target.value })} placeholder="0" />
                </Field>
                <Field label="Labour rate">
                  <Input type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft per coat" value={p.labourRatePerSqft} onChange={(e) => setRow(i, { labourRatePerSqft: e.target.value })} placeholder="0" />
                </Field>
              </div>
              <ExteriorColors colors={p.colors} onChange={(colors) => setColors(i, colors)} />
              <div className="flex flex-wrap items-start justify-between gap-3 border-t border-gray-100 px-4 py-2.5">
                <Coverage packs={p.packs} className="min-w-[220px] flex-1 pt-0.5">
                  <PacksEditor value={p.packs} defaultUnit="L" onChange={(packs) => setRow(i, { packs })} />
                </Coverage>
                <div className="flex items-center gap-3">
                  <Switch checked={p.status !== false} onChange={(e) => setRow(i, { status: e.target.checked })} label={p.status !== false ? 'Shown' : 'Hidden'} />
                  <IconButton danger label="Delete paint" onClick={() => remove(i)}><FiTrash2 className="h-4 w-4" /></IconButton>
                  <SaveButton small label="Save" saving={savingId === (p._id || `new-${i}`)} onClick={() => save(i)} />
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </Section>
  );
};

export default ExteriorPaintsCard;
