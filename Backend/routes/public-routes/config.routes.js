const express = require('express');
const router = express.Router();
const { getPublicSettings } = require('../../controllers/adminControllers/settingsController');

router.get('/config', getPublicSettings);

// The server's current time in ms — lets a live timer (MINUTE_BASED service timer) render against the
// SAME clock on every device. Reading `serverNow` off an already-fetched (possibly cached) booking
// was stale by however old that response was, so two screens showed different times.
router.get('/time', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(200).json({ success: true, now: Date.now() });
});

router.get('/check-zone', async (req, res) => {
  try {
    const { lat, lng } = req.query;
    if (!lat || !lng) {
      return res.status(400).json({ success: false, message: 'Latitude and Longitude are required' });
    }

    const { findZoneByLocation, findNearestZone } = require('../../services/zoneService');
    const matchedZone = await findZoneByLocation(parseFloat(lat), parseFloat(lng));

    let zoneStatus = { inZone: true };
    if (matchedZone) {
      zoneStatus.inZone = true;
      zoneStatus.zoneName = matchedZone.name;
    } else {
      zoneStatus.inZone = false;
      const nearestZone = await findNearestZone(parseFloat(lat), parseFloat(lng));
      if (nearestZone) {
        zoneStatus.nearestZone = {
          name: nearestZone.name,
          distanceKm: nearestZone.distanceKm
        };
      }
    }

    res.status(200).json({ success: true, zoneStatus });
  } catch (error) {
    console.error('Check zone status error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

module.exports = router;
