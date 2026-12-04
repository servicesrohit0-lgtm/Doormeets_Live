const PaintBrand = require('../models/PaintBrand');
const PaintColor = require('../models/PaintColor');
const PaintApplicationMethod = require('../models/PaintApplicationMethod');
const { findExteriorPaints } = require('./paintingExterior');
const { computeWallArea } = require('./paintingRoomCalculator');
const { buildMaterialList } = require('./paintingMaterials');

/**
 * Room-by-room painting estimate priced the simple way:
 *
 *     painted area (sq ft)  x  the rate of the brand + tier the vendor picked for that room
 *
 * Admin sets one number per brand tier (the PAINT, per sq ft), plus the few extras on the rate card
 * (waterproofing per sq ft, one delivery charge, GST). There is no litre / coverage / pack-size maths
 * any more.
 *
 * LABOUR is its own set of lines, and it is what the vendor earns from the job:
 *     putty / primer / paint   area x coats x the ONE labour rate admin set on that brand
 *     exterior paint           area x coats x that exterior paint's own labour rate
 * Putty and primer cost the same inside and outside, so an exterior face uses the quotation's brand
 * labour rate for them. The application method (Roller / Spray, one for the whole quotation) decides
 * which brands may be used, and is kept on the quote.
 *
 * Areas are always recomputed here from the raw wall dimensions — a net area sent by the client is
 * ignored — exactly as paintingRoomCalculator does. The result is handed to computeQuotationDetails
 * as ordinary additional-charge lines, so discount, GST and the grand total are still worked out in
 * the one existing place.
 *
 * A room carries `brandId` + `tierId`. A room with none is still measured but priced at ₹0, and is
 * reported in `unpricedRooms` so the vendor can be told to pick a brand.
 */

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const waterproofingAreaOf = (item) => {
  if (item && Number(item.area) > 0) return Number(item.area);
  return round2((Number(item?.length) || 0) * (Number(item?.width) || 0));
};

/**
 * @param {Array}  roomsInput raw rooms from the vendor app
 * @param {Object} rateCard   PaintingRateCard doc (or plain object): { deliveryCharge, waterproofing:[{type,label,pricePerSqft}] }
 * @param {Object} extrasInput { seepage, addOns, applicationMethodId }
 * @returns {Promise<Object>} { rooms, property, productsInput, additionalChargesInput, deliveryCharge, categoryBreakdown, totals, unpricedRooms, applicationMethod, labourSummary }
 */
