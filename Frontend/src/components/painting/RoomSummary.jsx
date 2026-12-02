import React from 'react';

/**
 * One room of a painting quotation: what it costs (paint, putty, primer, finishes, colour, doors & windows, seepage,
 * crack seal) and the material it needs (litres of paint, kg of putty ...). `room` is the room as the server priced it
 * (room.cost and room.materialList). Shared by the vendor, admin and customer screens.
 */
const LABELS = {
  paint: 'Paint', putty: 'Putty', primer: 'Primer', finishes: 'Other finishes', colour: 'Colour', openings: 'Doors & windows',
  waterproofing: 'Waterproofing', seepage: 'Seepage', crackSeal: 'Crack seal',
  // labour: area x coats x the admin's rate (this part is the vendor's earning)
  labourPaint: 'Labour – paint', labourPutty: 'Labour – putty', labourPrimer: 'Labour – primer',
  labourSeepage: 'Labour – seepage', labourCrackSeal: 'Labour – crack seal'
};
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const unitText = (u, v) => (u === 'pack' ? (v === 1 ? 'pack' : 'packs') : u);

const LABOUR_KEYS = ['labourPaint', 'labourPutty', 'labourPrimer', 'labourSeepage', 'labourCrackSeal'];

/** `combineLabour` shows putty, primer and paint labour as one "Labour charge" line (the vendor's view). */
const RoomSummary = ({ room, className = '', combineLabour = false }) => {
  const cost = room?.cost;
  const rows = room?.materialList?.rows || [];
  if (!cost && !rows.length) return null;
  const lines = Object.keys(LABELS).filter((k) => Number(cost?.[k]) > 0 && !(combineLabour && LABOUR_KEYS.includes(k)));
  const labour = combineLabour ? Math.round(LABOUR_KEYS.reduce((t, k) => t + (Number(cost?.[k]) || 0), 0) * 100) / 100 : 0;

  return (
    <div className={`grid gap-3 sm:grid-cols-2 ${className}`}>
      {cost && (
        <div className="rounded-xl border border-gray-100 bg-white p-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Room cost</p>
          <ul className="mt-1.5 space-y-1">
            {lines.map((k) => (
              <li key={k} className="flex justify-between gap-3 text-xs text-gray-600"><span>{LABELS[k]}</span><span className="font-semibold text-gray-900">{inr(cost[k])}</span></li>
            ))}
            {labour > 0 && (
              <li className="flex justify-between gap-3 text-xs text-gray-600"><span>Labour charge</span><span className="font-semibold text-gray-900">{inr(labour)}</span></li>
            )}
          </ul>
          <p className="mt-2 flex justify-between border-t border-gray-100 pt-2 text-sm font-extrabold text-gray-900"><span>Room total</span><span>{inr(cost.total)}</span></p>
        </div>
      )}
      {rows.length > 0 && (
        <div className="rounded-xl border border-gray-100 bg-white p-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Material for this room</p>
          <ul className="mt-1.5 space-y-1.5">
            {rows.map((r) => (
              <li key={r.key} className="text-xs text-gray-600">
                <span className="flex justify-between gap-3"><span className="font-semibold text-gray-800">{r.name}</span>
                  <span className="font-bold text-gray-900">{r.quantity == null ? <span className="text-amber-600">coverage not set</span> : `${r.quantity} ${unitText(r.unit, r.quantity)}`}</span></span>
                <span className="block text-[10px] text-gray-400">{r.areaSqft} sq ft{r.packs?.length ? ` · ${r.packs.map((p) => `${p.count} × ${p.label}`).join(' + ')}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default RoomSummary;
