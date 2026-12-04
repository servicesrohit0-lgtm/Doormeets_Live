const PaintingQuotation = require('../../models/PaintingQuotation');
const PaintingConsultation = require('../../models/PaintingConsultation');
const PaintProduct = require('../../models/PaintProduct');
const LabourRate = require('../../models/LabourRate');
const Vendor = require('../../models/Vendor');
const PaintingEstimate = require('../../models/PaintingEstimate');
const PaintingSettings = require('../../models/PaintingSettings');
const PaintingSettingsVersion = require('../../models/PaintingSettingsVersion');
const { computeQuotationDetails } = require('../../utils/paintingCalculator');
const { buildSimpleQuoteInputs } = require('../../utils/paintingSimpleCalculator');
const PaintingRateCard = require('../../models/PaintingRateCard');
const PaintBrand = require('../../models/PaintBrand');

/**
 * The room-scoping vendor flow sends raw `rooms[]` (gross wall/ceiling dimensions + deduction
 * items) and no flat `property`/`products`/`labour` — those are derived here, server-side, via
 * paintingRoomCalculator. A caller that still sends the legacy flat shape (property/products/
 * labour supplied directly, as the old brand-picker wizard does) is left completely alone: this
 * only engages when `rooms` is present and the flat fields are not, so neither path can silently
 * clobber the other's expectations.
 */
const deriveInputs = async (body, settingsSnapshot, propertyType = '') => {
  const isRoomDriven = Array.isArray(body.rooms) && body.rooms.length > 0 && !body.products && !body.labour;
  if (!isRoomDriven) {
    return {
      rooms: body.rooms || [],
      property: body.property,
      products: body.products || [],
      labour: body.labour || [],
      additionalCharges: body.additionalCharges || [],
      deliveryCharge: 0,
      categoryBreakdown: null,
      gstPercentage: null,
      unpricedRooms: [],
      vendorExtras: undefined,
      materialList: undefined,
      applicationMethod: undefined,
      labourSummary: undefined
    };
  }
  // Simple pricing: area x the brand tier's ₹/sqft the vendor picked for each room, plus the labour
  // (area x coats x the brand's rate) and the rate card's waterproofing / delivery / GST.
  // See utils/paintingSimpleCalculator.js.
  const rateCard = await PaintingRateCard.getCard();
  const derived = await buildSimpleQuoteInputs(body.rooms, rateCard, {
    seepage: body.seepage,
    addOns: body.extraAddOns,
    applicationMethodId: body.applicationMethodId || null
  });
  return {
    rooms: derived.rooms,
    property: { ...derived.property, propertyType: propertyType || '' },
    products: derived.productsInput,
    labour: [],
    additionalCharges: derived.additionalChargesInput,
    deliveryCharge: derived.deliveryCharge,
    categoryBreakdown: derived.categoryBreakdown,
    gstPercentage: Number(rateCard.gstPercentage),
    unpricedRooms: derived.unpricedRooms,
    vendorExtras: derived.vendorExtras,
    materialList: derived.materialList,
    applicationMethod: derived.applicationMethod,
    labourSummary: derived.labourSummary
  };
};

// The vendor may change and resend the quotation until the customer accepts it.
const EDITABLE = ['DRAFT', 'ADMIN_REJECTED', 'REVISION_REQUESTED', 'SENT_TO_CUSTOMER'];

