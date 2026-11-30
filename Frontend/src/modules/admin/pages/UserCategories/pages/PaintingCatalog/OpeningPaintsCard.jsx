import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import PacksEditor, { packsToForm, packsForSave } from './PacksEditor';
import { Section, Button, SaveButton, IconButton, Input, Switch, Coverage, Empty } from './ratesUi';

/**
 * Paints for doors & windows (Enamel, PU, Melamine …), each priced per sq ft.
 *
 * On the quotation the vendor deducts each door / window from the wall and can pick one of these
 * paints for it: that door's / window's area × this rate is added to the quotation as its own line.
 */
const GRID = 'grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_10rem_4.5rem_2rem] md:items-center';

const OpeningPaintsCard = () => {
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => { if (res.success) setRows((res.data?.openingPaints || []).map((a) => ({ ...a, packs: packsToForm(a.packs) }))); })
      .catch(() => toast.error('Could not load door & window paints'));
  }, []);

  const setRow = (i, patch) => setRows((list) => list.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const save = async () => {
    const list = rows.filter((a) => String(a.name || '').trim());
    if (list.some((a) => a.pricePerSqft === '' || Number(a.pricePerSqft) < 0 || Number.isNaN(Number(a.pricePerSqft)))) {
      toast.error('Enter the price per sq ft for every paint');
      return false;
    }
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({
        openingPaints: list.map((a) => ({
          ...(a._id ? { _id: a._id } : {}),
          name: a.name.trim(),
          description: a.description || '',
          pricePerSqft: Number(a.pricePerSqft),
          packs: packsForSave(a.packs),
          isActive: a.isActive !== false
        }))
      });
      if (res.success) {
        setRows((res.data?.openingPaints || []).map((a) => ({ ...a, packs: packsToForm(a.packs) })));
        toast.success('Door & window paints saved');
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
    <Section title="Door & window paints"
      description="The vendor picks one for each door or window; its area × this rate is added to the quotation."
      action={<Button onClick={() => setRows((list) => [...list, { name: '', description: '', pricePerSqft: '', packs: [], isActive: true }])}><FiPlus /> Add paint</Button>}
      footer={<SaveButton saving={saving} onClick={save} />}
      flush>
      {rows.length === 0 ? (
        <Empty title="No paints yet">For example Enamel at ₹30 per sq ft.</Empty>
      ) : (
        <>
          <div className={`${GRID} hidden border-b border-gray-200 bg-gray-50 px-5 py-2 text-[11px] font-medium text-gray-500 md:grid`}>
            <span>Paint</span><span>Short note</span><span>Rate</span><span>Show</span><span />
          </div>
          <div className="divide-y divide-gray-100">
            {rows.map((a, i) => (
              <div key={a._id || i} className="space-y-1 px-5 py-3">
                <div className={GRID}>
                  <Input aria-label="Paint name" value={a.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="e.g. Enamel" />
                  <Input aria-label="Short note" value={a.description || ''} onChange={(e) => setRow(i, { description: e.target.value })} placeholder="Optional" />
                  <Input aria-label="Rate per sq ft" type="number" min="0" step="0.5" prefix="₹" suffix="/ sq ft" value={a.pricePerSqft} onChange={(e) => setRow(i, { pricePerSqft: e.target.value })} placeholder="0" />
                  <Switch checked={a.isActive !== false} onChange={(e) => setRow(i, { isActive: e.target.checked })} />
                  <IconButton danger label="Remove paint" onClick={() => setRows((list) => list.filter((_, idx) => idx !== i))}><FiTrash2 className="h-4 w-4" /></IconButton>
                </div>
                <Coverage packs={a.packs}>
                  <PacksEditor value={a.packs || []} defaultUnit="L" onChange={(packs) => setRow(i, { packs })} onSave={() => save()} />
                </Coverage>
              </div>
            ))}
          </div>
        </>
      )}
    </Section>
  );
};

export default OpeningPaintsCard;
