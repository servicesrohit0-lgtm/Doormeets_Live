// Kept so every existing `require('.../cloudinaryService')` keeps working. Uploads now go through the
// storage service, which converts images to WebP and stores them in Cloudinary or the local uploads
// folder depending on the admin's Storage setting.
const storage = require('./storageService');

// Callers do `if (res.success) url = res.url` and otherwise keep what they were given. For a base64 file
// that meant a failed save (disk permission, storage down) quietly put MBs of base64 text into the
// database record. A failed save of a base64 file now throws, so the request fails and nothing is stored.
const uploadFile = async (file, options = {}) => {
  const res = await storage.uploadFile(file, options);
  if (!res.success && typeof file === 'string' && file.trim().startsWith('data:')) {
    throw new Error(res.error || 'Could not save the uploaded file. Please try again.');
  }
  return res;
};

module.exports = { uploadFile, deleteFile: storage.deleteFile };
