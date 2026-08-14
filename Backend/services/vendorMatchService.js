const Vendor = require('../models/Vendor');
const Category = require('../models/Category');
const { VENDOR_STATUS } = require('../utils/constants');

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
 * Sub-category and brand are NARROWING filters, not requirements. A vendor who has the
 * category assigned but left sub-categories (or brands) unselected is opting into all of
 * them — the same "empty = no restriction" convention this codebase uses for Category.zoneIds
 * and PromoCode.zoneIds.
 *
 * Previously these were plain `{ $in: [...] }` requirements, so a vendor assigned a category
 * with no sub-categories ticked matched NOTHING and silently received zero bookings.
 */
const unrestrictedOr = (field, values) => ({
  $or: [
    { [field]: { $in: values } },
    { [field]: { $size: 0 } },
    { [field]: { $exists: false } }
  ]
});

/**
 * The ordered eligibility conditions for a booking, each with a human label.
 *
 * Built once and shared by the vendor query and the diagnostic funnel, so the funnel can never
 * report on a different rule than the one that actually selected (or rejected) the vendors.
 * Zone is deliberately first: it is the primary axis of this system, and when it is the reason
 * a booking found nobody, that must be the first thing the log shows.
 */
const buildEligibilityConditions = async ({
  service, category, categoryTitle, zone, brandName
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

  if (service?.subCategoryId) {
    const SubCategory = require('../models/SubCategory');
    const subCatDoc = await SubCategory.findById(service.subCategoryId).select('title').lean();
    const subCatSearch = [service.subCategoryId.toString()];
    if (subCatDoc && subCatDoc.title) {
      subCatSearch.push(subCatDoc.title);
      subCatSearch.push(new RegExp(`^${subCatDoc.title.trim()}$`, 'i'));
    }
    conditions.push({ label: 'sub-category', condition: unrestrictedOr('subCategories', subCatSearch) });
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
  const { zone, isConsultation = false } = params;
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
      ['available', { availability: 'AVAILABLE' }]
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

module.exports = {
  findQualifiedVendorIds,
  zoneMatchCondition,
  describeZoneFunnel,
  formatZoneFunnel
};
