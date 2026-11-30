const Vendor = require('../models/Vendor');
const Category = require('../models/Category');
const { VENDOR_STATUS } = require('../utils/constants');
const { dispatchAvailability } = require('./slotAvailabilityService');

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
 * Brand stays a NARROWING filter: a vendor who has the category assigned but left brands
 * unselected is opting into all of them — the same "empty = no restriction" convention this
 * codebase uses for Category.zoneIds and PromoCode.zoneIds.
 *
 * Sub-category deliberately does NOT work this way — see buildSubCategoryCondition.
 */
const unrestrictedOr = (field, values) => ({
  $or: [
    { [field]: { $in: values } },
    { [field]: { $size: 0 } },
    { [field]: { $exists: false } }
  ]
});

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "This vendor is assigned EVERY sub-category the booking needs."
 *
 * A booking card holds every sub-service the customer picked out of one category (e.g. four
 * Electrician sub-services in a single card). The vendor who receives it has to be able to do
 * all four — a vendor assigned only two of them cannot fulfil the job, so they must not be
 * offered it at all. That makes this an ALL-of requirement, not the any-of `$in` the other
 * scopes use: each required sub-category contributes its own clause and they are $and-ed.
 *
 * Unlike brand, an EMPTY vendor.subCategories does not mean "all". A vendor with nothing ticked
 * has no proven sub-category coverage, so they match nothing here. Sub-categories are assigned
 * automatically at signup (every sub-category under the vendor's profession categories), so an
 * empty array means an admin has explicitly cleared it.
 *
 * Vendor.subCategories is a [String] that legitimately holds either ObjectId strings or titles
 * (see the model), so each clause accepts the id, the exact title, and a case-insensitive title
 * match.
 */
const buildSubCategoryCondition = async (subCategoryIds) => {
  const ids = Array.from(new Set(
    (subCategoryIds || []).filter(Boolean).map((id) => id.toString())
  ));
  if (ids.length === 0) return null;

  const SubCategory = require('../models/SubCategory');
  const docs = await SubCategory.find({ _id: { $in: ids } }).select('title').lean();
  const titleById = new Map(docs.map((d) => [d._id.toString(), d.title]));

  const clauses = ids.map((id) => {
    const values = [id];
    const title = titleById.get(id);
    if (title) {
      values.push(title);
      values.push(new RegExp(`^${escapeRegex(title.trim())}$`, 'i'));
    }
    return { subCategories: { $in: values } };
  });

  return clauses.length === 1 ? clauses[0] : { $and: clauses };
};

/**
 * The ordered eligibility conditions for a booking, each with a human label.
 *
 * Built once and shared by the vendor query and the diagnostic funnel, so the funnel can never
 * report on a different rule than the one that actually selected (or rejected) the vendors.
 * Zone is deliberately first: it is the primary axis of this system, and when it is the reason
 * a booking found nobody, that must be the first thing the log shows.
 */
const buildEligibilityConditions = async ({
  service, category, categoryTitle, zone, brandName, requiredSubCategoryIds
}) => {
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

  const conditions = [
    { label: 'zone', condition: zoneMatchCondition(zone._id) },
    {
      label: 'category',
      condition: { $or: [{ categories: { $in: searchArray } }, { service: { $in: searchArray } }] }
    }
  ];

  // Every sub-category on the booking, not just the primary service's. requiredSubCategoryIds is
  // resolved from each bookedItems line at booking creation; the service fallback keeps older
  // bookings (and callers that only have a Service to hand) matching exactly as before.
  const subCategoryIds = (Array.isArray(requiredSubCategoryIds) && requiredSubCategoryIds.length > 0)
    ? requiredSubCategoryIds
    : (service?.subCategoryId ? [service.subCategoryId] : []);

  const subCategoryCondition = await buildSubCategoryCondition(subCategoryIds);
  if (subCategoryCondition) {
    conditions.push({ label: 'sub-category', condition: subCategoryCondition });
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
        conditions.push({ label: 'brand', condition: unrestrictedOr('brands', brandSearch) });
      }
    }
  }

  return conditions;
};

