const { uploadFile } = require('../services/cloudinaryService');

/**
 * Uploads work-done/arrival photos to Cloudinary and returns their URLs instead of the raw
 * base64 the client sends. Storing base64 directly on the Booking document was inflating single
 * bookings past 11MB (right at MongoDB's 16MB document limit) — every fetch of a booking with
 * photos (admin panel, vendor app list/detail, anywhere) had to read that whole document off
 * disk, which is what made those pages hang. Idempotent: any entry that's already a URL (not a
 * `data:` URI — e.g. a retry after a partial save) is left untouched instead of re-uploaded.
 */
const uploadBookingPhotos = async (photos, folder = 'appzeto/booking-photos') => {
  if (!Array.isArray(photos) || photos.length === 0) return [];
  const results = await Promise.all(photos.map(async (photo) => {
    if (typeof photo !== 'string' || !photo) return null;
    if (!photo.startsWith('data:')) return photo;
    try {
      const res = await uploadFile(photo, { folder });
      return res.success ? res.url : null;
    } catch (err) {
      console.error('[uploadBookingPhotos] Upload failed:', err);
      return null;
    }
  }));
  return results.filter(Boolean);
};

module.exports = { uploadBookingPhotos };
