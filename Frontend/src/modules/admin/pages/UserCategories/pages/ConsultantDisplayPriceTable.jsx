import React from 'react';
import { FiEdit2, FiTrash2, FiPlus } from 'react-icons/fi';

// One flat list of the display-only prices of an IMAGE_CONSULTANT category — the complete set
// ("category price") and every product, as a default row plus one row per zone override. Shown in
// the service wizard's Pricing Matrix step under the consultation-fee rows; add/edit reuse the same
// "Add Pricing configuration" modal (ServicesPage.jsx), this component only lists and reports clicks.
//
// row: { target: 'set' | productId, name, zoneId: string|null, price, mrp, isActive }

export const buildDisplayRows = (page, products = []) => {
  const rows = [];
  const push = (target, name, defPrice, defMrp, zoneRows) => {
    if (defPrice > 0) rows.push({ target, name, zoneId: null, price: defPrice, mrp: defMrp || 0, isActive: true });
    (zoneRows || []).forEach((r) => rows.push({ target, name, zoneId: String(r.zoneId), price: r.price || 0, mrp: r.mrp || 0, isActive: r.isActive !== false }));
  };
  push('set', page?.setTitle ? `${page.setTitle} (Category)` : 'Category (complete set)', page?.setPrice || 0, page?.setMrp || 0, page?.setZonePrices);
  products.forEach((p) => push(String(p._id), p.name, p.price || 0, p.mrp || 0, p.zonePrices));
  return rows;
};

const ConsultantDisplayPriceTable = ({ rows, zones = [], onAdd, onEdit, onDelete }) => {
  const zoneName = (id) => (id ? (zones.find((z) => String(z._id || z.id) === String(id))?.name || 'Zone') : 'Global (All Zones)');
  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
      <div className="p-3 bg-gray-50 border-b border-gray-200 flex justify-between items-center">
        <span className="text-xs font-extrabold text-gray-600 uppercase tracking-wider">Category &amp; Product Prices <span className="normal-case font-semibold text-gray-400">(display only)</span></span>
        <button type="button" onClick={onAdd} className="px-2.5 py-1 bg-blue-600 text-white rounded text-xs font-bold hover:bg-blue-700 flex items-center gap-1">
          <FiPlus /> Add Price
        </button>
      </div>
      <div className="overflow-x-auto max-h-64 overflow-y-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-gray-50/50 border-b border-gray-150">
              <th className="p-2.5 font-bold text-gray-600">Item</th>
              <th className="p-2.5 font-bold text-gray-600">Zone / Region</th>
              <th className="p-2.5 font-bold text-gray-600">Price</th>
              <th className="p-2.5 font-bold text-gray-600">M.R.P.</th>
              <th className="p-2.5 font-bold text-gray-600">Status</th>
              <th className="p-2.5 font-bold text-gray-600 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.target}:${r.zoneId || 'global'}`} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                <td className="p-2.5 font-semibold text-gray-800">{r.name}</td>
                <td className="p-2.5">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${r.zoneId ? 'bg-purple-100 text-purple-700 border border-purple-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}`}>
                    {zoneName(r.zoneId)}
                  </span>
                </td>
                <td className="p-2.5 font-bold text-gray-800">₹{Number(r.price).toLocaleString('en-IN')}</td>
                <td className="p-2.5 text-gray-500">{r.mrp > 0 ? `₹${Number(r.mrp).toLocaleString('en-IN')}` : '—'}</td>
                <td className="p-2.5">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-500'}`}>
                    {r.isActive ? 'Visible' : 'Hidden'}
                  </span>
                </td>
                <td className="p-2.5 text-right whitespace-nowrap">
                  <button type="button" onClick={() => onEdit(r)} className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded" title="Edit"><FiEdit2 className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => onDelete(r)} className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Remove"><FiTrash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="p-5 text-center text-gray-400">No category or product prices yet — click “Add Price”.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default ConsultantDisplayPriceTable;