/**
 * Stage-by-stage counts of how many vendors survive each gate, in the order the system applies
 * them. Every stage is CUMULATIVE — each count includes all the conditions above it — so the
 * first line where the number drops is the reason a booking found nobody.
 *
 * The eligibility stages (zone → category → sub-category → brand) are the ones
 * findQualifiedVendorIds itself applies. The readiness stages (approved → active → online →
 * available) are applied afterwards by locationService._buildVendorQuery; they are reported
 * here so the whole zone funnel is visible in one place, and so callers can tell "nobody is
 * online" apart from "everybody is booked" without a second guess.
 *
 * Runs a handful of parallel countDocuments. Only called on the diagnostic paths (no eligible
 * vendors, or no dispatchable vendors), never on the happy path.
 *
 * @returns {Promise<{zoneId, stages: Array<{label, count}>, eligible: number, online: number,
 *                    dispatchable: number}|null>} null if the counts could not be computed
 */
const describeZoneFunnel = async (params) => {
  if (!params) return null;
  const { zone, isConsultation = false, isScheduledSlot = false } = params;
  if (!zone) return null;

  try {
    const conditions = await buildEligibilityConditions(params);

    const stages = [];
    const cumulative = [];
    for (const { label, condition } of conditions) {
      cumulative.push(condition);
      stages.push({ label, filter: { isActive: true, $and: [...cumulative] } });
    }

    if (isConsultation) {
      stages.push({
        label: 'consultant',
        filter: { isActive: true, isConsultant: true, $and: [...cumulative] }
      });
    }
    const eligibilityIndex = stages.length - 1;
    const eligibilityFilter = stages[eligibilityIndex].filter;

    // Readiness gates, in the same order locationService applies them.
    const readiness = [
      ['approved', { approvalStatus: VENDOR_STATUS.APPROVED }],
      ['active', { isActive: true }],
      ['online', { isOnline: true }],
      ['available', { availability: dispatchAvailability(isScheduledSlot) }]
    ];
    let readinessFilter = { ...eligibilityFilter };
    for (const [label, gate] of readiness) {
      readinessFilter = { ...readinessFilter, ...gate };
      stages.push({ label, filter: { ...readinessFilter } });
    }

    const counts = await Promise.all(
      stages.map((s) => Vendor.countDocuments(s.filter))
    );

    const named = stages.map((s, i) => ({ label: s.label, count: counts[i] }));
    const at = (label) => named.find((s) => s.label === label)?.count ?? 0;

    return {
      zoneId: String(zone._id),
      stages: named,
      eligible: named[eligibilityIndex].count,
      online: at('online'),
      dispatchable: at('available')
    };
  } catch (err) {
    console.error('[VendorMatch] Zone funnel diagnostic failed:', err.message);
    return null;
  }
};

/** Render a funnel as the multi-line zone report. */
const formatZoneFunnel = (funnel, zoneName) => {
  if (!funnel) return `[VendorMatch] Zone: ${zoneName} — funnel unavailable.`;
  const lines = funnel.stages.map((s) => `  ${s.label.padEnd(14)} ${s.count}`);
  return [
    `[VendorMatch] Zone: ${zoneName} (${funnel.zoneId})`,
    '  --- cumulative; the first line that drops is the reason ---',
    ...lines,
    `  => eligible=${funnel.eligible}, online=${funnel.online}, dispatchable=${funnel.dispatchable}`
  ].join('\n');
};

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
 * @param {Array}  [params.requiredSubCategoryIds] - every sub-category on the booking; the vendor
 *                                            must be assigned ALL of them
 * @param {boolean} [params.isConsultation]
 * @returns {Promise<string[]>} de-duplicated vendor ids
 */
