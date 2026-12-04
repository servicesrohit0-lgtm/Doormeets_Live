/**
 * Re-runs the room-driven pricing engine on an already-saved painting quotation, exactly as the
 * vendor's own "update" does, and saves the result — for when the rate card or the calculator's
 * own rules change and an already-saved quotation needs its numbers refreshed without the vendor
 * having to open and resend it. Safe to re-run; it just recomputes from the quotation's own rooms.
 *
 * Run: node scripts/recalcPaintingQuotation.js <quotationId> [quotationId2 ...]
 */
require('dotenv').config();
const mongoose = require('mongoose');
const PaintingQuotation = require('../models/PaintingQuotation');
const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingSettings = require('../models/PaintingSettings');
const PaintingRateCard = require('../models/PaintingRateCard');
const { computeQuotationDetails } = require('../utils/paintingCalculator');
const { buildSimpleQuoteInputs } = require('../utils/paintingSimpleCalculator');

const recalcOne = async (id) => {
  const quotation = await PaintingQuotation.findById(id);
  if (!quotation) { console.log(`${id}: not found`); return; }
  if (!Array.isArray(quotation.rooms) || !quotation.rooms.length) { console.log(`${id}: no rooms, skipped`); return; }

  const before = quotation.summary?.grandTotal;

  let settingsSnapshot = quotation.settingsSnapshot;
  let settingsProfileId = quotation.settingsProfileId;
  let settingsVersion = quotation.settingsVersion;
  if (!settingsSnapshot) {
    const activeSettings = await PaintingSettings.findOne({ isDefault: true }).populate('activeVersionId');
    if (activeSettings) {
      settingsProfileId = activeSettings._id;
      settingsVersion = activeSettings.publishedVersion || activeSettings.currentVersion;
      settingsSnapshot = activeSettings.activeVersionId?.snapshot || null;
    }
  }

  const rateCard = await PaintingRateCard.getCard();
  const derived = await buildSimpleQuoteInputs(quotation.rooms, rateCard, {
    seepage: quotation.vendorExtras?.seepage || [],
    addOns: quotation.vendorExtras?.addOns || [],
    applicationMethodId: quotation.applicationMethod?.methodId || null
  });

  const propertyType = (await PaintingConsultation.findById(quotation.consultationId).select('propertyType').lean())?.propertyType || '';
  const property = { ...derived.property, propertyType };
  const gstPercentage = Number(rateCard.gstPercentage) || 18;

  const calculations = await computeQuotationDetails(
    property,
    derived.productsInput,
    [],
    derived.additionalChargesInput,
    quotation.discount,
    gstPercentage,
    settingsSnapshot,
    quotation.calculationVersion || '1.1.0'
  );
  if (!calculations.success) {
    console.log(`${id}: calculation failed`, calculations.validationErrors);
    return;
  }

  quotation.rooms = derived.rooms;
  if (derived.vendorExtras !== undefined) quotation.vendorExtras = derived.vendorExtras;
  if (derived.materialList !== undefined) quotation.materialList = derived.materialList;
  if (derived.applicationMethod !== undefined) quotation.applicationMethod = derived.applicationMethod;
  if (derived.labourSummary !== undefined) quotation.labourSummary = derived.labourSummary;
  if (derived.categoryBreakdown) {
    quotation.categoryBreakdown = derived.categoryBreakdown;
    quotation.deliveryCharge = derived.categoryBreakdown.delivery;
  }
  quotation.products = calculations.products;
  quotation.labour = calculations.labour;
  quotation.additionalCharges = calculations.additionalCharges;
  quotation.discount = calculations.discount;
  quotation.gst = calculations.gst;
  quotation.summary = calculations.summary;

  quotation.settingsProfileId = settingsProfileId;
  quotation.settingsVersion = settingsVersion;
  quotation.settingsSnapshot = settingsSnapshot;

  quotation.calculationTimestamp = calculations.audit.calculationTimestamp;
  quotation.engineVersion = calculations.audit.engineVersion;
  quotation.calculationDurationMs = calculations.audit.durationMs;
  quotation.validationResults = calculations.validationErrors;
  quotation.validationWarnings = calculations.validationWarnings;

  quotation.interiorArea = property?.interiorArea || 0;
  quotation.exteriorArea = property?.exteriorArea || 0;
  quotation.calculation = {
    paintCost: calculations.summary.materialCost,
    puttyCost: calculations.puttyQuantity * 15,
    primerCost: calculations.primerQuantity * 20,
    labourCost: calculations.summary.labourCost,
    additionalServicesCost: calculations.summary.additionalCharges,
    discount: calculations.summary.discount,
    gst: calculations.summary.gst,
    grandTotal: calculations.summary.grandTotal
  };

  await quotation.save();
  console.log(`${id}: grand total ₹${before} -> ₹${quotation.summary.grandTotal}`);
};

const run = async () => {
  const ids = process.argv.slice(2);
  if (!ids.length) throw new Error('Usage: node scripts/recalcPaintingQuotation.js <quotationId> [quotationId2 ...]');
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  await mongoose.connect(uri);
  for (const id of ids) {
    await recalcOne(id);
  }
  await mongoose.disconnect();
};

run().catch((err) => { console.error(err); process.exit(1); });
