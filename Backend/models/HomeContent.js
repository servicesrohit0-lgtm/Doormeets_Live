const mongoose = require('mongoose');

/**
 * HomeContent Model
 * Manages homepage content: banners, promos, curated services, etc.
 */
const homeContentSchema = new mongoose.Schema({
  // City association - if null, considered default/fallback
  cityId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'City',
    default: null,
    index: true
  },
  // Zone association (geofenced) - if null, considered default/fallback
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },

  // Banners (main homepage banners)
  banners: [{
    imageUrl: {
      type: String,
      default: ''
    },
    text: {
      type: String,
      default: ''
    },
    targetCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    slug: {
      type: String,
      default: ''
    },
    targetServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null
    },
    scrollToSection: {
      type: String,
      default: ''
    },
    order: {
      type: Number,
      default: 0
    }
  }],

  // Promo Carousel
  promos: [{
    title: {
      type: String,
      required: false,
      default: ''
    },
    subtitle: {
      type: String,
      default: ''
    },
    buttonText: {
      type: String,
      default: 'Explore'
    },
    gradientClass: {
      type: String,
      default: 'from-blue-600 to-blue-800'
    },
    imageUrl: {
      type: String,
      default: ''
    },
    targetCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    slug: {
      type: String,
      default: ''
    },
    targetServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null
    },
    scrollToSection: {
      type: String,
      default: ''
    },
    order: {
      type: Number,
      default: 0
    }
  }],

  // Curated Services
  curated: [{
    title: {
      type: String,
      required: false,
      default: ''
    },
    gifUrl: {
      type: String,
      default: ''
    },
    youtubeUrl: {
      type: String,
      default: ''
    },
    targetCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    targetServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null
    },
    slug: {
      type: String,
      default: ''
    },
    // Zones this item is scoped to. Empty = global (shown in every zone), same convention as
    // OfferBanner.zoneIds — see this schema's other three sections for the identical field.
    zoneIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Zone',
      index: true
    }],
    order: {
      type: Number,
      default: 0
    }
  }],

  // New & Noteworthy
  noteworthy: [{
    title: {
      type: String,
      required: false,
      default: ''
    },
    imageUrl: {
      type: String,
      default: ''
    },
    targetCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    slug: {
      type: String,
      default: ''
    },
    targetServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null
    },
    zoneIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Zone',
      index: true
    }],
    order: {
      type: Number,
      default: 0
    }
  }],

  // Most Booked Services
  booked: [{
    title: {
      type: String,
      required: false,
      default: ''
    },
    rating: {
      type: String,
      default: ''
    },
    reviews: {
      type: String,
      default: ''
    },
    price: {
      type: String,
      default: ''
    },
    originalPrice: {
      type: String,
      default: ''
    },
    discount: {
      type: String,
      default: ''
    },
    imageUrl: {
      type: String,
      default: ''
    },
    targetCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    slug: {
      type: String,
      default: ''
    },
    targetServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null
    },
    zoneIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Zone',
      index: true
    }],
    order: {
      type: Number,
      default: 0
    }
  }],

  // Category Sections
  categorySections: [{
    title: {
      type: String,
      required: true
    },
    seeAllTargetCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    seeAllSlug: {
      type: String,
      default: ''
    },
    seeAllTargetServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null
    },
    zoneIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Zone',
      index: true
    }],
    cards: [{
      title: String,
      imageUrl: String,
      badge: String,
      price: String,
      originalPrice: String,
      discount: String,
      rating: String,
      reviews: String,
      targetCategoryId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Category',
        default: null
      },
      slug: {
        type: String,
        default: ''
      },
      targetServiceId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Service',
        default: null
      }
    }],
    order: {
      type: Number,
      default: 0
    }
  }],

  // Status
  isActive: {
    type: Boolean,
    default: true
  },

  // Section Visibility
  isBannersVisible: { type: Boolean, default: true },
  isPromosVisible: { type: Boolean, default: true },
  isCuratedVisible: { type: Boolean, default: true },
  isNoteworthyVisible: { type: Boolean, default: true },
  isBookedVisible: { type: Boolean, default: true },
  isCategorySectionsVisible: { type: Boolean, default: true },
  isCategoriesVisible: { type: Boolean, default: true },
  isFeaturedSectionsVisible: { type: Boolean, default: true },
  isUpcomingCategoriesVisible: { type: Boolean, default: true },
  isOrderAgainVisible: { type: Boolean, default: true },
  popularServices: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    default: []
  }],
  isPopularServicesVisible: { type: Boolean, default: true },

  // Featured Sections — Admin-curated brand/category showcase below "Order Again"
  featuredSections: [{
    sectionTitle: {
      type: String,
      default: 'Top Brands'
    },
    type: {
      type: String,
      enum: ['brand', 'category'],
      default: 'brand'
    },
    isVisible: {
      type: Boolean,
      default: true
    },
    order: {
      type: Number,
      default: 0
    },
    items: [{
      refId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null
      },
      order: {
        type: Number,
        default: 0
      }
    }]
  }],

  // Trust Section Items
  trustItems: [{
    icon: { type: String, default: '✓' },
    title: { type: String, default: '' },
    description: { type: String, default: '' },
    color: { type: String, default: '#2874F0' }
  }],

  // CTA Banner
  ctaBanner: {
    title: { type: String, default: '' },
    subtitle: { type: String, default: '' },
    buttonText: { type: String, default: 'Book Now' },
    imageUrl: { type: String, default: '' },
    targetCategoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    slug: { type: String, default: '' }
  },

  // How It Works
  howItWorks: {
    title: { type: String, default: 'How it works' },
    steps: [{
      title: { type: String, default: '' },
      description: { type: String, default: '' },
      icon: { type: String, default: '' }
    }]
  },
  isHowItWorksVisible: { type: Boolean, default: true },

  // Section Headers
  sectionHeaders: {
    promoTitle: { type: String, default: '' },
    promoSubtitle: { type: String, default: '' },
    curatedTitle: { type: String, default: '' },
    curatedSubtitle: { type: String, default: '' },
    noteworthyTitle: { type: String, default: '' },
    bookedTitle: { type: String, default: '' },
    sectionsTitle: { type: String, default: '' },
    trustTitle: { type: String, default: '' }
  },

  // Section Order
  sectionOrder: {
    type: [String],
    default: [
      'banners',
      'promos',
      'trustItems',
      'categories',
      'popularServices',
      'upcomingCategories',
      'orderAgain',
      'featuredSections',
      'curated',
      'noteworthy',
      'booked',
      'ctaBanner',
      'howItWorks',
      'categorySections',
      'bottomSection'
    ]
  },
  bottomSection: {
    title: { type: String, default: '' },
    subtitle: { type: String, default: '' },
    description: { type: String, default: '' },
    isVisible: { type: Boolean, default: true }
  }
}, {
  timestamps: true
});

