const Category = require('../../models/Category');
const CategoryTemplate = require('../../models/CategoryTemplate');
const { validationResult } = require('express-validator');
const { SERVICE_STATUS } = require('../../utils/constants');

/**
 * Generate a guaranteed unique slug for a category or category box.
 * If slug already exists in DB, appends a smart suffix:
 * - For group category (Category Box): base-box, base-box-2, base-box-3...
 * - For minute based template: base-minute, base-minute-2...
 * - For multi visit template: base-multi-visit, base-multi-visit-2...
 * - Otherwise: base-2, base-3...
 */
const generateUniqueCategorySlug = async (title, preferredSlug, isGroup, templateCodeOrId, excludeId = null) => {
  let base = (preferredSlug?.trim() || title?.trim() || 'category')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/(^-|-$)/g, '');

  if (!base) base = 'category';

  // Determine template code if templateId is an ObjectId
  let templateCode = '';
  if (templateCodeOrId) {
    if (typeof templateCodeOrId === 'string' && templateCodeOrId.length === 24 && /^[0-9a-fA-F]{24}$/.test(templateCodeOrId)) {
      try {
        const tpl = await CategoryTemplate.findById(templateCodeOrId).select('code').lean();
        if (tpl) templateCode = tpl.code;
      } catch (err) {}
    } else {
      templateCode = String(templateCodeOrId);
    }
  }

  let initialCandidate = base;
  if (isGroup) {
    initialCandidate = base.endsWith('-box') ? base : `${base}-box`;
  }

  // Check if initial candidate is available
  const query = { slug: initialCandidate };
  if (excludeId) query._id = { $ne: excludeId };
  const existing = await Category.findOne(query).select('_id isGroupCategory templateId status').lean();

  if (!existing) {
    return initialCandidate;
  }

  // Suffix determination based on template / group type
  let suffixPrefix = '-box';
  if (!isGroup) {
    const code = String(templateCode || '').toUpperCase();
    if (code.includes('MINUTE')) {
      suffixPrefix = '-minute';
    } else if (code.includes('MULTI') || code.includes('VISIT')) {
      suffixPrefix = '-multi-visit';
    } else {
      suffixPrefix = '';
    }
  }

  // Clean base if it already ends with the suffixPrefix
  let cleanBase = base;
  if (suffixPrefix && cleanBase.endsWith(suffixPrefix)) {
    cleanBase = cleanBase.slice(0, -suffixPrefix.length);
  }

  // Try candidate with suffixPrefix
  let candidate = suffixPrefix ? `${cleanBase}${suffixPrefix}` : `${cleanBase}-2`;
  const candQuery = { slug: candidate };
  if (excludeId) candQuery._id = { $ne: excludeId };
  if (!(await Category.findOne(candQuery).select('_id').lean())) {
    return candidate;
  }

  // Counter loop: base-box-2, base-box-3, or base-2, base-3...
  let counter = 2;
  while (true) {
    const nextCandidate = suffixPrefix ? `${cleanBase}${suffixPrefix}-${counter}` : `${cleanBase}-${counter}`;
    const nextQuery = { slug: nextCandidate };
    if (excludeId) nextQuery._id = { $ne: excludeId };
    const hit = await Category.findOne(nextQuery).select('_id').lean();
    if (!hit) {
      return nextCandidate;
    }
    counter++;
  }
};


/**
 * Admin's + vendor's share of minCartServiceCharge must sum to the total charge (floating-point
 * epsilon tolerance) whenever a charge is actually configured. Returns an error message string,
 * or null when the split is valid / there's no charge to split.
 */
const validateMinCartShareSplit = (minCartServiceCharge, adminShare, vendorShare) => {
  const charge = Number(minCartServiceCharge) || 0;
  if (charge <= 0) return null;
  const admin = Number(adminShare) || 0;
  const vendor = Number(vendorShare) || 0;
  if (Math.abs(admin + vendor - charge) > 0.01) {
    return `Admin Share (₹${admin}) + Vendor Share (₹${vendor}) must equal the Minimum Cart Service Charge (₹${charge})`;
  }
  return null;
};

/**
 * Get all categories
 * GET /api/admin/categories
 */
