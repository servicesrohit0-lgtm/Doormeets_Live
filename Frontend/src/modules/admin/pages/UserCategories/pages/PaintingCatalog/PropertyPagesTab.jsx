import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiSave } from 'react-icons/fi';
import api from '../../../../../../services/api';
import { ServicePageBuilder } from '../ServicesPage';

// Page Design: every property (2BHK, 3BHK ...) is a normal service card for the customer, and its page
// is designed with the very same Page Builder as any other service (Electrician, AC ...).

const PropertyPagesTab = () => {
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState('');
  const [blocks, setBlocks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingBlocks, setLoadingBlocks] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/admin/painting/property-services')
      .then((r) => {
        const list = r.data?.data || [];
        setItems(list);
        if (list[0]) setSelected(String(list[0].serviceId));
      })
      .catch((e) => toast.error(e.response?.data?.message || 'Could not load the properties'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selected) { setBlocks([]); return; }
    setLoadingBlocks(true);
    api.get(`/admin/services/${selected}/page-blocks`)
      .then((r) => setBlocks((r.data?.blocks || []).map((b, i) => ({ ...b, _tempId: b._id || `${Date.now()}_${i}` }))))
      .catch(() => { setBlocks([]); toast.error('Could not load this page'); })
      .finally(() => setLoadingBlocks(false));
  }, [selected]);

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/admin/services/${selected}/page-blocks`, {
        blocks: blocks.map((b, i) => ({ blockType: b.blockType, order: i, isVisible: b.isVisible, data: b.data }))
      });
      toast.success('Page saved');
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not save the page');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-10 text-center text-sm text-gray-400">Loading…</div>;
  if (items.length === 0) {
    return (
      <div className="bg-white border border-gray-200 rounded-2xl p-8 text-center text-sm text-gray-500">
        No property yet. Add a painting category and assign properties to it in the Categories step first.
      </div>
    );
  }

  const current = items.find((i) => String(i.serviceId) === selected);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-gray-200 rounded-2xl p-4 flex items-end justify-between gap-3 flex-wrap">
        <div className="min-w-[240px]">
          <label className="block text-xs font-semibold text-gray-500 mb-1">Property page</label>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {items.map((i) => (
              <option key={i.serviceId} value={i.serviceId}>{i.name} — {i.categoryTitle}{i.status !== 'PUBLISHED' ? ' (not published)' : ''}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving || loadingBlocks}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
        >
          <FiSave /> {saving ? 'Saving…' : 'Save page'}
        </button>
      </div>
      <p className="text-xs text-gray-500">
        {current?.name} shows to customers as a normal service card in {current?.categoryTitle}. Design what opens after they tap it, the same way as any other service.
      </p>
      <div className="bg-white border border-gray-200 rounded-2xl p-4">
        {loadingBlocks ? <div className="p-8 text-center text-sm text-gray-400">Loading page…</div> : <ServicePageBuilder blocks={blocks} setBlocks={setBlocks} />}
      </div>
    </div>
  );
};

export default PropertyPagesTab;
