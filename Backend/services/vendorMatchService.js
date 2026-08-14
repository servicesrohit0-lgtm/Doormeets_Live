const Vendor = require('../models/Vendor');
const Category = require('../models/Category');

/**
 * Mongo condition for "this vendor is authorised to serve `zoneId`".
 *
 * Two fields carry zone information and they mean DIFFERENT things:
 *
 *   zoneIds[] — the admin's assignment. The zones this vendor is allowed to work in.
 *               Set from Admin → Vendors → Edit Vendor Settings.
 *   zoneId    — legacy single field. It is ALSO overwritten by the vendor's own address screen
 *               (vendorProfileController), which derives it from their GPS location. So it
 *               reflects where the vendor physically is, not what they are permitted to serve.
 *
 * Matching on `zoneId` unconditionally meant a vendor whose address sat in Zone B kept
 * receiving Zone B bookings even after an admin removed Zone B from their assignment — the
 * removal saved correctly, but the vendor's own address had silently re-added it through the
 * back door.
 *
 * So: once an admin has assigned zones, that assignment wins outright. `zoneId` is consulted
 * only for legacy vendors who have no assignment at all, so older records keep working.
 */
const zoneMatchCondition = (zoneId) => ({
  $or: [
    { zoneIds: zoneId },
    {
      $and: [
        { $or: [{ zoneIds: { $size: 0 } }, { zoneIds: { $exists: false } }] },
        { zoneId: zoneId }
      ]
    }
  ]
});

/**
 * Which vendors are *eligible* to serve a given booking — category, zone, sub-category and
 * brand scope only. This deliberately says nothing about whether a vendor is free at a
 * particular time; that is the separate concern of slotAvailabilityService.
 *
 * Extracted so booking creation and the slot-availability check resolve the SAME candidate
 * set. Two copies of this query would eventually disagree, and the customer would be offered
 * a slot the booking path then refuses (or vice versa).
 *
 * @param {Object} params
 * @param {Object} params.service            - the Service doc (needs subCategoryId)
 * @param {Object} [params.category]         - the Category doc, if resolved
 * @param {string} [params.categoryTitle]    - fallback title when no Category doc
 * @param {Object} params.zone               - the resolved Zone doc (required)
 * @param {string} [params.brandName]        - comma-separated brand name(s)
 * @param {boolean} [params.isConsultation]
 * @returns {Promise<string[]>} de-duplicated vendor ids
 */
const findQualifiedVendorIds = async ({
  service,
  category,
  categoryTitle,
  zone,
  brandName,
  isConsultation = false
}) => {
  // No zone means nothing safe to search — the caller routes to admin rather than guessing
  // from a city-wide pool that could cross zone boundaries.
  if (!zone || (!category && !categoryTitle)) return [];

  const searchArray = [];
  if (categoryTitle) {
    searchArray.push(new RegExp(`^${categoryTitle.trim()}$`, 'i'));
  }
  if (category) {
    searchArray.push(category._id.toString());
    // Include any Group Categories that map to this category
    const groupCategories = await Category.find({
      isGroupCategory: true,
      mappedCategories: category._id
    }).select('_id');
    groupCategories.forEach((gc) => searchArray.push(gc._id.toString()));
  }

  const vendorQuery = {
    isActive: true,
    $and: [
      { $or: [{ categories: { $in: searchArray } }, { service: { $in: searchArray } }] },
      zoneMatchCondition(zone._id)
    ]
  };

  if (isConsultation) {
    vendorQuery.isConsultant = true;
  }

  // Sub-category and brand are NARROWING filters, not requirements. A vendor who has the
  // category assigned but left sub-categories (or brands) unselected is opting into all of
  // them — the same "empty = no restriction" convention this codebase uses for Category.zoneIds
  // and PromoCode.zoneIds.
  //
  // Previously these were plain `{ $in: [...] }` requirements, so a vendor assigned a category
  // with no sub-categories ticked matched NOTHING and silently received zero bookings.
  const unrestrictedOr = (field, values) => ({
    $or: [
      { [field]: { $in: values } },
      { [field]: { $size: 0 } },
      { [field]: { $exists: false } }
    ]
  });

  if (service?.subCategoryId) {
    const SubCategory = require('../models/SubCategory');
    const subCatDoc = await SubCategory.findById(service.subCategoryId).select('title').lean();
    const subCatSearch = [service.subCategoryId.toString()];
    if (subCatDoc && subCatDoc.title) {
      subCatSearch.push(subCatDoc.title);
      subCatSearch.push(new RegExp(`^${subCatDoc.title.trim()}$`, 'i'));
    }
    vendorQuery.$and.push(unrestrictedOr('subCategories', subCatSearch));
  }

  if (brandName) {
    const brandNames = String(brandName).split(',').map((b) => b.trim()).filter(Boolean);
    if (brandNames.length > 0) {
      const Brand = require('../models/Brand');
      const brandDocs = await Brand.find({
        title: { $in: brandNames.map((b) => new RegExp(`^${b}$`, 'i')) }
      }).select('_id title').lean();

      const brandSearch = [];
      brandDocs.forEach((b) => {
        brandSearch.push(b._id.toString());
        brandSearch.push(b.title);
      });
      if (brandSearch.length > 0) {
        vendorQuery.$and.push(unrestrictedOr('brands', brandSearch));
      }
    }
  }

  const matchingVendors = await Vendor.find(vendorQuery).select('_id').lean();
  return Array.from(new Set(matchingVendors.map((v) => v._id.toString())));
};

module.exports = { findQualifiedVendorIds, zoneMatchCondition };
