const ImageBox = require('../../models/ImageBox');

/**
 * Active image boxes for the user home screen.
 * GET /api/public/image-boxes/active?zoneId=...&lat=...&lng=...
 *
 * Zone rule (same as banners): a box with a non-empty `zoneIds` shows only to users resolved into
 * one of those zones; empty `zoneIds` = shown in every zone. With no resolvable zone, only global
 * boxes are returned.
 */
const getActiveImageBoxes = async (req, res) => {
  try {
    let { zoneId, lat, lng } = req.query;

    if (!zoneId && lat && lng) {
      try {
        const { findZoneByLocation } = require('../../services/zoneService');
        const matchedZone = await findZoneByLocation(parseFloat(lat), parseFloat(lng));
        if (matchedZone) zoneId = matchedZone._id.toString();
      } catch (zoneErr) {
        console.error('[getActiveImageBoxes] Zone lookup error:', zoneErr);
      }
    }

    const global = [{ zoneIds: { $exists: false } }, { zoneIds: { $size: 0 } }];
    const query = { isActive: true, $or: zoneId ? [{ zoneIds: zoneId }, ...global] : global };

    const boxes = await ImageBox.find(query)
      .populate('categoryId', 'title slug status categoryType isGroupCategory')
      .sort({ priority: 1, createdAt: -1 })
      .lean();

    const data = boxes
      .filter(b => b.categoryId && b.categoryId.status !== 'inactive')
      .map(b => ({
        id: String(b._id),
        title: b.title || '',
        imageUrl: b.imageUrl,
        category: {
          id: String(b.categoryId._id),
          title: b.categoryId.title,
          slug: b.categoryId.slug,
          status: b.categoryId.status,
          categoryType: b.categoryId.categoryType || 'service',
          isGroupCategory: !!b.categoryId.isGroupCategory
        }
      }));

    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Error fetching active image boxes:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch image boxes' });
  }
};

module.exports = { getActiveImageBoxes };
