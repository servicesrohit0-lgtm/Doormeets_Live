const storage = require('../services/storageService');

// Thin helpers over the storage service (WebP conversion + Cloudinary/local switch happen there).
// Function names are unchanged so existing callers keep working.

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB, as before

const store = async (file, options) => {
  const res = await storage.uploadFile(file, options);
  if (!res.success) throw new Error(res.error || 'Upload failed');
  return res;
};

/**
 * @param {Buffer} fileBuffer - File buffer from multer
 * @param {String} folder - folder hint (used as the file name prefix when stored locally)
 * @returns {Promise<Object>} - { secure_url, url, public_id, format, bytes, ... }
 */
const uploadToCloudinary = async (fileBuffer, folder = 'civilconnect/documents') => {
  if (Buffer.isBuffer(fileBuffer) && fileBuffer.length > MAX_FILE_BYTES) throw new Error('File is larger than 5MB');
  return store(fileBuffer, { folder });
};

const uploadVendorDocument = async (fileBuffer, documentType, vendorId) => {
  try {
    return (await uploadToCloudinary(fileBuffer, `civilconnect/documents/vendors/${vendorId}`)).secure_url;
  } catch (error) {
    console.error('Error uploading vendor document:', error);
    throw new Error('Failed to upload document');
  }
};

const uploadWorkerDocument = async (fileBuffer, workerId) => {
  try {
    return (await uploadToCloudinary(fileBuffer, `civilconnect/documents/workers/${workerId}`)).secure_url;
  } catch (error) {
    console.error('Error uploading worker document:', error);
    throw new Error('Failed to upload document');
  }
};

const uploadProfilePhoto = async (fileBuffer, userType, userId) => {
  try {
    return (await uploadToCloudinary(fileBuffer, `civilconnect/profiles/${userType}s/${userId}`)).secure_url;
  } catch (error) {
    console.error('Error uploading profile photo:', error);
    throw new Error('Failed to upload profile photo');
  }
};

const deleteFromCloudinary = async (publicId) => {
  const res = await storage.deleteFile(publicId);
  if (!res.success) throw new Error('Failed to delete file');
  return res;
};

// Payment screenshots are capped at 1200px, like the old Cloudinary transformation.
const uploadPaymentScreenshot = async (base64Data, transactionId) => {
  try {
    return (await store(base64Data, { folder: `civilconnect/payment_proofs/${transactionId}`, maxDimension: 1200 })).secure_url;
  } catch (error) {
    console.error('Error uploading payment screenshot:', error);
    throw new Error('Failed to upload payment screenshot');
  }
};

module.exports = {
  uploadToCloudinary,
  uploadVendorDocument,
  uploadWorkerDocument,
  uploadProfilePhoto,
  deleteFromCloudinary,
  uploadPaymentScreenshot
};
