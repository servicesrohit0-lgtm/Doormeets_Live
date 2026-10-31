const { computeQuotationDetails } = require('./paintingCalculator');
const { computeWallArea } = require('./paintingRoomCalculator');

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const plain = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : doc);

// The area an add-on is charged on: everything that actually gets painted (walls after the door /
// window / cupboard deductions, plus ceilings).
const addOnAreaOf = (quotation) => {
  const p = plain(quotation?.property) || {};
  const total = Number(p.totalPaintableArea);
  if (Number.isFinite(total) && total > 0) return round2(total);
  return round2((Number(p.interiorArea) || 0) + (Number(p.exteriorArea) || 0) + (Number(p.ceilingArea) || 0));
};

// Active add-ons from the rate card, each priced for `area`.
const activeAddOns = (rateCard, area) =>
  (plain(rateCard)?.addOns || [])
    .filter((a) => a.isActive !== false)
    .map((a) => ({
      _id: String(a._id),
      name: a.name,
      description: a.description || '',
      pricePerSqft: Number(a.pricePerSqft) || 0,
      cost: round2((Number(a.pricePerSqft) || 0) * area)
    }));

// Turns the ids the customer ticked into priced selections. Unknown / switched-off ids are ignored,
// so a stale page can never charge for something admin has removed.
const selectAddOns = (rateCard, addOnIds, area) => {
  const wanted = new Set((Array.isArray(addOnIds) ? addOnIds : []).map(String));
  return activeAddOns(rateCard, area)
    .filter((a) => wanted.has(a._id))
    .map((a) => ({ addOnId: a._id, name: a.name, pricePerSqft: a.pricePerSqft, area, cost: a.cost }));
};

// Re-runs the one pricing engine with the vendor's own lines plus the ticked add-ons as extra
// charge lines, so discount, GST and the grand total are still worked out in a single place.
const priceWithAddOns = async (quotation, selected) => {
  const q = plain(quotation);
  const vendorLines = (q.additionalCharges || []).filter((c) => c.kind !== 'ADDON');
  const addOnLines = selected.map((s) => ({
    title: s.name,
    amount: s.cost,
    remarks: `${s.area} sq ft @ ₹${s.pricePerSqft}/sq ft`,
    kind: 'ADDON'
  }));
  return computeQuotationDetails(
    q.property,
    q.products,
    q.labour,
    [...vendorLines, ...addOnLines],
    q.discount || { type: 'NONE', value: 0 },
    q.gst?.gstPercentage,
    q.settingsSnapshot,
    q.calculationVersion || '1.1.0'
  );
};

const count = (list) => (Array.isArray(list) ? list.length : 0);

// "Total size, minus N windows and N doors, = size you pay for" — worked out from the measured walls
// rather than stored, so every screen (customer, admin) shows the same numbers. Returns null for a
// quotation with no measured walls (older quotes priced without a survey).
const buildAreaSummary = (quotation) => {
  const rooms = plain(quotation)?.rooms || [];
  let gross = 0;
  let ceiling = 0;
  const doors = { count: 0, area: 0 };
  const windows = { count: 0, area: 0 };
  const cupboards = { count: 0, area: 0 };
  let hasWalls = false;

  for (const room of rooms) {
    for (const wall of room.walls || []) {
      if (wall.paintingRequired === false) continue;
      hasWalls = true;
      const w = computeWallArea(wall);
      gross += w.gross;
      doors.area += w.doorsArea;
      windows.area += w.windowsArea;
      cupboards.area += w.cupboardsArea;
      doors.count += count(wall.deductions?.doors);
      windows.count += count(wall.deductions?.windows);
      cupboards.count += count(wall.deductions?.cupboards);
    }
    if (room.ceiling?.included && room.ceiling.paintingRequired !== false) {
      ceiling += round2((Number(room.ceiling.length) || 0) * (Number(room.ceiling.width) || 0));
    }
  }
  if (!hasWalls && ceiling === 0) return null;

  const totalArea = round2(gross + ceiling);
  const deduction = round2(doors.area + windows.area + cupboards.area);
  return {
    wallArea: round2(gross),
    ceilingArea: round2(ceiling),
    totalArea,
    doors: { count: doors.count, area: round2(doors.area) },
    windows: { count: windows.count, area: round2(windows.area) },
    cupboards: { count: cupboards.count, area: round2(cupboards.area) },
    deductionArea: deduction,
    netArea: round2(Math.max(0, totalArea - deduction))
  };
};

module.exports = { addOnAreaOf, activeAddOns, selectAddOns, priceWithAddOns, buildAreaSummary };
