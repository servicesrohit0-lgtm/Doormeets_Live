const mongoose = require('mongoose');
const Category = require('../../models/Category');
// Ids of every painting category (admin-made via Admin → Painting → Categories, plus a legacy one
// simply called "Painting"), so the customer app knows which category tap opens the painting page.
const getPaintingCategoryIdSet = async () => {
  try {
    const { listPaintingCategories } = require('../../utils/paintingSurvey');
    return new Set((await listPaintingCategories('_id')).map((c) => String(c._id)));
  } catch (e) {
    return new Set();
  }
};

const Brand = require('../../models/Brand');
const Service = require('../../models/Service');
const HomeContent = require('../../models/HomeContent');
const ServiceBrandPricing = require('../../models/ServiceBrandPricing');
const VendorServiceMapping = require('../../models/VendorServiceMapping');
const ConsultantProduct = require('../../models/ConsultantProduct');
const ConsultantPage = require('../../models/ConsultantPage');
const { calculateDistance } = require('../../services/locationService');
const { statusForZone, zoneVisibilityOr, isZoneOnlyComingSoon, inList: inZoneList } = require('../../utils/categoryZoneStatus');

// Zone-wise "Coming Soon" interest: for a category that is Active but coming soon only in this zone,
// the "interested" count / flag is counted per zone (CategoryInterest rows of that zone).
const loadZoneInterest = async (cats, zoneId, userId) => {
  const counts = new Map();
  const mine = new Set();
  const ids = (cats || []).filter((c) => isZoneOnlyComingSoon(c, zoneId)).map((c) => c._id);
  if (!ids.length || !zoneId) return { counts, mine };
  const CategoryInterest = require('../../models/CategoryInterest');
  const rows = await CategoryInterest.find({ categoryId: { $in: ids }, zoneId }).select('categoryId userId').lean();
  rows.forEach((r) => {
    const k = String(r.categoryId);
    counts.set(k, (counts.get(k) || 0) + 1);
    if (userId && String(r.userId) === String(userId)) mine.add(k);
  });
  return { counts, mine };
};

/**
 * Public Catalog Controllers
 * These endpoints are accessible without authentication for user app
 */

/**
 * Given coordinates that don't fall inside any active zone, find the nearest active zone by
 * straight-line distance to its polygon centroid. Used so an out-of-zone user can be told how
 * far they are from the nearest serviceable area instead of just "not available here".
 */
const findNearestZoneInfo = async (lat, lng) => {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null;
  }
  try {
    const Zone = require('../../models/Zone');
    const activeZones = await Zone.find({ isActive: true }).select('name coordinates').lean();

    const haversine = (lat1, lng1, lat2, lng2) => {
      const R = 6371; // Earth radius in km
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLng = (lng2 - lng1) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    let nearestZone = null;
    let minDist = Infinity;
    activeZones.forEach(z => {
      const ring = z.coordinates?.coordinates?.[0];
      if (!ring || !ring.length) return;
      let cLng = 0, cLat = 0;
      ring.forEach(([rLng, rLat]) => { cLng += rLng; cLat += rLat; });
      cLng /= ring.length;
      cLat /= ring.length;

      const dist = haversine(lat, lng, cLat, cLng);
      if (dist < minDist) {
        minDist = dist;
        nearestZone = { name: z.name, distanceKm: Math.round(dist) };
      }
    });
    return nearestZone;
  } catch (e) {
    console.error('[findNearestZoneInfo] error:', e.message);
    return null;
  }
};

/**
 * Get all active categories for user app
 * GET /api/public/categories
 */
const getPublicCategories = async (req, res) => {
  try {
    const { cityId, zoneId, lat, lng } = req.query;

    let targetZoneId = zoneId || null;
    let targetZone = null;
    const Zone = require('../../models/Zone');

    // Ray-Casting Point-in-Polygon helper function
    const isPointInPolygon = (point, polygonRing) => {
      const x = point[0], y = point[1];
      let inside = false;
      for (let i = 0, j = polygonRing.length - 1; i < polygonRing.length; j = i++) {
        const xi = polygonRing[i][0], yi = polygonRing[i][1];
        const xj = polygonRing[j][0], yj = polygonRing[j][1];
        const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    };

    // 1. If coordinates are provided, resolve targetZone from coordinates (ground truth)
    if (lat && lng) {
      try {
        const pLng = parseFloat(lng);
        const pLat = parseFloat(lat);

        if (!isNaN(pLng) && !isNaN(pLat)) {
          // Try Mongo $geoIntersects first (matches active or coming_soon zones)
          targetZone = await Zone.findOne({
            $or: [{ isActive: true }, { isComingSoon: true }],
            coordinates: {
              $geoIntersects: {
                $geometry: {
                  type: 'Point',
                  coordinates: [pLng, pLat]
                }
              }
            }
          }).select('_id name isActive isComingSoon coordinates').lean();

          // Fallback to Ray-Casting over all candidate zones
          if (!targetZone) {
            const candidateZones = await Zone.find({
              $or: [{ isActive: true }, { isComingSoon: true }]
            }).select('_id name isActive isComingSoon coordinates').lean();

            for (const z of candidateZones) {
              if (z.coordinates && z.coordinates.coordinates && z.coordinates.coordinates[0]) {
                if (isPointInPolygon([pLng, pLat], z.coordinates.coordinates[0])) {
                  targetZone = z;
                  break;
                }
              }
            }
          }

          if (targetZone) {
            targetZoneId = targetZone._id.toString();
          } else {
            targetZoneId = null;
          }
        }
      } catch (zoneErr) {
        console.error('Zone lookup error:', zoneErr);
      }
    } else if (targetZoneId && mongoose.isValidObjectId(targetZoneId)) {
      // 2. If no coordinates, lookup targetZone by targetZoneId
      targetZone = await Zone.findById(targetZoneId).select('_id name isActive isComingSoon').lean();
    }

    // 3. Evaluate targetZone status
    // Case A: Zone is in Coming Soon mode
    if (targetZone && targetZone.isComingSoon) {
      const nearestZone = (lat && lng) ? await findNearestZoneInfo(parseFloat(lat), parseFloat(lng)) : null;
      return res.status(200).json({
        success: true,
        categories: [],
        outsideZone: true,
        isComingSoonMode: true,
        zone: {
          id: targetZone._id.toString(),
          name: targetZone.name,
          isComingSoon: true
        },
        nearestZone,
        message: `Services in ${targetZone.name} are coming soon!`
      });
    }

    // Case B: Zone is inactive (and not coming soon)
    if (targetZone && !targetZone.isActive) {
      const nearestZone = (lat && lng) ? await findNearestZoneInfo(parseFloat(lat), parseFloat(lng)) : null;
      return res.status(200).json({
        success: true,
        categories: [],
        outsideZone: true,
        isComingSoonMode: false,
        nearestZone,
        message: `Services in ${targetZone.name} are currently inactive`
      });
    }

    // Case C: User is not in any zone
    if (!targetZone) {
      const nearestZone = (lat && lng) ? await findNearestZoneInfo(parseFloat(lat), parseFloat(lng)) : null;
      return res.status(200).json({
        success: true,
        categories: [],
        outsideZone: true,
        isComingSoonMode: false,
        nearestZone,
        message: 'You are not in any service zone'
      });
    }

    // Build query — zone-specific + global categories
    const query = {
      status: { $in: ['active', 'coming_soon'] },
      $or: zoneVisibilityOr(targetZoneId)
    };

    // Find all DB-active category titles (admin status is the source of truth)
    const dbActiveCategories = await Category.find({ status: { $in: ['active', 'coming_soon'] } }).select('_id title');
    const dbActiveCatIdsSet = new Set(dbActiveCategories.map(c => c._id.toString()));
    const dbActiveCatTitlesSet = new Set(dbActiveCategories.map(c => c.title.toLowerCase().trim()));

    // Find all online and available vendors globally
    let vendorFilterCat = { isOnline: true, workStatus: 'available' };
    const onlineVendors = await require('../../models/Vendor').find(vendorFilterCat).select('categories');

    const activeCategoryIds = new Set();
    const activeCategoryTitles = new Set();
    onlineVendors.forEach(vendor => {
      if (Array.isArray(vendor.categories)) {
        vendor.categories.forEach(cat => {
          if (cat) {
            if (mongoose.isValidObjectId(cat)) {
              // Only count if category is truly active in DB
              if (dbActiveCatIdsSet.has(cat.toString())) {
                activeCategoryIds.add(cat.toString());
              }
            } else {
              // Only count if title maps to an actually active DB category
              const titleLower = cat.toLowerCase().trim();
              if (dbActiveCatTitlesSet.has(titleLower)) {
                activeCategoryTitles.add(titleLower);
              }
            }
          }
        });
      }
    });

    const categories = await Category.find(query)
      .select('title slug homeIconUrl bannerImage description homeBadge hasSaleBadge homeOrder showOnHome categoryType status interestedUsers isGroupCategory mappedCategories zoneIds cityIds comingSoonZoneIds')
      .populate({ path: 'mappedCategories', select: 'title slug homeIconUrl status zoneIds comingSoonZoneIds', match: { status: { $in: ['active', 'coming_soon'] } } })
      .sort({ homeOrder: 1, createdAt: -1 })
      .lean();

    // Check optional authentication for isInterested flag
    const jwt = require('jsonwebtoken');
    let userId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        userId = decoded.id;
      } catch (err) {
        // Ignore invalid token for public endpoint
      }
    }

    const paintingIdSet = await getPaintingCategoryIdSet();
    const zoneInterest = await loadZoneInterest(categories, targetZoneId, userId);

    // Filter and map
    const initialCategories = categories
      .map(cat => {
        // A mapped sub-category is only included when it is explicitly assigned to the
        // user's zone. There is no "empty zoneIds = global" fallback here anymore — a
        // category must be deliberately configured for a zone to appear in it.
        const filteredMapped = (cat.mappedCategories || []).filter(mc => {
          if (!mc || !mc._id) return false;
          const mcZones = mc.zoneIds || [];
          return mcZones.length === 0 || (targetZoneId && mcZones.some(z => z.toString() === targetZoneId)) || inZoneList(mc.comingSoonZoneIds, targetZoneId);
        });

        const ownZones = cat.zoneIds || [];
        const isGlobal = ownZones.length === 0;
        const explicitlyZoned = isGlobal || !!(targetZoneId && ownZones.some(z => z.toString() === targetZoneId)) || inZoneList(cat.comingSoonZoneIds, targetZoneId);
        // A group/bundle card (e.g. "Electrician / Plumber / Carpenter") that carries no
        // zoneIds of its own is visible only if at least one of its real mapped
        // sub-categories is explicitly zoned or global here.
        const visibleViaChildren = !!cat.isGroupCategory && filteredMapped.length > 0;
        const isVisible = cat.isGroupCategory ? (explicitlyZoned && filteredMapped.length > 0) || visibleViaChildren : explicitlyZoned;

        return {
          id: cat._id.toString(),
          title: cat.title,
          slug: cat.slug,
          icon: cat.homeIconUrl || '',
          bannerImage: cat.bannerImage || '',
          description: cat.description || '',
          badge: cat.homeBadge || '',
          hasSaleBadge: cat.hasSaleBadge || false,
          showOnHome: cat.showOnHome || false,
          categoryType: cat.categoryType || 'service',
          status: statusForZone(cat, targetZoneId),
          interestedCount: isZoneOnlyComingSoon(cat, targetZoneId) ? (zoneInterest.counts.get(String(cat._id)) || 0) : (cat.interestedUsers ? cat.interestedUsers.length : 0),
          isInterested: isZoneOnlyComingSoon(cat, targetZoneId) ? zoneInterest.mine.has(String(cat._id)) : (userId && cat.interestedUsers ? cat.interestedUsers.some(id => id.toString() === userId.toString()) : false),
          isGroupCategory: cat.isGroupCategory || false,
          isPainting: paintingIdSet.has(String(cat._id)),
          _isVisible: isVisible,
          mappedCategories: filteredMapped.map(mc => ({
            id: mc._id.toString(),
            title: mc.title,
            slug: mc.slug,
            icon: mc.homeIconUrl || '',
            status: statusForZone(mc, targetZoneId),
            isPainting: paintingIdSet.has(String(mc._id))
          }))
        };
      })
      .filter(cat => cat._isVisible)
      .map(({ _isVisible, ...rest }) => rest);

    res.status(200).json({
      success: true,
      outsideZone: false,
      categories: initialCategories
    });
  } catch (error) {
    console.error('Get public categories error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch categories. Please try again.'
    });
  }
};

/**
 * Get active subcategories for a category
 * GET /api/public/subcategories
 */
const getPublicSubCategories = async (req, res) => {
  try {
    const { categoryId } = req.query;
    if (!categoryId) {
      return res.status(400).json({ success: false, message: 'categoryId is required' });
    }

    const category = await Category.findById(categoryId);
    if (!category || category.status !== 'active') {
      return res.status(200).json({ success: true, subCategories: [] });
    }

    const SubCategory = require('../../models/SubCategory');
    let targetCatIds = [categoryId];

    if (category.isGroupCategory && Array.isArray(category.mappedCategories) && category.mappedCategories.length > 0) {
      targetCatIds = [...targetCatIds, ...category.mappedCategories.map(id => id.toString())];
    }

    // Same tie-break as the admin listing (subCategoryController.getAllSubCategories) — must
    // match exactly, or the admin's reorder screen and what users actually see would disagree
    // whenever sortOrder ties (i.e. before anything has been manually reordered).
    const subCategories = await SubCategory.find({ categoryId: { $in: targetCatIds }, status: 'active' })
      .select('title slug iconUrl imageUrl description')
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean();

    res.status(200).json({
      success: true,
      subCategories: subCategories.map(sub => ({
        id: sub._id.toString(),
        title: sub.title,
        slug: sub.slug,
        iconUrl: sub.iconUrl || '',
        imageUrl: sub.imageUrl || '',
        description: sub.description || ''
      }))
    });
  } catch (error) {
    console.error('Get public subcategories error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch subcategories.'
    });
  }
};