homeContentSchema.statics.getHomeContent = async function (cityId = null, zoneId = null) {
  const defaultContent = await this.findOne({ cityId: null, zoneId: null });

  let specificContent = null;
  if (zoneId) {
    specificContent = await this.findOne({ zoneId });
  } else if (cityId) {
    specificContent = await this.findOne({ cityId, zoneId: null });
  }

  if (!specificContent) {
    if (defaultContent) {
      return defaultContent;
    } else {
      return await this.create({ cityId: cityId || null, zoneId: zoneId || null });
    }
  }

  if (defaultContent && specificContent._id.toString() !== defaultContent._id.toString()) {
    const sectionsToMerge = [
      'promos', 'curated', 'noteworthy', 'booked', 'categorySections',
      'trustItems', 'popularServices', 'featuredSections', 'howItWorks'
    ];

    sectionsToMerge.forEach(key => {
      if (!specificContent[key] || specificContent[key].length === 0) {
        specificContent[key] = defaultContent[key] || [];
      }
    });

    if (!specificContent.ctaBanner || !specificContent.ctaBanner.title) {
      specificContent.ctaBanner = defaultContent.ctaBanner || {};
    }
    if (!specificContent.bottomSection || !specificContent.bottomSection.title) {
      specificContent.bottomSection = defaultContent.bottomSection || {};
    }
    const defSH = defaultContent.sectionHeaders ? (defaultContent.sectionHeaders.toObject ? defaultContent.sectionHeaders.toObject() : defaultContent.sectionHeaders) : {};
    const specSH = specificContent.sectionHeaders ? (specificContent.sectionHeaders.toObject ? specificContent.sectionHeaders.toObject() : specificContent.sectionHeaders) : {};
    specificContent.sectionHeaders = {
      promoTitle: specSH.promoTitle || defSH.promoTitle || '',
      promoSubtitle: specSH.promoSubtitle || defSH.promoSubtitle || '',
      curatedTitle: specSH.curatedTitle || defSH.curatedTitle || '',
      curatedSubtitle: specSH.curatedSubtitle || defSH.curatedSubtitle || '',
      noteworthyTitle: specSH.noteworthyTitle || defSH.noteworthyTitle || '',
      bookedTitle: specSH.bookedTitle || defSH.bookedTitle || '',
      sectionsTitle: specSH.sectionsTitle || defSH.sectionsTitle || '',
      trustTitle: specSH.trustTitle || defSH.trustTitle || ''
    };
    if (!specificContent.sectionOrder || specificContent.sectionOrder.length === 0) {
      specificContent.sectionOrder = defaultContent.sectionOrder || [];
    }
  }

  return specificContent;
};

module.exports = mongoose.model('HomeContent', homeContentSchema);

