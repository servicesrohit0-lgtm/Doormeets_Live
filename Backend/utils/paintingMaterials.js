/**
 * Material list of a painting quotation: how many litres of paint, kg of putty / primer ... the job needs.
 *
 * Admin enters, for each material (a paint tier, putty, primer, any other finish, a door / window paint), the
 * area one pack covers: "1 L covers 200 sq ft", "0.5 L covers 100 sq ft", "250 ml covers 50 sq ft" ...
 * (packs: [{ size, unit: L|ml|kg|g, coverageSqft }]). The area a material has to cover (wall area x its coats)
 * comes from the quotation, so:
 *     quantity = area / (sq ft one litre / kg covers)      -- from the largest pack entered
 *     packs    = the cheapest-to-carry mix of the packs entered that covers the area
 */

const UNITS = ['L', 'ml', 'kg', 'g', 'pack'];
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

// litres / kilograms are the base units; ml and g are thousandths of them
const toBase = (size, unit) => (unit === 'ml' || unit === 'g' ? size / 1000 : size);
const baseOf = (unit) => (unit === 'pack' ? 'pack' : unit === 'kg' || unit === 'g' ? 'kg' : 'L');

/** Cleans what the admin form sends. Returns [] for nothing valid. */
const normalizePacks = (input) => {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const p of input.slice(0, 12)) {
    const size = Number(p?.size);
    const coverageSqft = Number(p?.coverageSqft);
    const unit = UNITS.includes(p?.unit) ? p.unit : null;
    if (!unit || !(size > 0) || !(coverageSqft > 0)) continue;
    out.push({ size: round3(size), unit, coverageSqft: round2(coverageSqft) });
  }
  return out;
};

const packLabel = (p) => (p.unit === 'pack' ? (p.size === 1 ? '1 pack' : `${p.size} packs`) : `${p.size} ${p.unit}`);

/** Sizes are shown in the friendliest unit: 0.25 L -> 250 ml. */
const niceLabel = (p) => {
  if (p.unit === 'L' && p.size < 1) return `${round3(p.size * 1000)} ml`;
  if (p.unit === 'kg' && p.size < 1) return `${round3(p.size * 1000)} g`;
  return packLabel(p);
};

/**
 * The packs to buy for `area` sq ft: the mix of the packs the admin entered that covers the area with the LEAST total
 * litres / kg (fewest packs on a tie). e.g. 500 sq ft with 1 L = 300 sq ft and 500 ml = 200 sq ft -> 1 L + 500 ml = 1.5 L.
 * Solved exactly (unbounded knapsack over tenths of a sq ft); a huge area falls back to filling biggest-coverage first.
 */
const choosePacks = (area, packs) => {
  const STEP = 10; // tenths of a sq ft
  const target = Math.ceil(area * STEP - 1e-6);
  const defs = packs.map((p) => ({ p, cov: Math.max(1, Math.floor(p.coverageSqft * STEP + 1e-6)), cost: Math.round(toBase(p.size, p.unit) * 1000000) * 100 + 1 }));
  const counts = defs.map(() => 0);

  if (target <= 3000000) {
    const best = new Float64Array(target + 1); // best[a] = cheapest way to cover a (in tenths of sq ft)
    const pick = new Int16Array(target + 1).fill(-1);
    for (let a = 1; a <= target; a += 1) {
      let b = Infinity; let k = -1;
      for (let d = 0; d < defs.length; d += 1) {
        const c = best[Math.max(0, a - defs[d].cov)] + defs[d].cost;
        if (c < b - 1e-9) { b = c; k = d; }
      }
      best[a] = b; pick[a] = k;
    }
    let a = target;
    while (a > 0) { const k = pick[a]; counts[k] += 1; a = Math.max(0, a - defs[k].cov); }
  } else {
    const order = defs.map((d, i) => i).sort((x, y) => defs[y].cov - defs[x].cov);
    let rem = target;
    order.forEach((idx, n) => {
      const last = n === order.length - 1;
      const c = last ? Math.ceil(rem / defs[idx].cov) : Math.floor(rem / defs[idx].cov);
      counts[idx] += c; rem = Math.max(0, rem - c * defs[idx].cov);
    });
  }
  return defs.map((d, i) => ({ p: d.p, count: counts[i] })).filter((x) => x.count > 0)
    .sort((x, y) => toBase(y.p.size, y.p.unit) - toBase(x.p.size, x.p.unit));
};

/**
 * One material: the area to cover -> the packs to buy and the quantity they add up to.
 * `quantity` is what is bought (the packs' total litres / kg); `exactQuantity` is the bare area / coverage.
 * @param {Object} m { key, group, name, detail, area, packs, unitHint }
 */
const planMaterial = (m) => {
  const area = round2(m.area || 0);
  const packs = normalizePacks(m.packs).sort((a, b) => toBase(b.size, b.unit) - toBase(a.size, a.unit));
  const row = { key: m.key, group: m.group, name: m.name, detail: m.detail || '', areaSqft: area, unit: packs.length ? baseOf(packs[0].unit) : (m.unitHint || 'L'), quantity: null, exactQuantity: null, packs: [], coverageMissing: !packs.length };
  // a paint line of one colour
  if (m.colorName) Object.assign(row, { colorName: m.colorName, colorCode: m.colorCode || '', colorHex: m.colorHex || '' });
  if (!packs.length || !(area > 0)) return row;

  const ref = packs[0]; // the largest pack is the reference for the exact figure
  row.coverageNote = packs.map((p) => `${niceLabel(p)} = ${p.coverageSqft} sq ft`).join(' · ');
  row.exactQuantity = round2(area / (ref.coverageSqft / toBase(ref.size, ref.unit)));

  const mix = choosePacks(area, packs).map(({ p, count }) => ({ label: niceLabel(p), size: p.size, unit: p.unit, count, coverageSqft: round2(p.coverageSqft * count) }));
  row.packs = mix;
  row.quantity = round2(mix.reduce((t, x) => t + x.count * toBase(x.size, x.unit), 0));
  row.coveredSqft = round2(mix.reduce((t, x) => t + x.coverageSqft, 0));
  return row;
};

const GROUP_ORDER = { paint: 1, putty: 2, primer: 3, finish: 4, opening: 5, crackseal: 6 };
const GROUP_LABEL = { paint: 'Paint', putty: 'Putty', primer: 'Primer', finish: 'Other finish', opening: 'Door & window paint', crackseal: 'Crack seal' };

/** buckets: Map/array of { key, group, name, detail, area, packs, unitHint } -> the list the PDF and the screens show. */
const buildMaterialList = (buckets) => {
  const rows = [...(buckets instanceof Map ? buckets.values() : buckets)]
    .filter((b) => (b.area || 0) > 0)
    .map(planMaterial)
    .sort((a, b) => (GROUP_ORDER[a.group] || 9) - (GROUP_ORDER[b.group] || 9) || a.name.localeCompare(b.name))
    .map((r) => ({ ...r, groupLabel: GROUP_LABEL[r.group] || 'Material' }));
  const totals = {};
  rows.forEach((r) => { if (r.quantity != null) totals[r.unit] = round2((totals[r.unit] || 0) + r.quantity); });
  return { rows, totals, generatedAt: new Date().toISOString() };
};

module.exports = { UNITS, normalizePacks, planMaterial, buildMaterialList };
