const PaintBrand = require('../models/PaintBrand');
const PaintColor = require('../models/PaintColor');
const { computeWallArea } = require('./paintingRoomCalculator');
const { buildMaterialList } = require('./paintingMaterials');

/**
 * Room-by-room painting estimate priced the simple way:
 *
 *     painted area (sq ft)  x  the rate of the brand + tier the vendor picked for that room
 *
 * Admin sets one number per brand tier (paint AND labour together, per sq ft), plus the few
 * extras on the rate card (waterproofing per sq ft, one delivery charge, GST). There is no litre /
 * coverage / pack-size / labour-rate maths any more.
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
 * @returns {Promise<Object>} { rooms, property, productsInput, additionalChargesInput, deliveryCharge, categoryBreakdown, totals, unpricedRooms }
 */
const buildSimpleQuoteInputs = async (roomsInput = [], rateCard = {}, extrasInput = {}) => {
  const brandIds = [...new Set((roomsInput || []).map((r) => r.brandId).filter(Boolean).map(String))];
  const brands = brandIds.length ? await PaintBrand.find({ _id: { $in: brandIds }, isDeleted: false }).lean() : [];
  const brandMap = new Map(brands.map((b) => [String(b._id), b]));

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
  // 1 / 2 / 3 hath have their own rate; beyond 3 it is the 3-hath rate + the 1-hath rate for each extra hath.
  const r1 = Number(rateCard?.puttySingleRate) || 0;
  const r2 = Number(rateCard?.puttyDoubleRate) || 0;
  const r3 = Number(rateCard?.puttyTripleRate) || 0;
  const puttyRateFor = (n) => (n <= 0 ? 0 : n === 1 ? r1 : n === 2 ? r2 : round2(r3 + (n - 3) * r1));
  // Primer by hath (same rule as putty); blank double / triple fall back to single x 2 / x 3
  const p1 = Number(rateCard?.primerSingleRate) || Number(rateCard?.primerRate) || 0;
  const p2 = Number(rateCard?.primerDoubleRate) || p1 * 2;
  const p3 = Number(rateCard?.primerTripleRate) || p1 * 3;
  const hathRate = (n, a, b, c) => (n <= 0 ? 0 : n === 1 ? a : n === 2 ? b : round2(c + (n - 3) * a));
  const primerRateFor = (n) => hathRate(n, p1, p2, p3);
  const primerBuckets = new Map(); // coats -> { area, cost, rate }
  // Material list: the area (x coats) each material has to cover
  const materialBuckets = new Map();
  // `cur` is the room being worked on: what it costs and the material it needs (shown room by room)
  let cur = null;
  const newRoomAcc = () => ({ materials: new Map(), cost: { paint: 0, putty: 0, primer: 0, finishes: 0, colour: 0, openings: 0, waterproofing: 0, seepage: 0, crackSeal: 0 } });
  const addMaterial = (key, group, name, detail, area, packs, unitHint) => {
    if (!(area > 0)) return;
    [materialBuckets, cur && cur.materials].filter(Boolean).forEach((map) => {
      const b = map.get(key) || { key, group, name, detail, area: 0, packs, unitHint };
      b.area = round2(b.area + area);
      map.set(key, b);
    });
  };
  // crack seal: the admin gives the price of one pack and the area it covers
  const crackPrice = Number(rateCard?.crackSealPrice) || 0;
  const crackCoverage = Number(rateCard?.crackSealCoverageSqft) || 0;
  const crackRate = crackCoverage > 0 ? round2(crackPrice / crackCoverage) : 0; // per sq ft, pro rata
  const seepageRate = Number(rateCard?.seepageRatePerSqft) || 0;
  let seepageWallArea = 0; let seepageWallCost = 0; let crackSealArea = 0; let crackSealCost = 0;
  // the admin's own extra finishes (id -> rates); a switched-off one is not charged
  const extraDefs = new Map((rateCard?.extraFinishes || []).filter((f) => f.isActive !== false).map((f) => [String(f._id), f]));
  const extraBuckets = new Map(); // `${id}:${coats}` -> { name, coats, area, cost, rate }
  const puttyBuckets = new Map(); // coats -> { area, cost, rate }
  const colorBuckets = new Map(); // colour id -> { name, code, area, cost, rate }
  let finishTotal = 0;

  /** Price the finish of one painted surface of `area` sq ft in a room of `brandId`. */
  const finishOf = (item, area, brandId, tierId) => {
    const coats = Math.min(10, Math.max(0, Math.floor(Number(item.puttyCoats) || 0)));
    const primerCoats = Math.min(10, Math.max(0, Math.floor(Number(item.primerCoats) || 0)));
    const paintCoats = Number(item.paintCoats) === 1 ? 1 : 2;
    const out = { puttyCoats: coats, primerCoats, primerRate: 0, primerCost: 0, extraCoats: {}, extraCost: 0, paintCoats, puttyRate: 0, puttyCost: 0, colorId: null, colorName: '', colorCode: '', colorHex: '', colorImage: '', colorRate: 0, colorCost: 0 };
    if (!(area > 0)) return out;

    // material: the paint (area x its hath) ...
    const brandDoc = brandId ? brandMap.get(String(brandId)) : null;
    const tierDoc = brandDoc && tierId ? (brandDoc.tiers || []).find((t) => String(t._id) === String(tierId)) : null;
    if (tierDoc) addMaterial(`paint:${tierDoc._id}`, 'paint', `${brandDoc.name} ${tierDoc.name}`, 'Wall paint', area * paintCoats, tierDoc.packs, 'L');
    // ... putty, primer and the admin's other finishes (area x their hath)
    if (coats) addMaterial('putty', 'putty', 'Putty', 'Wall putty', area * coats, rateCard?.puttyPacks, 'kg');
    if (primerCoats) addMaterial('primer', 'primer', 'Primer', 'Wall primer', area * primerCoats, rateCard?.primerPacks, 'L');
    for (const [fid, def] of extraDefs.entries()) {
      const n = Math.min(10, Math.max(0, Math.floor(Number(item.extraCoats?.[fid]) || 0)));
      if (n) addMaterial(`finish:${fid}`, 'finish', def.name, 'Other finish', area * n, def.packs, 'L');
    }

    if (coats) {
      const rate = puttyRateFor(coats);
      const cost = round2(area * rate);
      out.puttyRate = rate; out.puttyCost = cost; finishTotal += cost; if (cur) cur.cost.putty += cost;
      const b = puttyBuckets.get(coats) || { area: 0, cost: 0, rate };
      b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
      puttyBuckets.set(coats, b);
    }
    if (primerCoats) {
      const rate = primerRateFor(primerCoats);
      const cost = round2(area * rate);
      out.primerRate = rate; out.primerCost = cost; finishTotal += cost; if (cur) cur.cost.primer += cost;
      const b = primerBuckets.get(primerCoats) || { area: 0, cost: 0, rate };
      b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
      primerBuckets.set(primerCoats, b);
    }
    for (const [fid, def] of extraDefs.entries()) {
      const n = Math.min(10, Math.max(0, Math.floor(Number(item.extraCoats?.[fid]) || 0)));
      if (!n) continue;
      const rate = hathRate(n, Number(def.singleRate) || 0, Number(def.doubleRate) || 0, Number(def.tripleRate) || 0);
      const cost = round2(area * rate);
      out.extraCoats[fid] = n; out.extraCost = round2(out.extraCost + cost); finishTotal += cost; if (cur) cur.cost.finishes += cost;
      const key = `${fid}:${n}`;
      const b = extraBuckets.get(key) || { name: def.name, coats: n, area: 0, cost: 0, rate };
      b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
      extraBuckets.set(key, b);
    }
    const color = item.colorId ? colorMap.get(String(item.colorId)) : null;
    if (color && (!brandId || String(color.brandId) === String(brandId))) {
      const rate = Number(color.ratePerSqft) || 0;
      const cost = round2(area * rate);
      Object.assign(out, { colorId: color._id, colorName: color.name, colorCode: color.code, colorHex: color.hex || '', colorImage: color.image || '', colorRate: rate, colorCost: cost });
      finishTotal += cost; if (cur) cur.cost.colour += cost;
      if (cost > 0 || rate > 0) {
        const b = colorBuckets.get(String(color._id)) || { name: color.name, code: color.code, area: 0, cost: 0, rate };
        b.area = round2(b.area + area); b.cost = round2(b.cost + cost);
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
  const FINISH_FIELDS = ['puttyCoats', 'primerCoats', 'extraCoats', 'paintCoats', 'colorId'];
  const pickFinish = (x) => Object.fromEntries(FINISH_FIELDS.map((k) => [k, x?.[k]]));

  const computedRooms = (roomsInput || []).map((room) => {
    const scope = room.scope === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';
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
        cur.cost.seepage += sCost; cur.cost.crackSeal += cCost;
        if (cArea > 0 && crackCoverage > 0) addMaterial('crackseal', 'crackseal', 'Crack seal', `1 pack covers ${crackCoverage} sq ft`, cArea, [{ size: 1, unit: 'pack', coverageSqft: crackCoverage }], 'pack');
        seepage = { enabled: true, width: sw, height: sh, area: sArea, rate: seepageRate, cost: sCost, crackSealArea: cArea, crackSealRate: crackRate, crackSealCost: cCost };
      }

      const finish = finishOf(wall, paintedArea, room.brandId, room.tierId);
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
      const finish = finishOf(withRoomFinish(ceiling), roomCeilingArea, room.brandId, room.tierId);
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

    // Price this room: its painted area (walls + ceiling) x the picked brand tier's rate.
    const brand = room.brandId ? brandMap.get(String(room.brandId)) : null;
    const tier = brand && room.tierId ? (brand.tiers || []).find((t) => String(t._id) === String(room.tierId)) : null;
    let pricing = null;
    if (tier && roomPainted > 0) {
      const rate = Number(tier.ratePerSqft) || 0;
      const cost = round2(roomPainted * rate);
      pricing = { brandName: brand.name, tierName: tier.name, ratePerSqft: rate, area: roomPainted, cost };
      cur.cost.paint += cost;
      const key = `${brand._id}:${tier._id}:${scope}`;
      const b = lineBuckets.get(key) || { brand: brand.name, tier: tier.name, scope, rate, area: 0, cost: 0 };
      b.area = round2(b.area + roomPainted);
      b.cost = round2(b.cost + cost);
      lineBuckets.set(key, b);
    } else if (roomPainted > 0) {
      unpricedRooms.push(room.name || 'Room');
    }

    // Empty-string ids (an unpicked room from the app) must become null, or the ObjectId cast fails.
    // what this room costs and the material it needs, so the vendor and admin can read the quotation room by room
    const rc = Object.fromEntries(Object.entries(cur.cost).map(([k, v]) => [k, round2(v)]));
    rc.total = round2(Object.values(rc).reduce((t, v) => t + v, 0));
    const roomMaterials = buildMaterialList(cur.materials);
    cur = null;
    return {
      ...room, brandId: room.brandId || null, tierId: room.tierId || null, scope, walls, ceiling, sqft: roomPainted, pricing: pricing || undefined,
      finishMode: roomWise ? 'ROOM' : 'WALL', finish: roomWise ? pickFinish(room.finish) : undefined, cost: rc, materialList: roomMaterials
    };
  });

  const additionalChargesInput = [];
  let interiorCost = 0;
  let exteriorCost = 0;
  for (const b of lineBuckets.values()) {
    additionalChargesInput.push({
      title: `${b.brand} ${b.tier} – ${b.scope === 'EXTERIOR' ? 'Exterior' : 'Interior'}`,
      amount: b.cost,
      remarks: `${b.area} sqft @ ₹${b.rate}/sqft`
    });
    if (b.scope === 'EXTERIOR') exteriorCost += b.cost; else interiorCost += b.cost;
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
      interiors: round2(interiorCost),
      exteriors: round2(exteriorCost),
      others: round2(waterproofingTotal + openingTotal + finishTotal + seepageTotal + crackSealCost + addOnTotal),
      delivery: deliveryCharge
    },
    totals: { labourCost: 0, waterproofingCost: round2(waterproofingTotal), openingPaintCost: round2(openingTotal), finishCost: round2(finishTotal) },
    unpricedRooms,
    vendorExtras,
    materialList: buildMaterialList(materialBuckets)
  };
};

module.exports = { buildSimpleQuoteInputs };