const findQualifiedVendorIds = async (params) => {
  const { zone, category, categoryTitle, isConsultation = false } = params;

  // No zone means nothing safe to search — the caller routes to admin rather than guessing
  // from a city-wide pool that could cross zone boundaries.
  if (!zone) {
    console.warn('[VendorMatch] No zone resolved for this booking — no candidates. ' +
      'A booking is never broadcast outside a zone; it goes to admin for manual assignment.');
    return [];
  }
  if (!category && !categoryTitle) {
    console.warn(`[VendorMatch] Zone: ${zone.name || zone._id} — no category on the booking, no candidates.`);
    return [];
  }

  const conditions = await buildEligibilityConditions(params);

  const vendorQuery = {
    isActive: true,
    $and: conditions.map((c) => c.condition)
  };

  if (isConsultation) {
    vendorQuery.isConsultant = true;
  }

  const matchingVendors = await Vendor.find(vendorQuery).select('_id').lean();
  const ids = Array.from(new Set(matchingVendors.map((v) => v._id.toString())));

  const zoneName = zone.name || zone._id;
  const applied = conditions.map((c) => c.label).join(' + ');
  console.log(`[VendorMatch] Zone: ${zoneName} — ${ids.length} eligible vendor(s) after ${applied}.`);

  // Zero here means the booking cannot be dispatched at all, and the caller will route it to
  // admin. Spend one extra round of counts to say WHICH gate emptied the list, rather than
  // leaving only "found 0" in the log.
  if (ids.length === 0) {
    const funnel = await describeZoneFunnel(params);
    console.warn(formatZoneFunnel(funnel, zoneName));
    if (funnel && funnel.stages[0]?.count === 0) {
      console.warn(`[VendorMatch] Zone "${zoneName}" has no vendors assigned to it at all — ` +
        'check Admin → Vendors → Edit Vendor Settings → Zones.');
    }
  }

  return ids;
};

/**
 * "Can THIS vendor serve THIS booking?" — the same category and sub-category rules
 * findQualifiedVendorIds applies to auto-dispatch, asked about a single vendor.
 *
 * Admin manual assignment used to validate zone only, so an admin could hand a four-sub-service
 * Electrician job to a vendor assigned just one of them — exactly the case auto-dispatch is
 * careful to avoid. Reusing the same condition builders here means the two paths cannot drift.
 *
 * Zone is checked by the caller (it also has to check the acting admin's own zone scope, which
 * is not a vendor-eligibility question).
 *
 * @returns {Promise<{eligible: boolean, reason?: string, missingSubCategories?: string[]}>}
 */
const checkVendorEligibilityForBooking = async (vendorId, booking) => {
  const categorySearch = [];
  if (booking.serviceCategory) {
    categorySearch.push(new RegExp(`^${escapeRegex(String(booking.serviceCategory).trim())}$`, 'i'));
  }
  if (booking.categoryId) {
    const catId = booking.categoryId._id || booking.categoryId;
    categorySearch.push(catId.toString());
    const groupCategories = await Category.find({
      isGroupCategory: true,
      mappedCategories: catId
    }).select('_id').lean();
    groupCategories.forEach((gc) => categorySearch.push(gc._id.toString()));
  }

  if (categorySearch.length > 0) {
    const categoryMatch = await Vendor.exists({
      _id: vendorId,
      $or: [{ categories: { $in: categorySearch } }, { service: { $in: categorySearch } }]
    });
    if (!categoryMatch) {
      return { eligible: false, reason: 'category' };
    }
  }

  const subCategoryIds = (Array.isArray(booking.requiredSubCategoryIds) && booking.requiredSubCategoryIds.length > 0)
    ? booking.requiredSubCategoryIds
    : (booking.subCategoryId ? [booking.subCategoryId] : []);

  const subCategoryCondition = await buildSubCategoryCondition(subCategoryIds);
  if (subCategoryCondition) {
    const subMatch = await Vendor.exists({ _id: vendorId, ...subCategoryCondition });
    if (!subMatch) {
      // Name the sub-services the vendor is missing so the admin sees why, rather than a flat
      // "not eligible" they have to go cross-reference by hand.
      const SubCategory = require('../models/SubCategory');
      const [vendorDoc, subDocs] = await Promise.all([
        Vendor.findById(vendorId).select('subCategories').lean(),
        SubCategory.find({ _id: { $in: subCategoryIds } }).select('title').lean()
      ]);
      const assigned = new Set((vendorDoc?.subCategories || []).map((s) => String(s).toLowerCase()));
      const missing = subDocs
        .filter((d) => !assigned.has(d._id.toString().toLowerCase()) && !assigned.has(String(d.title).toLowerCase()))
        .map((d) => d.title);
      return { eligible: false, reason: 'sub-category', missingSubCategories: missing };
    }
  }

  return { eligible: true };
};

module.exports = {
  findQualifiedVendorIds,
  zoneMatchCondition,
  buildSubCategoryCondition,
  checkVendorEligibilityForBooking,
  describeZoneFunnel,
  formatZoneFunnel
};