// GET /api/vendor/painting/colors?brandId= — the colours admin added for a brand (image / swatch, code, extra ₹/sq ft)
exports.getColors = async (req, res) => {
  try {
    const PaintColor = require('../../models/PaintColor');
    const q = { isDeleted: false, status: true };
    if (req.query.brandId) q.brandId = req.query.brandId;
    const colors = await PaintColor.find(q).sort({ displayOrder: 1, name: 1 }).select('brandId name code hex image ratePerSqft').lean();
    const card = await PaintingRateCard.getCard();

    // A brand can have its own putty / primer rate (Admin > Quote Rates > Putty, primer & seepage);
    // a brand with none, or a blank rate, falls back to the plain rate below it.
    const bf = req.query.brandId ? (card.brandFinishes || []).find((b) => String(b.brandId) === String(req.query.brandId)) : null;
    const puttySingle = bf?.putty?.singleRate || card.puttySingleRate || 0;
    const primerSingle = bf?.primer?.singleRate || card.primerSingleRate || card.primerRate || 0;
    // FRESH / REGULAR condition-specific rate sets: a blank rate falls back to the brand's flat
    // rate above, then the global one — same fallback chain the pricing engine uses.
    const finishConditionSet = (flat, cond) => {
      const single = Number(cond?.singleRate) || flat.single;
      return {
        single,
        double: Number(cond?.doubleRate) || (cond?.singleRate ? single * 2 : flat.double),
        triple: Number(cond?.tripleRate) || (cond?.singleRate ? single * 3 : flat.triple)
      };
    };
    const conditionSet = (kind, cond) => {
      const flat = kind === 'putty' ? { single: puttySingle, double: bf?.putty?.doubleRate || card.puttyDoubleRate || 0, triple: bf?.putty?.tripleRate || card.puttyTripleRate || 0 }
        : { single: primerSingle, double: bf?.primer?.doubleRate || card.primerDoubleRate || primerSingle * 2, triple: bf?.primer?.tripleRate || card.primerTripleRate || primerSingle * 3 };
      return finishConditionSet(flat, bf?.[cond]?.[kind]);
    };
    res.json({
      success: true, data: colors,
      putty: {
        single: puttySingle,
        double: bf?.putty?.doubleRate || card.puttyDoubleRate || 0,
        triple: bf?.putty?.tripleRate || card.puttyTripleRate || 0
      },
      primerRate: card.primerRate || 0,
      primer: {
        single: primerSingle,
        double: bf?.primer?.doubleRate || card.primerDoubleRate || primerSingle * 2,
        triple: bf?.primer?.tripleRate || card.primerTripleRate || primerSingle * 3
      },
      fresh: { putty: conditionSet('putty', 'fresh'), primer: conditionSet('primer', 'fresh') },
      regular: { putty: conditionSet('putty', 'regular'), primer: conditionSet('primer', 'regular') },
      // Global finishes (Admin > Add-ons > extra finishes) — no Fresh/Regular split, same for every brand.
      extraFinishes: (card.extraFinishes || []).filter((f) => f.isActive !== false)
        .map((f) => ({ _id: f._id, name: f.name, single: f.singleRate || 0, double: f.doubleRate || 0, triple: f.tripleRate || 0 }))
        // Custom finishes added for this brand only — each with its own Fresh/Regular rate set,
        // falling back to its own flat rate, the same chain putty/primer use.
        .concat((bf?.customFinishes || []).filter((f) => f.isActive !== false).map((f) => {
          const flat = { single: f.rate?.singleRate || 0, double: f.rate?.doubleRate || 0, triple: f.rate?.tripleRate || 0 };
          return {
            _id: f._id, name: f.name, ...flat,
            fresh: finishConditionSet(flat, f.fresh), regular: finishConditionSet(flat, f.regular)
          };
        }))
    });
  } catch (error) {
    console.error('Error fetching paint colours for vendor:', error);
    res.status(500).json({ success: false, message: 'Failed to load colours' });
  }
};

// GET /api/vendor/painting/extras - seepage rate, the add-ons the vendor can put on the quotation,
// and the exterior paints the "Add exterior" page offers (each with its own paint + labour rate)
exports.getExtras = async (req, res) => {
  try {
    const { exteriorPaintOptions } = require('../../utils/paintingExterior');
    const [card, exteriorPaints] = await Promise.all([PaintingRateCard.getCard(), exteriorPaintOptions()]);
    res.json({
      success: true,
      data: {
        seepageRatePerSqft: card.seepageRatePerSqft || 0,
        // the part of the quotation's labour a painting vendor earns (Painting Settings), before taxes and deductions
        vendorLabourPercent: Number(card.payoutRules?.vendorLabourPercent ?? 100),
        crackSeal: { price: card.crackSealPrice || 0, coverageSqft: card.crackSealCoverageSqft || 0 },
        addOns: (card.vendorAddOns || []).filter((a) => a.isActive !== false).map((a) => ({ _id: a._id, name: a.name, description: a.description || '', price: a.price || 0, unit: a.unit || 'FIXED' })),
        exteriorPaints: exteriorPaints.map((p) => ({
          _id: p._id, name: p.name, description: p.description || '',
          ratePerSqft: Number(p.ratePerSqft) || 0, labourRatePerSqft: Number(p.labourRatePerSqft) || 0,
          colors: (p.colors || []).map((c) => ({ _id: c._id, name: c.name, code: c.code, hex: c.hex || '', image: c.image || '', ratePerSqft: Number(c.ratePerSqft) || 0 }))
        }))
      }
    });
  } catch (error) {
    console.error('Error fetching painting extras:', error);
    res.status(500).json({ success: false, message: 'Failed to load the add-ons' });
  }
};

