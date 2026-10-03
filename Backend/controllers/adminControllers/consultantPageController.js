const mongoose = require('mongoose');
const ConsultantProduct = require('../../models/ConsultantProduct');
const Zone = require('../../models/Zone');
const ConsultantPage = require('../../models/ConsultantPage');
const Category = require('../../models/Category');

// Admin get/save for an IMAGE_CONSULTANT category's storefront page (set price + page blocks).
// See models/ConsultantPage.js. The page is upserted per category, so there is nothing to
// "create" first — GET returns an empty shell until the admin saves once.

const MAX_BLOCKS = 60;
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const strList = (v, maxItems = 30, maxLen = 300) =>
  (Array.isArray(v) ? v : []).map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems);
// Image/video URLs must be http(s) — blocks are rendered straight into <img>/<video>/<iframe>.
const url = (v) => {
  const s = str(v, 1000);
  return /^https?:\/\//i.test(s) ? s : '';
};
const urlList = (v, maxItems = 20) =>
  (Array.isArray(v) ? v : []).map(url).filter(Boolean).slice(0, maxItems);

// Never trust the shape the client sends: keep only the fields each block type actually renders.
const sanitizeBlock = (b) => {
  if (!b || typeof b !== 'object') return null;
  const d = b.data && typeof b.data === 'object' ? b.data : {};
  const base = { id: str(b.id, 60) || `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, type: b.type, enabled: b.enabled !== false };
  switch (b.type) {
    case 'banner':
      return { ...base, data: { images: urlList(d.images, 10), title: str(d.title, 150), subtitle: str(d.subtitle, 300) } };
    case 'heading':
      return { ...base, data: { text: str(d.text, 200), align: ['left', 'center'].includes(d.align) ? d.align : 'left' } };
    case 'text':
      return { ...base, data: { text: str(d.text, 5000) } };
    case 'image':
      return { ...base, data: { url: url(d.url), caption: str(d.caption, 200) } };
    case 'gallery':
      return { ...base, data: { title: str(d.title, 150), images: urlList(d.images, 20) } };
    case 'video':
      return { ...base, data: { url: url(d.url), title: str(d.title, 150) } };
    case 'set_price':
      return { ...base, data: { ctaLabel: str(d.ctaLabel, 60) } };
    case 'products':
      return { ...base, data: { title: str(d.title, 150), subtitle: str(d.subtitle, 300), columns: [2, 3].includes(Number(d.columns)) ? Number(d.columns) : 2 } };
    case 'features':
      return { ...base, data: { title: str(d.title, 150), items: strList(d.items, 30, 200) } };
    case 'faq':
      return {
        ...base,
        data: {
          title: str(d.title, 150),
          items: (Array.isArray(d.items) ? d.items : [])
            .map((it) => ({ q: str(it?.q, 300), a: str(it?.a, 2000) }))
            .filter((it) => it.q && it.a)
            .slice(0, 30)
        }
      };
    case 'spacer':
      return { ...base, data: { height: Math.min(Math.max(Number(d.height) || 16, 4), 120) } };
    default:
      return null;
  }
};

exports.sanitizeBlock = sanitizeBlock;

const sanitizePriceBreakdown = (items) =>
  (Array.isArray(items) ? items : [])
    .map((it) => ({
      title: str(it?.title, 150),
      subtitle: str(it?.subtitle, 200),
      icon: str(it?.icon, 50) || 'base',
      iconUrl: url(it?.iconUrl) || str(it?.iconUrl, 1000),
      price: num(it?.price),
      isIncluded: !!it?.isIncluded
    }))
    .filter((it) => it.title)
    .slice(0, 20);

exports.getPage = async (req, res) => {
  try {
    const { categoryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return res.status(400).json({ success: false, message: 'Invalid category' });
    }
    const page = await ConsultantPage.findOne({ categoryId }).populate('consultantVendorId', 'name businessName phone').lean();
    
    // Clean any legacy fallback mockup strings if stored in DB
    if (page) {
      if (page.conceptBadge === 'COMPLETE WALL CONCEPT') page.conceptBadge = '';
      if (page.dimensionNote && (page.dimensionNote.includes('8 × 10') || page.dimensionNote.includes('8 x 10'))) page.dimensionNote = '';
      if (page.extraCostNote && (page.extraCostNote.includes('TV unit & LED') || page.extraCostNote.includes('TV unit'))) page.extraCostNote = '';
      if (page.materialSampleText === 'Touch & feel material samples at home') page.materialSampleText = '';
      if (page.estimatedTotalNote === 'Final quotation after site measurement and material selection.') page.estimatedTotalNote = '';
      if (page.consultationNote === 'Adjusted in final bill') page.consultationNote = '';
      if (Array.isArray(page.priceBreakdown)) {
        page.priceBreakdown = page.priceBreakdown.filter(it => 
          it.title !== 'Base wall design' && 
          it.title !== 'Floating TV unit' && 
          it.title !== 'Warm LED lighting' && 
          it.title !== 'Installation & finishing'
        );
      }
    }

    res.status(200).json({
      success: true,
      data: page || {
        categoryId,
        conceptBadge: '',
        setTitle: '',
        dimensionNote: '',
        extraCostNote: '',
        setPrice: 0,
        setMrp: 0,
        priceBreakdown: [],
        estimatedTotalNote: '',
        showMaterialSampleBanner: false,
        materialSampleText: '',
        consultationFee: 0,
        consultationNote: '',
        setDescription: '',
        setIncludes: [],
        setImages: [],
        blocks: [],
        consultantVendorId: null
      }
    });
  } catch (error) {
    console.error('Error fetching consultant page:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch page', error: error.message });
  }
};

exports.savePage = async (req, res) => {
  try {
    const { categoryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return res.status(400).json({ success: false, message: 'Invalid category' });
    }
    const category = await Category.findById(categoryId).select('_id');
    if (!category) return res.status(400).json({ success: false, message: 'Selected category does not exist' });

    const body = req.body || {};
    if (Array.isArray(body.blocks) && body.blocks.length > MAX_BLOCKS) {
      return res.status(400).json({ success: false, message: `A page can have at most ${MAX_BLOCKS} blocks` });
    }

    const seen = new Set();
    const blocks = (Array.isArray(body.blocks) ? body.blocks : [])
      .map(sanitizeBlock)
      .filter(Boolean)
      .filter((b) => (seen.has(b.id) ? false : seen.add(b.id)));

    const updateFields = {
      conceptBadge: str(body.conceptBadge, 100),
      setTitle: str(body.setTitle, 150),
      dimensionNote: str(body.dimensionNote, 150),
      extraCostNote: str(body.extraCostNote, 200),
      priceBreakdown: sanitizePriceBreakdown(body.priceBreakdown),
      estimatedTotalNote: str(body.estimatedTotalNote, 300),
      showMaterialSampleBanner: !!body.showMaterialSampleBanner,
      materialSampleText: str(body.materialSampleText, 200),
      consultationFee: num(body.consultationFee),
      consultationNote: str(body.consultationNote, 150),
      setDescription: str(body.setDescription, 2000),
      setIncludes: strList(body.setIncludes, 30, 200),
      setImages: urlList(body.setImages, 10),
      blocks,
      updatedBy: req.user?._id || null
    };

    if (body.setPrice !== undefined) updateFields.setPrice = num(body.setPrice);
    if (body.setMrp !== undefined) updateFields.setMrp = num(body.setMrp);

    const page = await ConsultantPage.findOneAndUpdate(
      { categoryId },
      { $set: updateFields },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.status(200).json({ success: true, message: 'Page saved', data: page });
  } catch (error) {
    console.error('Error saving consultant page:', error);
    res.status(500).json({ success: false, message: 'Failed to save page', error: error.message });
  }
};

// ── Category (complete set) & product display prices ─────────────────────────────────────────
// Set on the service wizard's Pricing Matrix step, in the same modal as the consultation fee: pick
// what the price is for (the category's complete set, or one product), the zones (none = the
// default for every zone) and the price / M.R.P. These are display-only — the customer is charged
// just the consultation fee (a normal PricingConfig row, see utils/consultantFee.js). Stored as a
// default price + per-zone rows on ConsultantPage (set) / ConsultantProduct (products); a zone row
// with isActive:false hides the item in that zone.
const upsertZoneRow = (rows, zoneId, price, mrp, isActive) => {
  const list = Array.isArray(rows) ? rows : [];
  const i = list.findIndex((r) => String(r.zoneId) === String(zoneId));
  const row = { zoneId, price, mrp, isActive };
  if (i === -1) list.push(row); else list[i] = row;
  return list;
};

// Resolves { doc, kind } for a target ('set' or a product id) in this category.
const loadTarget = async (categoryId, target) => {
  if (target === 'set') {
    const doc = await ConsultantPage.findOneAndUpdate({ categoryId }, { $setOnInsert: { categoryId } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    return { doc, kind: 'set' };
  }
  if (!mongoose.Types.ObjectId.isValid(target)) return null;
  const doc = await ConsultantProduct.findOne({ _id: target, categoryId, isDeleted: false });
  return doc ? { doc, kind: 'product' } : null;
};

exports.saveItemPrice = async (req, res) => {
  try {
    const { categoryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return res.status(400).json({ success: false, message: 'Invalid category' });
    }
    const category = await Category.findById(categoryId).select('zoneIds').lean();
    if (!category) return res.status(400).json({ success: false, message: 'Selected category does not exist' });

    const body = req.body || {};
    const price = num(body.price);
    const mrp = num(body.mrp);
    if (mrp > 0 && mrp < price) {
      return res.status(400).json({ success: false, message: 'M.R.P. cannot be lower than the price' });
    }

    // Zones must exist and belong to the category (a category limited to Indore can't get a Gondia price).
    const categoryZones = new Set((category.zoneIds || []).map(String));
    const knownZones = new Set((await Zone.find({}).select('_id').lean()).map((z) => String(z._id)));
    const zoneIds = Array.from(new Set((Array.isArray(body.zoneIds) ? body.zoneIds : []).map(String)));
    for (const z of zoneIds) {
      if (!knownZones.has(z)) return res.status(400).json({ success: false, message: 'Unknown zone selected' });
      if (categoryZones.size > 0 && !categoryZones.has(z)) {
        return res.status(400).json({ success: false, message: 'A selected zone is not enabled for this category' });
      }
    }

    const loaded = await loadTarget(categoryId, String(body.target || ''));
    if (!loaded) return res.status(404).json({ success: false, message: 'Product not found in this category' });
    const { doc, kind } = loaded;
    const rowsField = kind === 'set' ? 'setZonePrices' : 'zonePrices';

    if (zoneIds.length === 0) {
      // No zone picked = the default price every zone falls back to.
      if (kind === 'set') { doc.setPrice = price; doc.setMrp = mrp; } else { doc.price = price; doc.mrp = mrp; }
    } else {
      zoneIds.forEach((z) => upsertZoneRow(doc[rowsField], z, price, mrp, body.isActive !== false));
      doc.markModified(rowsField);
    }
    doc.updatedBy = req.user?._id || null;
    await doc.save();

    res.status(200).json({ success: true, message: 'Price saved' });
  } catch (error) {
    console.error('Error saving item price:', error);
    res.status(500).json({ success: false, message: 'Failed to save price', error: error.message });
  }
};

exports.deleteItemPrice = async (req, res) => {
  try {
    const { categoryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return res.status(400).json({ success: false, message: 'Invalid category' });
    }
    const target = String(req.query.target || '');
    const zoneId = String(req.query.zoneId || '');
    const loaded = await loadTarget(categoryId, target);
    if (!loaded) return res.status(404).json({ success: false, message: 'Product not found in this category' });
    const { doc, kind } = loaded;

    if (!zoneId || zoneId === 'global') {
      if (kind === 'set') { doc.setPrice = 0; doc.setMrp = 0; } else { doc.price = 0; doc.mrp = 0; }
    } else {
      const field = kind === 'set' ? 'setZonePrices' : 'zonePrices';
      doc[field] = (doc[field] || []).filter((r) => String(r.zoneId) !== zoneId);
    }
    doc.updatedBy = req.user?._id || null;
    await doc.save();
    res.status(200).json({ success: true, message: 'Price removed' });
  } catch (error) {
    console.error('Error deleting item price:', error);
    res.status(500).json({ success: false, message: 'Failed to remove price', error: error.message });
  }
};

// The one vendor consultation requests are sent to. vendorId empty/null clears the assignment.
exports.assignConsultant = async (req, res) => {
  try {
    const { categoryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return res.status(400).json({ success: false, message: 'Invalid category' });
    }
    const category = await Category.findById(categoryId).select('_id').lean();
    if (!category) return res.status(400).json({ success: false, message: 'Selected category does not exist' });

    let consultantVendorId = null;
    if (req.body?.vendorId) {
      if (!mongoose.Types.ObjectId.isValid(req.body.vendorId)) {
        return res.status(400).json({ success: false, message: 'Invalid consultant vendor' });
      }
      const Vendor = require('../../models/Vendor');
      const vendor = await Vendor.findById(req.body.vendorId).select('isActive').lean();
      if (!vendor) return res.status(400).json({ success: false, message: 'Selected consultant vendor does not exist' });
      if (vendor.isActive === false) return res.status(400).json({ success: false, message: 'Selected vendor is inactive' });
      consultantVendorId = vendor._id;
    }
    await ConsultantPage.findOneAndUpdate(
      { categoryId },
      { $set: { consultantVendorId, updatedBy: req.user?._id || null } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    res.status(200).json({ success: true, message: consultantVendorId ? 'Consultant assigned' : 'Consultant removed' });
  } catch (error) {
    console.error('Error assigning consultant:', error);
    res.status(500).json({ success: false, message: 'Failed to assign consultant', error: error.message });
  }
};

// Vendor picker for "assign consultant": approved, active vendors matching a name/phone search.
exports.searchConsultantVendors = async (req, res) => {
  try {
    const Vendor = require('../../models/Vendor');
    const q = String(req.query.q || '').trim().slice(0, 60);
    const filter = { isActive: true };
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: rx }, { businessName: rx }, { phone: rx }];
    }
    const vendors = await Vendor.find(filter).select('name businessName phone approvalStatus').sort({ name: 1 }).limit(20).lean();
    res.status(200).json({ success: true, data: vendors });
  } catch (error) {
    console.error('Error searching consultant vendors:', error);
    res.status(500).json({ success: false, message: 'Failed to search vendors', error: error.message });
  }
};