const getAllCategories = async (req, res) => {
  try {
    const { status, showOnHome, isPopular, cityId, zoneId } = req.query;

    // Build query
    const query = { status: { $ne: 'deleted' } };
    if (status) query.status = status;
    if (showOnHome !== undefined) query.showOnHome = showOnHome === 'true';
    if (isPopular !== undefined) query.isPopular = isPopular === 'true';
    if (zoneId) {
      query.$or = [
        { zoneIds: zoneId },
        { zoneIds: { $exists: false } },
        { zoneIds: { $size: 0 } },
        { comingSoonZoneIds: zoneId }
      ];
    } else if (cityId) {
      query.$or = [
        { cityIds: cityId },
        { cityIds: { $exists: false } },
        { cityIds: { $size: 0 } }
      ];
    }

    const categories = await Category.find(query)
      .select('-__v')
      .populate('vendorId', 'name businessName')
      .populate('zoneIds', 'name')
      .sort({ homeOrder: 1, createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: categories.length,
      categories: categories.map(cat => ({
        id: cat._id,
        title: cat.title,
        slug: cat.slug,
        homeIconUrl: cat.homeIconUrl,
        bannerImage: cat.bannerImage,
        homeBadge: cat.homeBadge,
        hasSaleBadge: cat.hasSaleBadge,
        hasBrands: cat.hasBrands ?? true,
        hasSubCategory: cat.hasSubCategory ?? true,
        hasBrand: cat.hasBrand ?? true,
        templateId: cat.templateId ? cat.templateId.toString() : null,
        enableBrands: cat.enableBrands || false,
        brandRequired: cat.brandRequired || false,
        enableConsultantBooking: cat.enableConsultantBooking || false,
        enableWarranty: cat.enableWarranty || false,
        enableMultiVisit: cat.enableMultiVisit || false,
        enablePricingMatrix: cat.enablePricingMatrix !== false,
        showOnHome: cat.showOnHome,
        homeOrder: cat.homeOrder,
        description: cat.description,
        imageUrl: cat.imageUrl,
        status: cat.status,
        isPopular: cat.isPopular,
        cityIds: cat.cityIds || [],
        zoneIds: (cat.zoneIds || []).filter(Boolean),
        comingSoonZoneIds: (cat.comingSoonZoneIds || []).filter(Boolean),
        metaTitle: cat.metaTitle,
        metaDescription: cat.metaDescription,
        categoryType: cat.categoryType,
        vendorId: cat.vendorId,
        interestedCount: cat.interestedUsers ? cat.interestedUsers.length : 0,
        isGroupCategory: cat.isGroupCategory || false,
        mappedCategories: (cat.mappedCategories || []).map(id => (id && typeof id === 'object') ? id.toString() : String(id)),
        minWalletBalance: cat.minWalletBalance || 0,
        minCartAmount: cat.minCartAmount || 0,
        minCartServiceCharge: cat.minCartServiceCharge || 0,
        minCartServiceChargeAdminShare: cat.minCartServiceChargeAdminShare || 0,
        minCartServiceChargeVendorShare: cat.minCartServiceChargeVendorShare || 0,
        sacCode: cat.sacCode || null,
        createdAt: cat.createdAt,
        updatedAt: cat.updatedAt
      }))
    });
  } catch (error) {
    console.error('Get all categories error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch categories. Please try again.'
    });
  }
};

/**
 * Get single category by ID
 * GET /api/admin/categories/:id
 */
const getCategoryById = async (req, res) => {
  try {
    const { id } = req.params;

    const category = await Category.findById(id).select('-__v').lean();

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    res.status(200).json({
      success: true,
      category: {
        id: category._id,
        title: category.title,
        slug: category.slug,
        homeIconUrl: category.homeIconUrl,
        bannerImage: category.bannerImage,
        homeBadge: category.homeBadge,
        hasSaleBadge: category.hasSaleBadge,
        hasBrands: category.hasBrands ?? true,
        hasSubCategory: category.hasSubCategory ?? true,
        hasBrand: category.hasBrand ?? true,
        templateId: category.templateId,
        enableBrands: category.enableBrands || false,
        brandRequired: category.brandRequired || false,
        enableConsultantBooking: category.enableConsultantBooking || false,
        enableWarranty: category.enableWarranty || false,
        enableMultiVisit: category.enableMultiVisit || false,
        enablePricingMatrix: category.enablePricingMatrix !== false,
        showOnHome: category.showOnHome,
        homeOrder: category.homeOrder,
        description: category.description,
        imageUrl: category.imageUrl,
        status: category.status,
        isPopular: category.isPopular,
        cityIds: category.cityIds || [],
        zoneIds: category.zoneIds || [],
        comingSoonZoneIds: category.comingSoonZoneIds || [],
        metaTitle: category.metaTitle,
        metaDescription: category.metaDescription,
        categoryType: category.categoryType,
        vendorId: category.vendorId,
        interestedCount: category.interestedUsers ? category.interestedUsers.length : 0,
        minWalletBalance: category.minWalletBalance || 0,
        minCartAmount: category.minCartAmount || 0,
        minCartServiceCharge: category.minCartServiceCharge || 0,
        minCartServiceChargeAdminShare: category.minCartServiceChargeAdminShare || 0,
        minCartServiceChargeVendorShare: category.minCartServiceChargeVendorShare || 0,
        sacCode: category.sacCode || null,
        createdAt: category.createdAt,
        updatedAt: category.updatedAt
      }
    });
  } catch (error) {
    console.error('Get category by ID error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch category. Please try again.'
    });
  }
};

/**
 * Create new category
 * POST /api/admin/categories
 */