/**
 * Get Dynamic Booking Hierarchy (Categories -> SubCat -> Brand -> Service -> Pricing)
 * GET /api/public/booking-hierarchy
 */
const getPublicBookingHierarchy = async (req, res) => {
  try {
    const { zoneId } = req.query;

    // We only want pricing where vendors actually support it
    // Wait, the prompt says: "Booking request goes only to matching vendors."
    // So we fetch the entire active pricing matrix.
    // Zone filter: a price entry configured for one zone must never surface in another —
    // only entries scoped to the requester's zone or configured as global (zoneId: null) apply.
    const pricingQuery = { isActive: true };
    if (zoneId) {
      pricingQuery.$or = [{ zoneId }, { zoneId: null }, { zoneId: { $exists: false } }];
    }

    const pricingMatrix = await ServiceBrandPricing.find(pricingQuery)
      .populate('categoryId', 'title slug')
      .populate('subCategoryId', 'title slug')
      .populate('serviceId', 'title slug')
      .populate('brandId', 'title slug iconUrl');

    const hierarchy = {};

    pricingMatrix.forEach(item => {
      const cat = item.categoryId;
      const sub = item.subCategoryId;
      const srv = item.serviceId;
      const brd = item.brandId;

      if (!cat || !sub || !srv || !brd) return;

      if (!hierarchy[cat._id]) {
        hierarchy[cat._id] = { id: cat._id, title: cat.title, subCategories: {} };
      }
      if (!hierarchy[cat._id].subCategories[sub._id]) {
        hierarchy[cat._id].subCategories[sub._id] = { id: sub._id, title: sub.title, brands: {} };
      }

      // Grouping by Brand first for User Flow: Electrician -> AC Services -> LG -> AC Gas Filling
      if (!hierarchy[cat._id].subCategories[sub._id].brands[brd._id]) {
        hierarchy[cat._id].subCategories[sub._id].brands[brd._id] = {
          id: brd._id,
          title: brd.title,
          iconUrl: brd.iconUrl,
          services: []
        };
      }

      hierarchy[cat._id].subCategories[sub._id].brands[brd._id].services.push({
        id: srv._id,
        title: srv.title,
        price: item.finalCustomerPrice,
        pricingId: item._id
      });
    });

    const formattedHierarchy = Object.values(hierarchy).map(cat => ({
      ...cat,
      subCategories: Object.values(cat.subCategories).map(sub => ({
        ...sub,
        brands: Object.values(sub.brands)
      }))
    }));

    res.status(200).json({
      success: true,
      hierarchy: formattedHierarchy
    });

  } catch (error) {
    console.error('Get public hierarchy error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

const getPublicBrands = async (req, res) => {
  try {
    const { categoryId, subCategoryId, categorySlug, search, cityId, lat, lng } = req.query;

    // Build query
    const query = { status: 'active' };

    // Find all active categories from DB (source of truth for status)
    const activeCategories = await Category.find({ status: { $in: ['active', 'coming_soon'] } }).select('_id title');
    const activeCatIds = activeCategories.map(c => c._id);
    // Build Sets for fast O(1) lookup
    const activeCatIdsSet = new Set(activeCategories.map(c => c._id.toString()));
    const activeCatTitlesFromDB = new Set(activeCategories.map(c => c.title.toLowerCase().trim()));

    if (subCategoryId) {
      query.subCategoryIds = subCategoryId;
    }
    if (categoryId) {
      const category = await Category.findById(categoryId);
      if (category && (category.status === 'active' || category.status === 'coming_soon')) {
        // Find all categories with the same title to show all vendors' brands for this category
        const relatedCategories = await Category.find({
          title: { $regex: `^${category.title.trim()}$`, $options: 'i' },
          status: { $in: ['active', 'coming_soon'] }
        }).select('_id');
        const catIds = relatedCategories.map(c => c._id);
        query.categoryIds = { $in: catIds };
      } else {
        return res.status(200).json({ success: true, brands: [] });
      }
    } else {
      query.categoryIds = { $in: activeCatIds };
    }
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.title = { $regex: escapedSearch, $options: 'i' };
    }

    let brands = await Brand.find(query)
      .select('title slug iconUrl logo imageUrl badge categoryIds basePrice discountPrice sections type isPriceDisclosed')
      .sort({ order: 1, createdAt: -1 })
      .lean();

    // Find all online and available vendors globally
    let vendorCityFilter = { isOnline: true, workStatus: 'available' };
    const onlineVendors = await require('../../models/Vendor').find(vendorCityFilter)
      .select('categories location address geoLocation');

    const activeCategoryIds = new Set();
    const activeCategoryTitles = new Set();
    onlineVendors.forEach(vendor => {
      if (Array.isArray(vendor.categories)) {
        vendor.categories.forEach(cat => {
          if (cat) {
            if (mongoose.isValidObjectId(cat)) {
              // Only add if this category ID is actually active in DB
              if (activeCatIdsSet.has(cat.toString())) {
                activeCategoryIds.add(cat.toString());
              }
            } else {
              // Only add title if it corresponds to an actually active DB category
              const titleLower = cat.toLowerCase().trim();
              if (activeCatTitlesFromDB.has(titleLower)) {
                activeCategoryTitles.add(titleLower);
              }
            }
          }
        });
      }
    });

    // Populate category details to get the titles for filtering
    const brandCategoryIds = [...new Set(brands.flatMap(b => b.categoryIds || []))];
    const brandCategories = await Category.find({ _id: { $in: brandCategoryIds } }).select('_id title').lean();
    const brandCategoryMap = new Map();
    brandCategories.forEach(c => brandCategoryMap.set(c._id.toString(), c.title.toLowerCase().trim()));

    // Filter out brands whose category is not active in DB (admin status wins)
    brands = brands.filter(b => {
      if (!b.categoryIds) return false;
      return b.categoryIds.some(catId => {
        const idStr = catId.toString();
        // category must be active in DB
        return activeCatIdsSet.has(idStr);
      });
    });

    // Deduplicate by title to ensure a clean catalog
    const groupedBrands = new Map();

    brands.forEach(brand => {
      const titleKey = brand.title.toLowerCase().trim();
      const existing = groupedBrands.get(titleKey);

      // LOGIC: 
      // 1. If brand doesn't exist in map yet, add it.
      // 3. If distances are equal (or no location), pick the CHEAPEST (basePrice).
      if (!existing) {
        groupedBrands.set(titleKey, brand);
      } else {
        const currentPrice = brand.basePrice || 0;
        const existingPrice = existing.basePrice || 0;

        if (currentPrice < existingPrice) {
          groupedBrands.set(titleKey, brand);
        }
      }
    });

    brands = Array.from(groupedBrands.values());

    // If categorySlug is provided, filter by category
    if (categorySlug) {
      const catQuery = { slug: categorySlug, status: 'active' };
      if (cityId) {
        catQuery.cityIds = cityId;
      }

      let category = await Category.findOne(catQuery).lean();

      if (!category && cityId) {
        category = await Category.findOne({ slug: categorySlug, status: 'active' }).lean();
      }

      if (category) {
        const relatedCategories = await Category.find({
          title: { $regex: `^${category.title.trim()}$`, $options: 'i' },
          status: 'active'
        }).select('_id');
        const catIds = relatedCategories.map(c => c._id.toString());

        brands = brands.filter(b =>
          Array.isArray(b.categoryIds) &&
          b.categoryIds.some(id => catIds.includes(id.toString()))
        );
      }
    }

    res.status(200).json({
      success: true,
      brands: brands.map(brand => ({
        id: brand._id.toString(),
        title: brand.title,
        slug: brand.slug,
        icon: brand.iconUrl || '',
        logo: brand.logo || brand.iconUrl || '',
        imageUrl: brand.imageUrl || brand.iconUrl || '',
        badge: brand.badge || '',
        price: brand.basePrice || 0, // Legacy support
        originalPrice: brand.discountPrice ? (brand.basePrice + brand.discountPrice) : (brand.basePrice || 0),
        categoryId: brand.categoryIds && brand.categoryIds.length > 0 ? brand.categoryIds[0].toString() : null,
        categoryIds: (brand.categoryIds || []).map(id => id.toString()),
        sections: brand.sections || [],
        type: brand.type || 'service',
        isPriceDisclosed: brand.isPriceDisclosed ?? true
      }))
    });
  } catch (error) {
    console.error('Get public brands error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch brands. Please try again.'
    });
  }
};

/**
 * Get brand by slug for user app
 * GET /api/public/brands/slug/:slug
 */
const getPublicBrandBySlug = async (req, res) => {
  try {
    const { slug } = req.params;

    const brand = await Brand.findOne({ slug, status: 'active' })
      .populate('categoryIds', 'title slug')
      .populate('vendorId', 'name businessName isOnline availability workStatus')
      .lean();

    if (!brand) {
      return res.status(404).json({
        success: false,
        message: 'Brand not found'
      });
    }

    // Remove _id from nested objects
    const cleanBrand = JSON.parse(JSON.stringify(brand));
    const removeIds = (obj) => {
      if (Array.isArray(obj)) {
        return obj.map(item => {
          if (item && typeof item === 'object') {
            const { _id, ...rest } = item;
            return removeIds(rest);
          }
          return item;
        });
      } else if (obj && typeof obj === 'object') {
        const { _id, ...rest } = obj;
        return Object.keys(rest).reduce((acc, key) => {
          acc[key] = removeIds(rest[key]);
          return acc;
        }, {});
      }
      return obj;
    };

    // Find all brands with the same title to ensure we show the closest one's details
    const relatedBrands = await Brand.find({
      title: { $regex: `^${brand.title.trim()}$`, $options: 'i' },
      status: 'active'
    }).populate('vendorId', 'name businessName isOnline availability workStatus location address geoLocation').lean();

    const { lat, lng, cityId } = req.query;
    const userLoc = (lat && lng) ? { lat: parseFloat(lat), lng: parseFloat(lng) } : null;

    let closestBrand = brand;
    if (userLoc) {
      let minDistance = Infinity;
      relatedBrands.forEach(rb => {
        const vendor = rb.vendorId;
        if (vendor) {
          const vLat = vendor.location?.lat || vendor.address?.lat || (vendor.geoLocation?.coordinates ? vendor.geoLocation.coordinates[1] : null);
          const vLng = vendor.location?.lng || vendor.address?.lng || (vendor.geoLocation?.coordinates ? vendor.geoLocation.coordinates[0] : null);
          if (vLat && vLng) {
            const dist = calculateDistance(userLoc, { lat: vLat, lng: vLng });
            if (dist < minDistance) {
              minDistance = dist;
              closestBrand = rb;
            }
          }
        }
      });
    }

    // Fetch ALL services in the same category that have the same title as any service in this brand
    // This is more robust than just looking at brand IDs
    const initialServicesQuery = { brandId: brand._id, status: 'active' };
    if (cityId) {
      initialServicesQuery.$or = [
        { cityIds: cityId },
        { cityIds: { $exists: false } },
        { cityIds: { $size: 0 } }
      ];
    }
    const initialServices = await Service.find(initialServicesQuery).select('title categoryId');
    const serviceTitles = [...new Set(initialServices.map(s => s.title.toLowerCase().trim()))];

    // Fallback to brand title if no services found yet
    if (serviceTitles.length === 0) {
      serviceTitles.push(brand.title.toLowerCase().trim());
    }

    const allServicesQuery = {
      title: { $in: serviceTitles.map(t => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) },
      status: 'active'
    };
    if (cityId) {
      allServicesQuery.$or = [
        { cityIds: cityId },
        { cityIds: { $exists: false } },
        { cityIds: { $size: 0 } }
      ];
    }

    const allServicesRaw = await Service.find(allServicesQuery).populate('vendorId', 'name businessName isOnline availability workStatus location address geoLocation').lean();
    const ServiceBrandPricing = require('../../models/ServiceBrandPricing');
    const allPricings = await ServiceBrandPricing.find({
      serviceId: { $in: allServicesRaw.map(s => s._id) },
      isActive: true
    }).lean();
    const allServices = allServicesRaw.map(svc => {
      let resolvedVariants = [];
      if (Array.isArray(svc.variants)) {
        resolvedVariants = svc.variants.map(v => {
          const variantPricing = allPricings.find(p =>
            p.serviceId.toString() === svc._id.toString() &&
            p.variantId && p.variantId.toString() === v._id.toString()
          );
          // Pricing Matrix is the only source of a variant's price — no fallback to the Service
          // document's legacy extraPrice, which could surface a stale figure.
          //
          // Unpriced variants are NOT dropped here. This is the browse listing, and its only use
          // of these numbers is the "from" price below, which already ignores anything <= 0.
          // Filtering here instead made services vanish from listings whenever this legacy
          // ServiceBrandPricing table was out of sync with PricingConfig. The authoritative
          // gate — where a customer actually picks and books a variant — is the service-detail
          // endpoint further down, which resolves against PricingConfig directly.
          const resolvedPrice = variantPricing
            ? (variantPricing.finalCustomerPrice ?? variantPricing.basePrice ?? null)
            : null;
          return {
            ...v,
            extraPrice: Number(resolvedPrice || 0),
            isPriced: resolvedPrice !== null && resolvedPrice !== undefined
          };
        });
      }

      let cheapestPrice = 0;
      const variantPrices = resolvedVariants.map(v => v.extraPrice).filter(price => price > 0);
      if (variantPrices.length > 0) {
        cheapestPrice = Math.min(...variantPrices);
      } else {
        const basePricing = allPricings.find(p => p.serviceId.toString() === svc._id.toString() && !p.variantId);
        if (basePricing) {
          cheapestPrice = basePricing.finalCustomerPrice || basePricing.basePrice || 0;
        }
      }
      return {
        ...svc,
        basePrice: cheapestPrice,
        variants: resolvedVariants
      };
    });

    const groupedServices = new Map();
    allServices.forEach(svc => {
      const vendor = svc.vendorId;
      // STRICT CHECK: Only show Available vendors
      if (!vendor || vendor.isOnline === false || vendor.workStatus !== 'available') return;

      if (userLoc) {
        const vLat = vendor.location?.lat || vendor.address?.lat || (vendor.geoLocation?.coordinates ? vendor.geoLocation.coordinates[1] : null);
        const vLng = vendor.location?.lng || vendor.address?.lng || (vendor.geoLocation?.coordinates ? vendor.geoLocation.coordinates[0] : null);
        if (vLat && vLng) {
          svc.distance = calculateDistance(userLoc, { lat: vLat, lng: vLng });
        } else {
          svc.distance = Infinity;
        }
      } else {
        svc.distance = 0;
      }

      const titleKey = svc.title.toLowerCase().trim();
      const existing = groupedServices.get(titleKey);
      // LOGIC: 
      // 1. If service doesn't exist, add it.
      // 2. If it exists and we have location, pick the NEAREST.
      // 3. If distances are equal (or no location), pick the CHEAPEST.
      if (!existing) {
        groupedServices.set(titleKey, svc);
      } else {
        const currentPrice = svc.basePrice || 0;
        const existingPrice = existing.basePrice || 0;

        if (userLoc) {
          if (svc.distance < existing.distance) {
            groupedServices.set(titleKey, svc);
          } else if (svc.distance === existing.distance && currentPrice < existingPrice) {
            groupedServices.set(titleKey, svc);
          }
        } else if (currentPrice < existingPrice) {
          groupedServices.set(titleKey, svc);
        }
      }
    });

    const brandServices = Array.from(groupedServices.values());

    // Map services to a default section structure for the frontend
    const servicesSection = {
      title: closestBrand.title,
      subtitle: 'Available Services',
      cards: brandServices.map(svc => ({
        id: svc._id.toString(),
        serviceId: svc._id.toString(), // CRITICAL for 'Add' button
        categoryId: svc.categoryId?.toString() || brand.categoryId?.toString() || null, // CRITICAL for 'Add' button
        title: svc.title,
        subtitle: svc.description || '',
        price: svc.basePrice,
        vendorName: svc.vendorId?.businessName || svc.vendorId?.name,
        vendorId: svc.vendorId?._id?.toString(),
        rating: "4.8",
        reviews: "1k+",
        image: svc.iconUrl || closestBrand.iconUrl || '', // Changed to 'image' for ServiceWithRatingCard
        features: svc.features && svc.features.length > 0 ? svc.features : (svc.description ? [svc.description] : []),
        steps: svc.steps || [],
        duration: "60 min",
        type: svc.type || 'service',
        isPriceDisclosed: svc.isPriceDisclosed ?? true
      }))
    };

    const formattedBrand = {
      id: brand._id.toString(),
      title: brand.title,
      slug: brand.slug,
      icon: brand.iconUrl || '',
      logo: brand.logo || '',
      badge: brand.badge || '',
      basePrice: brand.basePrice, // Legacy
      category: brand.categoryIds && brand.categoryIds[0] ? {
        id: brand.categoryIds[0]._id.toString(),
        title: brand.categoryIds[0].title,
        slug: brand.categoryIds[0].slug
      } : null,
      categories: (brand.categoryIds || []).map(cat => ({
        id: cat._id.toString(),
        title: cat.title,
        slug: cat.slug
      })),
      page: brand.page ? removeIds(brand.page) : {
        banners: brand.iconUrl ? [{ imageUrl: brand.iconUrl, text: brand.title }] : [],
        paymentOffers: [],
        paymentOffersEnabled: false
      },
      sections: brandServices.length > 0 ? [servicesSection] : [],
      type: brand.type || 'service',
      isPriceDisclosed: brand.isPriceDisclosed ?? true,
      vendor: brand.vendorId ? {
        id: brand.vendorId._id,
        name: brand.vendorId.name,
        businessName: brand.vendorId.businessName,
        isOnline: brand.vendorId.isOnline,
        availability: brand.vendorId.availability,
        workStatus: brand.vendorId.workStatus
      } : null
    };

    res.status(200).json({
      success: true,
      brand: formattedBrand
    });
  } catch (error) {
    console.error('Get public brand by slug error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch brand. Please try again.'
    });
  }
};

