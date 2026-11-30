import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import { Section, Button, IconButton, Input, Switch } from './ratesUi';

/**
 * The main category of a painting quotation: how the paint goes on the wall — Roller, Spray, Brush …
 * The vendor picks ONE for the whole quotation, and then only sees the brands marked for it.
 * The labour rate is not here: it is per brand (each brand's own labour section).
 *
 * `onChange` lets the brand form reload the list right after a method is added or removed.
 */
const ApplicationMethodsCard = ({ onChange }) => {
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const res = await paintingService.getApplicationMethods();
      if (res.success) setRows(res.data || []);
    } catch {
      toast.error('Could not load the application methods');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const done = (msg) => { toast.success(msg); load(); onChange?.(); };

  const add = async () => {
    const n = name.trim();
    if (!n) return;
    try {
      setBusy(true);
      const res = await paintingService.createApplicationMethod({ name: n });
      if (res.success) { setName(''); done(`${n} added`); } else toast.error(res.message || 'Could not add');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not add');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (m) => {
    try {
      const res = await paintingService.updateApplicationMethod(m._id, { status: !m.status });
      if (res.success) setRows((l) => l.map((x) => (x._id === m._id ? { ...x, status: !m.status } : x)));
      else toast.error(res.message || 'Could not change');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not change');
    }
  };

  const remove = async (m) => {
    if (!window.confirm(`Delete "${m.name}"? It will be removed from every brand, and vendors can no longer pick it.`)) return;
    try {
      const res = await paintingService.deleteApplicationMethod(m._id);
      if (res.success) done(`${m.name} deleted`); else toast.error(res.message || 'Could not delete');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete');
    }
  };

  return (
    <Section title="Application methods"
      description="How the paint goes on. The vendor picks one per quotation and sees only the brands allowed for it."
      action={(
        <div className="flex items-center gap-2">
          <Input aria-label="New application method" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
            placeholder="e.g. Roller" className="w-44" />
          <Button variant="secondary" onClick={add} disabled={busy || !name.trim()}><FiPlus /> Add</Button>
        </div>
      )}>
      {loading ? (
        <p className="py-2 text-center text-xs text-gray-400">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-2 text-center text-xs text-gray-500">Nothing added yet. Add “Roller” and “Spray” to start.</p>
      ) : (
        <div className="flex flex-wrap gap-3">
          {rows.map((m) => (
            <div key={m._id} className={`flex items-center gap-4 rounded-lg border border-gray-200 py-1.5 pl-3.5 pr-1.5 ${m.status ? '' : 'bg-gray-50'}`}>
              <span className={`min-w-[56px] text-[13px] font-semibold ${m.status ? 'text-gray-900' : 'text-gray-400'}`}>{m.name}</span>
              <Switch checked={!!m.status} onChange={() => toggle(m)} />
              <IconButton danger label={`Delete ${m.name}`} onClick={() => remove(m)}><FiTrash2 className="h-4 w-4" /></IconButton>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
};

export default ApplicationMethodsCard;
