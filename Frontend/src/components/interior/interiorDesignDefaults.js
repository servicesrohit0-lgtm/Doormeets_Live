// Same defaults as Backend/utils/interiorDesign.js: the pages look as before until a design is saved.
export const PRODUCT_DESIGN_DEFAULTS = {
  showTag: true, showSizeNote: true, showExtraNote: true, showDescription: true,
  showPriceDetails: true, priceDetailsTitle: 'Price details',
  showEstimatedTotal: true, estimatedTotalLabel: 'Estimated total',
  showElements: true, elementsTitle: 'Explore Element Images', elementColumns: 2,
  showMaterialBanner: true, showFaq: true, faqTitle: 'FAQ',
  consultationLabel: 'Consultation', bookButtonLabel: 'Book at-home Consultation',
  imageFit: 'contain', imageAspectRatio: '4/3'
};

export const ELEMENT_DESIGN_DEFAULTS = {
  showBreadcrumb: true, showElementId: true, showBadge: true,
  priceLabel: 'Get it at', showDeliveryNote: true,
  showSpecs: true, specsTitle: 'Product Specifications',
  showIncluded: true, includedTitle: 'Included with This Element',
  showAccordions: true, showDisclaimer: true,
  backLabel: 'Back to Full Design', buttonLabel: 'Book Consultation',
  imageFit: 'contain', imageAspectRatio: '4/3'
};