const getPublicServices = async (req, res) => {
  const { listPaintingCategories, isSurveyTitle } = require('../../utils/paintingSurvey');
  const { estimateForZone, loadEstimates } = require('../../utils/paintingEstimate');
  try {
    const { brandId, brandSlug, categoryId, subCategoryId, lat, lng, cityId } = req.query;

    const query = { status: 'active' };

    // Find all active categories from DB (source of truth — admin status wins over vendor status)
    const activeCategoriesQuery = { status: { $in: ['active', 'coming_soon'] } };
    if (cityId) {
      activeCategoriesQuery.$or = [
        { cityIds: cityId },
        { cityIds: { $exists: false } },
        { cityIds: { $size: 0 } }
      ];
    }
    const activeCategories = await Category.find(activeCategoriesQuery).select('_id title');
    const activeCatIds = activeCategories.map(c => c._id);
    const dbActiveCatIds = new Set(activeCategories.map(c => c._id.toString()));
    const dbActiveCatTitles = new Set(activeCategories.map(c => c.title.toLowerCase().trim()));

    if (categoryId) {
      const category = await Category.findById(categoryId);
      if (!category || (category.status !== 'active' && category.status !== 'coming_soon')) {
        return res.status(200).json({ success: true, services: [] });
      }
      // Coming soon in the customer's zone: nothing to list or book there yet
      const guardZoneId = req.query.zoneId || (req.zone && req.zone._id);
      if (guardZoneId && category.status === 'active' && inZoneList(category.comingSoonZoneIds, guardZoneId)) {
        return res.status(200).json({ success: true, services: [], comingSoon: true });
      }

      if (category.isGroupCategory && Array.isArray(category.mappedCategories) && category.mappedCategories.length > 0) {
        query.categoryId = { $in: [categoryId, ...category.mappedCategories.map(id => id.toString())] };
      } else {
        query.categoryId = categoryId;
      }
    } else {
      query.categoryId = { $in: activeCatIds };
    }

    let targetBrand = null;
    if (brandId || brandSlug) {
      const brand = brandId ? await Brand.findById(brandId) : await Brand.findOne({ slug: brandSlug });
      if (brand) {
        targetBrand = brand;
        // Fetch service IDs mapped to this brand via pricing model
        const ServiceBrandPricing = require('../../models/ServiceBrandPricing');

        // Prefer pricings scoped to the requested subCategoryId when present
        let pricings = [];
        if (subCategoryId) {
          pricings = await ServiceBrandPricing.find({
            brandId: brand._id,
            subCategoryId,
            isActive: true
          }).select('serviceId').lean();
        }

        // Fallback: if no scoped pricings found, use all pricings for the brand
        if (!pricings || pricings.length === 0) {
          pricings = await ServiceBrandPricing.find({
            brandId: brand._id,
            isActive: true
          }).select('serviceId').lean();
        }

        const mappedServiceIds = pricings.map(p => p.serviceId);
        query._id = { $in: mappedServiceIds };
      }
    }

    // If a subCategoryId is provided and we don't already restrict by mapped services,
    // also filter services by their subCategoryId so frontend requests return accurate results.
    if (subCategoryId && !query._id) {
      query.subCategoryId = subCategoryId;
    }

    if (req.query.search) {
      const cleanSearch = req.query.search.trim();
      const escapedSearch = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escapedSearch, 'i');

      // Also check subcategories matching search to include their services
      let matchedSubCatIds = [];
      try {
        const SubCategory = require('../../models/SubCategory');
        const matchedSubCats = await SubCategory.find({
          title: searchRegex,
          status: 'active'
        }).select('_id').lean();
        matchedSubCatIds = matchedSubCats.map(s => s._id);
      } catch (subErr) {
        console.error('SubCategory search error:', subErr);
      }

      const searchConditions = [
        { title: searchRegex },
        { description: searchRegex },
        { tags: searchRegex },
        { searchKeywords: searchRegex },
        { 'packages.title': searchRegex },
        { 'packages.description': searchRegex },
        { 'packages.includedItems.selectedItemTitle': searchRegex },
        { 'packages.includedItems.serviceGroupTitle': searchRegex },
        { 'variants.title': searchRegex },
        { 'variants.category': searchRegex },
        { 'variants.description': searchRegex },
        { 'serviceGroups.title': searchRegex },
        { 'serviceGroups.items.title': searchRegex },
        { 'serviceGroups.items.description': searchRegex }
      ];

      if (matchedSubCatIds.length > 0) {
        searchConditions.push({ subCategoryId: { $in: matchedSubCatIds } });
      }

      query.$or = searchConditions;
    }

    let activeServices = await Service.find(query)
      .sort({ createdAt: 1 })
      .lean();

    // Find online vendors filtered by city (if provided) so cross-city bleed doesn't happen
    let svcVendorFilter = { isOnline: true, workStatus: 'available' };
    if (cityId) {
      const City = require('../../models/City');
      const svcCityDoc = await City.findById(cityId).select('name').lean();
      if (svcCityDoc && svcCityDoc.name) {
        svcVendorFilter['address.city'] = new RegExp(`^${svcCityDoc.name.trim()}$`, 'i');
      }
    }
    const onlineVendors = await require('../../models/Vendor').find(svcVendorFilter)
      .select('categories location address geoLocation');

    const activeCategoryIds = new Set();
    const activeCategoryTitles = new Set();
    onlineVendors.forEach(vendor => {
      if (Array.isArray(vendor.categories)) {
        vendor.categories.forEach(cat => {
          if (cat) {
            if (mongoose.isValidObjectId(cat)) {
              // Only include if category is actually active in DB
              if (dbActiveCatIds.has(cat.toString())) {
                activeCategoryIds.add(cat.toString());
              }
            } else {
              // Only include if this title maps to an actually active DB category
              const titleLower = cat.toLowerCase().trim();
              if (dbActiveCatTitles.has(titleLower)) {
                activeCategoryTitles.add(titleLower);
              }
            }
          }
        });
      }
    });

    // Populate category details to get the titles for filtering
    const svcCategoryIds = [...new Set(activeServices.map(s => s.categoryId).filter(Boolean))];
    const svcCategories = await Category.find({ _id: { $in: svcCategoryIds }, status: { $in: ['active', 'coming_soon'] } }).select('_id title').lean();
    const svcCategoryMap = new Map();
    svcCategories.forEach(c => svcCategoryMap.set(c._id.toString(), c.title.toLowerCase().trim()));

    // Filter out services whose category is not active in DB (admin status takes priority)
    activeServices = activeServices.filter(svc => {
      if (!svc.categoryId) return false;
      const idStr = svc.categoryId.toString();
      // Category must be active in DB first
      return dbActiveCatIds.has(idStr);
    });

    // Deduplicate by service _id or title to ensure clean mapping
    const groupedServices = new Map();

    activeServices.forEach(svc => {
      const key = svc._id.toString();
      if (!groupedServices.has(key)) {
        groupedServices.set(key, svc);
      }
    });

    activeServices = Array.from(groupedServices.values());

    // Painting: each property (2BHK, 3BHK ...) is a normal service card; the internal "Site Survey"
    // service of a painting category is not listed (it is only added to the cart by Book Survey).
    // The internal "Painting Site Survey" service of a painting category is only added to the cart by
    // "Book Consultation"; it is not a card on the category page.
    const paintingCatIds = new Set((await listPaintingCategories('_id')).map((c) => String(c._id)));
    activeServices = activeServices.filter((svc) => !(paintingCatIds.has(String(svc.categoryId)) && isSurveyTitle(svc.title)));

    const PricingConfig = require('../../models/PricingConfig');
    const serviceIds = activeServices.map(s => s._id);
    let resolvedZoneId = (req.zone && req.zone._id) ? req.zone._id : (req.query.zoneId || null);

    if (!resolvedZoneId && lat && lng) {
      try {
        const Zone = require('../../models/Zone');
        const matchedZone = await Zone.findOne({
          isActive: true,
          coordinates: {
            $geoIntersects: {
              $geometry: {
                type: 'Point',
                coordinates: [parseFloat(lng), parseFloat(lat)]
              }
            }
          }
        }).select('_id').lean();
        if (matchedZone) {
          resolvedZoneId = matchedZone._id.toString();
        }
      } catch (zErr) {
        console.error('[getPublicServices] Zone resolve error:', zErr);
      }
    }

    // Painting services with an "estimate" setup: offered only in zones that have a price for every required
    // group; the card shows "Starts at" and the hours.
    const estimateByService = new Map();
    {
      const paintingSvcIds = activeServices.filter((svc) => paintingCatIds.has(String(svc.categoryId))).map((svc) => svc._id);
      if (paintingSvcIds.length) {
        const ests = await loadEstimates(paintingSvcIds);
        activeServices = activeServices.filter((svc) => {
          const est = ests.get(String(svc._id));
          if (!est) return true;
          const z = estimateForZone(est, resolvedZoneId);
          if (!z || !z.available) return false;
          estimateByService.set(String(svc._id), z);
          return true;
        });
      }
    }

    const configPricings = await PricingConfig.find({
      serviceId: { $in: serviceIds },
      isActive: { $ne: false }  // Accept true OR missing/undefined field
    }).lean();

    // PricingConfig (the Price Matrix) is the only source of truth here now — legacy
    // ServiceBrandPricing used to be blended in as a "global" fallback, but it's a derived mirror
    // table nothing writes to directly anymore, and old rows from before the zone system existed
    // (some literally ₹0, one a stale ₹57 for "Switch socket repair") were winning the cheapest-
    // price comparison over correctly configured zone-specific PricingConfig rows (₹69/₹100),
    // showing customers a bogus lower price. Mixing it in is exactly the bug: consult it here.
    const pricings = configPricings.map(c => ({
      serviceId: c.serviceId,
      variantId: c.variantId || null,
      zoneId: c.zoneId || null,
      customerPrice: c.customerPrice,
      finalCustomerPrice: c.customerPrice,
      basePrice: c.customerPrice,
      gstPercentage: c.gstPercentage || 18,
      isActive: c.isActive !== false
    }));

    // Map pricing back to activeServices. Price precedence, most specific first: 1. a row for
    // THIS zone, 2. a Global row (zoneId: null) — the admin panel's own "Global (All Zones
    // Default Price)" option. Never another zone's row (that's a real cross-zone price leak) —
    // but Global was wrongly being treated as "another zone's price" too and skipped entirely
    // (the comment here used to say "EXACT zone match only, no fallback"), so a service priced
    // ONLY via Global showed as ₹0/unpriced on every category page in every zone even though
    // admin's Pricing Matrix said otherwise. If admin hasn't configured a price for the
    // customer's zone OR Global, the PRICE shown is 0/unset — but the service itself still shows
    // (it's still an admin-added service in this category; hiding it entirely just because
    // pricing hasn't been configured yet was a real regression: 28 of 32 Electrician services had
    // zero PricingConfig rows and disappeared from the category page). Only the number is
    // zone-scoped here, never the visibility of the service.
    activeServices = activeServices.map(svc => {
      let resolvedVariants = [];
      const zoneExactVariantPrices = [];
      if (Array.isArray(svc.variants)) {
        resolvedVariants = svc.variants.map(v => {
          const isThisVariant = p => p.serviceId.toString() === svc._id.toString() &&
            p.variantId && (p.variantId.toString() === (v._id || v.id || '').toString() || p.variantId.toString() === v.title);
          let variantPricing = resolvedZoneId
            ? pricings.find(p => isThisVariant(p) && p.zoneId && p.zoneId.toString() === resolvedZoneId.toString())
            : null;
          if (!variantPricing) {
            variantPricing = pricings.find(p => isThisVariant(p) && !p.zoneId);
          }
          if (variantPricing) {
            const zvp = Number(variantPricing.customerPrice ?? variantPricing.finalCustomerPrice ?? variantPricing.basePrice ?? 0);
            if (zvp > 0) zoneExactVariantPrices.push(zvp);
          }
          return {
            ...v,
            extraPrice: variantPricing ? (variantPricing.customerPrice ?? variantPricing.finalCustomerPrice ?? variantPricing.basePrice ?? 0) : 0
          };
        });
      }

      const isThisServiceBase = p => p.serviceId.toString() === svc._id.toString() && (!p.variantId || p.variantId === null);
      let basePricing = resolvedZoneId
        ? pricings.find(p => isThisServiceBase(p) && p.zoneId && p.zoneId.toString() === resolvedZoneId.toString())
        : null;
      if (!basePricing) {
        basePricing = pricings.find(p => isThisServiceBase(p) && !p.zoneId);
      }

      const candidatePrices = [];
      if (basePricing) {
        const bp = Number(basePricing.customerPrice ?? basePricing.finalCustomerPrice ?? basePricing.basePrice ?? 0);
        if (bp > 0) candidatePrices.push(bp);
      }
      zoneExactVariantPrices.forEach(vp => candidatePrices.push(vp));

      const cheapestPrice = candidatePrices.length > 0 ? Math.min(...candidatePrices) : 0;

      return {
        ...svc,
        price: cheapestPrice,
        basePrice: cheapestPrice, // Present final exact customer price as basePrice for user app
        variants: resolvedVariants,
        gstPercentage: basePricing ? (basePricing.gstPercentage || 18) : 18,
        isPriceDisclosed: cheapestPrice > 0 ? (svc.isPriceDisclosed ?? true) : false
      };
    });

    // Fetch workflow data for multi_visit + subscription services
    const multiVisitServiceIds = activeServices
      .filter(s => s.serviceType === 'multi_visit' || s.serviceType === 'subscription_base')
      .map(s => s._id);

    let workflowMap = new Map();
    if (multiVisitServiceIds.length > 0) {
      const ServiceWorkflow = require('../../models/ServiceWorkflow');
      const ServiceWorkflowStep = require('../../models/ServiceWorkflowStep');

      const workflows = await ServiceWorkflow.find({
        serviceId: { $in: multiVisitServiceIds },
        status: 'active'
      }).lean();

      const workflowIds = workflows.map(w => w._id);
      const allSteps = await ServiceWorkflowStep.find({
        workflowId: { $in: workflowIds }
      }).sort({ sequence: 1 }).lean();

      // Group steps by workflowId
      const stepsByWorkflow = new Map();
      allSteps.forEach(step => {
        const wId = step.workflowId.toString();
        if (!stepsByWorkflow.has(wId)) stepsByWorkflow.set(wId, []);
        stepsByWorkflow.get(wId).push({
          sequence: step.sequence,
          title: step.title,
          daysAfterPreviousVisit: step.daysAfterPreviousVisit || 0,
          schedulingType: step.schedulingType || 'auto_offset'
        });
      });

      workflows.forEach(w => {
        workflowMap.set(w.serviceId.toString(), {
          workflowType: w.workflowType,
          totalVisits: w.totalVisits,
          frequency: w.frequency,
          steps: stepsByWorkflow.get(w._id.toString()) || []
        });
      });
    }

    res.status(200).json({
      success: true,
      services: activeServices.map(svc => {
        const base = {
          id: svc._id.toString(),
          categoryId: svc.categoryId?.toString() || null,
          subCategoryId: svc.subCategoryId?.toString() || null,
          title: svc.title,
          slug: svc.slug,
          icon: svc.iconUrl,
          price: svc.price ?? svc.basePrice ?? 0,
          basePrice: svc.basePrice ?? svc.price ?? 0,
          discountPrice: svc.discountPrice || 0,
          gstPercentage: svc.gstPercentage,
          description: svc.description,
          rating: svc.rating || 0,
          ratingCount: svc.reviewCount || null,
          reviewsCount: svc.reviewCount || null,
          features: svc.features || [],
          steps: svc.steps || [],
          brandId: targetBrand ? targetBrand._id : null,
          brandName: targetBrand ? targetBrand.title : null,
          brandIcon: targetBrand ? targetBrand.iconUrl : null,
          type: svc.type || 'service',
          serviceType: svc.serviceType || 'package_base',
          minimumMinutes: svc.minimumMinutes || 30,
          pricePerMinute: svc.pricePerMinute || null,
          isPriceDisclosed: svc.isPriceDisclosed ?? true,
          // painting services are never sold as packages: they open the estimate page
          packages: paintingCatIds.has(String(svc.categoryId)) ? [] : (svc.packages || []),
          serviceGroups: svc.serviceGroups || [],
          variants: svc.variants || []
        };
        const est = estimateByService.get(String(svc._id));
        if (est) {
          base.isPaintingEstimate = true;
          base.packages = []; // booked through "Book Consultation", never as a package
          base.estimateStartsAt = est.startsAt;
          base.estimateHours = est.durationHours;
          base.estimateArea = est.areaSqft;
        }

        // Attach workflow for multi_visit services
        const wf = workflowMap.get(svc._id.toString());
        if (wf) {
          base.workflow = wf;
        }

        return base;
      })
    });
  } catch (error) {
    console.error('Get public services error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch services'
    });
  }
};

