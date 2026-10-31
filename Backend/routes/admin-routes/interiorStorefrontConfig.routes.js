const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const InteriorStorefrontConfig = require('../../models/InteriorStorefrontConfig');

router.use(authenticate, isAdmin);

const ICONS = ['leaf', 'drop', 'diamond', 'home', 'shield', 'truck', 'tool', 'clock', 'star'];
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const url = (v) => {
  const value = str(v, 1000);
  return /^https?:\/\//i.test(value) ? value : '';
};
const list = (v, maxItems = 30, maxLen = 300) => (Array.isArray(v) ? v : []).map((item) => str(item, maxLen)).filter(Boolean).slice(0, maxItems);
const SECTION_TYPES = new Set(['image_gallery', 'includes_excludes', 'before_after', 'note', 'warranty', 'offer_image', 'reels']);
const cleanSections = (value) => (Array.isArray(value) ? value : []).filter((section) => section && SECTION_TYPES.has(section.type)).slice(0, 20).map((section, index) => ({
  id: str(section.id, 80) || `${section.type}-${index + 1}`,
  type: section.type,
  title: str(section.title, 120),
  text: str(section.text, 3000),
  images: list(section.images, 12, 1000).filter((item) => /^https?:\/\//i.test(item)),
  image: url(section.image),
  beforeImage: url(section.beforeImage),
  afterImage: url(section.afterImage),
  included: list(section.included),
  excluded: list(section.excluded),
  reels: (Array.isArray(section.reels) ? section.reels : []).slice(0, 20).map((reel, reelIndex) => ({
    id: str(reel?.id, 80) || `reel-${reelIndex + 1}`,
    title: str(reel?.title, 100),
    videoUrl: url(reel?.videoUrl),
    targetType: ['product', 'element'].includes(reel?.targetType) ? reel.targetType : '',
    targetId: mongoose.Types.ObjectId.isValid(reel?.targetId) ? String(reel.targetId) : ''
  })).filter((reel) => reel.videoUrl)
}));

// GET /api/admin/interior-storefront-config
router.get('/', async (req, res) => {
  try {
    res.status(200).json({ success: true, data: await InteriorStorefrontConfig.getEffectiveConfig() });
  } catch (error) {
    console.error('Interior storefront config load error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the page texts' });
  }
});

// PUT /api/admin/interior-storefront-config
router.put('/', async (req, res) => {
  try {
    const b = req.body || {};
    const highlights = (Array.isArray(b.highlights) ? b.highlights : [])
      .map((h) => ({ icon: ICONS.includes(h?.icon) ? h.icon : 'leaf', title: str(h?.title, 40) }))
      .filter((h) => h.title)
      .slice(0, 4);

    const doc = await InteriorStorefrontConfig.findOneAndUpdate(
      { key: 'default' },
      {
        $set: {
          highlights,
          roomsTitle: str(b.roomsTitle, 60) || InteriorStorefrontConfig.DEFAULTS.roomsTitle,
          inspiredTitle: str(b.inspiredTitle, 60) || InteriorStorefrontConfig.DEFAULTS.inspiredTitle,
          offerTitle: str(b.offerTitle, 80),
          offerSubtitle: str(b.offerSubtitle, 160),
          offerCta: str(b.offerCta, 40) || InteriorStorefrontConfig.DEFAULTS.offerCta,
          pageSections: cleanSections(b.pageSections),
          updatedBy: req.user?._id || null
        }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.status(200).json({ success: true, message: 'Saved', data: doc });
  } catch (error) {
    console.error('Interior storefront config save error:', error);
    res.status(500).json({ success: false, message: 'Failed to save the page texts' });
  }
});

module.exports = router;
