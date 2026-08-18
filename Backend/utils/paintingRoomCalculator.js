const LabourRate = require('../models/LabourRate');
const PaintProduct = require('../models/PaintProduct');

/**
 * Turns a vendor's room-by-room, wall-by-wall scoping (Urban-Company-style) into the flat
 * products/labour/additionalCharges shape `paintingCalculator.computeQuotationDetails` already
 * knows how to price, tax, and discount.
 *
 * WHY THIS EXISTS RATHER THAN EXTENDING computeQuotationDetails DIRECTLY:
 * That engine prices one labour rate per INTERIOR/EXTERIOR application across a single area
 * figure — it has no concept of a wall's own repair type or shade. Rebuilding it to understand
 * walls would touch the tested pack-size/GST/discount math that every other painting quotation
 * (including the legacy flat-area vendor flow) already depends on. Instead this module does the
 * wall-level area and labour-tier math itself — server-side, never trusting a client-supplied
 * net area — and hands the RESULT to the existing engine as ordinary product/charge line items,
 * so GST, discount, and the grand total are still computed in exactly one place.
 *
 * AREA MATH IS AUTHORITATIVE HERE: a wall's `netArea` sent by the client is ignored and always
 * recomputed from `width * height` minus its own deduction items. The one thing a vendor client
 * cannot inflate without it being caught on review is the raw dimensions themselves — the same
 * trust boundary the rest of this measurement-driven flow already has to accept.
 */

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Deduction items (doors/windows/cupboards) use width/height.
const areaOf = (item) => {
  if (item && Number.isFinite(Number(item.area)) && Number(item.area) > 0) return Number(item.area);
  return round2((Number(item?.width) || 0) * (Number(item?.height) || 0));
};

// Waterproofing items use length/width (matching waterproofingItemSchema) — a distinct naming
// convention from deduction items, so this is deliberately not the same helper as areaOf above.
const waterproofingAreaOf = (item) => {
  if (item && Number.isFinite(Number(item.area)) && Number(item.area) > 0) return Number(item.area);
  return round2((Number(item?.length) || 0) * (Number(item?.width) || 0));
};

/**
 * Gross minus every deducted door/window/cupboard on that wall. Deduction can never exceed
 * gross — a badly-measured deduction shrinks the wall to 0, not negative.
 */
const computeWallArea = (wall) => {
  const gross = round2((Number(wall?.width) || 0) * (Number(wall?.height) || 0));
  const doors = (wall?.deductions?.doors || []).reduce((s, d) => s + areaOf(d), 0);
  const windows = (wall?.deductions?.windows || []).reduce((s, d) => s + areaOf(d), 0);
  const cupboards = (wall?.deductions?.cupboards || []).reduce((s, d) => s + areaOf(d), 0);
  const deductionArea = round2(doors + windows + cupboards);
  const netArea = round2(Math.max(0, gross - deductionArea));
  return { gross, deductionArea, netArea, doorsArea: round2(doors), windowsArea: round2(windows), cupboardsArea: round2(cupboards) };
};

/**
 * Resolves the labour rate for one (application, repairType, painterCategory) combination.
 * Prefers the most specific row admin has configured, falling back to ANY/ANY so a platform
 * that never configured category- or repair-specific rates keeps working exactly as before.
 */
const resolveLabourRate = (labourRates, { application, repairType, painterCategory }) => {
  const candidates = [
    { repairType, painterCategory },
    { repairType, painterCategory: 'ANY' },
    { repairType: 'ANY', painterCategory },
    { repairType: 'ANY', painterCategory: 'ANY' }
  ];
  for (const c of candidates) {
    const match = labourRates.find((r) =>
      r.application === application &&
      (r.repairType || 'ANY') === c.repairType &&
      (r.painterCategory || 'ANY') === c.painterCategory &&
      r.status !== false
    );
    if (match) return match;
  }
  return null;
};

const WATERPROOFING_LABELS = {
  TILE_GROUTING_HEAVY: 'Tile Grouting + Heavy Waterproofing',
  LIGHT_WATERPROOFING: 'Light Waterproofing',
  BRICK_WATERPROOFING: 'Brick Waterproofing',
  TERRACE_WATERPROOFING: 'Terrace Waterproofing'
};

/**
 * @param {Array} roomsInput - raw rooms as the vendor app sends them (gross dims + deduction
 *        items; net areas and costs are ignored even if present).
 * @param {Object} settingsSnapshot - the painting settings version snapshot (waterproofing
 *        rates, painter day rates, delivery charge).
 * @param {String} painterCategory - 'POD' | 'SMB', used to resolve category-specific labour rates.
 * @returns {Promise<Object>} { rooms, property, productsInput, additionalChargesInput, totals }
 *          — `rooms` is the server-computed version of the input, safe to persist as-is;
 *          `productsInput`/`additionalChargesInput` are ready to hand to computeQuotationDetails.
 */
