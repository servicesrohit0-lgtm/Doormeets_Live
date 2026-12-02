import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiDownload, FiPackage, FiLoader } from 'react-icons/fi';
import { downloadMaterialListPdf } from '../../utils/materialListPdf';

/**
 * Material list of a painting quotation (litres of paint, kg of putty / primer ... ) with a PDF download.
 * Shared by the admin and vendor screens; the customer is never shown it. `materialList` is what the server stored on the quotation.
 */
const MaterialList = ({ materialList, meta = {}, fileName = 'material-list', className = '' }) => {
  const [busy, setBusy] = useState(false);
  const rows = materialList?.rows || [];
  if (!rows.length) return null;
  const totals = Object.entries(materialList.totals || {});

  const download = async () => {
    if (busy) return;
    setBusy(true);
    try { await downloadMaterialListPdf(materialList, meta, fileName); }
    catch { toast.error('Could not create the PDF'); }
    finally { setBusy(false); }
  };

  let last = '';
  return (
    <section className={`bg-white rounded-2xl border border-gray-200 p-4 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900"><FiPackage /> Material list</h2>
          <p className="text-[11px] text-gray-400 mt-0.5">What this job needs: litres of paint, kg of putty and primer, and the packs to buy.</p>
        </div>
        <button type="button" onClick={download} disabled={busy}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-xs font-bold text-white hover:bg-black disabled:opacity-60">
          {busy ? <FiLoader className="animate-spin" /> : <FiDownload />} PDF
        </button>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] font-bold uppercase tracking-wide text-gray-400">
              <th className="py-1.5 pr-3">Material</th><th className="py-1.5 pr-3 text-right">Area</th><th className="py-1.5 pr-3 text-right">Quantity</th><th className="py-1.5">Packs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const head = r.groupLabel !== last;
              last = r.groupLabel;
              return (
                <React.Fragment key={r.key}>
                  {head && <tr><td colSpan={4} className="pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wide text-gray-400">{r.groupLabel}</td></tr>}
                  <tr className="border-t border-gray-100 align-top">
                    <td className="py-2 pr-3"><span className="flex items-center gap-1.5 font-semibold text-gray-900">{r.colorHex && <span className="h-3 w-3 shrink-0 rounded-sm border border-black/15" style={{ background: r.colorHex }} />}{r.name}</span><span className="block text-[10px] text-gray-400">{[r.detail, r.coverageNote].filter(Boolean).join(' · ')}</span></td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-gray-600">{r.areaSqft} sq ft</td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap font-bold text-gray-900">{r.quantity == null ? '—' : `${r.quantity} ${r.unit}`}</td>
                    <td className="py-2 text-gray-600">{r.coverageMissing ? <span className="text-amber-600">Coverage not set</span> : (r.packs || []).map((p) => `${p.count} × ${p.label}`).join(' + ') || '—'}</td>
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {totals.length > 0 && (
        <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs font-bold text-gray-800">
          Total: {totals.map(([u, v]) => `${v} ${u === 'L' ? 'litres' : u === 'pack' ? (v === 1 ? 'pack' : 'packs') : 'kg'}`).join(' · ')}
        </p>
      )}
    </section>
  );
};

export default MaterialList;
