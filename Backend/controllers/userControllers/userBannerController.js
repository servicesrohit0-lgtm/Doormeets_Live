const OfferBanner = require('../../models/OfferBanner');

/**
 * Get active offer banners for users
 * GET /api/public/banners/active?zoneId=...&lat=...&lng=...
 *
 * Zone-scoped: a banner with a non-empty `zoneIds` only shows to users resolved into one of
 * those zones; a banner with empty `zoneIds` is global and shows everywhere — same convention
 * as Category.zoneIds. Previously this returned every active banner unconditionally, so a
 * banner scoped to Dewas by the admin still showed up for Indore users.
 */
const getActiveBanners = async (req, res) => {
  try {
    let { zoneId, lat, lng } = req.query;

    if (!zoneId && lat && lng) {
      try {
        const { findZoneByLocation } = require('../../services/zoneService');
        const matchedZone = await findZoneByLocation(parseFloat(lat), parseFloat(lng));
        if (matchedZone) zoneId = matchedZone._id.toString();
      } catch (zoneErr) {
        console.error('[getActiveBanners] Zone lookup error:', zoneErr);
      }
    }

    const query = { isActive: true };
    if (zoneId) {
      query.$or = [
        { zoneIds: zoneId },
        { zoneIds: { $exists: false } },
        { zoneIds: { $size: 0 } }
      ];
    } else {
      // No resolvable zone for this request — only ever show banners explicitly marked global,
      // never a zone-specific one that happens to have no zoneIds match to compare against.
      query.$or = [
        { zoneIds: { $exists: false } },
        { zoneIds: { $size: 0 } }
      ];
    }

    const banners = await OfferBanner.find(query).sort({ priority: 1, createdAt: -1 });
    res.status(200).json({
      success: true,
      data: banners
    });
  } catch (error) {
    console.error('Error fetching active banners:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch banners'
    });
  }
};

module.exports = {
  getActiveBanners
};