const buildQuoteInputsFromRooms = async (roomsInput = [], settingsSnapshot = {}, painterCategory = 'POD') => {
  const labourRates = await LabourRate.find({ status: { $ne: false } }).lean();
  const waterproofingRateMap = new Map(
    (settingsSnapshot?.waterproofingRates || []).map((r) => [r.type, Number(r.pricePerSqft) || 0])
  );

  let interiorArea = 0;
  let exteriorArea = 0;
  let ceilingArea = 0;

  // Labour cost is bucketed per (application, repairType) pair so admins configuring different
  // rates for "repaint only" vs "putty prep" vs "primer prep" see that reflected as distinct
  // charge lines, not averaged away.
  const labourBuckets = new Map(); // key -> { application, repairType, area, rate, cost }
  let waterproofingCost = 0;
  const waterproofingLines = [];

  // One product line per (room, productType) — a room's whole wall/ceiling area for a given
  // product, matching the granularity computeQuotationDetails already pack-optimises against.
  const productAreaByKey = new Map(); // `${roomIdx}:${productType}` -> { productId, area }

  const computedRooms = roomsInput.map((room, roomIdx) => {
    const scope = room.scope === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';
    const addProductArea = (productType, productId, area) => {
      if (!productId || area <= 0) return;
      const key = `${roomIdx}:${productType}`;
      const existing = productAreaByKey.get(key) || { productId, productType, area: 0, scope };
      existing.area = round2(existing.area + area);
      productAreaByKey.set(key, existing);
    };
    const addLabour = (application, repairType, area) => {
      if (area <= 0) return;
      const key = `${application}:${repairType}`;
      const bucket = labourBuckets.get(key) || { application, repairType, area: 0 };
      bucket.area = round2(bucket.area + area);
      labourBuckets.set(key, bucket);
    };

    const walls = (room.walls || []).map((wall) => {
      const { gross, deductionArea, netArea, doorsArea, windowsArea, cupboardsArea } = computeWallArea(wall);
      const paintingRequired = wall.paintingRequired !== false;
      const repairType = ['NONE', 'PUTTY', 'PRIMER'].includes(wall.repairType) ? wall.repairType : 'NONE';

      if (paintingRequired && netArea > 0) {
        if (scope === 'INTERIOR') interiorArea += netArea; else exteriorArea += netArea;
        addLabour(scope, repairType, netArea);
        if (repairType === 'PUTTY') addProductArea('Putty', room.puttyProductId, netArea);
        if (repairType === 'PRIMER') addProductArea('Primer', room.primerProductId, netArea);
        addProductArea('Paint', room.paintProductId, netArea);
      }

      const waterproofing = (wall.waterproofing || []).map((wp) => {
        const area = waterproofingAreaOf(wp);
        const rate = waterproofingRateMap.get(wp.type) || 0;
        const cost = round2(area * rate);
        waterproofingCost += cost;
        if (cost > 0) {
          waterproofingLines.push({ room: room.name, wall: wall.name, type: wp.type, area, cost });
        }
        return { ...wp, area, ratePerSqft: rate, cost };
      });

      return {
        ...wall,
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
    if (ceiling.included) {
      const grossCeiling = round2((Number(ceiling.length) || 0) * (Number(ceiling.width) || 0));
      const ceilingPaintingRequired = ceiling.paintingRequired !== false;
      const ceilingRepairType = ['NONE', 'PUTTY', 'PRIMER'].includes(ceiling.repairType) ? ceiling.repairType : 'NONE';

      if (ceilingPaintingRequired && grossCeiling > 0) {
        ceilingArea += grossCeiling;
        // Ceiling labour is tracked as its own application-independent bucket so it is never
        // silently merged into a wall's interior/exterior figures.
        addLabour('CEILING', ceilingRepairType, grossCeiling);
        if (ceilingRepairType === 'PUTTY') addProductArea('Putty', room.puttyProductId, grossCeiling);
        if (ceilingRepairType === 'PRIMER') addProductArea('Primer', room.primerProductId, grossCeiling);
        addProductArea('Paint', room.paintProductId, grossCeiling);
      }

      ceiling = { ...ceiling, area: grossCeiling, paintingRequired: ceilingPaintingRequired, repairType: ceilingRepairType };
    }

    const roomNetArea = round2(
      walls.reduce((s, w) => s + (w.paintingRequired ? w.netArea : 0), 0) + (ceiling.area || 0)
    );

    return { ...room, scope, walls, ceiling, sqft: roomNetArea };
  });

  // ── Resolve labour buckets into priced additionalCharges lines ──────────────────
  const additionalChargesInput = [];
  let labourCostTotal = 0;
  for (const bucket of labourBuckets.values()) {
    const application = bucket.application === 'CEILING' ? 'INTERIOR' : bucket.application;
    const rateDoc = resolveLabourRate(labourRates, { application, repairType: bucket.repairType, painterCategory });
    const pricePerSqft = rateDoc ? Number(rateDoc.pricePerSqft) : 0;
    const cost = round2(bucket.area * pricePerSqft);
    labourCostTotal += cost;
    const repairLabel = { NONE: 'Repaint', PUTTY: 'Putty Prep', PRIMER: 'Primer Prep' }[bucket.repairType];
    additionalChargesInput.push({
      title: `Labour – ${bucket.application === 'CEILING' ? 'Ceiling' : bucket.application === 'INTERIOR' ? 'Interior' : 'Exterior'} (${repairLabel})`,
      amount: cost,
      remarks: rateDoc
        ? `${bucket.area} sqft @ ₹${pricePerSqft}/sqft`
        : `${bucket.area} sqft — no matching labour rate configured, priced at ₹0`
    });
  }

  // ── Waterproofing, grouped by type into one line each ────────────────────────────
  const waterproofingByType = new Map();
  for (const line of waterproofingLines) {
    const existing = waterproofingByType.get(line.type) || { area: 0, cost: 0 };
    existing.area = round2(existing.area + line.area);
    existing.cost = round2(existing.cost + line.cost);
    waterproofingByType.set(line.type, existing);
  }
  for (const [type, agg] of waterproofingByType.entries()) {
    additionalChargesInput.push({
      title: WATERPROOFING_LABELS[type] || type,
      amount: agg.cost,
      remarks: `${agg.area} sqft`
    });
  }

  // ── Project delivery charge — pushed through the same additionalCharges bucket so it
  // shares the one GST/discount computation every other line goes through (consistent with how
  // computeQuotationDetails already treats every additional charge), but also returned as its
  // own number so the quotation document and summary UI can show it as a distinct line without
  // having to find it by title inside the additionalCharges array.
  const deliveryCharge = round2(Number(settingsSnapshot?.projectDeliveryCharge) || 0);
  if (deliveryCharge > 0) {
    additionalChargesInput.push({ title: 'Project Delivery Charges', amount: deliveryCharge, remarks: '' });
  }

  // ── Products, one line per (room, productType), ready for computeQuotationDetails ─
  const productEntries = [...productAreaByKey.values()];
  const productsInput = productEntries.map((p) => ({
    productId: p.productId,
    appliedArea: p.area,
    selectedPackSize: { size: 1, unit: 'Litre' }
  }));

  // ── Category breakdown for the Quote Summary screen (Interiors / Exteriors / Others /
  // Delivery). This is a DISPLAY estimate, not the bill: material cost here is a simple
  // area/coverage * price figure, while the persisted, billed total always comes from
  // computeQuotationDetails's pack-optimised run on productsInput above. The two can differ by
  // a few rupees where a product's real-world pack sizes don't divide evenly — that rounding
  // belongs to the authoritative total, not to this grouping.
  const productIds = [...new Set(productEntries.map((p) => String(p.productId)))];
  const productDocs = productIds.length ? await PaintProduct.find({ _id: { $in: productIds } }).lean() : [];
  const productMap = new Map(productDocs.map((p) => [String(p._id), p]));

  let interiorMaterial = 0;
  let exteriorMaterial = 0;
  for (const entry of productEntries) {
    const product = productMap.get(String(entry.productId));
    if (!product) continue;
    const coverage = Number(product.coverage?.value) || 1;
    const estCost = round2((entry.area / coverage) * Number(product.price || 0));
    if (entry.scope === 'EXTERIOR') exteriorMaterial += estCost; else interiorMaterial += estCost;
  }

  let interiorLabour = 0;
  let exteriorLabour = 0;
  for (const bucket of labourBuckets.values()) {
    const rateDoc = resolveLabourRate(labourRates, {
      application: bucket.application === 'CEILING' ? 'INTERIOR' : bucket.application,
      repairType: bucket.repairType,
      painterCategory
    });
    const cost = round2(bucket.area * (rateDoc ? Number(rateDoc.pricePerSqft) : 0));
    if (bucket.application === 'EXTERIOR') exteriorLabour += cost; else interiorLabour += cost;
  }

  const categoryBreakdown = {
    interiors: round2(interiorMaterial + interiorLabour),
    exteriors: round2(exteriorMaterial + exteriorLabour),
    others: round2(waterproofingCost),
    delivery: deliveryCharge
  };

  return {
    rooms: computedRooms,
    property: {
      interiorArea: round2(interiorArea),
      exteriorArea: round2(exteriorArea),
      ceilingArea: round2(ceilingArea),
      balconyArea: 0,
      totalPaintableArea: round2(interiorArea + exteriorArea + ceilingArea)
    },
    productsInput,
    additionalChargesInput,
    deliveryCharge,
    categoryBreakdown,
    totals: {
      labourCost: round2(labourCostTotal),
      waterproofingCost: round2(waterproofingCost)
    }
  };
};

module.exports = { buildQuoteInputsFromRooms, computeWallArea, resolveLabourRate };
