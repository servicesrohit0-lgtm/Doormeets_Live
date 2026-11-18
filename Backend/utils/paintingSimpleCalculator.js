const PaintBrand = require('../models/PaintBrand');
const { computeWallArea } = require('./paintingRoomCalculator');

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
const buildSimpleQuoteInputs = async (roomsInput = [], rateCard = {}) => {
  const brandIds = [...new Set((roomsInput || []).map((r) => r.brandId).filter(Boolean).map(String))];
  const brands = brandIds.length ? await PaintBrand.find({ _id: { $in: brandIds }, isDeleted: false }).lean() : [];
  const brandMap = new Map(brands.map((b) => [String(b._id), b]));

  const wpRate = new Map((rateCard?.waterproofing || []).map((w) => [w.type, { rate: Number(w.pricePerSqft) || 0, label: w.label || w.type }]));
  // paints for doors / windows (admin's list); an inactive or deleted one is not charged
  const openingPaint = new Map((rateCard?.openingPaints || []).filter((p) => p.isActive !== false).map((p) => [String(p._id), p]));
  const openingBuckets = new Map(); // paint id -> { name, rate, area, cost, doors, windows }
  let openingTotal = 0;

  let interiorArea = 0;
  let exteriorArea = 0;
  let ceilingArea = 0;
  let waterproofingTotal = 0;

  // One price line per (brand, tier, interior|exterior)
  const lineBuckets = new Map();
  const wpBuckets = new Map();
  const unpricedRooms = [];

  const computedRooms = (roomsInput || []).map((room) => {
    const scope = room.scope === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';

    const walls = (room.walls || []).map((wall) => {
      const { gross, deductionArea, netArea, doorsArea, windowsArea, cupboardsArea } = computeWallArea(wall);
      const paintingRequired = wall.paintingRequired !== false;
      const repairType = ['NONE', 'PUTTY', 'PRIMER'].includes(wall.repairType) ? wall.repairType : 'NONE';
      const paintedArea = paintingRequired ? netArea : 0;
      if (scope === 'INTERIOR') interiorArea += paintedArea; else exteriorArea += paintedArea;

      const waterproofing = (wall.waterproofing || []).map((wp) => {
        const area = waterproofingAreaOf(wp);
        const info = wpRate.get(wp.type) || { rate: 0, label: wp.type };
        const cost = round2(area * info.rate);
        waterproofingTotal += cost;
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
          openingTotal += cost;
          const b = openingBuckets.get(String(paint._id)) || { name: paint.name, rate, area: 0, cost: 0, doors: 0, windows: 0 };
          b.area = round2(b.area + itemArea);
          b.cost = round2(b.cost + cost);
          b[kind] += 1;
          openingBuckets.set(String(paint._id), b);
          return { width: d.width, height: d.height, area: itemArea, paintId: paint._id, paintName: paint.name, paintRate: rate, paintCost: cost };
        });
      });

      return {
        ...wall,
        deductions,
        grossArea: gross,
        deductionArea,
        netArea,
        paintingRequired,
        repairType,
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
      ceiling = {
        ...ceiling,
        area: gross,
        paintingRequired: required,
        repairType: ['NONE', 'PUTTY', 'PRIMER'].includes(ceiling.repairType) ? ceiling.repairType : 'NONE'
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
      const key = `${brand._id}:${tier._id}:${scope}`;
      const b = lineBuckets.get(key) || { brand: brand.name, tier: tier.name, scope, rate, area: 0, cost: 0 };
      b.area = round2(b.area + roomPainted);
      b.cost = round2(b.cost + cost);
      lineBuckets.set(key, b);
    } else if (roomPainted > 0) {
      unpricedRooms.push(room.name || 'Room');
    }

    // Empty-string ids (an unpicked room from the app) must become null, or the ObjectId cast fails.
    return { ...room, brandId: room.brandId || null, tierId: room.tierId || null, scope, walls, ceiling, sqft: roomPainted, pricing: pricing || undefined };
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

  for (const b of openingBuckets.values()) {
    const what = [b.doors ? `${b.doors} door${b.doors === 1 ? '' : 's'}` : '', b.windows ? `${b.windows} window${b.windows === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ');
    additionalChargesInput.push({ title: `${b.name} – doors & windows`, amount: b.cost, remarks: `${what}: ${b.area} sqft @ ₹${b.rate}/sqft` });
  }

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
      others: round2(waterproofingTotal + openingTotal),
      delivery: deliveryCharge
    },
    totals: { labourCost: 0, waterproofingCost: round2(waterproofingTotal), openingPaintCost: round2(openingTotal) },
    unpricedRooms
  };
};

module.exports = { buildSimpleQuoteInputs };