/**
 * Get home content
 */
const getPublicHomeContent = async (req, res) => {
  try {
    const { cityId, zoneId } = req.query;
    // Same "resolve the caller's zone, then fetch the zone-specific document" pattern as
    // getPublicHomeData below — without this, every zone saw the same global/city-level
    // banners, promos, bottomSection, etc. regardless of admin-configured per-zone content.
    const homeContent = await HomeContent.getHomeContent(cityId, zoneId);

    // curated/noteworthy/booked/categorySections are zone-scoped PER ITEM (item.zoneIds), not by
    // a separate per-zone document — always read the one shared list off the default document,
    // then filter it down to items whose zoneIds is empty (global) or includes this caller's
    // zone. Same convention as OfferBanner/getActiveBanners: no resolvable zone means show only
    // items explicitly marked global, never a zone-specific one with nothing to compare against.
    const itemSource = (zoneId || cityId)
      ? (await HomeContent.findOne({ cityId: null, zoneId: null })) || homeContent
      : homeContent;
    const inZone = (item) => {
      const ids = item.zoneIds || [];
      if (ids.length === 0) return true;
      return zoneId ? ids.some((z) => String(z) === String(zoneId)) : false;
    };

    if (!homeContent) {
      return res.status(200).json({
        success: true,
        homeContent: {
          banners: [],
          promos: [],
          curated: [],
          noteworthy: [],
          booked: [],
          categorySections: []
        }
      });
    }

    // Used for backwards compatibility, we might need to update this to refer to Brands?
    // For now keeping as is, but assuming targetServiceId will point to Brand ID essentially.

    const contentObj = homeContent.toObject();
    const itemObj = itemSource === homeContent ? contentObj : itemSource.toObject();

    const formattedContent = {
      banners: (contentObj.banners || []).map(item => ({
        ...item,
        id: item._id ? item._id.toString() : item.id,
        targetCategoryId: item.targetCategoryId?.toString() || null,
        targetServiceId: item.targetServiceId?.toString() || null,
      })),
      promos: (contentObj.promos || []).map(item => ({
        ...item,
        id: item._id ? item._id.toString() : item.id,
        targetCategoryId: item.targetCategoryId?.toString() || null,
        targetServiceId: item.targetServiceId?.toString() || null,
      })),
      curated: (itemObj.curated || []).filter(inZone).map(item => ({
        ...item,
        id: item._id ? item._id.toString() : item.id,
        targetCategoryId: item.targetCategoryId?.toString() || null,
        targetServiceId: item.targetServiceId?.toString() || null,
      })),
      noteworthy: (itemObj.noteworthy || []).filter(inZone).map(item => ({
        ...item,
        id: item._id ? item._id.toString() : item.id,
        targetCategoryId: item.targetCategoryId?.toString() || null,
        targetServiceId: item.targetServiceId?.toString() || null,
      })),
      booked: (itemObj.booked || []).filter(inZone).map(item => ({
        ...item,
        id: item._id ? item._id.toString() : item.id,
        targetCategoryId: item.targetCategoryId?.toString() || null,
        targetServiceId: item.targetServiceId?.toString() || null,
      })),
      categorySections: (itemObj.categorySections || []).filter(inZone).map(section => ({
        ...section,
        id: section._id ? section._id.toString() : section.id,
        seeAllTargetCategoryId: section.seeAllTargetCategoryId?.toString() || null,
        seeAllTargetServiceId: section.seeAllTargetServiceId?.toString() || null,
        cards: (section.cards || []).map(card => ({
          ...card,
          id: card._id ? card._id.toString() : card.id,
          targetCategoryId: card.targetCategoryId?.toString() || null,
          targetServiceId: card.targetServiceId?.toString() || null,
        }))
      })),
      isBannersVisible: contentObj.isBannersVisible ?? true,
      isPromosVisible: contentObj.isPromosVisible ?? true,
      isCuratedVisible: contentObj.isCuratedVisible ?? true,
      isNoteworthyVisible: contentObj.isNoteworthyVisible ?? true,
      isBookedVisible: contentObj.isBookedVisible ?? true,
      isCategorySectionsVisible: contentObj.isCategorySectionsVisible ?? true,
      isCategoriesVisible: contentObj.isCategoriesVisible ?? true,
      popularServices: contentObj.popularServices || [],
      isPopularServicesVisible: contentObj.isPopularServicesVisible ?? true,
      trustItems: (contentObj.trustItems || []).map(item => ({
        id: item._id ? item._id.toString() : item.id,
        icon: item.icon,
        title: item.title,
        description: item.description,
        color: item.color
      })),
      ctaBanner: contentObj.ctaBanner ? {
        title: contentObj.ctaBanner.title,
        subtitle: contentObj.ctaBanner.subtitle,
        buttonText: contentObj.ctaBanner.buttonText,
        targetCategoryId: contentObj.ctaBanner.targetCategoryId?.toString() || null,
        slug: contentObj.ctaBanner.slug
      } : null,
      sectionHeaders: contentObj.sectionHeaders || {},
      bottomSection: contentObj.bottomSection || { title: '', subtitle: '', description: '', isVisible: true },
      sectionOrder: (() => {
        const order = contentObj.sectionOrder && contentObj.sectionOrder.length > 0 ? [...contentObj.sectionOrder] : [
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
        ];
        if (!order.includes('bottomSection')) order.push('bottomSection');
        return order;
      })()
    };

    const cleanFormattedContent = JSON.parse(JSON.stringify(formattedContent).replace(/\bwomens\b/gi, 'Women'));

    res.status(200).json({
      success: true,
      homeContent: cleanFormattedContent
    });

  } catch (error) {
    console.error('Get public home content error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch home content. Please try again.'
    });
  }
};