const buildSimpleQuoteInputs = async (roomsInput = [], rateCard = {}, extrasInput = {}) => {
  const brandIds = [...new Set((roomsInput || []).map((r) => r.brandId).filter(Boolean).map(String))];
  const brands = brandIds.length ? await PaintBrand.find({ _id: { $in: brandIds }, isDeleted: false }).lean() : [];
  const brandMap = new Map(brands.map((b) => [String(b._id), b]));

  // ── How the paint goes on (Roller / Spray ...): one method for the whole quotation ──
  const methodId = extrasInput?.applicationMethodId ? String(extrasInput.applicationMethodId) : '';
  const methodDoc = methodId ? await PaintApplicationMethod.findOne({ _id: methodId, isDeleted: false }).lean().catch(() => null) : null;
  const applicationMethod = methodDoc
    ? { methodId: methodDoc._id, name: methodDoc.name, labourRatePerSqft: 0 }
    : { methodId: null, name: '', labourRatePerSqft: 0 };

  // ── Exterior paints of the "Add exterior" blocks (their own paint AND labour rate per sq ft) ──
  const extPaintIds = [...new Set((roomsInput || []).map((r) => r.exteriorPaintId).filter(Boolean).map(String))];
  const extPaints = await findExteriorPaints(extPaintIds);
  const extPaintMap = new Map(extPaints.map((p) => [String(p._id), p]));

  /**
   * The labour of one brand: ONE rate per sq ft per coat, charged on putty, primer and the paint
   * alike (admin sets it on the brand).
   */
  const labourOf = (brandId) => {
    const b = brandId ? brandMap.get(String(brandId)) : null;
    const rate = Number(b?.labour?.ratePerSqft) || 0;
    return { putty: rate, primer: rate, paint: rate };
  };
  // Putty / primer cost the same inside and outside, so an exterior face (which has no brand of its
  // own) is charged the rate of the first brand the vendor picked in this quotation.
  const defaultBrandId = (roomsInput || []).find((r) => r.brandId && brandMap.has(String(r.brandId)))?.brandId || null;
  const defaultLabour = labourOf(defaultBrandId);
  applicationMethod.labourRatePerSqft = defaultLabour.paint;

  // Labour lines of the whole quote: key -> { label, area (x coats), rate, cost }
  const labourBuckets = new Map();
  const labourTotals = { paint: 0, putty: 0, primer: 0, exterior: 0 };
  /** Charge labour for one surface: `units` is area x coats. Returns the cost. */
  const chargeLabour = (key, label, kind, units, rate) => {
    const u = round2(units);
    if (!(u > 0) || !(rate > 0)) return 0;
    const cost = round2(u * rate);
    const b = labourBuckets.get(key) || { label, kind, area: 0, cost: 0, rate };
    b.area = round2(b.area + u); b.cost = round2(b.cost + cost);
    labourBuckets.set(key, b);
    labourTotals[kind] = round2((labourTotals[kind] || 0) + cost);
    return cost;
  };

  /**
   * Labour that is already INSIDE a price (seepage, crack seal): it adds no line to the bill, it only
   * counts as labour. Never more than the price it sits in. Returns the labour amount.
   */
  const includedBuckets = new Map();
  const includedTotals = { seepage: 0, crackSeal: 0 };
  const includedLabour = (kind, label, area, rate, price) => {
    const cost = round2(Math.min(price, area * rate));
    if (!(cost > 0)) return 0;
    const b = includedBuckets.get(kind) || { label, kind, area: 0, cost: 0, rate, includedInPrice: true };
    b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
    includedBuckets.set(kind, b);
    includedTotals[kind] = round2(includedTotals[kind] + cost);
    return cost;
  };

  const wpRate = new Map((rateCard?.waterproofing || []).map((w) => [w.type, { rate: Number(w.pricePerSqft) || 0, label: w.label || w.type }]));
  // paints for doors / windows (admin's list); an inactive or deleted one is not charged
  const openingPaint = new Map((rateCard?.openingPaints || []).filter((p) => p.isActive !== false).map((p) => [String(p._id), p]));
  const openingBuckets = new Map(); // paint id -> { name, rate, area, cost, doors, windows }
  let openingTotal = 0;

  // Step-2 finish of each wall / ceiling: putty hath (priced per sq ft by the rate card) and the colour
  // (admin's list, per brand; its own extra ₹/sq ft). A colour that is not of the room's brand is dropped.
  const colorIds = [...new Set((roomsInput || []).flatMap((r) => [...(r.walls || []), r.ceiling || {}]).map((x) => x.colorId).filter(Boolean).map(String))];
  const colors = colorIds.length ? await PaintColor.find({ _id: { $in: colorIds }, isDeleted: false }).lean() : [];
  const colorMap = new Map(colors.map((c) => [String(c._id), c]));
  // 1 / 2 / 3 hath each have their own rate. Beyond 3, split the hath count into 2s and 3s (never a
  // leftover single hath priced on its own) and add up their rates — e.g. 4 hath = 2+2, 5 hath = 2+3,
  // 6 hath = 3+3, 7 hath = 3+2+2 — so the vendor is always billed by a real 2-hath or 3-hath rate.
  const hathRate = (n, a, b, c) => {
    if (n <= 0) return 0;
    if (n === 1) return a;
    if (n === 2) return b;
    if (n === 3) return c;
    const q = Math.floor(n / 3);
    const rem = n % 3;
    if (rem === 0) return round2(c * q);
    if (rem === 1) return round2(c * (q - 1) + b * 2);
    return round2(c * q + b);
  };
  // Plain rate, used for a brand with no rate of its own below.
  const r1 = Number(rateCard?.puttySingleRate) || 0;
  const r2 = Number(rateCard?.puttyDoubleRate) || 0;
  const r3 = Number(rateCard?.puttyTripleRate) || 0;
  // Primer by hath (same rule as putty); blank double / triple fall back to single x 2 / x 3
  const p1 = Number(rateCard?.primerSingleRate) || Number(rateCard?.primerRate) || 0;
  const p2 = Number(rateCard?.primerDoubleRate) || p1 * 2;
  const p3 = Number(rateCard?.primerTripleRate) || p1 * 3;
  // A brand can have its own putty / primer rate (Admin > Quote Rates > Putty, primer & seepage);
  // a brand with none, or a blank rate, falls back to the plain rate above.
  const brandFinishMap = new Map((rateCard?.brandFinishes || []).map((b) => [String(b.brandId), b]));
  // FRESH / REGULAR each have their own putty/primer rate set on the brand (Admin > Quote Rates >
  // Putty, primer & seepage); a blank rate there falls back to the brand's flat rate, then the global one.
  const conditionFinish = (bf, condition, kind) => (condition === 'FRESH' ? bf?.fresh?.[kind] : condition === 'REGULAR' ? bf?.regular?.[kind] : null);
  const puttyRateFor = (n, bf, condition) => {
    const cf = conditionFinish(bf, condition, 'putty');
    const single = Number(cf?.singleRate) || Number(bf?.putty?.singleRate) || r1;
    const double = Number(cf?.doubleRate) || Number(bf?.putty?.doubleRate) || r2;
    const triple = Number(cf?.tripleRate) || Number(bf?.putty?.tripleRate) || r3;
    return hathRate(n, single, double, triple);
  };
  const primerRateFor = (n, bf, condition) => {
    const cf = conditionFinish(bf, condition, 'primer');
    const s = Number(cf?.singleRate) || Number(bf?.primer?.singleRate) || p1;
    const d = Number(cf?.doubleRate) || Number(bf?.primer?.doubleRate) || s * 2;
    const t = Number(cf?.tripleRate) || Number(bf?.primer?.tripleRate) || s * 3;
    return hathRate(n, s, d, t);
  };
  const puttyPacksFor = (bf, condition) => {
    const cf = conditionFinish(bf, condition, 'putty');
    if (cf?.packs?.length) return cf.packs;
    if (bf?.putty?.packs?.length) return bf.putty.packs;
    return rateCard?.puttyPacks;
  };
  const primerPacksFor = (bf, condition) => {
    const cf = conditionFinish(bf, condition, 'primer');
    if (cf?.packs?.length) return cf.packs;
    if (bf?.primer?.packs?.length) return bf.primer.packs;
    return rateCard?.primerPacks;
  };
  const primerBuckets = new Map(); // coats -> { area, cost, rate }
  // Material list: the area (x coats) each material has to cover
  const materialBuckets = new Map();
  // `cur` is the room being worked on: what it costs and the material it needs (shown room by room)
  let cur = null;
  const newRoomAcc = () => ({ materials: new Map(), cost: { paint: 0, putty: 0, primer: 0, finishes: 0, colour: 0, openings: 0, waterproofing: 0, seepage: 0, crackSeal: 0, labourPaint: 0, labourPutty: 0, labourPrimer: 0, labourSeepage: 0, labourCrackSeal: 0 } });
  const addMaterial = (key, group, name, detail, area, packs, unitHint, shade) => {
    if (!(area > 0)) return;
    [materialBuckets, cur && cur.materials].filter(Boolean).forEach((map) => {
      const b = map.get(key) || { key, group, name, detail, area: 0, packs, unitHint, ...(shade || {}) };
      b.area = round2(b.area + area);
      map.set(key, b);
    });
  };
  // crack seal: the admin gives the price of one pack and the area it covers
  const crackPrice = Number(rateCard?.crackSealPrice) || 0;
  const crackCoverage = Number(rateCard?.crackSealCoverageSqft) || 0;
  const crackRate = crackCoverage > 0 ? round2(crackPrice / crackCoverage) : 0; // per sq ft, pro rata
  const seepageRate = Number(rateCard?.seepageRatePerSqft) || 0;
  const seepageLabourRate = Math.min(seepageRate, Number(rateCard?.seepageLabourRatePerSqft) || 0);
  const crackLabourRate = Math.min(crackRate, Number(rateCard?.crackSealLabourRatePerSqft) || 0);
  let seepageWallArea = 0; let seepageWallCost = 0; let crackSealArea = 0; let crackSealCost = 0;
  // the admin's own extra finishes (id -> rates); a switched-off one is not charged. Global ones
  // (Admin > Add-ons) have no Fresh/Regular split; a brand's own custom finishes do, same as putty/primer.
  const extraDefs = new Map((rateCard?.extraFinishes || []).filter((f) => f.isActive !== false).map((f) => [String(f._id), f]));
  const extraDefsFor = (bf) => {
    const m = new Map(extraDefs);
    (bf?.customFinishes || []).filter((f) => f.isActive !== false).forEach((f) => m.set(String(f._id), f));
    return m;
  };
  const extraRateFor = (n, def, condition) => {
    const base = def?.rate || def || {};
    const cond = condition === 'FRESH' ? def?.fresh : condition === 'REGULAR' ? def?.regular : null;
    const single = Number(cond?.singleRate) || Number(base.singleRate) || 0;
    const double = Number(cond?.doubleRate) || Number(base.doubleRate) || 0;
    const triple = Number(cond?.tripleRate) || Number(base.tripleRate) || 0;
    return hathRate(n, single, double, triple);
  };
  const extraPacksFor = (def) => (def?.rate || def || {}).packs;
  const extraBuckets = new Map(); // `${id}:${coats}` -> { name, coats, area, cost, rate }
  const puttyBuckets = new Map(); // coats -> { area, cost, rate }
  const colorBuckets = new Map(); // colour id -> { name, code, area, cost, rate }
  let finishTotal = 0;

  /**
   * Price the finish of one painted surface of `area` sq ft in a room of `brandId`.
   * `ctx` carries the labour rates to use and, on an exterior face, the exterior paint.
   */
  const finishOf = (item, area, brandId, tierId, ctx = {}) => {
    const labour = ctx.labour || defaultLabour;
    const extPaint = ctx.extPaint || null;
    const coats = Math.min(10, Math.max(0, Math.floor(Number(item.puttyCoats) || 0)));
    const primerCoats = Math.min(10, Math.max(0, Math.floor(Number(item.primerCoats) || 0)));
    const rawPaint = Number(item.paintCoats);
    const paintCoats = Number.isFinite(rawPaint) && rawPaint >= 1 ? Math.min(10, Math.floor(rawPaint)) : 2;
    const out = { puttyCoats: coats, primerCoats, primerRate: 0, primerCost: 0, extraCoats: {}, extraCost: 0, paintCoats, puttyRate: 0, puttyCost: 0, colorId: null, colorName: '', colorCode: '', colorHex: '', colorImage: '', colorRate: 0, colorCost: 0, labourCost: 0 };
    if (!(area > 0)) return out;
    // Putty / primer cost the same inside and outside, so an exterior face (no brand of its own) uses
    // the quotation's default brand's putty / primer rate, same as its labour rate above.
    const finishBrandId = extPaint ? defaultBrandId : brandId;
    const bf = finishBrandId ? brandFinishMap.get(String(finishBrandId)) : null;
    const wallCondition = item.wallCondition === 'FRESH' ? 'FRESH' : 'REGULAR';

    // ── the painter's labour on this surface: area x coats x the admin's rate ──
    if (extPaint) {
      out.labourCost = round2(out.labourCost + chargeLabour(`labour:ext:${extPaint._id}`, `Labour – ${extPaint.name} (exterior)`, 'exterior', area * paintCoats, Number(extPaint.labourRatePerSqft) || 0));
    } else {
      out.labourCost = round2(out.labourCost + chargeLabour(`labour:paint:${brandId || 'none'}`, `Labour – paint${applicationMethod.name ? ` (${applicationMethod.name})` : ''}`, 'paint', area * paintCoats, labour.paint));
    }
    if (cur) cur.cost.labourPaint = round2(cur.cost.labourPaint + out.labourCost);
    if (coats) {
      const c = chargeLabour('labour:putty', 'Labour – putty', 'putty', area * coats, labour.putty);
      out.labourCost = round2(out.labourCost + c);
      if (cur) cur.cost.labourPutty = round2(cur.cost.labourPutty + c);
    }
    if (primerCoats) {
      const c = chargeLabour('labour:primer', 'Labour – primer', 'primer', area * primerCoats, labour.primer);
      out.labourCost = round2(out.labourCost + c);
      if (cur) cur.cost.labourPrimer = round2(cur.cost.labourPrimer + c);
    }

    // material: the paint (area x its hath), one line per colour so the shop knows how much of each ...
    // an exterior side picks from its paint's own colours; a colour of another brand / paint is dropped
    const wanted = item.colorId ? String(item.colorId) : '';
    const picked = !wanted ? null : extPaint ? (extPaint.colors || []).find((c) => String(c._id) === wanted) : colorMap.get(wanted);
    const color = picked && (extPaint || !brandId || String(picked.brandId) === String(brandId)) ? picked : null;
    const brandDoc = brandId ? brandMap.get(String(brandId)) : null;
    const tierDoc = brandDoc && tierId ? (brandDoc.tiers || []).find((t) => String(t._id) === String(tierId)) : null;
    if (extPaint) {
      if (color) addMaterial(`paint:ext:${extPaint._id}:${color._id}`, 'paint', `${extPaint.name} – ${color.name} (${color.code})`, 'Exterior paint', area * paintCoats, extPaint.packs, 'L', { colorName: color.name, colorCode: color.code, colorHex: color.hex || '' });
      else addMaterial(`paint:ext:${extPaint._id}`, 'paint', extPaint.name, extPaint.colors?.length ? 'Exterior paint · colour not selected' : 'Exterior paint', area * paintCoats, extPaint.packs, 'L');
    }
    else if (tierDoc) {
      const name = `${brandDoc.name} ${tierDoc.name}`;
      if (color) addMaterial(`paint:${tierDoc._id}:${color._id}`, 'paint', `${name} – ${color.name} (${color.code})`, 'Wall paint', area * paintCoats, tierDoc.packs, 'L', { colorName: color.name, colorCode: color.code, colorHex: color.hex || '' });
      else addMaterial(`paint:${tierDoc._id}`, 'paint', name, 'Wall paint · colour not selected', area * paintCoats, tierDoc.packs, 'L');
    }
    // ... putty, primer and the admin's other finishes (area x their hath)
    const brandDocEff = finishBrandId ? brandMap.get(String(finishBrandId)) : null;
    if (coats) {
      const packs = puttyPacksFor(bf, wallCondition);
      addMaterial(`putty:${finishBrandId || 'default'}`, 'putty', brandDocEff ? `${brandDocEff.name} Putty` : 'Putty', 'Wall putty', area * coats, packs, 'kg');
    }
    if (primerCoats) {
      const packs = primerPacksFor(bf, wallCondition);
      addMaterial(`primer:${finishBrandId || 'default'}`, 'primer', brandDocEff ? `${brandDocEff.name} Primer` : 'Primer', 'Wall primer', area * primerCoats, packs, 'L');
    }
    const extraDefsEff = extraDefsFor(bf);
    for (const [fid, def] of extraDefsEff.entries()) {
      const n = Math.min(10, Math.max(0, Math.floor(Number(item.extraCoats?.[fid]) || 0)));
      if (n) addMaterial(`finish:${fid}`, 'finish', def.name, 'Other finish', area * n, extraPacksFor(def), 'L');
    }

    if (coats) {
      const rate = puttyRateFor(coats, bf, wallCondition);
      const cost = round2(area * rate);
      out.puttyRate = rate; out.puttyCost = cost; finishTotal += cost; if (cur) cur.cost.putty += cost;
      const b = puttyBuckets.get(coats) || { area: 0, cost: 0, rate };
      b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
      puttyBuckets.set(coats, b);
    }
    if (primerCoats) {
      const rate = primerRateFor(primerCoats, bf, wallCondition);
      const cost = round2(area * rate);
      out.primerRate = rate; out.primerCost = cost; finishTotal += cost; if (cur) cur.cost.primer += cost;
      const b = primerBuckets.get(primerCoats) || { area: 0, cost: 0, rate };
      b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
      primerBuckets.set(primerCoats, b);
    }
    for (const [fid, def] of extraDefsEff.entries()) {
      const n = Math.min(10, Math.max(0, Math.floor(Number(item.extraCoats?.[fid]) || 0)));
      if (!n) continue;
      const rate = extraRateFor(n, def, wallCondition);
      const cost = round2(area * rate);
      out.extraCoats[fid] = n; out.extraCost = round2(out.extraCost + cost); finishTotal += cost; if (cur) cur.cost.finishes += cost;
      const key = `${fid}:${n}`;
      const b = extraBuckets.get(key) || { name: def.name, coats: n, area: 0, cost: 0, rate };
      b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
      extraBuckets.set(key, b);
    }
    if (color) {
      // A special shade's extra ₹/sq ft is charged the same way the brand's own paint rate now is —
      // once per coat, so it scales with coats exactly like the paint and labour above it.
      const rate = Number(color.ratePerSqft) || 0;
      const cost = round2(area * paintCoats * rate);
      Object.assign(out, { colorId: color._id, colorName: color.name, colorCode: color.code, colorHex: color.hex || '', colorImage: color.image || '', colorRate: rate, colorCost: cost });
      finishTotal += cost; if (cur) cur.cost.colour += cost;
      if (cost > 0 || rate > 0) {
        const b = colorBuckets.get(String(color._id)) || { name: color.name, code: color.code, area: 0, cost: 0, rate };
        b.area = round2(b.area + area * paintCoats); b.cost = round2(b.cost + cost);
        colorBuckets.set(String(color._id), b);
      }
    }
    return out;
  };

  let interiorArea = 0;
  let exteriorArea = 0;
  let ceilingArea = 0;
  let waterproofingTotal = 0;

  // One price line per (brand, tier, interior|exterior)
  const lineBuckets = new Map();
  const wpBuckets = new Map();
  const unpricedRooms = [];

  // The fields that make up a "finish" (what the vendor picks per wall, or once for a whole room)
  const FINISH_FIELDS = ['puttyCoats', 'primerCoats', 'extraCoats', 'paintCoats', 'colorId', 'wallCondition'];
  const pickFinish = (x) => Object.fromEntries(FINISH_FIELDS.map((k) => [k, x?.[k]]));

  const computedRooms = (roomsInput || []).map((room) => {
    // An "Add exterior" block: its walls are the faces of the building and it is priced with an
    // ExteriorPaint instead of a brand tier (its labour comes from that paint too).
    const blockType = room.blockType === 'EXTERIOR' ? 'EXTERIOR' : 'ROOM';
    const extPaint = blockType === 'EXTERIOR' && room.exteriorPaintId ? extPaintMap.get(String(room.exteriorPaintId)) || null : null;
    const scope = blockType === 'EXTERIOR' || room.scope === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';
    const ctx = { labour: blockType === 'EXTERIOR' ? defaultLabour : labourOf(room.brandId), extPaint };
    cur = newRoomAcc();
    // ROOM mode: one setting for the room, every wall (and the ceiling) follows it. WALL mode: each wall as the vendor set it.
    const roomWise = room.finishMode === 'ROOM' && room.finish && typeof room.finish === 'object';
    const withRoomFinish = (x) => (roomWise ? { ...x, ...pickFinish(room.finish) } : x);

    const walls = (room.walls || []).map((wallInput) => {
      const wall = withRoomFinish(wallInput);
      const { gross, deductionArea, netArea, doorsArea, windowsArea, cupboardsArea } = computeWallArea(wall);
      const paintingRequired = wall.paintingRequired !== false;
      const repairType = ['NONE', 'PUTTY', 'PRIMER'].includes(wall.repairType) ? wall.repairType : 'NONE';
      const paintedArea = paintingRequired ? netArea : 0;
      if (scope === 'INTERIOR') interiorArea += paintedArea; else exteriorArea += paintedArea;

      const waterproofing = (wall.waterproofing || []).map((wp) => {
        const area = waterproofingAreaOf(wp);
        const info = wpRate.get(wp.type) || { rate: 0, label: wp.type };
        const cost = round2(area * info.rate);
        waterproofingTotal += cost; if (cur) cur.cost.waterproofing += cost;
        if (area > 0) {
          const b = wpBuckets.get(wp.type) || { label: info.label, area: 0, cost: 0, rate: info.rate };
          b.area = round2(b.area + area);
          b.cost = round2(b.cost + cost);
          wpBuckets.set(wp.type, b);
        }
        return { ...wp, area, ratePerSqft: info.rate, cost };
      });

      // the paint put on each deducted door / window: its area x that paint's rate
      const deductions = { ...(wall.deductions || {}) };
      ['doors', 'windows'].forEach((kind) => {
        deductions[kind] = (wall.deductions?.[kind] || []).map((d) => {
          const itemArea = round2((Number(d.width) || 0) * (Number(d.height) || 0));
          const paint = d.paintId ? openingPaint.get(String(d.paintId)) : null;
          if (!paint || itemArea <= 0) {
            return { width: d.width, height: d.height, area: itemArea, paintId: null, paintName: '', paintRate: 0, paintCost: 0 };
          }
          const rate = Number(paint.pricePerSqft) || 0;
          const cost = round2(itemArea * rate);
          openingTotal += cost; if (cur) cur.cost.openings += cost;
          addMaterial(`opening:${paint._id}`, 'opening', paint.name, 'Doors & windows', itemArea, paint.packs, 'L');
          const b = openingBuckets.get(String(paint._id)) || { name: paint.name, rate, area: 0, cost: 0, doors: 0, windows: 0 };
          b.area = round2(b.area + itemArea);
          b.cost = round2(b.cost + cost);
          b[kind] += 1;
          openingBuckets.set(String(paint._id), b);
          return { width: d.width, height: d.height, area: itemArea, paintId: paint._id, paintName: paint.name, paintRate: rate, paintCost: cost };
        });
      });

      // seepage ticked on this wall: the damp patch (width x height) and the crack-seal area, at the admin's rates
      let seepage;
      if (wall.seepage && wall.seepage.enabled) {
        const sw = Math.max(0, Number(wall.seepage.width) || 0);
        const sh = Math.max(0, Number(wall.seepage.height) || 0);
        const sArea = round2(sw * sh);
        const sCost = round2(sArea * seepageRate);
        const cArea = round2(Math.max(0, Number(wall.seepage.crackSealArea) || 0));
        const cCost = round2(cArea * crackRate);
        seepageWallArea += sArea; seepageWallCost += sCost; crackSealArea += cArea; crackSealCost += cCost;
        const sLabour = includedLabour('seepage', 'Labour – seepage', sArea, seepageLabourRate, sCost);
        const cLabour = includedLabour('crackSeal', 'Labour – crack seal', cArea, crackLabourRate, cCost);
        cur.cost.seepage += sCost - sLabour; cur.cost.crackSeal += cCost - cLabour;
        cur.cost.labourSeepage += sLabour; cur.cost.labourCrackSeal += cLabour;
        if (cArea > 0 && crackCoverage > 0) addMaterial('crackseal', 'crackseal', 'Crack seal', `1 pack covers ${crackCoverage} sq ft`, cArea, [{ size: 1, unit: 'pack', coverageSqft: crackCoverage }], 'pack');
        seepage = { enabled: true, width: sw, height: sh, area: sArea, rate: seepageRate, cost: sCost, crackSealArea: cArea, crackSealRate: crackRate, crackSealCost: cCost };
      }

      const finish = finishOf(wall, paintedArea, room.brandId, room.tierId, ctx);
      return {
        ...wall,
        ...finish,
        seepage,
        photos: (Array.isArray(wall.photos) ? wall.photos : []).filter((u) => typeof u === 'string' && u.trim()).slice(0, 6),
        deductions,
        grossArea: gross,
        deductionArea,
        netArea,
        paintingRequired,
        // a wall with putty is a "putty prep" wall for the work list
        repairType: finish.puttyCoats ? 'PUTTY' : repairType,
        waterproofing,
        _debug: { doorsArea, windowsArea, cupboardsArea }
      };
    });

    let ceiling = room.ceiling || {};
    let roomCeilingArea = 0;
    if (ceiling.included) {
      const gross = round2((Number(ceiling.length) || 0) * (Number(ceiling.width) || 0));
      const required = ceiling.paintingRequired !== false;
      roomCeilingArea = required ? gross : 0;
      ceilingArea += roomCeilingArea;
      const finish = finishOf(withRoomFinish(ceiling), roomCeilingArea, room.brandId, room.tierId, ctx);
      ceiling = {
        ...ceiling,
        ...finish,
        area: gross,
        paintingRequired: required,
        repairType: finish.puttyCoats ? 'PUTTY' : (['NONE', 'PUTTY', 'PRIMER'].includes(ceiling.repairType) ? ceiling.repairType : 'NONE')
      };
    }

    const wallsPainted = round2(walls.reduce((s, w) => s + (w.paintingRequired ? w.netArea : 0), 0));
    const roomPainted = round2(wallsPainted + roomCeilingArea);
    // Same area, but x each wall/ceiling's own paint coats — so 2 coats costs twice what 1 coat does,
    // same as labour and material already do. (Almost every room has one coat count throughout; a
    // mixed room is priced exactly per wall, the "x N coats" shown to the vendor is just the typical one.)
    const wallsPaintWeighted = round2(walls.reduce((s, w) => s + (w.paintingRequired ? w.netArea * (Number(w.paintCoats) || 1) : 0), 0));
    const roomPaintWeighted = round2(wallsPaintWeighted + roomCeilingArea * (Number(ceiling.paintCoats) || 1));
    const paintCoatsShown = roomPainted > 0 ? Math.round((roomPaintWeighted / roomPainted) * 10) / 10 : 2;

    // Price this room: its painted area (walls + ceiling) x coats x the picked rate — the brand tier's
    // rate for a room, or the chosen exterior paint's rate for an "Add exterior" block.
    const brand = room.brandId ? brandMap.get(String(room.brandId)) : null;
    const tier = brand && room.tierId ? (brand.tiers || []).find((t) => String(t._id) === String(room.tierId)) : null;
    let pricing = null;
    if (extPaint && roomPainted > 0) {
      const rate = Number(extPaint.ratePerSqft) || 0;
      const cost = round2(roomPaintWeighted * rate);
      pricing = { brandName: extPaint.name, brandDescription: extPaint.description || '', tierName: 'Exterior', ratePerSqft: rate, area: roomPainted, coats: paintCoatsShown, cost };
      cur.cost.paint += cost;
      const key = `ext:${extPaint._id}`;
      const b = lineBuckets.get(key) || { brand: extPaint.name, tier: 'Exterior', scope: 'EXTERIOR', rate, area: 0, cost: 0 };
      b.area = round2(b.area + roomPaintWeighted);
      b.cost = round2(b.cost + cost);
      lineBuckets.set(key, b);
    } else if (tier && roomPainted > 0) {
      const rate = Number(tier.ratePerSqft) || 0;
      const cost = round2(roomPaintWeighted * rate);
      pricing = { brandName: brand.name, brandDescription: brand.description || '', tierName: tier.name, ratePerSqft: rate, area: roomPainted, coats: paintCoatsShown, cost };
      cur.cost.paint += cost;
      const key = `${brand._id}:${tier._id}:${scope}`;
      const b = lineBuckets.get(key) || { brand: brand.name, tier: tier.name, scope, rate, area: 0, cost: 0 };
      b.area = round2(b.area + roomPaintWeighted);
      b.cost = round2(b.cost + cost);
      lineBuckets.set(key, b);
    } else if (roomPainted > 0) {
      unpricedRooms.push(room.name || (blockType === 'EXTERIOR' ? 'Exterior' : 'Room'));
    }

    // Empty-string ids (an unpicked room from the app) must become null, or the ObjectId cast fails.
    // what this room costs and the material it needs, so the vendor and admin can read the quotation room by room
    const rc = Object.fromEntries(Object.entries(cur.cost).map(([k, v]) => [k, round2(v)]));
    rc.total = round2(Object.values(rc).reduce((t, v) => t + v, 0));
    const roomMaterials = buildMaterialList(cur.materials);
    cur = null;
    return {
      ...room, brandId: room.brandId || null, tierId: room.tierId || null, scope, walls, ceiling, sqft: roomPainted, pricing: pricing || undefined,
      blockType, exteriorPaintId: extPaint ? extPaint._id : null,
      finishMode: roomWise ? 'ROOM' : 'WALL', finish: roomWise ? pickFinish(room.finish) : undefined, cost: rc, materialList: roomMaterials
    };
  });

  const additionalChargesInput = [];
  let interiorCost = 0;
  let exteriorCost = 0;
  for (const b of lineBuckets.values()) {
    additionalChargesInput.push({
      title: b.tier === 'Exterior' ? `${b.brand} – Exterior paint` : `${b.brand} ${b.tier} – ${b.scope === 'EXTERIOR' ? 'Exterior' : 'Interior'}`,
      amount: b.cost,
      remarks: `${b.area} sqft (area × coats) @ ₹${b.rate}/sqft`
    });
    if (b.scope === 'EXTERIOR') exteriorCost += b.cost; else interiorCost += b.cost;
  }

  // ── The painter's labour (what the vendor earns): area x coats x the admin's rate ──
  const labourLines = [...labourBuckets.values()];
  const labourTotal = round2(labourLines.reduce((t, b) => t + b.cost, 0));
  for (const b of labourLines) {
    additionalChargesInput.push({ title: b.label, amount: b.cost, remarks: `${b.area} sqft (area × coats) @ ₹${b.rate}/sqft` });
  }

  for (const b of wpBuckets.values()) {
    additionalChargesInput.push({ title: b.label, amount: b.cost, remarks: `${b.area} sqft @ ₹${b.rate}/sqft` });
  }

  const coatName = (n) => `${n} coat${n === 1 ? '' : 's'}`;
  for (const [coats, b] of puttyBuckets.entries()) {
    additionalChargesInput.push({ title: `Putty – ${coatName(coats)}`, amount: b.cost, remarks: `${b.area} sqft @ ₹${b.rate}/sqft` });
  }
  for (const [coats, b] of primerBuckets.entries()) {
    additionalChargesInput.push({ title: `Primer – ${coatName(coats)}`, amount: b.cost, remarks: `${b.area} sqft @ ₹${b.rate}/sqft` });
  }
  for (const b of extraBuckets.values()) {
    additionalChargesInput.push({ title: `${b.name} – ${coatName(b.coats)}`, amount: b.cost, remarks: `${b.area} sqft @ ₹${b.rate}/sqft` });
  }
  for (const b of colorBuckets.values()) {
    additionalChargesInput.push({ title: `Colour – ${b.name} (${b.code})`, amount: b.cost, remarks: `${b.area} sqft @ ₹${b.rate}/sqft` });
  }

  for (const b of openingBuckets.values()) {
    const what = [b.doors ? `${b.doors} door${b.doors === 1 ? '' : 's'}` : '', b.windows ? `${b.windows} window${b.windows === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ');
    additionalChargesInput.push({ title: `${b.name} – doors & windows`, amount: b.cost, remarks: `${what}: ${b.area} sqft @ ₹${b.rate}/sqft` });
  }

  // ── What the vendor added at the end: seepage patches and the admin add-ons ──
  const paintedTotal = round2(interiorArea + exteriorArea + ceilingArea);
  const seepageItems = (Array.isArray(extrasInput?.seepage) ? extrasInput.seepage : []).slice(0, 50).map((s) => {
    const width = Math.max(0, Number(s?.width) || 0);
    const height = Math.max(0, Number(s?.height) || 0);
    const area = round2(width * height);
    return { label: String(s?.label || '').slice(0, 80), width, height, area, rate: seepageRate, cost: round2(area * seepageRate) };
  }).filter((s) => s.area > 0);
  seepageItems.forEach((s) => includedLabour('seepage', 'Labour – seepage', s.area, seepageLabourRate, s.cost));
  const listArea = round2(seepageItems.reduce((t, s) => t + s.area, 0));
  const listCost = round2(seepageItems.reduce((t, s) => t + s.cost, 0));
  const seepageArea = round2(seepageWallArea + listArea);
  const seepageTotal = round2(seepageWallCost + listCost);
  if (seepageTotal > 0 || seepageArea > 0) {
    additionalChargesInput.push({ title: 'Seepage treatment', amount: seepageTotal, remarks: `${seepageArea} sqft @ ₹${seepageRate}/sqft` });
  }
  if (crackSealCost > 0 || crackSealArea > 0) {
    additionalChargesInput.push({ title: 'Crack seal', amount: round2(crackSealCost), remarks: `${round2(crackSealArea)} sqft (₹${crackPrice} per ${crackCoverage} sq ft)` });
  }

  const addOnCatalog = new Map((rateCard?.vendorAddOns || []).filter((a) => a.isActive !== false).map((a) => [String(a._id), a]));
  const addOnItems = [];
  for (const sel of (Array.isArray(extrasInput?.addOns) ? extrasInput.addOns : []).slice(0, 50)) {
    const a = addOnCatalog.get(String(sel?.addOnId));
    if (!a || addOnItems.some((x) => x.addOnId === String(a._id))) continue; // unknown / switched off / repeated
    const perSqft = a.unit === 'PER_SQFT';
    const qty = perSqft ? 1 : Math.min(999, Math.max(1, Math.floor(Number(sel?.qty) || 1)));
    const price = Number(a.price) || 0;
    const cost = round2(perSqft ? price * paintedTotal : price * qty);
    addOnItems.push({ addOnId: String(a._id), name: a.name, unit: a.unit, price, qty, area: perSqft ? paintedTotal : 0, cost });
    additionalChargesInput.push({ title: a.name, amount: cost, remarks: perSqft ? `${paintedTotal} sqft @ ₹${price}/sqft` : `${qty} × ₹${price}` });
  }
  const addOnTotal = round2(addOnItems.reduce((t, x) => t + x.cost, 0));
  const vendorExtras = { seepage: seepageItems, seepageRate, addOns: addOnItems };

  const deliveryCharge = round2(Number(rateCard?.deliveryCharge) || 0);
  if (deliveryCharge > 0) {
    additionalChargesInput.push({ title: 'Project Delivery Charges', amount: deliveryCharge, remarks: '' });
  }

  return {
    rooms: computedRooms,
    property: {
      interiorArea: round2(interiorArea),
      exteriorArea: round2(exteriorArea),
      ceilingArea: round2(ceilingArea),
      balconyArea: 0,
      totalPaintableArea: round2(interiorArea + exteriorArea + ceilingArea)
    },
    productsInput: [],
    additionalChargesInput,
    deliveryCharge,
    categoryBreakdown: {
      // labour sits with the work it belongs to: paint labour with the paint, putty / primer labour
      // with the other finishes (where their material is already counted)
      interiors: round2(interiorCost + labourTotals.paint),
      exteriors: round2(exteriorCost + labourTotals.exterior),
      others: round2(waterproofingTotal + openingTotal + finishTotal + seepageTotal + crackSealCost + addOnTotal + labourTotals.putty + labourTotals.primer),
      delivery: deliveryCharge
    },
    totals: { labourCost: labourTotal, waterproofingCost: round2(waterproofingTotal), openingPaintCost: round2(openingTotal), finishCost: round2(finishTotal) },
    unpricedRooms,
    vendorExtras,
    applicationMethod,
    labourSummary: {
      // billed labour lines plus the labour inside the seepage / crack seal prices
      total: round2(labourTotal + includedTotals.seepage + includedTotals.crackSeal),
      seepage: includedTotals.seepage,
      crackSeal: includedTotals.crackSeal,
      paint: round2(labourTotals.paint),
      putty: round2(labourTotals.putty),
      primer: round2(labourTotals.primer),
      exterior: round2(labourTotals.exterior),
      methodName: applicationMethod.name,
      lines: [...labourLines, ...includedBuckets.values()].map((b) => ({ label: b.label, kind: b.kind, area: b.area, rate: b.rate, cost: b.cost, ...(b.includedInPrice ? { includedInPrice: true } : {}) }))
    },
    materialList: buildMaterialList(materialBuckets)
  };
};

module.exports = { buildSimpleQuoteInputs };
