const InteriorPageDesign = require('../models/InteriorPageDesign');

// Defaults reproduce the pages exactly as they looked before the design was configurable.
const DEFAULTS = {
  product: {
    showTag: true,
    showSizeNote: true,
    showExtraNote: true,
    showDescription: true,
    showPriceDetails: true,
    priceDetailsTitle: 'Price details',
    showEstimatedTotal: true,
    estimatedTotalLabel: 'Estimated total',
    showElements: true,
    elementsTitle: 'Explore Element Images',
    elementColumns: 2,
    showMaterialBanner: true,
    showFaq: true,
    faqTitle: 'FAQ',
    consultationLabel: 'Consultation',
    bookButtonLabel: 'Book at-home Consultation',
    imageFit: 'contain',
    imageAspectRatio: '4/3'
  },
  element: {
    showBreadcrumb: true,
    showElementId: true,
    showBadge: true,
    priceLabel: 'Get it at',
    showDeliveryNote: true,
    showSpecs: true,
    specsTitle: 'Product Specifications',
    showIncluded: true,
    includedTitle: 'Included with This Element',
    showAccordions: true,
    showDisclaimer: true,
    backLabel: 'Back to Full Design',
    buttonLabel: 'Book Consultation',
    imageFit: 'contain',
    imageAspectRatio: '4/3'
  }
};

const clean = (kind, input) => {
  const out = {};
  const src = input && typeof input === 'object' ? input : {};
  for (const [key, def] of Object.entries(DEFAULTS[kind])) {
    const v = src[key];
    if (typeof def === 'boolean') out[key] = typeof v === 'boolean' ? v : def;
    else if (typeof def === 'number') out[key] = [2, 3].includes(Number(v)) ? Number(v) : def;
    else if (key === 'imageFit') out[key] = ['contain', 'cover'].includes(v) ? v : def;
    else if (key === 'imageAspectRatio') out[key] = ['4/3', '1/1', '16/9'].includes(v) ? v : def;
    else out[key] = typeof v === 'string' ? v.trim().slice(0, 60) || def : def;
  }
  return out;
};

const getDesign = async () => {
  const doc = await InteriorPageDesign.findOne({ key: 'default' }).lean();
  return { product: clean('product', doc?.product), element: clean('element', doc?.element) };
};

module.exports = { DEFAULTS, clean, getDesign };
