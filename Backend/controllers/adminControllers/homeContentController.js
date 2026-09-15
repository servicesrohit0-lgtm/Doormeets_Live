const HomeContent = require('../../models/HomeContent');
const Brand = require('../../models/Brand');
const Category = require('../../models/Category');
const { validationResult } = require('express-validator');

/**
 * Get Home Content
 * GET /api/admin/home-content
 */
const getHomeContent = async (req, res) => {
  try {
    const { cityId, zoneId } = req.query;
    let homeContent = await HomeContent.getHomeContent(cityId, zoneId);

    // curated/noteworthy/booked/categorySections are zone-scoped PER ITEM (item.zoneIds), not by
    // a separate per-zone document — always read the one shared list off the default document
    // regardless of which zone/city is selected in the admin toolbar. The frontend does its own
    // client-side filtering by item.zoneIds against the selected zone (same as it already does
    // for banners), so admin always sees the true, single list here to filter/manage.
    let itemSource = homeContent;
    if (zoneId || cityId) {
      itemSource = await HomeContent.findOne({ cityId: null, zoneId: null }) || homeContent;
    }

    // Populate featuredSections items with actual Brand/Category data
    const populatedSections = await Promise.all(
      (homeContent.featuredSections || []).map(async (section) => {
        const populatedItems = await Promise.all(
          (section.items || []).map(async (item) => {
            if (!item.refId) return null;
            try {
              let doc;
              if (section.type === 'brand') {
                doc = await Brand.findById(item.refId).select('_id title slug iconUrl').lean();
              } else {
                doc = await Category.findById(item.refId).select('_id title slug homeIconUrl').lean();
              }
              if (!doc) return null;
              return {
                refId: item.refId.toString(),
                order: item.order,
                title: doc.title,
                slug: doc.slug,
                iconUrl: section.type === 'brand' ? (doc.iconUrl || '') : (doc.homeIconUrl || '')
              };
            } catch { return null; }
          })
        );
        return {
          _id: section._id?.toString(),
          sectionTitle: section.sectionTitle,
          type: section.type,
          isVisible: section.isVisible,
          order: section.order,
          items: populatedItems.filter(Boolean).sort((a, b) => a.order - b.order)
        };
      })
    );

    res.status(200).json({
      success: true,
      homeContent: {
        id: homeContent._id,
        cityId: homeContent.cityId,
        banners: homeContent.banners || [],
        promos: homeContent.promos || [],
        curated: itemSource.curated || [],
        noteworthy: itemSource.noteworthy || [],
        booked: itemSource.booked || [],
        categorySections: itemSource.categorySections || [],
        featuredSections: populatedSections.sort((a, b) => a.order - b.order),
        trustItems: homeContent.trustItems || [],
        ctaBanner: homeContent.ctaBanner || {},
        sectionHeaders: {
          promoTitle: homeContent.sectionHeaders?.promoTitle || itemSource.sectionHeaders?.promoTitle || '',
          promoSubtitle: homeContent.sectionHeaders?.promoSubtitle || itemSource.sectionHeaders?.promoSubtitle || '',
          curatedTitle: homeContent.sectionHeaders?.curatedTitle || itemSource.sectionHeaders?.curatedTitle || '',
          curatedSubtitle: homeContent.sectionHeaders?.curatedSubtitle || itemSource.sectionHeaders?.curatedSubtitle || '',
          noteworthyTitle: homeContent.sectionHeaders?.noteworthyTitle || itemSource.sectionHeaders?.noteworthyTitle || '',
          bookedTitle: homeContent.sectionHeaders?.bookedTitle || itemSource.sectionHeaders?.bookedTitle || '',
          sectionsTitle: homeContent.sectionHeaders?.sectionsTitle || itemSource.sectionHeaders?.sectionsTitle || '',
          trustTitle: homeContent.sectionHeaders?.trustTitle || itemSource.sectionHeaders?.trustTitle || ''
        },
        isActive: homeContent.isActive,
        isBannersVisible: homeContent.isBannersVisible ?? true,
        isPromosVisible: homeContent.isPromosVisible ?? true,
        isCuratedVisible: homeContent.isCuratedVisible ?? true,
        isNoteworthyVisible: homeContent.isNoteworthyVisible ?? true,
        isBookedVisible: homeContent.isBookedVisible ?? true,
        isCategorySectionsVisible: homeContent.isCategorySectionsVisible ?? true,
        isCategoriesVisible: homeContent.isCategoriesVisible ?? true,
        isFeaturedSectionsVisible: homeContent.isFeaturedSectionsVisible ?? true,
        popularServices: homeContent.popularServices || [],
        isPopularServicesVisible: homeContent.isPopularServicesVisible ?? true,
        bottomSection: homeContent.bottomSection || { title: '', subtitle: '', description: '', isVisible: true },
        createdAt: homeContent.createdAt,
        updatedAt: homeContent.updatedAt,
        sectionOrder: homeContent.sectionOrder && homeContent.sectionOrder.length > 0 ? homeContent.sectionOrder : [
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
      }
    });
  } catch (error) {
    console.error('Get home content error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch home content. Please try again.'
    });
  }
};

