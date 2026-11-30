import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import { Section, Button, SaveButton, IconButton, Input, Switch, Empty } from './ratesUi';

/**
 * Add-ons the vendor can put on a quotation at the end (Masking, Scaffolding ...). Admin sets each price:
 * "Fixed" = price x the quantity the vendor enters; "Per sq ft" = price x the quotation painted area.
 */
const GRID = 'grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_8rem_12rem_4.5rem_2rem] md:items-center';

const VendorAddOnsCard = () => {
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    paintingService.getRateCard()
      .then((res) => { if (res.success) setRows((res.data?.vendorAddOns || []).map((a) => ({ ...a }))); })
      .catch(() => toast.error('Could not load the add-ons'));
  }, []);

  const setRow = (i, patch) => setRows((list) => list.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const save = async () => {
    const list = rows.filter((a) => String(a.name || '').trim());
    if (list.some((a) => a.price === '' || Number(a.price) < 0 || Number.isNaN(Number(a.price)))) return toast.error('Enter the price for every add-on');
    try {
      setSaving(true);
      const res = await paintingService.updateRateCard({
        vendorAddOns: list.map((a) => ({
          ...(a._id ? { _id: a._id } : {}),
          name: a.name.trim(), description: a.description || '', price: Number(a.price), unit: a.unit === 'PER_SQFT' ? 'PER_SQFT' : 'FIXED', isActive: a.isActive !== false
        }))
      });
      if (res.success) { setRows((res.data?.vendorAddOns || []).map((a) => ({ ...a }))); toast.success('Add-ons saved'); }
      else toast.error(res.message || 'Could not save');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Vendor add-ons"
      description="Extras the vendor can tick at the end of a quotation, charged at the price set here."
      action={<Button onClick={() => setRows((l) => [...l, { name: '', description: '', price: '', unit: 'FIXED', isActive: true }])}><FiPlus /> Add add-on</Button>}
      footer={<SaveButton saving={saving} onClick={save} />}
      flush>
      {rows.length === 0 ? (
        <Empty title="No add-ons yet">For example Masking at a fixed ₹150.</Empty>
      ) : (
        <>
          <div className={`${GRID} hidden border-b border-gray-200 bg-gray-50 px-5 py-2 text-[11px] font-medium text-gray-500 md:grid`}>
            <span>Add-on</span><span>Short note</span><span>Price</span><span>Charged</span><span>Show</span><span />
          </div>
          <div className="divide-y divide-gray-100">
            {rows.map((a, i) => (
              <div key={a._id || i} className={`${GRID} px-5 py-3`}>
                <Input aria-label="Add-on name" value={a.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="e.g. Masking" />
                <Input aria-label="Short note" value={a.description || ''} onChange={(e) => setRow(i, { description: e.target.value })} placeholder="Optional" />
                <Input aria-label="Price" type="number" min="0" step="0.5" prefix="₹" value={a.price} onChange={(e) => setRow(i, { price: e.target.value })} placeholder="0" />
                <select aria-label="How it is charged" value={a.unit || 'FIXED'} onChange={(e) => setRow(i, { unit: e.target.value })} className="h-9 min-w-0 rounded-lg border border-gray-300 bg-white px-2.5 text-[13px] text-gray-900 outline-none focus:border-blue-600">
                  <option value="FIXED">Fixed × quantity</option>
                  <option value="PER_SQFT">Per sq ft of area</option>
                </select>
                <Switch checked={a.isActive !== false} onChange={(e) => setRow(i, { isActive: e.target.checked })} />
                <IconButton danger label="Remove add-on" onClick={() => setRows((l) => l.filter((_, idx) => idx !== i))}><FiTrash2 className="h-4 w-4" /></IconButton>
              </div>
            ))}
          </div>
        </>
      )}
    </Section>
  );
};

export default VendorAddOnsCard;
