const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const InteriorStorefrontConfig = require('../../models/InteriorStorefrontConfig');

router.use(authenticate, isAdmin);

const ICONS = ['leaf', 'drop', 'diamond', 'home', 'shield', 'truck', 'tool', 'clock', 'star'];
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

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