const createCategory = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.log('Category Create Validation Errors:', errors.array());
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    // Intercept if City Admin
    const { handleCityAdminApproval } = require('../../utils/approvalInterceptor');
    const isIntercepted = await handleCityAdminApproval(req, res, {
      requestType: 'category',
      proposedData: req.body,
      cityId: req.body.cityIds && req.body.cityIds[0]
    });
    if (isIntercepted) return;

    const {
      title,
      slug,
      homeIconUrl,
      bannerImage,
      homeBadge,
      hasSaleBadge,
      hasBrands,
      hasSubCategory,
      hasBrand,
      templateId,
      enableBrands,
      brandRequired,
      enableConsultantBooking,
      enableWarranty,
      enableMultiVisit,
      enablePricingMatrix,
      showOnHome,
      homeOrder,
      description,
      imageUrl,
      status,
      isPopular,
      metaTitle,
      metaDescription,
      cityIds,
      zoneIds,
      comingSoonZoneIds,
      categoryType,
      isGroupCategory,
      mappedCategories,
      minWalletBalance,
      minCartAmount,
      minCartServiceCharge,
      minCartServiceChargeAdminShare,
      minCartServiceChargeVendorShare,
      sacCode
    } = req.body;

    console.log('Creating category with payload:', req.body);

    const splitError = validateMinCartShareSplit(minCartServiceCharge, minCartServiceChargeAdminShare, minCartServiceChargeVendorShare);
    if (splitError) {
      return res.status(400).json({ success: false, message: splitError });
    }

    const effectiveIsGroup = Boolean(isGroupCategory);
    const slugToCheck = await generateUniqueCategorySlug(title, slug, effectiveIsGroup, templateId);

    // Check for duplicate ONLY if identical title, identical group-type, AND identical template scope
    const normalizedTitle = title.trim();
    const duplicateQuery = {
      title: { $regex: new RegExp(`^${normalizedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      isGroupCategory: effectiveIsGroup,
      templateId: templateId || null,
      status: { $ne: SERVICE_STATUS.DELETED }
    };

    const existingCategory = await Category.findOne(duplicateQuery);

    let isDuplicate = false;
    if (existingCategory) {
      const existingCities = (existingCategory.cityIds || []).map(id => id.toString());
      const newCities = (cityIds || []).map(id => id.toString());

      if (newCities.length === 0) {
        if (existingCities.length === 0) isDuplicate = true;
      } else {
        const hasOverlap = newCities.some(cityId => existingCities.includes(cityId));
        if (hasOverlap) isDuplicate = true;
        if (existingCities.length === 0) isDuplicate = true;
      }
    }

    if (isDuplicate && existingCategory) {
      return res.status(400).json({
        success: false,
        message: effectiveIsGroup 
          ? 'A category box with this title already exists'
          : 'Category with this title already exists for this template'
      });
    }

    // Check if there is a soft-deleted category with this slug/title that can be revived
    const deletedCategory = await Category.findOne({
      title: { $regex: new RegExp(`^${normalizedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      isGroupCategory: effectiveIsGroup,
      templateId: templateId || null,
      status: SERVICE_STATUS.DELETED
    });

    if (deletedCategory) {
      const existingCategory = deletedCategory;
      existingCategory.title = title.trim();
      existingCategory.slug = slugToCheck;
      existingCategory.homeIconUrl = homeIconUrl || null;
      existingCategory.bannerImage = bannerImage || null;
      existingCategory.homeBadge = homeBadge?.trim() || null;
      existingCategory.hasSaleBadge = Boolean(hasSaleBadge);
      existingCategory.hasBrands = hasBrands !== undefined ? Boolean(hasBrands) : true;
      existingCategory.hasSubCategory = hasSubCategory !== undefined ? Boolean(hasSubCategory) : true;
      existingCategory.hasBrand = hasBrand !== undefined ? Boolean(hasBrand) : true;
      existingCategory.showOnHome = showOnHome !== false;
      existingCategory.homeOrder = Number(homeOrder) || 0;
      existingCategory.description = description?.trim() || null;
      existingCategory.imageUrl = imageUrl || null;
      existingCategory.status = status || SERVICE_STATUS.ACTIVE;
      existingCategory.isPopular = Boolean(isPopular);
      existingCategory.metaTitle = metaTitle?.trim() || null;
      existingCategory.metaDescription = metaDescription?.trim() || null;
      existingCategory.cityIds = cityIds || [];
      existingCategory.categoryType = categoryType || 'service';
      existingCategory.templateId = templateId || null;
      existingCategory.enableBrands = enableBrands !== undefined ? Boolean(enableBrands) : false;
      existingCategory.brandRequired = brandRequired !== undefined ? Boolean(brandRequired) : false;
      existingCategory.enableConsultantBooking = enableConsultantBooking !== undefined ? Boolean(enableConsultantBooking) : false;
      existingCategory.enableWarranty = enableWarranty !== undefined ? Boolean(enableWarranty) : false;
      existingCategory.enableMultiVisit = enableMultiVisit !== undefined ? Boolean(enableMultiVisit) : false;
      existingCategory.enablePricingMatrix = enablePricingMatrix !== undefined ? Boolean(enablePricingMatrix) : true;
      existingCategory.createdBy = req.user.id;
      existingCategory.minWalletBalance = minWalletBalance !== undefined ? Number(minWalletBalance) : 0;
      existingCategory.minCartAmount = minCartAmount !== undefined ? Number(minCartAmount) : 0;
      existingCategory.minCartServiceCharge = minCartServiceCharge !== undefined ? Number(minCartServiceCharge) : 0;
      existingCategory.minCartServiceChargeAdminShare = minCartServiceChargeAdminShare !== undefined ? Number(minCartServiceChargeAdminShare) : 0;
      existingCategory.minCartServiceChargeVendorShare = minCartServiceChargeVendorShare !== undefined ? Number(minCartServiceChargeVendorShare) : 0;
      if (sacCode !== undefined) existingCategory.sacCode = sacCode || null;
      
      await existingCategory.save();
      
      return res.status(201).json({
        success: true,
        message: 'Category revived successfully',
        category: {
          id: existingCategory._id,
          title: existingCategory.title,
          slug: existingCategory.slug,
          homeIconUrl: existingCategory.homeIconUrl,
          bannerImage: existingCategory.bannerImage,
          homeBadge: existingCategory.homeBadge,
          hasSaleBadge: existingCategory.hasSaleBadge,
          hasBrands: existingCategory.hasBrands ?? true,
          hasSubCategory: existingCategory.hasSubCategory ?? true,
          hasBrand: existingCategory.hasBrand ?? true,
          showOnHome: existingCategory.showOnHome,
          homeOrder: existingCategory.homeOrder,
          description: existingCategory.description,
          imageUrl: existingCategory.imageUrl,
          status: existingCategory.status,
          isPopular: existingCategory.isPopular,
          categoryType: existingCategory.categoryType,
          sacCode: existingCategory.sacCode || null,
          createdAt: existingCategory.createdAt,
          updatedAt: existingCategory.updatedAt,
          minWalletBalance: existingCategory.minWalletBalance,
          minCartAmount: existingCategory.minCartAmount || 0,
          minCartServiceCharge: existingCategory.minCartServiceCharge || 0,
          minCartServiceChargeAdminShare: existingCategory.minCartServiceChargeAdminShare || 0,
          minCartServiceChargeVendorShare: existingCategory.minCartServiceChargeVendorShare || 0
        }
      });
    }

    const category = await Category.create({
      title: title.trim(),
      slug: slugToCheck,
      homeIconUrl: homeIconUrl || null,
      bannerImage: bannerImage || null,
      homeBadge: homeBadge?.trim() || null,
      hasSaleBadge: Boolean(hasSaleBadge),
      hasBrands: hasBrands !== undefined ? Boolean(hasBrands) : true,
      hasSubCategory: hasSubCategory !== undefined ? Boolean(hasSubCategory) : true,
      hasBrand: hasBrand !== undefined ? Boolean(hasBrand) : true,
      showOnHome: showOnHome !== false,
      homeOrder: Number(homeOrder) || 0,
      description: description?.trim() || null,
      imageUrl: imageUrl || null,
      status: status || SERVICE_STATUS.ACTIVE,
      isPopular: Boolean(isPopular),
      metaTitle: metaTitle?.trim() || null,
      metaDescription: metaDescription?.trim() || null,
      cityIds: cityIds || [],
      zoneIds: zoneIds || [],
      comingSoonZoneIds: Array.isArray(comingSoonZoneIds) ? comingSoonZoneIds : [],
      categoryType: categoryType || 'service',
      templateId: templateId || null,
      enableBrands: enableBrands !== undefined ? Boolean(enableBrands) : false,
      brandRequired: brandRequired !== undefined ? Boolean(brandRequired) : false,
      enableConsultantBooking: enableConsultantBooking !== undefined ? Boolean(enableConsultantBooking) : false,
      enableWarranty: enableWarranty !== undefined ? Boolean(enableWarranty) : false,
      enableMultiVisit: enableMultiVisit !== undefined ? Boolean(enableMultiVisit) : false,
      enablePricingMatrix: enablePricingMatrix !== undefined ? Boolean(enablePricingMatrix) : true,
      createdBy: req.user.id,
      isGroupCategory: isGroupCategory !== undefined ? Boolean(isGroupCategory) : false,
      mappedCategories: Array.isArray(mappedCategories) ? mappedCategories : [],
      minWalletBalance: minWalletBalance !== undefined ? Number(minWalletBalance) : 0,
      minCartAmount: minCartAmount !== undefined ? Number(minCartAmount) : 0,
      minCartServiceCharge: minCartServiceCharge !== undefined ? Number(minCartServiceCharge) : 0,
      minCartServiceChargeAdminShare: minCartServiceChargeAdminShare !== undefined ? Number(minCartServiceChargeAdminShare) : 0,
      minCartServiceChargeVendorShare: minCartServiceChargeVendorShare !== undefined ? Number(minCartServiceChargeVendorShare) : 0,
      sacCode: sacCode || null
    });

    res.status(201).json({
      success: true,
      message: 'Category created successfully',
      category: {
        id: category._id,
        title: category.title,
        slug: category.slug,
        homeIconUrl: category.homeIconUrl,
        bannerImage: category.bannerImage,
        homeBadge: category.homeBadge,
        hasSaleBadge: category.hasSaleBadge,
        hasBrands: category.hasBrands ?? true,
        hasSubCategory: category.hasSubCategory ?? true,
        hasBrand: category.hasBrand ?? true,
        showOnHome: category.showOnHome,
        homeOrder: category.homeOrder,
        description: category.description,
        imageUrl: category.imageUrl,
        status: category.status,
        isPopular: category.isPopular,
        categoryType: category.categoryType,
        templateId: category.templateId ? category.templateId.toString() : null,
        enableBrands: category.enableBrands || false,
        brandRequired: category.brandRequired || false,
        enableConsultantBooking: category.enableConsultantBooking || false,
        enableWarranty: category.enableWarranty || false,
        enableMultiVisit: category.enableMultiVisit || false,
        enablePricingMatrix: category.enablePricingMatrix !== false,
        cityIds: category.cityIds || [],
        zoneIds: category.zoneIds || [],
        comingSoonZoneIds: category.comingSoonZoneIds || [],
        interestedCount: category.interestedUsers ? category.interestedUsers.length : 0,
        isGroupCategory: category.isGroupCategory || false,
        mappedCategories: (category.mappedCategories || []).map(id => id.toString()),
        minWalletBalance: category.minWalletBalance || 0,
        minCartAmount: category.minCartAmount || 0,
        minCartServiceCharge: category.minCartServiceCharge || 0,
        minCartServiceChargeAdminShare: category.minCartServiceChargeAdminShare || 0,
        minCartServiceChargeVendorShare: category.minCartServiceChargeVendorShare || 0,
        sacCode: category.sacCode || null,
        createdAt: category.createdAt,
        updatedAt: category.updatedAt
      }
    });
  } catch (error) {
    console.error('Create category error:', error);

    // Handle duplicate key error
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Category with this title or slug already exists'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Failed to create category. Please try again.'
    });
  }
};

