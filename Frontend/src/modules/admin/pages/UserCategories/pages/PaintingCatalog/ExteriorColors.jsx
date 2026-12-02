import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiEdit2, FiTrash2, FiUpload } from 'react-icons/fi';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';
import { Button, IconButton, Input, Field, Switch, Dialog } from './ratesUi';

/**
 * The colours of one exterior paint: what the vendor can pick for each side of the building. A shade has
 * a name, a code, a swatch colour and / or a photo, and an extra ₹ per sq ft (0 for ordinary shades).
 */

const empty = () => ({ name: '', code: '', hex: '', image: '', ratePerSqft: '', status: true });
const look = (c) => (c.image ? { backgroundImage: `url(${c.image})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: c.hex || '#e5e7eb' });

const ColourDialog = ({ colour, taken, onClose, onDone }) => {
  const [f, setF] = useState({ ...colour, ratePerSqft: colour.ratePerSqft === '' ? '' : String(colour.ratePerSqft ?? '') });
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(''); // red toasts are hidden in this app
  const set = (key) => (e) => setF((x) => ({ ...x, [key]: e.target.value }));

  const upload = async (file) => {
    if (!file) return;
    try {
      setUploading(true);
      const url = await uploadToCloudinary(file, 'painting_colors');
      setF((x) => ({ ...x, image: url }));
    } catch {
      toast.error('Could not upload the image');
      setError('Could not upload the image');
    } finally {
      setUploading(false);
    }
  };

  const done = () => {
    const name = f.name.trim();
    const code = f.code.trim();
    const extra = Number(f.ratePerSqft || 0);
    if (!name) return setError('Enter the colour name');
    if (!code) return setError('Enter the colour code');
    if (taken.includes(code.toLowerCase())) return setError('That colour code is already added to this paint');
    if (!(extra >= 0)) return setError('The extra rate must be 0 or more');
    return onDone({ ...f, name, code, hex: f.hex.trim(), ratePerSqft: extra });
  };

  return (
    <Dialog title={colour.name ? 'Edit colour' : 'Add colour'} subtitle="The vendor can pick it for each side of the exterior." onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={done} disabled={uploading}>{colour.name ? 'Save colour' : 'Add colour'}</Button>
      </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Colour name"><Input autoFocus value={f.name} onChange={set('name')} placeholder="e.g. Terracotta" maxLength={80} /></Field>
          <Field label="Colour code"><Input value={f.code} onChange={set('code')} placeholder="e.g. 8062" maxLength={40} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-600">Swatch colour</p>
            <div className="flex items-center gap-2">
              <input type="color" aria-label="Pick the swatch colour" value={/^#[0-9a-f]{6}$/i.test(f.hex) ? f.hex : '#cccccc'} onChange={set('hex')} className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-gray-300 bg-white p-1" />
              <Input aria-label="Swatch hex code" value={f.hex} onChange={set('hex')} placeholder="#B55A30" maxLength={9} />
            </div>
          </div>
          <Field label="Extra ₹ per sq ft">
            <Input type="number" min="0" step="0.5" prefix="₹" value={f.ratePerSqft} onChange={set('ratePerSqft')} placeholder="0" />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 text-xs font-medium text-gray-600 hover:bg-gray-50">
            {f.image ? <span className="h-6 w-6 rounded" style={look(f)} /> : <FiUpload />}
            {uploading ? 'Uploading…' : f.image ? 'Change photo' : 'Add photo (optional)'}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
          {f.image && <Button variant="link" small onClick={() => setF((x) => ({ ...x, image: '' }))}>Remove photo</Button>}
          <span className="ml-auto"><Switch checked={f.status !== false} onChange={(e) => setF((x) => ({ ...x, status: e.target.checked }))} label="Show to vendors" /></span>
        </div>
      </div>
    </Dialog>
  );
};

const ExteriorColors = ({ colors = [], onChange }) => {
  const [editing, setEditing] = useState(null); // { index (-1 = new), colour }

  const remove = (index) => {
    if (window.confirm(`Remove "${colors[index].name}"? Quotations that already used it keep it.`)) onChange(colors.filter((_, i) => i !== index));
  };
  const done = (colour) => {
    onChange(editing.index < 0 ? [...colors, colour] : colors.map((c, i) => (i === editing.index ? colour : c)));
    setEditing(null);
  };

  return (
    <div className="border-t border-gray-100 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-gray-700">Colours <span className="font-normal text-gray-400">· {colors.length}</span></p>
        <Button variant="link" small onClick={() => setEditing({ index: -1, colour: empty() })}><FiPlus /> Add colour</Button>
      </div>
      {colors.length === 0 ? (
        <p className="mt-1 text-xs text-gray-400">No colours yet. Without colours the vendor is not asked for one.</p>
      ) : (
        <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {colors.map((c, i) => (
            <li key={c._id || `${c.code}-${i}`} className={`flex items-center gap-3 rounded-lg border border-gray-200 p-2 ${c.status === false ? 'opacity-60' : ''}`}>
              <span className="h-10 w-10 shrink-0 rounded-md border border-black/10" style={look(c)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-gray-900">{c.name}</span>
                <span className="block truncate text-[11px] text-gray-500">{c.code} · {Number(c.ratePerSqft) > 0 ? `+₹${c.ratePerSqft}/sq ft` : 'No extra charge'}{c.status === false ? ' · Hidden' : ''}</span>
              </span>
              <IconButton label={`Edit ${c.name}`} onClick={() => setEditing({ index: i, colour: c })}><FiEdit2 className="h-3.5 w-3.5" /></IconButton>
              <IconButton danger label={`Remove ${c.name}`} onClick={() => remove(i)}><FiTrash2 className="h-3.5 w-3.5" /></IconButton>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <ColourDialog colour={editing.colour} onClose={() => setEditing(null)} onDone={done}
          taken={colors.filter((_, i) => i !== editing.index).map((c) => String(c.code).toLowerCase())} />
      )}
    </div>
  );
};

export default ExteriorColors;