/**
 * Update Home Content
 * PUT /api/admin/home-content
 */
const updateHomeContent = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { cityId, zoneId } = req.query;

    // NOT HomeContent.getHomeContent() here — that static method is read-oriented: when a zone
    // (or city) has no override document of its own yet, it falls back to returning the shared
    // DEFAULT document itself (same _id) so a page render still has something to show. That's the
    // right behaviour for a GET, but fatal for a SAVE: mutating and .save()-ing that returned doc
    // would silently overwrite the global default that every other zone/city without its own
    // override still relies on, the very first time an admin ever customised a specific zone.
    // An update must always end up writing a document actually scoped to the requested
    // cityId/zoneId — creating one, seeded from the current default's content so a first save
    // isn't a blank slate, rather than ever reusing the default doc's _id.
    let homeContent;
    if (zoneId) {
      homeContent = await HomeContent.findOne({ zoneId });
    } else if (cityId) {
      homeContent = await HomeContent.findOne({ cityId, zoneId: null });
    } else {
      homeContent = await HomeContent.findOne({ cityId: null, zoneId: null });
    }
    if (!homeContent) {
      const defaultContent = (zoneId || cityId) ? await HomeContent.findOne({ cityId: null, zoneId: null }) : null;
      const seed = defaultContent ? defaultContent.toObject() : {};
      delete seed._id;
      delete seed.__v;
      delete seed.createdAt;
      delete seed.updatedAt;
      homeContent = await HomeContent.create({ ...seed, cityId: cityId || null, zoneId: zoneId || null });
    }

    // curated/noteworthy/booked/categorySections are zone-scoped PER ITEM (item.zoneIds — see
    // HomeContent.js, same convention as OfferBanner.zoneIds), not by a separate per-zone
    // document like every other field on this model — always write them onto the one shared
    // default document regardless of which zone/city is currently being edited. Otherwise adding
    // an item while the admin toolbar has a specific zone selected would fork a second,
    // disconnected copy of the whole list that the default view (and every other zone) never
    // sees, instead of the one shared list with per-item zone targeting the admin actually wants.
    let defaultDoc = homeContent;
    if (zoneId || cityId) {
      defaultDoc = await HomeContent.findOne({ cityId: null, zoneId: null });
      if (!defaultDoc) {
        defaultDoc = await HomeContent.create({ cityId: null, zoneId: null });
      }
    }

    // Helper to sanitize array items
    const sanitizeItems = (items) => {
      if (!Array.isArray(items)) return [];
      return items.map(item => {
        const newItem = { ...item };
        // Remove frontend-only 'id' fields that are strings
        if (typeof newItem.id === 'string' && (
          newItem.id.startsWith('hbnr-') ||
          newItem.id.startsWith('hprm-') ||
          newItem.id.startsWith('hcur-') ||
          newItem.id.startsWith('hnot-') ||
          newItem.id.startsWith('hbkd-') ||
          newItem.id.startsWith('hsec-') ||
          newItem.id.startsWith('htrust-')
        )) {
          delete newItem.id;
        }

        if (newItem.targetCategoryId === '') newItem.targetCategoryId = null;
        if (newItem.seeAllTargetCategoryId === '') newItem.seeAllTargetCategoryId = null;
        if (newItem.targetServiceId === '') newItem.targetServiceId = null;
        if (newItem.seeAllTargetServiceId === '') newItem.seeAllTargetServiceId = null;
        // Empty/undefined = global (every zone) — same convention as OfferBanner.zoneIds.
        newItem.zoneIds = Array.isArray(newItem.zoneIds) ? newItem.zoneIds.filter(Boolean) : [];

        if (Array.isArray(newItem.cards)) {
          newItem.cards = newItem.cards.map(card => {
            const newCard = { ...card };
            if (newCard.targetCategoryId === '') newCard.targetCategoryId = null;
            if (newCard.targetServiceId === '') newCard.targetServiceId = null;
            if (typeof newCard.id === 'string' && newCard.id.startsWith('hcard-')) {
              delete newCard.id;
            }
            return newCard;
          });
        }

        return newItem;
      });
    };

    // Update fields with sanitization
    if (req.body.banners !== undefined) homeContent.banners = sanitizeItems(req.body.banners);
    if (req.body.promos !== undefined) homeContent.promos = sanitizeItems(req.body.promos);
    // curated/noteworthy/booked/categorySections go on defaultDoc, not homeContent — see the
    // comment where defaultDoc is resolved above.
    if (req.body.curated !== undefined) defaultDoc.curated = sanitizeItems(req.body.curated);
    if (req.body.noteworthy !== undefined) defaultDoc.noteworthy = sanitizeItems(req.body.noteworthy);
    if (req.body.booked !== undefined) defaultDoc.booked = sanitizeItems(req.body.booked);
    if (req.body.categorySections !== undefined) {
      defaultDoc.categorySections = sanitizeItems(req.body.categorySections);
      defaultDoc.markModified('categorySections');
    }
    if (req.body.trustItems !== undefined) {
      homeContent.trustItems = sanitizeItems(req.body.trustItems);
      homeContent.markModified('trustItems');
    }
    if (req.body.ctaBanner !== undefined) {
      const cta = req.body.ctaBanner || {};
      homeContent.ctaBanner = {
        title: cta.title || '',
        subtitle: cta.subtitle || '',
        buttonText: cta.buttonText || 'Book Now',
        imageUrl: cta.imageUrl || '',
        targetCategoryId: cta.targetCategoryId === '' ? null : (cta.targetCategoryId || null),
        slug: cta.slug || ''
      };
      homeContent.markModified('ctaBanner');
    }
    if (req.body.sectionHeaders !== undefined) {
      const sh = req.body.sectionHeaders || {};
      const currentSH = homeContent.sectionHeaders || {};
      const newSH = {
        promoTitle: sh.promoTitle !== undefined ? sh.promoTitle : (currentSH.promoTitle || ''),
        promoSubtitle: sh.promoSubtitle !== undefined ? sh.promoSubtitle : (currentSH.promoSubtitle || ''),
        curatedTitle: sh.curatedTitle !== undefined ? sh.curatedTitle : (currentSH.curatedTitle || ''),
        curatedSubtitle: sh.curatedSubtitle !== undefined ? sh.curatedSubtitle : (currentSH.curatedSubtitle || ''),
        noteworthyTitle: sh.noteworthyTitle !== undefined ? sh.noteworthyTitle : (currentSH.noteworthyTitle || ''),
        bookedTitle: sh.bookedTitle !== undefined ? sh.bookedTitle : (currentSH.bookedTitle || ''),
        sectionsTitle: sh.sectionsTitle !== undefined ? sh.sectionsTitle : (currentSH.sectionsTitle || ''),
        trustTitle: sh.trustTitle !== undefined ? sh.trustTitle : (currentSH.trustTitle || '')
      };
      homeContent.sectionHeaders = newSH;
      homeContent.markModified('sectionHeaders');
      if (defaultDoc && defaultDoc !== homeContent) {
        defaultDoc.sectionHeaders = newSH;
        defaultDoc.markModified('sectionHeaders');
      }
    }

    if (req.body.isActive !== undefined) homeContent.isActive = req.body.isActive;
    if (req.body.isBannersVisible !== undefined) homeContent.isBannersVisible = req.body.isBannersVisible;
    if (req.body.isPromosVisible !== undefined) homeContent.isPromosVisible = req.body.isPromosVisible;
    if (req.body.isCuratedVisible !== undefined) homeContent.isCuratedVisible = req.body.isCuratedVisible;
    if (req.body.isNoteworthyVisible !== undefined) homeContent.isNoteworthyVisible = req.body.isNoteworthyVisible;
    if (req.body.isBookedVisible !== undefined) homeContent.isBookedVisible = req.body.isBookedVisible;
    if (req.body.isCategorySectionsVisible !== undefined) homeContent.isCategorySectionsVisible = req.body.isCategorySectionsVisible;
    if (req.body.isCategoriesVisible !== undefined) homeContent.isCategoriesVisible = req.body.isCategoriesVisible;
    if (req.body.isFeaturedSectionsVisible !== undefined) homeContent.isFeaturedSectionsVisible = req.body.isFeaturedSectionsVisible;
    if (req.body.isUpcomingCategoriesVisible !== undefined) homeContent.isUpcomingCategoriesVisible = req.body.isUpcomingCategoriesVisible;
    if (req.body.isOrderAgainVisible !== undefined) homeContent.isOrderAgainVisible = req.body.isOrderAgainVisible;
    if (req.body.isHowItWorksVisible !== undefined) homeContent.isHowItWorksVisible = req.body.isHowItWorksVisible;
    if (req.body.howItWorks !== undefined) {
      homeContent.howItWorks = req.body.howItWorks;
      homeContent.markModified('howItWorks');
    }
    if (req.body.popularServices !== undefined) homeContent.popularServices = req.body.popularServices;
    if (req.body.isPopularServicesVisible !== undefined) homeContent.isPopularServicesVisible = req.body.isPopularServicesVisible;

    // Handle featuredSections
    if (req.body.featuredSections !== undefined) {
      homeContent.featuredSections = (req.body.featuredSections || []).map(section => ({
        sectionTitle: section.sectionTitle || 'Featured',
        type: section.type || 'brand',
        isVisible: section.isVisible !== undefined ? section.isVisible : true,
        order: section.order || 0,
        items: (section.items || []).map(item => ({
          refId: item.refId || null,
          order: item.order || 0
        })).filter(item => item.refId)
      }));
      homeContent.markModified('featuredSections');
    }
    if (req.body.sectionOrder !== undefined) {
      const so = Array.isArray(req.body.sectionOrder) ? [...req.body.sectionOrder] : [];
      if (!so.includes('bottomSection')) so.push('bottomSection');
      homeContent.sectionOrder = so;
      homeContent.markModified('sectionOrder');
    }

    if (req.body.bottomSection !== undefined) {
      const bs = req.body.bottomSection || {};
      homeContent.bottomSection = {
        title: bs.title || '',
        subtitle: bs.subtitle || '',
        description: bs.description || '',
        isVisible: bs.isVisible !== undefined ? bs.isVisible : true
      };
      homeContent.markModified('bottomSection');
    }

    // defaultDoc is a different document from homeContent only when a specific zone/city is
    // being edited (see where it's resolved above) — save it too in that case.
    if (defaultDoc !== homeContent) {
      await defaultDoc.save();
    }
    await homeContent.save();

    res.status(200).json({
      success: true,
      message: 'Home content updated successfully',
      homeContent: {
        id: homeContent._id,
        cityId: homeContent.cityId,
        banners: homeContent.banners,
        promos: homeContent.promos,
        curated: defaultDoc.curated,
        noteworthy: defaultDoc.noteworthy,
        booked: defaultDoc.booked,
        categorySections: defaultDoc.categorySections,
        featuredSections: homeContent.featuredSections,
        trustItems: homeContent.trustItems,
        ctaBanner: homeContent.ctaBanner,
        sectionHeaders: homeContent.sectionHeaders,
        isActive: homeContent.isActive,
        isBannersVisible: homeContent.isBannersVisible,
        isPromosVisible: homeContent.isPromosVisible,
        isCuratedVisible: homeContent.isCuratedVisible,
        isNoteworthyVisible: homeContent.isNoteworthyVisible,
        isBookedVisible: homeContent.isBookedVisible,
        isCategorySectionsVisible: homeContent.isCategorySectionsVisible,
        isCategoriesVisible: homeContent.isCategoriesVisible,
        isFeaturedSectionsVisible: homeContent.isFeaturedSectionsVisible,
        popularServices: homeContent.popularServices || [],
        isPopularServicesVisible: homeContent.isPopularServicesVisible,
        bottomSection: homeContent.bottomSection || { title: '', subtitle: '', description: '', isVisible: true },
        sectionOrder: homeContent.sectionOrder && homeContent.sectionOrder.length > 0 ? homeContent.sectionOrder : [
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
      }
    });
  } catch (error) {
    console.error('Update home content error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update home content. Please try again.'
    });
  }
};

/**
 * Get Available Items for Featured Sections (Brands or Categories)
 * GET /api/admin/home-content/available-items?type=brand|category
 */
const getAvailableItems = async (req, res) => {
  try {
    const { type = 'brand' } = req.query;
    let items = [];
    if (type === 'brand') {
      const brands = await Brand.find({ status: 'active' })
        .select('_id title slug iconUrl')
        .sort({ title: 1 })
        .lean();
      items = brands.map(b => ({
        id: b._id.toString(),
        title: b.title,
        slug: b.slug,
        iconUrl: b.iconUrl || ''
      }));
    } else {
      const categories = await Category.find({ status: 'active' })
        .select('_id title slug homeIconUrl')
        .sort({ title: 1 })
        .lean();
      items = categories.map(c => ({
        id: c._id.toString(),
        title: c.title,
        slug: c.slug,
        iconUrl: c.homeIconUrl || ''
      }));
    }
    res.status(200).json({ success: true, items });
  } catch (error) {
    console.error('Get available items error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch items.' });
  }
};

module.exports = {
  getHomeContent,
  updateHomeContent,
  getAvailableItems
};