/**
 * Update category
 * PUT /api/admin/categories/:id
 */
const updateCategory = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    // Intercept if City Admin
    const { handleCityAdminApproval } = require('../../utils/approvalInterceptor');
    const isIntercepted = await handleCityAdminApproval(req, res, {
      requestType: 'category',
      proposedData: { categoryId: req.params.id, ...req.body },
      cityId: req.body.cityIds && req.body.cityIds[0]
    });
    if (isIntercepted) return;

    const { id } = req.params;
    const {
      title,
      slug,
      homeIconUrl,
      bannerImage,
      homeBadge,
      hasSaleBadge,
      hasBrands,
      hasSubCategory,
      hasBrand,
      showOnHome,
      homeOrder,
      description,
      imageUrl,
      status,
      isPopular,
      metaTitle,
      metaDescription,
      cityIds: updateCityIds,
      zoneIds: updateZoneIds,
      comingSoonZoneIds,
      categoryType,
      templateId,
      enableBrands,
      brandRequired,
      enableConsultantBooking,
      enableWarranty,
      enableMultiVisit,
      enablePricingMatrix,
      isGroupCategory,
      mappedCategories,
      minWalletBalance,
      minCartAmount,
      minCartServiceCharge,
      minCartServiceChargeAdminShare,
      minCartServiceChargeVendorShare,
      sacCode
    } = req.body;

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // Validate against the FINAL resolved values, not just whatever this particular request sent
    // — a partial update might only touch one of the three fields, leaving the others as
    // whatever's already stored.
    const effectiveCharge = minCartServiceCharge !== undefined ? Number(minCartServiceCharge) : category.minCartServiceCharge;
    const effectiveAdminShare = minCartServiceChargeAdminShare !== undefined ? Number(minCartServiceChargeAdminShare) : category.minCartServiceChargeAdminShare;
    const effectiveVendorShare = minCartServiceChargeVendorShare !== undefined ? Number(minCartServiceChargeVendorShare) : category.minCartServiceChargeVendorShare;
    const splitError = validateMinCartShareSplit(effectiveCharge, effectiveAdminShare, effectiveVendorShare);
    if (splitError) {
      return res.status(400).json({ success: false, message: splitError });
    }

    let slugToCheck = category.slug;
    // Check for duplicate slug ONLY within the same cities
    const effectiveIsGroup = isGroupCategory !== undefined ? Boolean(isGroupCategory) : Boolean(category.isGroupCategory);
    const effectiveTemplateId = templateId !== undefined ? templateId : category.templateId;

    if (title || slug || updateCityIds) {
      slugToCheck = await generateUniqueCategorySlug(
        title || category.title,
        slug || category.slug,
        effectiveIsGroup,
        effectiveTemplateId,
        id
      );

      // Duplicate check: only if another active category has identical title, group-type, AND template
      const normalizedTitle = (title || category.title).trim();
      const duplicateQuery = {
        _id: { $ne: id },
        title: { $regex: new RegExp(`^${normalizedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        isGroupCategory: effectiveIsGroup,
        templateId: effectiveTemplateId || null,
        status: { $ne: SERVICE_STATUS.DELETED }
      };

      const existingCategory = await Category.findOne(duplicateQuery);
      if (existingCategory) {
        const existingCities = (existingCategory.cityIds || []).map(cid => cid.toString());
        const newCities = (updateCityIds ? updateCityIds : category.cityIds).map(cid => cid.toString());
        let isDuplicate = false;
        if (newCities.length === 0) {
          if (existingCities.length === 0) isDuplicate = true;
        } else {
          const hasOverlap = newCities.some(cityId => existingCities.includes(cityId));
          if (hasOverlap) isDuplicate = true;
          if (existingCities.length === 0) isDuplicate = true;
        }
        if (isDuplicate) {
          return res.status(400).json({
            success: false,
            message: effectiveIsGroup 
              ? 'A category box with this title already exists'
              : 'Category with this title already exists for this template'
          });
        }
      }
    }

    // Update fields
    if (title !== undefined) category.title = title.trim();
    if (title || slug || updateCityIds) category.slug = slugToCheck;
    else if (slug !== undefined) category.slug = slug.trim().toLowerCase();
    if (homeIconUrl !== undefined) category.homeIconUrl = homeIconUrl || null;
    if (bannerImage !== undefined) category.bannerImage = bannerImage || null;
    if (homeBadge !== undefined) category.homeBadge = homeBadge?.trim() || null;
    if (hasSaleBadge !== undefined) category.hasSaleBadge = Boolean(hasSaleBadge);
    if (hasBrands !== undefined) category.hasBrands = Boolean(hasBrands);
    if (hasSubCategory !== undefined) category.hasSubCategory = Boolean(hasSubCategory);
    if (hasBrand !== undefined) category.hasBrand = Boolean(hasBrand);
    if (showOnHome !== undefined) category.showOnHome = showOnHome !== false;
    if (homeOrder !== undefined) category.homeOrder = Number(homeOrder) || 0;
    if (description !== undefined) category.description = description?.trim() || null;
    if (imageUrl !== undefined) category.imageUrl = imageUrl || null;
    if (status !== undefined) category.status = status;
    if (isPopular !== undefined) category.isPopular = Boolean(isPopular);
    if (metaTitle !== undefined) category.metaTitle = metaTitle?.trim() || null;
    if (metaDescription !== undefined) category.metaDescription = metaDescription?.trim() || null;
    if (categoryType !== undefined) category.categoryType = categoryType;
    if (templateId !== undefined) category.templateId = templateId || null;
    if (enableBrands !== undefined) category.enableBrands = Boolean(enableBrands);
    if (brandRequired !== undefined) category.brandRequired = Boolean(brandRequired);
    if (enableConsultantBooking !== undefined) category.enableConsultantBooking = Boolean(enableConsultantBooking);
    if (enableWarranty !== undefined) category.enableWarranty = Boolean(enableWarranty);
    if (enableMultiVisit !== undefined) category.enableMultiVisit = Boolean(enableMultiVisit);
    if (enablePricingMatrix !== undefined) category.enablePricingMatrix = Boolean(enablePricingMatrix);
    if (minWalletBalance !== undefined) {
      category.minWalletBalance = Number(minWalletBalance);
      category.markModified('minWalletBalance');
    }
    if (minCartAmount !== undefined) {
      category.minCartAmount = Number(minCartAmount);
      category.markModified('minCartAmount');
    }
    if (minCartServiceCharge !== undefined) {
      category.minCartServiceCharge = Number(minCartServiceCharge);
      category.markModified('minCartServiceCharge');
    }
    if (minCartServiceChargeAdminShare !== undefined) {
      category.minCartServiceChargeAdminShare = Number(minCartServiceChargeAdminShare);
      category.markModified('minCartServiceChargeAdminShare');
    }
    if (minCartServiceChargeVendorShare !== undefined) {
      category.minCartServiceChargeVendorShare = Number(minCartServiceChargeVendorShare);
      category.markModified('minCartServiceChargeVendorShare');
    }
    if (sacCode !== undefined) {
      category.sacCode = sacCode || null;
      category.markModified('sacCode');
    }

    if (updateCityIds !== undefined) {
      category.cityIds = updateCityIds;
      category.markModified('cityIds');
    }
    const finalZonesToUpdate = updateZoneIds !== undefined ? updateZoneIds : req.body.zoneIds;
    if (finalZonesToUpdate !== undefined) {
      category.zoneIds = finalZonesToUpdate;
      category.markModified('zoneIds');
    }
    if (comingSoonZoneIds !== undefined) {
      category.comingSoonZoneIds = Array.isArray(comingSoonZoneIds) ? comingSoonZoneIds : [];
      category.markModified('comingSoonZoneIds');
    }
    if (isGroupCategory !== undefined) category.isGroupCategory = Boolean(isGroupCategory);
    if (mappedCategories !== undefined) {
      category.mappedCategories = Array.isArray(mappedCategories) ? mappedCategories : [];
      category.markModified('mappedCategories');
    }

    await category.save();

    // Also do a direct DB update to guarantee minWalletBalance and sacCode are persisted
    const directUpdate = {};
    if (minWalletBalance !== undefined) directUpdate.minWalletBalance = Number(minWalletBalance);
    if (minCartAmount !== undefined) directUpdate.minCartAmount = Number(minCartAmount);
    if (minCartServiceCharge !== undefined) directUpdate.minCartServiceCharge = Number(minCartServiceCharge);
    if (minCartServiceChargeAdminShare !== undefined) directUpdate.minCartServiceChargeAdminShare = Number(minCartServiceChargeAdminShare);
    if (minCartServiceChargeVendorShare !== undefined) directUpdate.minCartServiceChargeVendorShare = Number(minCartServiceChargeVendorShare);
    if (sacCode !== undefined) directUpdate.sacCode = sacCode || null;
    if (Object.keys(directUpdate).length > 0) {
      await Category.updateOne({ _id: id }, { $set: directUpdate });
    }

    // Re-read from DB to return accurate data
    const savedCategory = await Category.findById(id).lean();

    console.log('📌 Category saved. minWalletBalance:', savedCategory.minWalletBalance, 'sacCode:', savedCategory.sacCode);

    res.status(200).json({
      success: true,
      message: 'Category updated successfully',
      category: {
        id: savedCategory._id,
        title: savedCategory.title,
        slug: savedCategory.slug,
        homeIconUrl: savedCategory.homeIconUrl,
        bannerImage: savedCategory.bannerImage,
        homeBadge: savedCategory.homeBadge,
        hasSaleBadge: savedCategory.hasSaleBadge,
        hasBrands: savedCategory.hasBrands ?? true,
        hasSubCategory: savedCategory.hasSubCategory ?? true,
        hasBrand: savedCategory.hasBrand ?? true,
        templateId: savedCategory.templateId ? savedCategory.templateId.toString() : null,
        enableBrands: savedCategory.enableBrands || false,
        brandRequired: savedCategory.brandRequired || false,
        enableConsultantBooking: savedCategory.enableConsultantBooking || false,
        enableWarranty: savedCategory.enableWarranty || false,
        enableMultiVisit: savedCategory.enableMultiVisit || false,
        enablePricingMatrix: savedCategory.enablePricingMatrix !== false,
        showOnHome: savedCategory.showOnHome,
        homeOrder: savedCategory.homeOrder,
        description: savedCategory.description,
        imageUrl: savedCategory.imageUrl,
        status: savedCategory.status,
        isPopular: savedCategory.isPopular,
        categoryType: savedCategory.categoryType,
        vendorId: savedCategory.vendorId,
        cityIds: (savedCategory.cityIds || []).map(id => id.toString()),
        zoneIds: (savedCategory.zoneIds || []).map(id => id.toString()),
        comingSoonZoneIds: (savedCategory.comingSoonZoneIds || []).map(id => id.toString()),
        interestedCount: savedCategory.interestedUsers ? savedCategory.interestedUsers.length : 0,
        isGroupCategory: savedCategory.isGroupCategory || false,
        mappedCategories: (savedCategory.mappedCategories || []).map(id => id.toString()),
        minWalletBalance: savedCategory.minWalletBalance || 0,
        minCartAmount: savedCategory.minCartAmount || 0,
        minCartServiceCharge: savedCategory.minCartServiceCharge || 0,
        minCartServiceChargeAdminShare: savedCategory.minCartServiceChargeAdminShare || 0,
        minCartServiceChargeVendorShare: savedCategory.minCartServiceChargeVendorShare || 0,
        sacCode: savedCategory.sacCode || null,
        createdAt: savedCategory.createdAt,
        updatedAt: savedCategory.updatedAt
      }
    });
  } catch (error) {
    console.error('Update category error:', error);

    // Handle duplicate key error
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Category with this title or slug already exists'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Failed to update category. Please try again.'
    });
  }
};

/**
 * Delete category (soft delete - set status to deleted)
 * DELETE /api/admin/categories/:id
 */
const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // Hard delete category
    await Category.findByIdAndDelete(id);

    // A deleted category must not stay listed inside any combined box (group category).
    await Category.updateMany({ mappedCategories: id }, { $pull: { mappedCategories: id } });

    // Delete associated subcategories
    const SubCategory = require('../../models/SubCategory');
    await SubCategory.deleteMany({ categoryId: id });

    // Delete associated services
    const Service = require('../../models/Service');
    const services = await Service.find({ categoryId: id });
    const serviceIds = services.map(s => s._id);
    await Service.deleteMany({ categoryId: id });

    // Delete associated pricing configurations
    const PricingConfig = require('../../models/PricingConfig');
    await PricingConfig.deleteMany({ categoryId: id });

    // Delete associated service brand pricings
    const ServiceBrandPricing = require('../../models/ServiceBrandPricing');
    await ServiceBrandPricing.deleteMany({ categoryId: id });

    // Delete dynamic details (page blocks, workflows, etc.) for those services
    if (serviceIds.length > 0) {
      const ServiceField = require('../../models/ServiceField');
      const ServiceWorkflow = require('../../models/ServiceWorkflow');
      const ServiceWorkflowStep = require('../../models/ServiceWorkflowStep');
      const PricingRule = require('../../models/PricingRule');
      const ServicePageBlock = require('../../models/ServicePageBlock');

      await ServiceField.deleteMany({ serviceId: { $in: serviceIds } });
      const workflows = await ServiceWorkflow.find({ serviceId: { $in: serviceIds } });
      const workflowIds = workflows.map(w => w._id);
      await ServiceWorkflow.deleteMany({ serviceId: { $in: serviceIds } });
      if (workflowIds.length > 0) {
        await ServiceWorkflowStep.deleteMany({ workflowId: { $in: workflowIds } });
      }
      await PricingRule.deleteMany({ serviceId: { $in: serviceIds } });
      await ServicePageBlock.deleteMany({ serviceId: { $in: serviceIds } });
    }

    res.status(200).json({
      success: true,
      message: 'Category and all associated subcategories, services and pricings deleted successfully'
    });
  } catch (error) {
    console.error('Delete category error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete category. Please try again.'
    });
  }
};

/**
 * Update category order
 * PATCH /api/admin/categories/:id/order
 */
const updateCategoryOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const { homeOrder } = req.body;

    if (homeOrder === undefined || isNaN(homeOrder)) {
      return res.status(400).json({
        success: false,
        message: 'homeOrder is required and must be a number'
      });
    }

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    category.homeOrder = Number(homeOrder);
    await category.save();

    res.status(200).json({
      success: true,
      message: 'Category order updated successfully',
      category: {
        id: category._id,
        title: category.title,
        homeOrder: category.homeOrder
      }
    });
  } catch (error) {
    console.error('Update category order error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update category order. Please try again.'
    });
  }
};

/**
 * Get interested users for a category
 * GET /api/admin/categories/:id/interested
 */
const getInterestedUsersForCategory = async (req, res) => {
  try {
    const { id } = req.params;

    const category = await Category.findById(id)
      .select('title slug status homeIconUrl interestedUsers')
      .populate('interestedUsers', 'name email phone profilePhoto addresses createdAt')
      .lean();

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // CategoryInterest carries the WHERE (zone/area/coordinates) and WHEN for each registration —
    // merged in per user here, alongside contact info, so admin gets the full picture: which
    // service, which user, which area. Older registrations (before this tracking existed) have no
    // zone/coordinates on file; for those the user's default saved address is used as the location
    // (flagged via locationSource) rather than showing nothing.
    const CategoryInterest = require('../../models/CategoryInterest');
    const details = await CategoryInterest.find({ categoryId: id })
      .populate('zoneId', 'name')
      .select('userId zoneId city lat lng address createdAt')
      .lean();
    const detailByUserId = new Map(details.map(d => [String(d.userId), d]));

    const formatAddress = (a) => [a.addressLine1, a.addressLine2, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(', ');

    const interestedUsers = (category.interestedUsers || []).map(u => {
      const { addresses, ...user } = u;
      const detail = detailByUserId.get(String(u._id));
      const saved = (addresses || []).find(a => a.isDefault) || (addresses || [])[0] || null;

      let lat = detail?.lat ?? null;
      let lng = detail?.lng ?? null;
      let address = detail?.address || null;
      let locationSource = (lat != null && lng != null) ? 'device' : null;
      if (lat == null && lng == null && saved) {
        lat = saved.lat ?? null;
        lng = saved.lng ?? null;
        address = address || formatAddress(saved) || null;
        locationSource = 'saved_address';
      }

      return {
        ...user,
        zoneName: detail?.zoneId?.name || null,
        city: detail?.city || saved?.city || null,
        lat,
        lng,
        address,
        locationSource,
        registeredAt: detail?.createdAt || null
      };
    });

    res.status(200).json({
      success: true,
      categoryTitle: category.title,
      category: {
        id: String(category._id),
        title: category.title,
        slug: category.slug,
        status: category.status,
        homeIconUrl: category.homeIconUrl || null
      },
      interestedUsers
    });
  } catch (error) {
    console.error('Get interested users for category error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch interested users'
    });
  }
};

/**
 * Get all category interests across all services
 */
const getAllCategoryInterests = async (req, res) => {
  try {
    require('../../models/User');
    require('../../models/Zone');
    const CategoryInterest = require('../../models/CategoryInterest');

    // Find all categories that have at least 1 interested user
    const categories = await Category.find({ 'interestedUsers.0': { $exists: true } })
      .select('title slug status homeIconUrl interestedUsers')
      .populate('interestedUsers', 'name email phone profilePhoto addresses createdAt')
      .lean();

    const categoryIds = categories.map(c => c._id);
    const details = await CategoryInterest.find({ categoryId: { $in: categoryIds } })
      .populate('zoneId', 'name')
      .select('categoryId userId zoneId city lat lng address createdAt')
      .lean();

    const detailMap = new Map(details.map(d => [`${String(d.categoryId)}_${String(d.userId)}`, d]));
    const formatAddress = (a) => [a.addressLine1, a.addressLine2, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(', ');

    const allCategoriesList = [];
    const allUsers = [];

    for (const cat of categories) {
      const catUsers = cat.interestedUsers || [];
      if (catUsers.length === 0) continue;

      allCategoriesList.push({
        id: String(cat._id),
        title: cat.title,
        slug: cat.slug,
        status: cat.status,
        homeIconUrl: cat.homeIconUrl || null,
        interestedCount: catUsers.length
      });

      for (const u of catUsers) {
        const { addresses, ...user } = u;
        const detail = detailMap.get(`${String(cat._id)}_${String(u._id)}`);
        const saved = (addresses || []).find(a => a.isDefault) || (addresses || [])[0] || null;

        let lat = detail?.lat ?? null;
        let lng = detail?.lng ?? null;
        let address = detail?.address || null;
        let locationSource = (lat != null && lng != null) ? 'device' : null;
        if (lat == null && lng == null && saved) {
          lat = saved.lat ?? null;
          lng = saved.lng ?? null;
          address = address || formatAddress(saved) || null;
          locationSource = 'saved_address';
        }

        allUsers.push({
          ...user,
          categoryId: String(cat._id),
          categoryTitle: cat.title,
          categoryStatus: cat.status,
          categoryIconUrl: cat.homeIconUrl || null,
          zoneName: detail?.zoneId?.name || null,
          city: detail?.city || saved?.city || null,
          lat,
          lng,
          address,
          locationSource,
          registeredAt: detail?.createdAt || null
        });
      }
    }

    res.status(200).json({
      success: true,
      categories: allCategoriesList,
      interestedUsers: allUsers,
      totalCount: allUsers.length
    });
  } catch (error) {
    console.error('Get all category interests error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch category interests'
    });
  }
};

module.exports = {
  getAllCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
  updateCategoryOrder,
  getInterestedUsersForCategory,
  getAllCategoryInterests
};