// GET /api/vendor/painting/opening-paints — the paints a door / window can be given
exports.getOpeningPaints = async (req, res) => {
  try {
    const card = await PaintingRateCard.getCard();
    res.json({ success: true, data: (card.openingPaints || []).filter((p) => p.isActive !== false) });
  } catch (error) {
    console.error('Error fetching door/window paints:', error);
    res.status(500).json({ success: false, message: 'Failed to load the door / window paints' });
  }
};

// Helper to log version snapshot from vendor actions
const logVersionSnapshot = async (quotation, changedById, changeSummary) => {
  const vendor = await Vendor.findById(changedById);
  const vendorName = vendor ? vendor.name : 'Vendor';
  
  quotation.versions.push({
    version: quotation.currentVersion,
    changedBy: changedById,
    changedByName: vendorName,
    changedByType: 'VENDOR',
    changeSummary,
    createdAt: new Date(),
    snapshot: {
      property: quotation.property,
      products: quotation.products,
      labour: quotation.labour,
      additionalCharges: quotation.additionalCharges,
      discount: quotation.discount,
      gst: quotation.gst,
      summary: quotation.summary,
      remarks: quotation.remarks,
      attachments: quotation.attachments
    }
  });
};


// GET /api/vendor/painting/quotations/:consultationId
exports.getQuotationByConsultationId = async (req, res) => {
  try {
    const { consultationId } = req.params;
    const vendorId = req.user.id;

    const quotation = await PaintingQuotation.findOne({ consultationId, vendorId })
      .populate('products.productId')
      .populate('labour.labourRateId');

    res.status(200).json({
      success: true,
      data: quotation || null
    });
  } catch (error) {
    console.error('Error fetching quotation by consultation ID:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch quotation', error: error.message });
  }
};

