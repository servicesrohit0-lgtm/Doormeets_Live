const mongoose = require('mongoose');

// The few painting prices that are not tied to a brand, in one place: GST, the project delivery
// charge and the waterproofing rates (per sq ft). One document for the whole platform.
const WATERPROOFING_TYPES = [
  { type: 'LIGHT_WATERPROOFING', label: 'Light Waterproofing' },
  { type: 'BRICK_WATERPROOFING', label: 'Brick Waterproofing' },
  { type: 'TERRACE_WATERPROOFING', label: 'Terrace Waterproofing' },
  { type: 'TILE_GROUTING_HEAVY', label: 'Tile Grouting + Heavy Waterproofing' }
];

const rateCardSchema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true },
  gstPercentage: { type: Number, default: 18, min: 0 },
  deliveryCharge: { type: Number, default: 0, min: 0 },
  // Putty put on a wall (priced per sq ft of the wall's painted area): one hath or two.
  puttySingleRate: { type: Number, default: 0, min: 0 },
  puttyDoubleRate: { type: Number, default: 0, min: 0 },
  // 3 hath. 4 or more hath = the 3-hath rate + the 1-hath rate for every hath beyond the third.
  puttyTripleRate: { type: Number, default: 0, min: 0 },
  // what one pack covers (e.g. 1 L = 200 sq ft, 250 ml = 50 sq ft): used for the material list
  puttyPacks: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] },
  // Primer, per sq ft for one coat (the vendor picks how many coats).
  primerRate: { type: Number, default: 0, min: 0 },
  // Primer by hath, like putty (blank double / triple fall back to single x 2 / x 3).
  primerSingleRate: { type: Number, default: 0, min: 0 },
  primerDoubleRate: { type: Number, default: 0, min: 0 },
  primerTripleRate: { type: Number, default: 0, min: 0 },
  // what one pack covers (e.g. 1 L = 200 sq ft, 250 ml = 50 sq ft): used for the material list
  primerPacks: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] },
  // Putty / primer priced separately for a specific brand (e.g. Asian Paint's putty rate can differ
  // from JSW's). The vendor picks a brand on the quote; a brand with no entry here, or a blank rate,
  // falls back to the plain rate above.
  brandFinishes: [{
    _id: false,
    brandId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaintBrand', required: true },
    // Legacy flat rates: used when the wall's condition is not FRESH/REGULAR, or when the
    // condition-specific set below is blank (further fallback).
    putty: {
      singleRate: { type: Number, default: 0, min: 0 },
      doubleRate: { type: Number, default: 0, min: 0 },
      tripleRate: { type: Number, default: 0, min: 0 },
      packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] }
    },
    primer: {
      singleRate: { type: Number, default: 0, min: 0 },
      doubleRate: { type: Number, default: 0, min: 0 },
      tripleRate: { type: Number, default: 0, min: 0 },
      packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] }
    },
    // FRESH (new wall, never painted) and REGULAR (repaint) each have their own putty/primer rate set.
    // A wall carries its own condition (wallCondition); a blank rate here falls back to the flat
    // putty/primer above.
    fresh: {
      putty: {
        singleRate: { type: Number, default: 0, min: 0 },
        doubleRate: { type: Number, default: 0, min: 0 },
        tripleRate: { type: Number, default: 0, min: 0 },
        packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] }
      },
      primer: {
        singleRate: { type: Number, default: 0, min: 0 },
        doubleRate: { type: Number, default: 0, min: 0 },
        tripleRate: { type: Number, default: 0, min: 0 },
        packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] }
      }
    },
    regular: {
      putty: {
        singleRate: { type: Number, default: 0, min: 0 },
        doubleRate: { type: Number, default: 0, min: 0 },
        tripleRate: { type: Number, default: 0, min: 0 },
        packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] }
      },
      primer: {
        singleRate: { type: Number, default: 0, min: 0 },
        doubleRate: { type: Number, default: 0, min: 0 },
        tripleRate: { type: Number, default: 0, min: 0 },
        packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] }
      }
    }
  }],
  // Any other finish the admin adds (Sealer, Texture base ...): the vendor picks its hath per wall like putty.
  extraFinishes: [{
    name: { type: String, required: true, trim: true },
    singleRate: { type: Number, default: 0, min: 0 },
    doubleRate: { type: Number, default: 0, min: 0 },
    tripleRate: { type: Number, default: 0, min: 0 },
    // what one pack covers (e.g. 1 L = 200 sq ft, 250 ml = 50 sq ft): used for the material list
    packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] },
    isActive: { type: Boolean, default: true }
  }],
  // Seepage treatment, per sq ft of the affected patch (the vendor enters its width x height).
  seepageRatePerSqft: { type: Number, default: 0, min: 0 },
  // Crack seal used where there is seepage: one pack covers `crackSealCoverageSqft` sq ft and costs `crackSealPrice`
  // (e.g. 50 sq ft = ₹200). The vendor enters the area to seal; it is charged pro rata (price / coverage per sq ft).
  crackSealPrice: { type: Number, default: 0, min: 0 },
  crackSealCoverageSqft: { type: Number, default: 0, min: 0 },
  // The labour INSIDE the two prices above, per sq ft: it does not raise the customer's bill, it is the
  // part of it that counts as labour (the painter gets his % of it).
  seepageLabourRatePerSqft: { type: Number, default: 0, min: 0 },
  crackSealLabourRatePerSqft: { type: Number, default: 0, min: 0 },
  // Extras the vendor adds at the end of the quotation (Roller, Masking, Scaffolding ...). FIXED = price
  // x quantity; PER_SQFT = price x the quotation painted area.
  vendorAddOns: [{
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    price: { type: Number, default: 0, min: 0 },
    unit: { type: String, enum: ['FIXED', 'PER_SQFT'], default: 'FIXED' },
    isActive: { type: Boolean, default: true }
  }],
  // Advance the customer pays as soon as they confirm a quotation (% of its total). 0 = admin sets it per job.
  advancePercent: { type: Number, default: 0, min: 0, max: 100 },
  // The vendor gets this % of the LABOUR on the quotation (Admin > Settings > Painting Settings). Taxes
  // and commissions are not painting settings: see utils/paintingPayoutSplit.js.
  // GPS check of painting work: the survey vendor confirms the site, daily reports must come from near it
  siteCheck: {
    enabled: { type: Boolean, default: true },
    radiusM: { type: Number, default: 300, min: 50, max: 5000 }
  },
  payoutRules: {
    vendorLabourPercent: { type: Number, default: 100, min: 0, max: 100 },
    // when the vendor gets the material money: with the final payout, or as soon as the customer's
    // online advance is in (up to the advance; the rest comes with the payout)
    materialRelease: { type: String, enum: ['completion', 'advance'], default: 'completion' },
    // % of the vendor's earning given after the first day's work report, from the customer's online
    // advance; the rest comes with the final payout. 0 = off.
    vendorAdvancePercent: { type: Number, default: 0, min: 0, max: 100 }
  },
  // Optional extras the customer ticks on the page shown before the final bill (Putty, Primer ...).
  // Admin owns the list and the price: each is charged per sq ft of the quotation's painted area.
  addOns: [{
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    pricePerSqft: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true }
  }],
  // Paint for the doors / windows the vendor deducted from a wall (Enamel, PU ...): admin's list,
  // each charged per sq ft of the door / window area it is put on.
  openingPaints: [{
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    pricePerSqft: { type: Number, default: 0, min: 0 },
    // what one pack covers (e.g. 1 L = 200 sq ft, 250 ml = 50 sq ft): used for the material list
    packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] },
    isActive: { type: Boolean, default: true }
  }],
  waterproofing: [{
    _id: false,
    type: { type: String, required: true },
    label: { type: String, default: '' },
    pricePerSqft: { type: Number, default: 0, min: 0 }
  }]
}, { timestamps: true });

// Always returns the card, creating it (all prices 0) the first time and filling in any
// waterproofing type that is missing, so callers never have to null-check it.
rateCardSchema.statics.getCard = async function () {
  let card = await this.findOne({ key: 'default' });
  if (!card) card = await this.create({ key: 'default', waterproofing: [] });
  const have = new Set(card.waterproofing.map((w) => w.type));
  let changed = false;
  for (const w of WATERPROOFING_TYPES) {
    if (!have.has(w.type)) { card.waterproofing.push({ ...w, pricePerSqft: 0 }); changed = true; }
  }
  if (changed) await card.save();
  return card;
};

module.exports = mongoose.model('PaintingRateCard', rateCardSchema);
module.exports.WATERPROOFING_TYPES = WATERPROOFING_TYPES;