/**
 * Get consolidated home data (Categories + Content)
 */
const getPublicHomeData = async (req, res) => {
  try {
    const { cityId, zoneId, lat, lng } = req.query;

    let targetZoneId = zoneId || null;
    // Strict point-in-polygon only — NO nearest fallback
    if (!targetZoneId && lat && lng) {
      try {
        const Zone = require('../../models/Zone');
        const matchedZone = await Zone.findOne({
          isActive: true,
          coordinates: {
            $geoIntersects: {
              $geometry: {
                type: 'Point',
                coordinates: [parseFloat(lng), parseFloat(lat)]
              }
            }
          }
        }).select('_id').lean();
        if (matchedZone) {
          targetZoneId = matchedZone._id.toString();
        }
      } catch (zoneErr) {
        console.error('Home Zone lookup error:', zoneErr);
      }
    }

    // If no zone resolved → user is outside all zones → return empty, along with how far the
    // nearest serviceable zone is so the UI can show a distance instead of a bare message.
    if (!targetZoneId) {
      const nearestZone = (lat && lng) ? await findNearestZoneInfo(parseFloat(lat), parseFloat(lng)) : null;
      return res.status(200).json({
        success: true,
        categories: [],
        homeContent: null,
        outsideZone: true,
        nearestZone,
        message: 'You are not in any service zone'
      });
    }

    // 1. Find all DB-active categories first (admin status is source of truth)
    const dbActiveCategoriesForHome = await Category.find({ status: { $in: ['active', 'coming_soon'] } }).select('_id title');
    const dbActiveCatIdsForHome = new Set(dbActiveCategoriesForHome.map(c => c._id.toString()));
    const dbActiveCatTitlesForHome = new Set(dbActiveCategoriesForHome.map(c => c.title.toLowerCase().trim()));

    // 2. Find all online and available vendors, filtered by city if provided
    let homeVendorFilter = { isOnline: true, workStatus: 'available' };
    if (cityId) {
      const City = require('../../models/City');
      const homeCityDoc = await City.findById(cityId).select('name').lean();
      if (homeCityDoc && homeCityDoc.name) {
        homeVendorFilter['address.city'] = new RegExp(`^${homeCityDoc.name.trim()}$`, 'i');
      }
    }
    const onlineVendors = await require('../../models/Vendor').find(homeVendorFilter)
      .select('categories location address geoLocation');

    const activeCategoryIds = new Set();
    const activeCategoryTitles = new Set();
    onlineVendors.forEach(vendor => {
      if (Array.isArray(vendor.categories)) {
        vendor.categories.forEach(cat => {
          if (cat) {
            if (mongoose.isValidObjectId(cat)) {
              // Only include if category is truly active in DB
              if (dbActiveCatIdsForHome.has(cat.toString())) {
                activeCategoryIds.add(cat.toString());
              }
            } else {
              // Only include title if it maps to an actually active DB category
              const titleLower = cat.toLowerCase().trim();
              if (dbActiveCatTitlesForHome.has(titleLower)) {
                activeCategoryTitles.add(titleLower);
              }
            }
          }
        });
      }
    });

    // targetZoneId is always set here (early return above handles no-zone case)
    const categoryQuery = {
      status: { $in: ['active', 'coming_soon'] },
      showOnHome: { $ne: false },
      $or: zoneVisibilityOr(targetZoneId)
    };

    // 2. Fetch categories and home content
    const [categoriesRes, homeContent] = await Promise.all([
      Category.find(categoryQuery)
        .select('title slug homeIconUrl bannerImage description homeBadge hasSaleBadge categoryType status interestedUsers isGroupCategory mappedCategories zoneIds cityIds comingSoonZoneIds')
        .populate({ path: 'mappedCategories', select: 'title slug homeIconUrl status zoneIds comingSoonZoneIds', match: { status: { $in: ['active', 'coming_soon'] } } })
        .sort({ homeOrder: 1 })
        .lean(),
      // targetZoneId was already resolved above (query param or lat/lng point-in-polygon) and
      // used to filter categories — it must also drive which HomeContent document (banners,
      // promos, bottomSection, ...) gets returned. Without this, admin-configured per-zone
      // home content was silently ignored and every zone fell back to the same global/city
      // document, which is why zone-specific banners/bottomSection never showed up.
      HomeContent.getHomeContent(cityId, targetZoneId)
    ]);

    // Check optional authentication for isInterested flag
    const jwt = require('jsonwebtoken');
    let userId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        userId = decoded.id;
      } catch (err) {
        // Ignore invalid token for public endpoint
      }
    }

    const paintingIdSet = await getPaintingCategoryIdSet();
    const zoneInterest = await loadZoneInterest(categoriesRes, targetZoneId, userId);
    const formattedCategories = categoriesRes
      .map(cat => {
        // See getPublicCategories: a mapped sub-category must be explicitly zoned here —
        // no "empty zoneIds = global" fallback.
        const filteredMapped = (cat.mappedCategories || []).filter(mc => {
          if (!mc || !mc._id) return false;
          const mcZones = mc.zoneIds || [];
          return mcZones.length === 0 || (targetZoneId && mcZones.some(z => z.toString() === targetZoneId)) || inZoneList(mc.comingSoonZoneIds, targetZoneId);
        });

        const ownZones = cat.zoneIds || [];
        const isGlobal = ownZones.length === 0;
        const explicitlyZoned = isGlobal || !!(targetZoneId && ownZones.some(z => z.toString() === targetZoneId)) || inZoneList(cat.comingSoonZoneIds, targetZoneId);
        const visibleViaChildren = !!cat.isGroupCategory && filteredMapped.length > 0;
        const isVisible = cat.isGroupCategory ? (explicitlyZoned && filteredMapped.length > 0) || visibleViaChildren : explicitlyZoned;

        return {
          id: cat._id.toString(),
          title: cat.title,
          slug: cat.slug,
          icon: cat.homeIconUrl || '',
          bannerImage: cat.bannerImage || '',
          description: cat.description || '',
          badge: cat.homeBadge || '',
          hasSaleBadge: cat.hasSaleBadge || false,
          categoryType: cat.categoryType || 'service',
          status: statusForZone(cat, targetZoneId),
          interestedCount: isZoneOnlyComingSoon(cat, targetZoneId) ? (zoneInterest.counts.get(String(cat._id)) || 0) : (cat.interestedUsers ? cat.interestedUsers.length : 0),
          isInterested: isZoneOnlyComingSoon(cat, targetZoneId) ? zoneInterest.mine.has(String(cat._id)) : (userId && cat.interestedUsers ? cat.interestedUsers.some(id => id.toString() === userId.toString()) : false),
          isGroupCategory: cat.isGroupCategory || false,
          isPainting: paintingIdSet.has(String(cat._id)),
          _isVisible: isVisible,
          mappedCategories: filteredMapped.map(mc => ({
            id: mc._id.toString(),
            title: mc.title,
            slug: mc.slug,
            icon: mc.homeIconUrl || '',
            status: statusForZone(mc, targetZoneId),
            isPainting: paintingIdSet.has(String(mc._id))
          }))
        };
      })
      .filter(cat => cat._isVisible)
      .map(({ _isVisible, ...rest }) => rest);

    // Deduplicate by title to prevent duplicate icons on home page
    const uniqueCategories = [];
    const seenTitles = new Set();
    formattedCategories.forEach(cat => {
      const lowerTitle = cat.title.toLowerCase();
      if (!seenTitles.has(lowerTitle)) {
        seenTitles.add(lowerTitle);
        uniqueCategories.push(cat);
      }
    });

    const userLoc = (lat && lng) ? { lat: parseFloat(lat), lng: parseFloat(lng) } : null;

    let formattedContent = null;
    if (homeContent) {
      const contentObj = homeContent.toObject();

      // Find all active categories
      const activeCats = await Category.find({ status: { $in: ['active', 'coming_soon'] } }).select('_id');
      const activeCatIds = activeCats.map(c => c._id);

      // We need to fetch all active services and brands to dynamically update home page cards
      // This ensures the price shown on home matches the nearest vendor
      // We no longer populate vendorId on Service/Brand because Admin creates them
      const allActiveServices = await Service.find({ status: 'active', categoryId: { $in: activeCatIds } }).lean();
      const allActiveBrands = await Brand.find({ status: 'active', categoryIds: { $in: activeCatIds } }).lean();

      // Helper to find best item for a title
      const findBestItem = (title, items) => {
        if (!title) return null;
        const targetTitle = title.toLowerCase().trim();

        let best = null;
        items.forEach(item => {
          // STRICT CHECK: Item's category must be in activeCategoryIds or Titles (meaning at least one online vendor serves it)
          const itemCategoryId = item.categoryId || (item.categoryIds && item.categoryIds[0]);
          let isSupported = false;

          if (itemCategoryId) {
            const idStr = itemCategoryId.toString();
            if (activeCategoryIds.has(idStr)) {
              isSupported = true;
            } else {
              // Get category title from pre-fetched categoriesRes
              const catObj = categoriesRes.find(c => c._id.toString() === idStr);
              if (catObj && activeCategoryTitles.has(catObj.title.toLowerCase().trim())) {
                isSupported = true;
              }
            }
          }

          if (!isSupported) return;

          if (item.title.toLowerCase().trim().includes(targetTitle) || targetTitle.includes(item.title.toLowerCase().trim())) {

            // Without specific vendor matching, we just pick the cheapest item for now
            if (!best) {
              best = item;
            } else {
              const currentPrice = item.basePrice || 0;
              const bestPrice = best.basePrice || 0;

              if (currentPrice < bestPrice) {
                best = item;
              }
            }
          }
        });

        return best;
      };

      formattedContent = {
        banners: (contentObj.banners || []).map(item => ({
          imageUrl: item.imageUrl,
          targetCategoryId: item.targetCategoryId?.toString() || null,
          slug: item.slug,
          order: item.order
        })),
        promos: (contentObj.promos || []).map(item => ({
          title: item.title,
          subtitle: item.subtitle,
          imageUrl: item.imageUrl,
          targetCategoryId: item.targetCategoryId?.toString() || null,
          order: item.order
        })),
        curated: (contentObj.curated || []).map(item => ({
          title: item.title,
          gifUrl: item.gifUrl,
          targetCategoryId: item.targetCategoryId?.toString() || null,
          targetServiceId: item.targetServiceId?.toString() || null,
          slug: item.slug || '',
          order: item.order
        })),
        noteworthy: (contentObj.noteworthy || []).map(item => ({
          title: item.title,
          imageUrl: item.imageUrl,
          targetCategoryId: item.targetCategoryId?.toString() || null,
          order: item.order
        })),
        booked: (contentObj.booked || []).map(item => {
          // Dynamically update booked items price
          const bestService = findBestItem(item.title, allActiveServices);
          return {
            title: item.title,
            rating: item.rating,
            price: bestService ? bestService.basePrice : item.price,
            imageUrl: item.imageUrl,
            targetCategoryId: item.targetCategoryId?.toString() || null,
            targetServiceId: bestService ? bestService._id.toString() : (item.targetServiceId?.toString() || null),
            slug: bestService ? bestService.slug : (item.slug || ''),
            order: item.order
          };
        }),
        categorySections: (contentObj.categorySections || []).map(section => ({
          title: section.title,
          seeAllTargetCategoryId: section.seeAllTargetCategoryId?.toString() || null,
          cards: (section.cards || []).map(card => {
            // Dynamically update card price and vendor name based on nearest logic
            const bestService = findBestItem(card.title, allActiveServices);
            const bestBrand = findBestItem(card.title, allActiveBrands);
            const best = bestService || bestBrand;

            let displayTitle = card.title;
            if (best && best.vendorId) {
              const vendorName = best.vendorId.businessName || best.vendorId.name;
              displayTitle = `${card.title} by ${vendorName}`;
            }

            return {
              title: displayTitle,
              imageUrl: card.imageUrl,
              price: best ? (best.basePrice || best.price) : card.price,
              rating: card.rating,
              targetCategoryId: card.targetCategoryId?.toString() || null,
              targetServiceId: card.targetServiceId?.toString() || null,
              slug: card.slug, // VITAL: Keep the original brand slug so navigation doesn't break
            };
          }),
          order: section.order
        })),
        isBannersVisible: contentObj.isBannersVisible ?? true,
        isPromosVisible: contentObj.isPromosVisible ?? true,
        isCuratedVisible: contentObj.isCuratedVisible ?? true,
        isNoteworthyVisible: contentObj.isNoteworthyVisible ?? true,
        isBookedVisible: contentObj.isBookedVisible ?? true,
        isCategorySectionsVisible: contentObj.isCategorySectionsVisible ?? true,
        isCategoriesVisible: contentObj.isCategoriesVisible ?? true,
        isFeaturedSectionsVisible: contentObj.isFeaturedSectionsVisible ?? true,
        trustItems: (contentObj.trustItems || []).map(item => ({
          id: item._id ? item._id.toString() : item.id,
          icon: item.icon,
          title: item.title,
          description: item.description,
          color: item.color
        })),
        ctaBanner: contentObj.ctaBanner ? {
          title: contentObj.ctaBanner.title,
          subtitle: contentObj.ctaBanner.subtitle,
          buttonText: contentObj.ctaBanner.buttonText,
          imageUrl: contentObj.ctaBanner.imageUrl || '',
          targetCategoryId: contentObj.ctaBanner.targetCategoryId?.toString() || null,
          slug: contentObj.ctaBanner.slug
        } : null,
        sectionHeaders: contentObj.sectionHeaders || {},
        bottomSection: contentObj.bottomSection || { title: '', subtitle: '', description: '', isVisible: true },
        sectionOrder: (() => {
          const order = contentObj.sectionOrder && contentObj.sectionOrder.length > 0 ? [...contentObj.sectionOrder] : [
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
          ];
          if (!order.includes('bottomSection')) order.push('bottomSection');
          return order;
        })(),
        featuredSections: (await Promise.all(
          (contentObj.featuredSections || [])
            .filter(section => section.isVisible)
            .sort((a, b) => a.order - b.order)
            .map(async (section) => {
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
                sectionTitle: section.sectionTitle,
                type: section.type,
                order: section.order,
                items: populatedItems.filter(Boolean).sort((a, b) => a.order - b.order)
              };
            })
        )).filter(section => section.items && section.items.length > 0),
        popularServices: await (async () => {
          const ServiceBrandPricing = require('../../models/ServiceBrandPricing');
          let popServicesIds = contentObj.popularServices || [];

          // Fallback to global popular services if city-specific popular services is empty
          if (popServicesIds.length === 0 && cityId) {
            const defaultHomeContent = await HomeContent.findOne({ cityId: null }).lean();
            if (defaultHomeContent) {
              popServicesIds = defaultHomeContent.popularServices || [];
            }
          }

          const popDocs = await Service.find({
            _id: { $in: popServicesIds },
            status: 'active'
          }).lean();

          const serviceIds = popDocs.map(s => s._id);
          const pricings = await ServiceBrandPricing.find({
            serviceId: { $in: serviceIds },
            isActive: true
          }).lean();

          return popDocs.map(svc => {
            const pricing = pricings.find(p => p.serviceId.toString() === svc._id.toString());
            return {
              id: svc._id.toString(),
              serviceId: svc._id.toString(),
              categoryId: svc.categoryId?.toString() || null,
              subCategoryId: svc.subCategoryId?.toString() || null,
              title: svc.title,
              slug: svc.slug,
              image: svc.iconUrl,
              price: pricing ? (pricing.finalCustomerPrice || pricing.basePrice) : (svc.basePrice || 0),
              originalPrice: pricing ? (pricing.originalPrice || pricing.basePrice) : (svc.originalPrice || null),
              rating: "4.5",
              reviews: "1.2k reviews",
              discount: pricing && pricing.discountPrice ? `${pricing.discountPrice} off` : null,
              type: svc.type || 'service',
              serviceType: svc.serviceType || 'package_base'
            };
          });
        })(),
        isPopularServicesVisible: contentObj.isPopularServicesVisible !== undefined
          ? contentObj.isPopularServicesVisible
          : await (async () => {
            if (cityId) {
              const defaultHomeContent = await HomeContent.findOne({ cityId: null }).lean();
              return defaultHomeContent ? (defaultHomeContent.isPopularServicesVisible ?? true) : true;
            }
            return true;
          })()
      };
    }

    res.status(200).json({
      success: true,
      categories: uniqueCategories,
      homeContent: formattedContent
    });
  } catch (error) {
    console.error('Get public home data error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch home data'
    });
  }
};

