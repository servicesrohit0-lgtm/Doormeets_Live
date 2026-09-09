const OfferBanner = require('../../models/OfferBanner');
const { validationResult } = require('express-validator');
const cloudinaryService = require('../../services/cloudinaryService');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');

/**
 * Get all offer banners
 */
const getOfferBanners = async (req, res) => {
  try {
    const { zoneId } = req.query;
    const baseQuery = await getZoneMatchFilter(req.user, 'zoneIds', { includeGlobal: true });
    const query = { ...baseQuery };
    if (zoneId) {
      query.$or = [
        { zoneIds: zoneId },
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
    console.error('Error fetching banners:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch banners'
    });
  }
};

/**
 * Add new offer banner
 */
const addOfferBanner = async (req, res) => {
  try {
    const { title, link, targetCategoryId, slug, priority, image, mobileImage, mediaType, zoneIds } = req.body;

    if (!image) {
      return res.status(400).json({ success: false, message: 'Image/Video is required' });
    }

    // Upload to Cloudinary
    const uploadRes = await cloudinaryService.uploadFile(image, { folder: 'banners/offers' });
    if (!uploadRes.success) {
      return res.status(500).json({ success: false, message: 'Upload failed' });
    }

    // Upload mobile banner if present
    let mobileImageUrl = '';
    if (mobileImage) {
      const uploadMobileRes = await cloudinaryService.uploadFile(mobileImage, { folder: 'banners/offers' });
      if (uploadMobileRes.success) {
        mobileImageUrl = uploadMobileRes.url;
      }
    }

    // Zone Admin can only scope a banner to their own zone(s), never someone else's, and never
    // leave it global unless they have no zone assigned. Super Admin can set any zoneIds.
    const zoneScope = req.zoneScope;
    let finalZoneIds = Array.isArray(zoneIds) ? zoneIds : [];
    if (zoneScope && !zoneScope.isSuperAdmin) {
      finalZoneIds = finalZoneIds.filter(z => zoneScope.zoneIds.includes(z.toString()));
      if (finalZoneIds.length === 0) finalZoneIds = zoneScope.zoneIds;
    }

    const banner = await OfferBanner.create({
      title: title || '',
      link,
      targetCategoryId: targetCategoryId || null,
      slug: slug || null,
      priority: priority || 0,
      imageUrl: uploadRes.url,
      mobileImageUrl: mobileImageUrl || uploadRes.url, // Fallback to main image
      mediaType: mediaType || 'image',
      zoneIds: finalZoneIds
    });

    res.status(201).json({
      success: true,
      message: 'Banner added successfully',
      data: banner
    });
  } catch (error) {
    console.error('Error adding banner:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add banner'
    });
  }
};

/**
 * Update offer banner
 */
const updateOfferBanner = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, link, targetCategoryId, slug, priority, isActive, image, mobileImage, mediaType, zoneIds } = req.body;

    let updateData = { title: title !== undefined ? title : '', link, targetCategoryId: targetCategoryId || null, slug: slug || null, priority, isActive, mediaType };

    // Same zone-scoping guard as addOfferBanner — a Zone Admin can only (re)assign a banner to
    // their own zone(s), never someone else's or leave it global. Only touch zoneIds when the
    // caller actually sent something, so a plain isActive/priority toggle doesn't accidentally
    // wipe an existing zone assignment.
    if (zoneIds !== undefined) {
      const zoneScope = req.zoneScope;
      let finalZoneIds = Array.isArray(zoneIds) ? zoneIds : [];
      if (zoneScope && !zoneScope.isSuperAdmin) {
        finalZoneIds = finalZoneIds.filter(z => zoneScope.zoneIds.includes(z.toString()));
        if (finalZoneIds.length === 0) finalZoneIds = zoneScope.zoneIds;
      }
      updateData.zoneIds = finalZoneIds;
    }

    if (image) {
      if (image.startsWith('data:')) {
        // Upload new base64 image
        const uploadRes = await cloudinaryService.uploadFile(image, { folder: 'banners/offers' });
        if (uploadRes.success) {
          updateData.imageUrl = uploadRes.url;
        }
      } else {
        // Direct Cloudinary / HTTP URL passed from frontend
        updateData.imageUrl = image;
      }
    }

    if (mobileImage) {
      if (mobileImage.startsWith('data:')) {
        // Upload new base64 mobile image
        const uploadMobileRes = await cloudinaryService.uploadFile(mobileImage, { folder: 'banners/offers' });
        if (uploadMobileRes.success) {
          updateData.mobileImageUrl = uploadMobileRes.url;
        }
      } else {
        updateData.mobileImageUrl = mobileImage;
      }
    }

    const banner = await OfferBanner.findByIdAndUpdate(id, updateData, { new: true });

    if (!banner) {
      return res.status(404).json({ success: false, message: 'Banner not found' });
    }

    res.status(200).json({
      success: true,
      message: 'Banner updated successfully',
      data: banner
    });
  } catch (error) {
    console.error('Error updating banner:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update banner'
    });
  }
};

/**
 * Delete offer banner
 */
const deleteOfferBanner = async (req, res) => {
  try {
    const { id } = req.params;
    const banner = await OfferBanner.findByIdAndDelete(id);

    if (!banner) {
      return res.status(404).json({ success: false, message: 'Banner not found' });
    }

    res.status(200).json({
      success: true,
      message: 'Banner deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting banner:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete banner'
    });
  }
};

module.exports = {
  getOfferBanners,
  addOfferBanner,
  updateOfferBanner,
  deleteOfferBanner
};
