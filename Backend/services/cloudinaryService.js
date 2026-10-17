// Kept so every existing `require('.../cloudinaryService')` keeps working. Uploads now go through the
// storage service, which converts images to WebP and stores them in Cloudinary or the local uploads
// folder depending on the admin's Storage setting.
const { uploadFile, deleteFile } = require('./storageService');

module.exports = { uploadFile, deleteFile };