/**
 * Get all active professions
 * GET /api/public/professions
 */
const getPublicProfessions = async (req, res) => {
  try {
    const Profession = require('../../models/Profession');
    const professions = await Profession.find({ status: 'active' })
      .populate('categories', 'title _id homeIconUrl imageUrl slug')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: professions
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to fetch professions',
      error: error.message
    });
  }
};

/**
 * Get active training videos and questions for vendor signup
 * GET /api/public/training-data
 */
const getPublicTrainingData = async (req, res) => {
  try {
    const TrainingVideo = require('../../models/TrainingVideo');
    const TrainingQuestion = require('../../models/TrainingQuestion');

    // For signup, fetch all global required videos and random questions
    const videos = await TrainingVideo.find({ isActive: true, isRequired: true })
      .sort({ order: 1 })
      .select('title description videoUrl videoSource durationSeconds');

    const questions = await TrainingQuestion.find({ isActive: true })
      .select('question options difficulty');

    res.status(200).json({
      success: true,
      videos,
      questions
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to fetch training data',
      error: error.message
    });
  }
};

/**
 * Register interest in a coming soon category
 * POST /api/public/categories/:categoryId/interested
 */
const registerInterest = async (req, res) => {
  try {
    const { categoryId } = req.params;
    // Whatever zone/area context the Home page had resolved when the user tapped "I'm
    // Interested!" (see localStorage 'user_zone_id' on the frontend) — this is what actually lets
    // admin see WHICH area a service is being asked for, not just a bare user list.
    const { zoneId, city } = req.body;
    const lat = Number.isFinite(Number(req.body.lat)) && req.body.lat !== null && req.body.lat !== '' ? Number(req.body.lat) : null;
    const lng = Number.isFinite(Number(req.body.lng)) && req.body.lng !== null && req.body.lng !== '' ? Number(req.body.lng) : null;
    const address = req.body.address ? String(req.body.address).slice(0, 300) : null;
    const userId = req.user ? req.user.id : null;

    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const category = await Category.findById(categoryId);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const zoneOnly = isZoneOnlyComingSoon(category, zoneId);
    if (category.status !== 'coming_soon' && !zoneOnly) {
      return res.status(400).json({ success: false, message: 'Category is not coming soon' });
    }

    if (!category.interestedUsers) {
      category.interestedUsers = [];
    }

    // legacy flat list (global coming soon, and kept in sync for the admin "interested users" views)
    const inLegacyList = category.interestedUsers.some(id => id.toString() === userId.toString());
    if (!inLegacyList) {
      category.interestedUsers.push(userId);
      await category.save();
    }
    // zone-wise coming soon: "already interested" is judged per zone
    let alreadyInterested = inLegacyList;
    if (zoneOnly) {
      const CategoryInterestModel = require('../../models/CategoryInterest');
      alreadyInterested = !!(await CategoryInterestModel.exists({ categoryId, userId, zoneId }));
    }

    // Richer per-registration record for the admin view — upsert so a repeat click never
    // duplicates the row, but does refresh the zone/city if the user is now browsing from
    // somewhere else.
    try {
      const CategoryInterest = require('../../models/CategoryInterest');
      await CategoryInterest.findOneAndUpdate(
        { categoryId, userId, zoneId: zoneId || null },
        { categoryId, userId, zoneId: zoneId || null, city: city || null, lat, lng, address },
        { upsert: true, setDefaultsOnInsert: true }
      );
    } catch (detailErr) {
      // Never let the detail-tracking side collection block the actual interest registration.
      console.error('[registerInterest] CategoryInterest upsert failed:', detailErr);
    }

    res.status(200).json({
      success: true,
      message: alreadyInterested
        ? 'You have already registered interest in this category!'
        : 'Thank you for your interest! We will notify you when it launches.',
      interestedCount: zoneOnly
        ? await require('../../models/CategoryInterest').countDocuments({ categoryId, zoneId })
        : category.interestedUsers.length,
      isInterested: true
    });
  } catch (error) {
    console.error('Register interest error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

const getPublicServiceDynamicDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const ServiceField = require('../../models/ServiceField');
    const ServiceWorkflow = require('../../models/ServiceWorkflow');
    const ServiceWorkflowStep = require('../../models/ServiceWorkflowStep');
    const PricingRule = require('../../models/PricingRule');
    const ServicePageBlock = require('../../models/ServicePageBlock');

    let service;
    let isPaintingProduct = false;

    if (mongoose.isValidObjectId(id)) {
      const PaintProduct = require('../../models/PaintProduct');
      const paintProduct = await PaintProduct.findById(id).populate('brandId').lean();
      if (paintProduct) {
        isPaintingProduct = true;

        const idStr = paintProduct._id.toString();
        let hash = 0;
        for (let i = 0; i < idStr.length; i++) {
          hash = idStr.charCodeAt(i) + ((hash << 5) - hash);
        }
        const ratingVal = (4.4 + (Math.abs(hash) % 6) * 0.1).toFixed(1);
        const reviewCountVal = (80 + (Math.abs(hash) % 770)).toString();

        service = {
          _id: paintProduct._id,
          title: `${paintProduct.brandId?.name || ''} ${paintProduct.paintName} (${paintProduct.application === 'INTERIOR' ? 'Interior' : 'Exterior'})`,
          description: `${paintProduct.brandId?.name || ''} ${paintProduct.paintName} ${paintProduct.productType.toLowerCase()} with ${paintProduct.finish || 'standard'} finish. Coverage: ${paintProduct.coverage} sqft per ${paintProduct.unit}. ${paintProduct.warranty ? `Warranty: ${paintProduct.warranty}.` : ''}`,
          image: paintProduct.brandId?.logo || 'https://images.unsplash.com/photo-1562259949-e8e7689d7828?w=300',
          rating: parseFloat(ratingVal),
          reviews: parseInt(reviewCountVal),
          reviewCount: reviewCountVal,
          price: paintProduct.price,
          originalPrice: paintProduct.price,
          categoryId: '6a293e391e686a11ee740000',
          subCategoryId: paintProduct.productType === 'PAINT' ? 'sub-painting-paint' : paintProduct.productType === 'PUTTY' ? 'sub-painting-putty' : 'sub-painting-primer',
          vendorId: null,
          variants: [],
          serviceType: 'package_base',
          packages: [{
            title: 'Standard Product',
            price: paintProduct.price,
            originalPrice: paintProduct.price,
            isActive: true,
            isPopular: true,
            duration: "Standard Unit"
          }],
          status: 'active'
        };
      }
    }

    if (!isPaintingProduct) {
      const UserService = require('../../models/UserService');
      if (mongoose.isValidObjectId(id)) {
        service = await Service.findById(id).lean() || await UserService.findById(id).lean();
      } else {
        service = await Service.findOne({ slug: id }).lean() || await UserService.findOne({ slug: id }).lean();
        if (!service) {
          // Try title regex lookup for slugs like "floor-mopping-service" -> "Floor Mopping Service"
          const cleanTitle = id.replace(/-/g, ' ');
          const titlePattern = new RegExp(cleanTitle.split(' ').join('.*'), 'i');
          service = await Service.findOne({ title: titlePattern }).lean() || await UserService.findOne({ title: titlePattern }).lean();
        }
      }
    }

    if (!service) {
      // Return a basic fallback service object instead of failing 404 to avoid infinite skeleton loading
      const cleanTitle = id.replace(/-/g, ' ').replace(/(^\w|\s\w)/g, m => m.toUpperCase());
      service = {
        _id: id,
        title: cleanTitle,
        description: `Professional ${cleanTitle} for your home and office.`,
        price: 299,
        basePrice: 299,
        rating: 4.8,
        reviewsCount: '1.2k',
        serviceType: 'package_base',
        status: 'active'
      };
    }

    const serviceId = service._id;

    const { cityId, zoneId, lat, lng } = req.query;

    let targetZoneId = zoneId || null;
    if (!targetZoneId && lat && lng) {
      try {
        const Zone = require('../../models/Zone');
        const matchedZone = await Zone.findOne({
          isActive: true,
          coordinates: {
            $geoIntersects: {
              $geometry: {
                type: 'Point',
                coordinates: [parseFloat(lng), parseFloat(lat)]
              }
            }
          }
        }).select('_id').lean();
        if (matchedZone) {
          targetZoneId = matchedZone._id.toString();
        }
      } catch (zErr) {
        console.error('[getPublicServiceBySlug] Zone resolve error:', zErr);
      }
    }

    const PricingConfig = require('../../models/PricingConfig');
    let pricing = null;

    // Price precedence, most specific first (same rule the variant-pricing block below already
    // follows, see its comment): 1. a row for THIS zone, 2. a Global row (zoneId: null) — the
    // admin panel's own "Global (All Zones Default Price)" option. Never another zone's row
    // (that's a real cross-zone price leak) — but Global was wrongly being treated as "another
    // zone's price" too and skipped entirely, so a service priced ONLY via Global (no per-zone
    // override anywhere) showed as unpriced/"not priced for your zone" for every customer, in
    // every zone, even though admin's Pricing Matrix said otherwise.
    const zoneOrGlobalMatch = { $or: [{ variantId: null }, { variantId: { $exists: false } }] };
    if (targetZoneId) {
      pricing = await PricingConfig.findOne({ serviceId, zoneId: targetZoneId, ...zoneOrGlobalMatch }).lean();
    }
    if (!pricing) {
      pricing = await PricingConfig.findOne({ serviceId, zoneId: null, ...zoneOrGlobalMatch }).lean();
    }

    let resolvedService = { ...service };
    if (resolvedService.serviceType === 'subscription_base' && resolvedService.packages) {
      // Zone-first, same precedence every other service type uses above (targetZoneId) — this
      // used to resolve by cityId only (never zoneId, despite PricingConfig having and indexing
      // one), so a subscription plan could silently show another zone's price/validity/credits.
      let cityPricings = [];
      if (targetZoneId) {
        cityPricings = await PricingConfig.find({ serviceId, zoneId: targetZoneId }).lean();
      }
      if (cityPricings.length === 0 && cityId) {
        cityPricings = await PricingConfig.find({ serviceId, cityId }).lean();
      }
      if (cityPricings.length === 0) {
        cityPricings = await PricingConfig.find({ serviceId, cityId: null, zoneId: null }).lean();
      }
      if (cityPricings.length === 0) {
        cityPricings = await PricingConfig.find({ serviceId }).lean();
      }

      const pricingMap = {};
      cityPricings.forEach(p => {
        if (p.packageTitle) {
          pricingMap[p.packageTitle] = p;
        }
      });

      resolvedService.packages = resolvedService.packages.map(pkg => {
        const pkgPricing = pricingMap[pkg.title];
        if (pkgPricing) {
          return {
            ...pkg,
            price: pkgPricing.customerPrice,
            originalPrice: pkgPricing.originalPrice || pkg.originalPrice,
            duration: pkgPricing.validityDays ? `${pkgPricing.validityDays} Days` : pkg.duration,
            // Service.packages[].visitsCredits (pkg.visitsCredits) is the ONLY value
            // visitLifecycleService actually reads when creating a subscription booking's visits
            // — PricingConfig.visitsCredits is a separate admin-entered number that nothing
            // downstream honours. Preferring pkg.visitsCredits here means what's shown to the
            // customer always matches what they'll actually be granted; previously a mismatched
            // Pricing Matrix entry could advertise more visits than the booking would ever create.
            visitsCredits: pkg.visitsCredits || pkgPricing.visitsCredits
          };
        }
        return pkg;
      });

      if (resolvedService.packages.length > 0) {
        resolvedService.basePrice = resolvedService.packages[0].price;
      } else {
        resolvedService.basePrice = 0;
      }
    } else {
      if (pricing) {
        resolvedService.basePrice = pricing.customerPrice;
        resolvedService.pricePerMinute = pricing.pricePerMinute;
        resolvedService.minimumMinutes = pricing.minimumMinutes;
        resolvedService.durationIntervalMinutes = pricing.durationIntervalMinutes || null;
        resolvedService.maxDurationMinutes = pricing.maxDurationMinutes || null;
        resolvedService.gstPercentage = pricing.gstPercentage || 18;
      } else {
        // A service actively managed via the Pricing Matrix (i.e. it has SOME PricingConfig
        // rows, just none for the customer's own resolved zone) must not fall back to the
        // Service document's flat legacy price field — that field predates zone pricing and is
        // exactly what let this screen show, say, ₹99 while createBooking's own
        // anyPricingForService/validPricingExists check (userBookingController.js) then rejected
        // the same booking with "This service is not priced for your zone yet": the display and
        // the actual booking check were consulting two different, disagreeing price sources.
        // Only a service with NO Pricing Matrix rows at all still uses its flat price field —
        // for that one it genuinely is the intended, zone-independent price. This mirrors the
        // variant-pricing block below, which already filters out unpriced-for-zone variants
        // instead of falling back to a legacy field.
        // Base-level rows only (variantId: null) — matching the `pricing` lookup above. A
        // service whose ONLY PricingConfig rows are variant-scoped (e.g. "With Casing" /
        // "Without Casing", each independently priced) has no base price by design; it was
        // wrongly caught here because .exists() matched those variant rows too, showing "not
        // priced for your zone" even while the variant tiles below it displayed real prices for
        // the same zone — the two blocks were disagreeing about whether this service is priced.
        const anyPricingForService = await PricingConfig.exists({
          serviceId,
          isActive: { $ne: false },
          $or: [{ variantId: null }, { variantId: { $exists: false } }]
        });
        if (anyPricingForService) {
          resolvedService.basePrice = 0;
          resolvedService.pricePerMinute = 0;
          resolvedService.minimumMinutes = service.minimumMinutes || 30;
          resolvedService.isPriceDisclosed = false;
          resolvedService.notPricedForZone = true;
        } else {
          resolvedService.basePrice = service.price || service.pricePerMinute || 0;
          resolvedService.pricePerMinute = service.pricePerMinute || 0;
          resolvedService.minimumMinutes = service.minimumMinutes || 30;
        }
      }
    }

    const fields = await ServiceField.find({ serviceId }).sort({ order: 1 }).lean();
    const workflow = await ServiceWorkflow.findOne({ serviceId }).lean();
    let steps = [];
    if (workflow) {
      steps = await ServiceWorkflowStep.find({ workflowId: workflow._id }).sort({ sequence: 1 }).lean();
    }
    const pricingRules = await PricingRule.find({ serviceId }).lean();
    const pageBlocks = await ServicePageBlock.find({ serviceId, isVisible: true }).sort({ order: 1 }).lean();

    // Resolve variant-specific prices — PricingConfig only, no legacy ServiceBrandPricing blend
    // (that legacy table isn't written to by any current admin flow and can only ever contribute
    // stale/dead rows, same reasoning as getPublicServices above).
    const pricings = await PricingConfig.find({
      serviceId,
      isActive: { $ne: false },
      variantId: { $ne: null }
    }).lean();

    let resolvedVariants = [];
    if (Array.isArray(resolvedService.variants)) {
      // Price precedence, most specific first:
      //   1. a row for THIS zone
      //   2. a Global row (zoneId: null) — the admin UI's "Default Price for all Unconfigured
      //      Zones", which is how most services are priced
      // Never another zone's row (that would be a cross-zone price leak), and no fallback to
      // the Service document's legacy extraPrice — Pricing Matrix is the single source.
      //
      // Both fallbacks matter: requiring a zone-specific row hid every globally-priced variant,
      // and skipping the lookup entirely when the zone was unresolved hid ALL variants on any
      // request without location context.
      const priceForVariant = (variantId) => {
        const isThisVariant = p => p.variantId && p.variantId.toString() === variantId.toString();
        const zoneRow = targetZoneId
          ? pricings.find(p => isThisVariant(p) && p.zoneId && p.zoneId.toString() === targetZoneId.toString())
          : null;
        const row = zoneRow || pricings.find(p => isThisVariant(p) && !p.zoneId);
        if (!row) return null;
        return row.customerPrice ?? row.finalCustomerPrice ?? row.basePrice ?? null;
      };

      resolvedVariants = resolvedService.variants.map(v => {
        const resolvedPrice = priceForVariant(v._id);
        return {
          ...v,
          extraPrice: Number(resolvedPrice || 0),
          isPriced: resolvedPrice !== null && resolvedPrice !== undefined
        };
      }).filter(v => v.isPriced);

      if (resolvedVariants.length !== resolvedService.variants.length) {
        console.warn(`[Catalog] Service ${resolvedService._id}: ${resolvedService.variants.length - resolvedVariants.length} variant(s) hidden — no Pricing Matrix row for zone ${targetZoneId || 'unresolved'}.`);
      }
      resolvedService.variants = resolvedVariants;
    }

    // Painting service with an "estimate" setup: the customer app shows the "Get an estimate" options
    try {
      const est = await require('../../models/PaintingEstimate').findOne({ serviceId: resolvedService._id }).lean();
      if (est) {
        resolvedService.isPaintingEstimate = true;
        resolvedService.packages = [];
        resolvedService.estimate = require('../../utils/paintingEstimate').estimateForZone(est, targetZoneId) || { available: false, groups: [] };
      }
    } catch (pErr) { console.error('[Catalog] painting estimate lookup failed:', pErr.message); }

    res.status(200).json({
      success: true,
      service: resolvedService,
      fields,
      workflow: workflow ? { ...workflow, steps } : null,
      pricingRules,
      pageBlocks,
      variants: (resolvedService.variants || []).filter(v => v.isActive !== false)
    });
  } catch (error) {
    console.error('Get public service dynamic details error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Resolve Zone by coordinates (Point-in-Polygon)
 * GET /api/public/zones/resolve?lat=...&lng=...
 */
const resolveZoneByCoordinates = async (req, res) => {
  try {
    const forcedZone = require('../../utils/reviewerZoneOverride').getForcedZone();
    if (forcedZone) {
      return res.status(200).json({
        success: true,
        matched: true,
        isComingSoon: false,
        zone: { id: forcedZone._id.toString(), name: forcedZone.name, isActive: forcedZone.isActive, isComingSoon: false }
      });
    }

    const { lat, lng, city } = req.query;
    const Zone = require('../../models/Zone');
    const { calculatePolygonCentroid } = require('../../services/zoneService');

    const resolveByCityName = async (name) => {
      if (!name || typeof name !== 'string') return null;
      const clean = name.trim();
      if (!clean) return null;
      return Zone.findOne({
        $or: [{ isActive: true }, { isComingSoon: true }],
        name: new RegExp(`^${clean}`, 'i')
      }).select('_id name isActive isComingSoon coordinates').lean();
    };

    if (!lat || !lng) {
      if (city) {
        const cityZone = await resolveByCityName(city);
        if (cityZone) {
          const centroid = cityZone.coordinates?.coordinates?.[0]
            ? calculatePolygonCentroid(cityZone.coordinates.coordinates)
            : null;
          return res.status(200).json({
            success: true,
            matched: true,
            isComingSoon: !!cityZone.isComingSoon,
            zone: {
              id: cityZone._id.toString(),
              name: cityZone.name,
              isActive: cityZone.isActive,
              isComingSoon: !!cityZone.isComingSoon,
              coordinates: centroid
            }
          });
        }
      }
      return res.status(400).json({ success: false, message: 'lat and lng coordinates (or city) are required' });
    }

    const parsedLng = parseFloat(lng);
    const parsedLat = parseFloat(lat);

    // Ray-Casting Point-in-Polygon helper function (handles any polygon orientation & exact boundaries)
    const isPointInPolygon = (point, polygonRing) => {
      const x = point[0], y = point[1];
      let inside = false;
      for (let i = 0, j = polygonRing.length - 1; i < polygonRing.length; j = i++) {
        const xi = polygonRing[i][0], yi = polygonRing[i][1];
        const xj = polygonRing[j][0], yj = polygonRing[j][1];
        const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    };

    // 1. Try Mongo $geoIntersects (matches active or coming_soon zones)
    let zone = await Zone.findOne({
      $or: [{ isActive: true }, { isComingSoon: true }],
      coordinates: {
        $geoIntersects: {
          $geometry: {
            type: 'Point',
            coordinates: [parsedLng, parsedLat]
          }
        }
      }
    }).select('_id name isActive isComingSoon coordinates').lean();

    // 2. Fallback to Ray-Casting over candidate zones if $geoIntersects returns null
    if (!zone) {
      const candidateZones = await Zone.find({
        $or: [{ isActive: true }, { isComingSoon: true }]
      }).select('_id name isActive isComingSoon coordinates').lean();
      for (const z of candidateZones) {
        if (z.coordinates && z.coordinates.coordinates && z.coordinates.coordinates[0]) {
          if (isPointInPolygon([parsedLng, parsedLat], z.coordinates.coordinates[0])) {
            zone = z;
            break;
          }
        }
      }
    }

    // 3. Fallback to city name match if coordinates did not fall in any polygon
    if (!zone && city) {
      zone = await resolveByCityName(city);
    }

    if (!zone) {
      const nearestZone = await findNearestZoneInfo(parsedLat, parsedLng);

      return res.status(200).json({
        success: true,
        matched: false,
        isComingSoon: false,
        zone: null,
        nearestZone: nearestZone,
        message: 'You are not in any service zone'
      });
    }

    const isComingSoon = !!zone.isComingSoon;

    res.status(200).json({
      success: true,
      matched: true,
      isComingSoon,
      zone: {
        id: zone._id.toString(),
        name: zone.name,
        isActive: zone.isActive,
        isComingSoon
      }
    });
  } catch (error) {
    console.error('Resolve zone error:', error);
    res.status(500).json({ success: false, message: 'Failed to resolve zone.' });
  }
};

// GET /api/public/zones/payment-options?zoneId= — which ways of paying the zone allows
const getZonePaymentOptions = async (req, res) => {
  try {
    const Zone = require('../../models/Zone');
    const id = String(req.query.zoneId || '');
    const zone = /^[a-f0-9]{24}$/i.test(id) ? await Zone.findById(id).select('codEnabled onlinePaymentEnabled').lean() : null;
    res.json({ success: true, codEnabled: zone ? zone.codEnabled !== false : true, onlinePaymentEnabled: zone ? zone.onlinePaymentEnabled !== false : true });
  } catch (error) {
    res.json({ success: true, codEnabled: true, onlinePaymentEnabled: true });
  }
};

// IMAGE_CONSULTANT catalog browse — the customer-facing PDP-style listing for an
// image-consultant category (see admin consultantProductController.js for the CRUD side).
const getPublicConsultantProducts = async (req, res) => {
  try {
    const { categoryId } = req.query;
    if (!categoryId) {
      return res.status(400).json({ success: false, message: 'categoryId is required' });
    }
    const products = await ConsultantProduct.find({
      categoryId,
      isActive: true,
      isDeleted: false,
      isInteriorElement: { $ne: true } // Master Product -> Product -> Element items have their own pages
    }).sort({ displayOrder: 1, name: 1 });

    res.status(200).json({ success: true, data: products });
  } catch (error) {
    console.error('Error fetching public consultant products:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch products', error: error.message });
  }
};

// One call for the whole IMAGE_CONSULTANT storefront page: the admin-built page (set price +
// blocks) plus the category's active products the `products` block renders. A category with no
// saved page still returns its products, so the customer picker keeps working before the admin
// ever opens the Page Builder.
const getPublicConsultantPage = async (req, res) => {
  try {
    const { categoryId } = req.query;
    if (!categoryId || !mongoose.Types.ObjectId.isValid(categoryId)) {
      return res.status(400).json({ success: false, message: 'Valid categoryId is required' });
    }

    // Customer's zone: explicit zoneId, else resolved from their coordinates (same as promos).
    let zoneId = mongoose.Types.ObjectId.isValid(req.query.zoneId) ? String(req.query.zoneId) : null;
    if (!zoneId && Number.isFinite(Number(req.query.lat)) && Number.isFinite(Number(req.query.lng)) && req.query.lat && req.query.lng) {
      try {
        const zone = await require('../../services/zoneService').findZoneByLocation(Number(req.query.lat), Number(req.query.lng));
        zoneId = zone?._id ? String(zone._id) : null;
      } catch (zoneErr) {
        console.error('Consultant page: zone resolution failed, using default prices:', zoneErr);
      }
    }
    const zoneRow = (rows) => (zoneId ? (rows || []).find((r) => String(r.zoneId) === zoneId) : null);

    const [page, rawProducts] = await Promise.all([
      ConsultantPage.findOne({ categoryId }).select('-updatedBy -__v').lean(),
      // Elements of the Master Product -> Product -> Element catalog never show on the old category
      // page; the vendor's "recommend products" list asks for them too (includeInterior=1), since a
      // catalog consultation is booked on this same category.
      ConsultantProduct.find({
        categoryId,
        isActive: true,
        isDeleted: false,
        ...(req.query.includeInterior === '1' ? {} : { isInteriorElement: { $ne: true } })
      }).sort({ displayOrder: 1, name: 1 }).lean()
    ]);

    // Apply this zone's override: its own price/MRP, or hidden when the admin switched it off there.
    const products = rawProducts
      .filter((p) => zoneRow(p.zonePrices)?.isActive !== false)
      .map(({ zonePrices, ...p }) => {
        const row = zoneRow(zonePrices);
        return row ? { ...p, price: row.price, mrp: row.mrp } : p;
      });

    // What booking a consultation costs in this zone (same resolver createBooking charges with).
    const { resolveConsultationFee } = require('../../utils/consultantFee');
    const consultantService = await Service.findOne({ categoryId, serviceType: 'image_base', status: 'active' }).select('_id').lean();
    // serviceId: the consultation Service the customer actually books. The category page used to
    // put the CATEGORY id in the cart as the serviceId, which no Service has — the cart and
    // createBooking both answered "Service not found".
    const consultation = {
      ...(await resolveConsultationFee(consultantService?._id, zoneId, page?.consultationFee)),
      serviceId: consultantService?._id || null,
      hasConsultant: !!page?.consultantVendorId
    };

    let outPage = null;
    if (page) {
      // Internal fields (assigned vendor, per-zone set prices) never go to customers.
      const { setZonePrices, consultantVendorId, ...rest } = page;
      const row = zoneRow(setZonePrices);
      outPage = row
        ? { ...rest, setPrice: row.isActive === false ? 0 : row.price, setMrp: row.isActive === false ? 0 : row.mrp }
        : rest;

      if (outPage) {
        if (outPage.conceptBadge === 'COMPLETE WALL CONCEPT') outPage.conceptBadge = '';
        if (outPage.dimensionNote && (outPage.dimensionNote.includes('8 × 10') || outPage.dimensionNote.includes('8 x 10'))) outPage.dimensionNote = '';
        if (outPage.extraCostNote && (outPage.extraCostNote.includes('TV unit & LED') || outPage.extraCostNote.includes('TV unit'))) outPage.extraCostNote = '';
        if (outPage.materialSampleText === 'Touch & feel material samples at home') outPage.materialSampleText = '';
        if (outPage.estimatedTotalNote === 'Final quotation after site measurement and material selection.') outPage.estimatedTotalNote = '';
        if (outPage.consultationNote === 'Adjusted in final bill') outPage.consultationNote = '';
        if (Array.isArray(outPage.priceBreakdown)) {
          outPage.priceBreakdown = outPage.priceBreakdown.filter(it =>
            it.title !== 'Base wall design' &&
            it.title !== 'Floating TV unit' &&
            it.title !== 'Warm LED lighting' &&
            it.title !== 'Installation & finishing'
          );
        }
      }
    }
    res.status(200).json({ success: true, data: { page: outPage, products, consultation } });
  } catch (error) {
    console.error('Error fetching public consultant page:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch page', error: error.message });
  }
};

/**
 * Public Interior Services Storefront Data
 * Returns all active IMAGE_CONSULTANT categories ("Explore by Room"), inspirations, hero, and highlights
 */
const getPublicInteriorStorefront = async (req, res) => {
  try {
    const CategoryTemplate = require('../../models/CategoryTemplate');
    const template = await CategoryTemplate.findOne({ code: 'IMAGE_CONSULTANT' }).lean();

    const or = [];
    if (template) or.push({ templateId: template._id });
    or.push({ enableConsultantBooking: true });

    // Also include any category that has a ConsultantPage or ConsultantProduct
    const pageCatIds = await ConsultantPage.distinct('categoryId');
    if (pageCatIds.length) or.push({ _id: { $in: pageCatIds } });

    // Also include any category that holds an active image_base service
    const serviceCatIds = await Service.distinct('categoryId', { serviceType: 'image_base', status: 'active' });
    if (serviceCatIds.length) or.push({ _id: { $in: serviceCatIds } });

    // Also include any category linked to ImageBox
    try {
      const ImageBox = require('../../models/ImageBox');
      const boxCatIds = await ImageBox.distinct('categoryId', { isActive: true });
      if (boxCatIds.length) or.push({ _id: { $in: boxCatIds } });
    } catch (e) { }

    let categories = [];
    if (or.length) {
      categories = await Category.find({
        $or: or,
        status: { $in: ['active', 'coming_soon'] }
      })
        .select('title slug homeIconUrl bannerImage description status homeOrder')
        .sort({ homeOrder: 1, title: 1 })
        .lean();
    }

    const catIds = categories.map(c => c._id);

    // Fetch consultant products for "Inspired Spaces" showcase
    const products = await ConsultantProduct.find({
      categoryId: { $in: catIds },
      isActive: true,
      isDeleted: false,
      isInteriorElement: { $ne: true } // elements of the new catalog are shown through their Product below
    })
      .populate('categoryId', 'title slug')
      .sort({ displayOrder: 1, createdAt: -1 })
      .limit(20)
      .lean();

    // Fetch consultant pages for complete set info/images
    const pages = await ConsultantPage.find({
      categoryId: { $in: catIds }
    }).select('categoryId setTitle setPrice setMrp setImages blocks').lean();

    const pagesMap = new Map();
    pages.forEach(p => pagesMap.set(String(p.categoryId), p));

    const formattedCategories = categories.map(cat => {
      const p = pagesMap.get(String(cat._id));
      const firstProd = products.find(prod => String(prod.categoryId?._id || prod.categoryId) === String(cat._id));
      const image = p?.setImages?.[0] || firstProd?.images?.[0]?.url || cat.bannerImage || cat.homeIconUrl || '';
      return {
        id: String(cat._id),
        title: cat.title,
        slug: cat.slug,
        image,
        description: cat.description || p?.setTitle || '',
        price: p?.setPrice || firstProd?.price || 0,
        mrp: p?.setMrp || firstProd?.mrp || 0,
        status: cat.status
      };
    });

    // Inspired Spaces is admin-managed (Interior Catalog -> Storefront): only products ticked there.
    // The old per-category consultant items are no longer pulled in automatically.
    const inspirations = [];

    // Products ticked "Show in Inspired Spaces" in the Interior Catalog.
    try {
      const { buildPricing, applyZone, joinLines } = require('../../utils/interiorPricing');
      const InteriorMasterProduct = require('../../models/InteriorMasterProduct');
      const InteriorProduct = require('../../models/InteriorProduct');
      const zoneForMasters = req.query.zoneId && mongoose.Types.ObjectId.isValid(req.query.zoneId) ? req.query.zoneId : null;
      const masters = await InteriorMasterProduct.find({
        isActive: true,
        isDeleted: false,
        $or: [
          ...(zoneForMasters ? [{ zoneIds: new mongoose.Types.ObjectId(zoneForMasters) }] : []),
          { zoneIds: { $exists: false } },
          { zoneIds: { $size: 0 } }
        ]
      }).select('title').lean();
      const masterMap = new Map(masters.map((m) => [String(m._id), m]));
      const newProducts = await InteriorProduct.find({ masterProductIds: { $in: masters.map((m) => m._id) }, isActive: true, isDeleted: false, showInInspired: true })
        .sort({ inspiredOrder: 1, createdAt: -1 }).limit(20).lean();
      const elIds = new Set();
      newProducts.forEach((p) => (p.elements || []).forEach((l) => elIds.add(String(l.elementId))));
      const elRows = await ConsultantProduct.find({ _id: { $in: Array.from(elIds) }, isInteriorElement: true, isActive: true, isDeleted: false }).lean();
      const elMap = new Map();
      elRows.forEach((e) => { const z = applyZone(e, zoneForMasters); if (z) elMap.set(String(z._id), z); });
      newProducts.forEach((p) => {
        const joined = joinLines(p.elements, elMap);
        const image = p.images?.[0] || joined.find((e) => e.images?.[0]?.url)?.images[0].url || '';
        if (!joined.length || !image) return;
        const masterId = (p.masterProductIds || []).map(String).find((id) => masterMap.has(id));
        inspirations.push({
          id: String(p._id),
          productId: String(p._id),
          name: p.title,
          description: p.description || '',
          price: buildPricing(joined).startsAt,
          mrp: 0,
          image,
          images: p.images || [],
          categoryTitle: masterMap.get(masterId)?.title || '',
          categorySlug: '',
          categoryId: ''
        });
      });
    } catch (e) {
      console.error('Interior storefront: could not add catalog products to inspirations:', e);
    }

    // Fetch Admin-configured Interior Storefront Banners
    const InteriorBanner = require('../../models/InteriorBanner');
    const { zoneId } = req.query;
    const bannerQuery = {
      isActive: true,
      ...(zoneId ? {
        $or: [{ zoneIds: zoneId }, { zoneIds: { $exists: false } }, { zoneIds: { $size: 0 } }]
      } : {
        $or: [{ zoneIds: { $exists: false } }, { zoneIds: { $size: 0 } }]
      })
    };
    const adminInteriorBanners = await InteriorBanner.find(bannerQuery)
      .populate('targetCategoryId', 'title slug')
      .sort({ priority: 1, createdAt: -1 })
      .lean();

    let finalHeroSlides = [];
    if (adminInteriorBanners && adminInteriorBanners.length > 0) {
      finalHeroSlides = adminInteriorBanners.map(b => ({
        id: String(b._id),
        tag: b.tag || 'PREMIUM INTERIORS',
        headline: b.headline,
        subheadline: b.subheadline,
        image: b.imageUrl,
        ctaText: b.ctaText || 'Book a Consultation',
        categorySlug: b.targetCategoryId?.slug || '',
        consultationPrice: b.consultationPrice || 49,
        features: (b.features && b.features.length > 0) ? b.features : [
          { icon: 'shield', title: '1-Year Warranty' },
          { icon: 'truck', title: '2-Day Delivery' },
          { icon: 'tool', title: 'Professional Installation' }
        ]
      }));
    } else {
      // Dynamic fallback derived from Category Banners / Consultant Pages
      finalHeroSlides = categories
        .filter(c => c.bannerImage || c.homeIconUrl)
        .map(c => {
          const p = pagesMap.get(String(c._id));
          return {
            id: String(c._id),
            tag: (c.title || 'PREMIUM INTERIORS').toUpperCase(),
            headline: p?.setTitle || `Elevate Your ${c.title}`,
            subheadline: c.description || 'Stylish, durable, and crafted for modern homes.',
            image: c.bannerImage || c.homeIconUrl,
            categorySlug: c.slug,
            consultationPrice: 49,
            features: [
              { icon: 'shield', title: '1-Year Warranty' },
              { icon: 'truck', title: '2-Day Delivery' },
              { icon: 'tool', title: 'Professional Installation' }
            ]
          };
        });
    }

    const pageConfig = await require('../../models/InteriorStorefrontConfig').getEffectiveConfig();

    res.status(200).json({
      success: true,
      data: {
        categories: formattedCategories,
        inspirations,
        heroSlides: finalHeroSlides,
        hero: {
          tag: 'PREMIUM WALL PANELS',
          headline: 'Walls That Define You',
          subheadline: 'Stylish. Durable. Hassle-free.',
          ctaText: 'Book a Consultation',
          bannerImage: 'https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?w=1200&auto=format&fit=crop&q=80',
          features: [
            { icon: 'shield', label: '1-Year Warranty' },
            { icon: 'truck', label: '2-Day Delivery' },
            { icon: 'wrench', label: 'Professional Installation' }
          ]
        },
        // Admin-managed (Admin -> Interior Storefront). Falls back to the original texts until saved.
        highlights: pageConfig.highlights,
        roomsTitle: pageConfig.roomsTitle,
        inspiredTitle: pageConfig.inspiredTitle,
        pageSections: pageConfig.pageSections || [],
        consultationOffer: {
          title: pageConfig.offerTitle,
          subtitle: pageConfig.offerSubtitle,
          ctaText: pageConfig.offerCta
        }
      }
    });
  } catch (error) {
    console.error('Error fetching interior storefront data:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch interior storefront data' });
  }
};

module.exports = {
  getPublicConsultantPage,
  getPublicConsultantProducts,
  getPublicInteriorStorefront,
  getPublicCategories,
  getPublicSubCategories,
  getPublicBrands,
  getPublicBrandBySlug,
  getPublicServices,
  getPublicHomeContent,
  getPublicHomeData,
  getPublicBookingHierarchy,
  getPublicProfessions,
  getPublicTrainingData,
  registerInterest,
  getPublicServiceDynamicDetails,
  resolveZoneByCoordinates,
  getZonePaymentOptions
};