// POST /api/vendor/painting/quotations
exports.createQuotation = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const {
      consultationId,
      discount,
      gstPercentage = 18,
      remarks,
      attachments,
      painterDays,
      painterCategory,
      jobStartDate
    } = req.body;

    if (!consultationId) {
      return res.status(400).json({ success: false, message: 'Consultation ID is required.' });
    }

    const consultation = await PaintingConsultation.findOne({ _id: consultationId, vendorId });
    if (!consultation) {
      return res.status(404).json({ success: false, message: 'Consultation not found or not accepted by this vendor.' });
    }

    // Fetch active settings snapshot prior to calculation
    const activeSettings = await PaintingSettings.findOne({ isDefault: true }).populate('activeVersionId');
    const settingsSnapshot = activeSettings?.activeVersionId?.snapshot || null;

    const { rooms, property, products, labour, additionalCharges, categoryBreakdown, gstPercentage: derivedGst, unpricedRooms, vendorExtras, materialList, applicationMethod, labourSummary } =
      await deriveInputs(req.body, settingsSnapshot, consultation.propertyType);
    const effectiveGst = derivedGst !== null && derivedGst !== undefined && Number.isFinite(derivedGst) ? derivedGst : gstPercentage;

    // Run dynamic calculations using centralized engine
    const calculations = await computeQuotationDetails(
      property,
      products,
      labour,
      additionalCharges,
      discount,
      effectiveGst,
      settingsSnapshot,
      '1.1.0'
    );

    if (!calculations.success) {
      return res.status(400).json({
        success: false,
        message: 'Quotation validation failed',
        errors: calculations.validationErrors
      });
    }

    // Keep legacy fields populated for backup
    const legacyCalculation = {
      paintCost: calculations.summary.materialCost,
      puttyCost: calculations.puttyQuantity * 15, // estimation
      primerCost: calculations.primerQuantity * 20, // estimation
      labourCost: calculations.summary.labourCost,
      additionalServicesCost: calculations.summary.additionalCharges,
      discount: calculations.summary.discount,
      gst: calculations.summary.gst,
      grandTotal: calculations.summary.grandTotal
    };

    const quotation = await PaintingQuotation.create({
      consultationId,
      customerId: consultation.userId,
      vendorId,
      status: 'DRAFT',
      property,
      rooms,
      products: calculations.products,
      labour: calculations.labour,
      additionalCharges: calculations.additionalCharges,
      discount: calculations.discount,
      gst: calculations.gst,
      summary: calculations.summary,
      remarks: remarks || {},
      attachments: attachments || {},

      // Final quotation configuration (Urban-Company "Other Details" step)
      painterDays: Number(painterDays) || 0,
      painterCategory: painterCategory === 'SMB' ? 'SMB' : 'POD',
      jobStartDate: jobStartDate || null,
      deliveryCharge: categoryBreakdown ? categoryBreakdown.delivery : 0,
      categoryBreakdown: categoryBreakdown || undefined,
      vendorExtras: vendorExtras || null,
      materialList: materialList || null,
      applicationMethod: applicationMethod || undefined,
      labourSummary: labourSummary || null,

      // Settings & Engine Audit Metadata
      settingsProfileId: activeSettings ? activeSettings._id : null,
      settingsVersion: activeSettings ? (activeSettings.publishedVersion || activeSettings.currentVersion) : 1,
      settingsSnapshot,
      calculationVersion: '1.1.0',
      calculationTimestamp: calculations.audit.calculationTimestamp,
      engineVersion: calculations.audit.engineVersion,
      calculationDurationMs: calculations.audit.durationMs,
      validationResults: calculations.validationErrors,
      validationWarnings: calculations.validationWarnings,
      
      // Legacy backups
      interiorArea: property?.interiorArea || 0,
      exteriorArea: property?.exteriorArea || 0,
      calculation: legacyCalculation
    });

    // Update consultation with the draft quotation
    consultation.quotationId = quotation._id;
    await consultation.save();

    res.status(201).json({
      success: true,
      message: 'Quotation draft created successfully',
      data: quotation,
      unpricedRooms
    });
  } catch (error) {
    console.error('Error creating quotation draft:', error);
    res.status(500).json({ success: false, message: 'Failed to create quotation draft', error: error.message });
  }
};

