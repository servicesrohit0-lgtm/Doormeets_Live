/**
 * A painting quotation's rooms as an Interior and an Exterior section, and what each room's amount is made
 * of. Shared by the customer's bill and the vendor's review step. Amounts are the server's (room.cost).
 */

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// what a room's amount is made of (room.cost); labour is shown as one line
const COST_LABELS = [
  ['paint', 'Paint'], ['colour', 'Colour'], ['putty', 'Putty'], ['primer', 'Primer'], ['finishes', 'Other finishes'],
  ['openings', 'Doors & windows paint'], ['waterproofing', 'Waterproofing'], ['seepage', 'Seepage treatment'], ['crackSeal', 'Crack seal']
];
const LABOUR_KEYS = ['labourPaint', 'labourPutty', 'labourPrimer', 'labourSeepage', 'labourCrackSeal'];

export const roomCostLines = (room) => {
  const cost = room?.cost || {};
  const labour = r2(LABOUR_KEYS.reduce((t, k) => t + (Number(cost[k]) || 0), 0));
  return [...COST_LABELS.map(([key, label]) => [label, r2(cost[key])]), ['Labour', labour]].filter(([, v]) => v > 0);
};

// only rooms the painter actually measured are part of the job (the form pre-fills every room of the property)
const isMeasured = (r) => Number(r.pricing?.area) > 0 || Number(r.sqft) > 0
  || (r.walls || []).some((w) => w.paintingRequired !== false && (Number(w.netArea) > 0 || (Number(w.width) > 0 && Number(w.height) > 0)))
  || (r.ceiling?.included && Number(r.ceiling.length) > 0 && Number(r.ceiling.width) > 0);

/** [{ title: 'Interior' | 'Exterior', rooms, area, total }] — only the sections that have measured rooms. */
export const paintSections = (rooms) => {
  const measured = (rooms || []).filter(isMeasured);
  const outside = (r) => r.blockType === 'EXTERIOR' || r.scope === 'EXTERIOR';
  return [['Interior', measured.filter((r) => !outside(r))], ['Exterior', measured.filter(outside)]]
    .filter(([, list]) => list.length)
    .map(([title, list]) => ({
      title,
      rooms: list,
      area: r2(list.reduce((t, r) => t + (Number(r.pricing?.area || r.sqft) || 0), 0)),
      total: r2(list.reduce((t, r) => t + (Number(r.cost?.total) || 0), 0))
    }));
};