// PUT /api/vendor/painting/quotations/:id
exports.updateQuotation = async (req, res) => {
  try {
    const { id } = req.params;
    const vendorId = req.user.id;
    const {
      discount,
      gstPercentage = 18,
      remarks,
      attachments,
      painterDays,
      painterCategory,
      jobStartDate
    } = req.body;

    const quotation = await PaintingQuotation.findOne({ _id: id, vendorId });
    if (!quotation) {
      return res.status(404).json({ success: false, message: 'Quotation not found.' });
    }

    // Editable until the customer accepts it (SENT_TO_CUSTOMER = the customer has it but has not decided)
    if (!EDITABLE.includes(quotation.status)) {
      return res.status(400).json({
        success: false,
        message: `Quotation is in ${quotation.status} status and cannot be edited.`
      });
    }

    // Changing a quote the customer already has takes it back from them until the vendor resends it,
    // so the customer can never accept a half-edited quote.
    if (quotation.status === 'SENT_TO_CUSTOMER') {
      quotation.status = 'DRAFT';
      quotation.review = quotation.review || {};
      quotation.review.status = 'DRAFT';
      if (quotation.consultationId) {
        await PaintingConsultation.updateOne({ _id: quotation.consultationId, status: 'QUOTE_GENERATED' }, { $set: { status: 'INSPECTION_IN_PROGRESS' } });
      }
    }

    // Fetch snapshot dynamically if not present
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

    const { rooms, property, products, labour, additionalCharges, categoryBreakdown, gstPercentage: derivedGst, unpricedRooms, vendorExtras, materialList, applicationMethod, labourSummary } =
      await deriveInputs(req.body, settingsSnapshot, (await PaintingConsultation.findById(quotation.consultationId).select('propertyType').lean())?.propertyType);
    const effectiveGst = derivedGst !== null && derivedGst !== undefined && Number.isFinite(derivedGst) ? derivedGst : gstPercentage;

    // Run calculations using engine with snapshot
    const calculations = await computeQuotationDetails(
      property,
      products,
      labour,
      additionalCharges,
      discount,
      effectiveGst,
      settingsSnapshot,
      quotation.calculationVersion || '1.1.0'
    );

    if (!calculations.success) {
      return res.status(400).json({
        success: false,
        message: 'Quotation validation failed',
        errors: calculations.validationErrors
      });
    }

    const legacyCalculation = {
      paintCost: calculations.summary.materialCost,
      puttyCost: calculations.puttyQuantity * 15,
      primerCost: calculations.primerQuantity * 20,
      labourCost: calculations.summary.labourCost,
      additionalServicesCost: calculations.summary.additionalCharges,
      discount: calculations.summary.discount,
      gst: calculations.summary.gst,
      grandTotal: calculations.summary.grandTotal
    };

    // Update fields
    quotation.property = property;
    if (rooms && rooms.length) {
      quotation.rooms = rooms;
    }
    quotation.painterDays = painterDays !== undefined ? (Number(painterDays) || 0) : quotation.painterDays;
    quotation.painterCategory = painterCategory === 'SMB' || painterCategory === 'POD' ? painterCategory : quotation.painterCategory;
    quotation.jobStartDate = jobStartDate !== undefined ? (jobStartDate || null) : quotation.jobStartDate;
    if (vendorExtras !== undefined) quotation.vendorExtras = vendorExtras;
    if (materialList !== undefined) quotation.materialList = materialList;
    if (applicationMethod !== undefined) quotation.applicationMethod = applicationMethod;
    if (labourSummary !== undefined) quotation.labourSummary = labourSummary;
    if (categoryBreakdown) {
      quotation.categoryBreakdown = categoryBreakdown;
      quotation.deliveryCharge = categoryBreakdown.delivery;
    }
    quotation.products = calculations.products;
    quotation.labour = calculations.labour;
    quotation.additionalCharges = calculations.additionalCharges;
    quotation.discount = calculations.discount;
    quotation.gst = calculations.gst;
    quotation.summary = calculations.summary;
    quotation.remarks = remarks || {};
    quotation.attachments = attachments || {};

    quotation.settingsProfileId = settingsProfileId;
    quotation.settingsVersion = settingsVersion;
    quotation.settingsSnapshot = settingsSnapshot;

    // Calculation version parameters
    quotation.calculationTimestamp = calculations.audit.calculationTimestamp;
    quotation.engineVersion = calculations.audit.engineVersion;
    quotation.calculationDurationMs = calculations.audit.durationMs;
    quotation.validationResults = calculations.validationErrors;
    quotation.validationWarnings = calculations.validationWarnings;

    // Legacy updates
    quotation.interiorArea = property?.interiorArea || 0;
    quotation.exteriorArea = property?.exteriorArea || 0;
    quotation.calculation = legacyCalculation;

    await quotation.save();

    res.status(200).json({
      success: true,
      message: 'Quotation draft updated successfully',
      data: quotation,
      unpricedRooms
    });
  } catch (error) {
    console.error('Error updating quotation draft:', error);
    res.status(500).json({ success: false, message: 'Failed to update quotation draft', error: error.message });
  }
};

// POST /api/vendor/painting/quotations/:id/submit
exports.submitQuotation = async (req, res) => {
  try {
    const { id } = req.params;
    const vendorId = req.user.id;

    const quotation = await PaintingQuotation.findOne({ _id: id, vendorId });
    if (!quotation) {
      return res.status(404).json({ success: false, message: 'Quotation not found.' });
    }

    if (!EDITABLE.includes(quotation.status)) {
      return res.status(400).json({
        success: false,
        message: quotation.status === 'SUBMITTED_TO_ADMIN' || quotation.status === 'CUSTOMER_ACCEPTED' || quotation.status === 'ADMIN_APPROVED'
          ? 'The customer has already accepted this quotation, so it can no longer be changed.'
          : `Quotation cannot be submitted as it is currently in ${quotation.status} status.`
      });
    }

    // the first send needs the site location confirmed from the spot (admin can switch this off or set it)
    if (!quotation.customerSharedAt) {
      const { rulesOf, hasPoint } = require('../../utils/paintingSiteCheck');
      if (rulesOf(await require('../../models/PaintingRateCard').getCard()).enabled) {
        const survey = await PaintingConsultation.findById(quotation.consultationId).select('siteLocation').lean();
        if (survey && !hasPoint(survey.siteLocation)) {
          return res.status(400).json({ success: false, code: 'SITE_NOT_CONFIRMED', message: 'Confirm the site location first (step 1 of the quotation).' });
        }
      }
    }

     // a quote that was sent before and is being sent again (after an edit / admin rejection) is a new version
     const isRevision = ['REVISION_REQUESTED', 'ADMIN_REJECTED', 'SENT_TO_CUSTOMER'].includes(quotation.status) || !!quotation.customerSharedAt;

     // A resubmitted quote starts the customer's add-on choice afresh: drop the old ticks and
     // re-price without them, so a stale selection never rides along on the revised bill.
     if ((quotation.addOns || []).length || (quotation.additionalCharges || []).some((c) => c.kind === 'ADDON')) {
       const { priceWithAddOns } = require('../../utils/paintingAddOns');
       const repriced = await priceWithAddOns(quotation, []);
       if (repriced.success) {
         quotation.additionalCharges = repriced.additionalCharges;
         quotation.discount = repriced.discount;
         quotation.gst = repriced.gst;
         quotation.summary = repriced.summary;
       }
       quotation.addOns = [];
     }
     quotation.customerConfirmedAt = null;

     // The customer sees the quote first (add-ons + final bill); their confirmation is what sends it to admin.
     quotation.status = 'SENT_TO_CUSTOMER';
     quotation.customerSharedAt = new Date();
     if (isRevision) {
       quotation.currentVersion = (quotation.currentVersion || 1) + 1;
       await logVersionSnapshot(quotation, vendorId, 'Vendor Revision');
     } else {
       quotation.currentVersion = 1;
       await logVersionSnapshot(quotation, vendorId, 'Vendor Draft');
     }
     
     // Reset review status to match submission
     quotation.review = quotation.review || {};
     quotation.review.status = 'SENT_TO_CUSTOMER';

     await quotation.save();

    // Make the quote visible to the customer on their painting page
    let recipientUserId = quotation.customerId;
    if (quotation.consultationId) {
      const consultation = await PaintingConsultation.findById(quotation.consultationId);
      if (consultation) {
        consultation.status = 'QUOTE_GENERATED';
        consultation.quotationId = quotation._id;
        await consultation.save();
        recipientUserId = recipientUserId || consultation.userId;
      }
    }

    // Notify the customer that their quotation is ready (Non-blocking)
    (async () => {
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        if (recipientUserId) {
          await createNotification({
            userId: recipientUserId,
            type: 'general',
            title: isRevision ? 'Your Painting Quotation was Updated' : 'Your Painting Quotation is Ready',
            message: `Your painting quotation of ₹${quotation.summary?.grandTotal || quotation.calculation?.grandTotal} is ready. Choose add-ons and confirm your final bill.`,
            relatedId: quotation.consultationId,
            relatedType: 'booking',
            data: { isPainting: true, consultationId: quotation.consultationId }
          });
        }
      } catch (e) {
        console.error('Non-blocking customer notification error:', e);
      }
    })();

    res.status(200).json({
      success: true,
      message: 'Quotation sent to the customer.',
      data: quotation
    });
  } catch (error) {
    console.error('Error submitting quotation to admin:', error);
    res.status(500).json({ success: false, message: 'Failed to submit quotation', error: error.message });
  }
};

// GET /api/vendor/painting/products
exports.getProducts = async (req, res) => {
  try {
    const products = await PaintProduct.find({ isDeleted: false, status: true })
      .populate('brandId', 'name code logo')
      .sort({ displayOrder: 1, productName: 1 });

    res.status(200).json({
      success: true,
      data: products
    });
  } catch (error) {
    console.error('Error fetching products for vendor:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch products', error: error.message });
  }
};

// GET /api/vendor/painting/labour-rates
exports.getLabourRates = async (req, res) => {
  try {
    const rates = await LabourRate.find({ status: true })
      .sort({ workType: 1 });

    res.status(200).json({
      success: true,
      data: rates
    });
  } catch (error) {
    console.error('Error fetching labour rates for vendor:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch labour rates', error: error.message });
  }
};

// GET /api/vendor/painting/settings
exports.getSettingsForVendor = async (req, res) => {
  try {
    const defaultProfile = await PaintingSettings.findOne({ isDefault: true }).populate('activeVersionId');
    res.status(200).json({ success: true, data: defaultProfile });
  } catch (error) {
    console.error('Error fetching settings for vendor:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch settings', error: error.message });
  }
};


// GET /api/vendor/painting/brands — what the vendor picks from per room: active brands with their
// active tiers (the PAINT ₹/sqft) and their labour rates, the application methods (Roller / Spray)
// to choose from, plus the GST the quote will use.
exports.getBrandsForVendor = async (req, res) => {
  try {
    const PaintApplicationMethod = require('../../models/PaintApplicationMethod');
    const [brands, methods, globalSettings] = await Promise.all([
      PaintBrand.find({ isDeleted: false, status: true }).sort({ displayOrder: 1, name: 1 }).lean(),
      PaintApplicationMethod.find({ isDeleted: false, status: true }).sort({ displayOrder: 1, name: 1 }).lean(),
      require('../../models/Settings').findOne({ type: 'global' }).select('serviceGstPercentage').lean()
    ]);
    const data = brands
      .map((b) => ({
        _id: b._id,
        name: b.name,
        logo: b.logo?.url || null,
        description: b.description || '',
        // which methods this brand may be used with ([] = any of them)
        applicationMethodIds: (b.applicationMethodIds || []).map(String),
        // one labour rate per sq ft per coat, charged on putty, primer and the paint alike
        labour: { ratePerSqft: Number(b.labour?.ratePerSqft) || 0 },
        tiers: (b.tiers || [])
          .filter((t) => t.status !== false)
          .map((t) => ({ _id: t._id, name: t.name, ratePerSqft: t.ratePerSqft, description: t.description || '' }))
      }))
      .filter((b) => b.tiers.length > 0);
    res.status(200).json({
      success: true,
      data,
      methods: methods.map((m) => ({ _id: m._id, name: m.name, description: m.description || '' })),
      gstPercentage: Number.isFinite(Number(globalSettings?.serviceGstPercentage)) ? Number(globalSettings.serviceGstPercentage) : 18
    });
  } catch (error) {
    console.error('Error fetching painting brands for vendor:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch brands', error: error.message });
  }
};

// GET /api/vendor/painting/template/:consultationId — the rooms admin set for the painting service this
// customer booked (e.g. 2BHK), already expanded into the individual areas the vendor has to measure:
// "Bedroom x2" comes back as "Bedroom 1" and "Bedroom 2", each with its wall count and whether a ceiling is
// part of it. Also returns what the customer picked in "Get an estimate" so the quote can start from it.
// `data: null` when the service has no rooms set up.
exports.getTemplateForConsultation = async (req, res) => {
  try {
    const consultation = await PaintingConsultation.findOne({ _id: req.params.consultationId, vendorId: req.user.id })
      .select('propertyType estimateServiceId estimate').lean();
    if (!consultation) {
      return res.status(404).json({ success: false, message: 'Consultation not found or not accepted by this vendor.' });
    }
    const est = consultation.estimateServiceId ? await PaintingEstimate.findOne({ serviceId: consultation.estimateServiceId }).lean() : null;
    if (!est || !(est.rooms || []).length) {
      return res.status(200).json({ success: true, data: null, propertyType: consultation.propertyType, estimate: consultation.estimate || null });
    }

    const rooms = [];
    for (const line of est.rooms || []) {
      const qty = Math.max(1, Number(line.quantity) || 1);
      for (let i = 1; i <= qty; i++) {
        const base = qty > 1 ? `${line.name} ${i}` : line.name;
        const common = { roomCode: line.roomCode, wallCount: Math.max(1, Number(line.wallCount) || 4), hasCeiling: !!line.hasCeiling };
        if (line.scope === 'BOTH') {
          // Painted inside AND outside: one area for each.
          rooms.push({ ...common, name: `${base} (Interior)`, scope: 'INTERIOR' });
          rooms.push({ ...common, name: `${base} (Exterior)`, scope: 'EXTERIOR', hasCeiling: false });
        } else {
          rooms.push({ ...common, name: base, scope: line.scope === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR' });
        }
      }
    }
    res.status(200).json({
      success: true,
      data: { _id: est._id, name: consultation.propertyType, propertyType: consultation.propertyType, rooms },
      estimate: consultation.estimate || null
    });
  } catch (error) {
    console.error('Error fetching template for consultation:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch template', error: error.message });
  }
};
