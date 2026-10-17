const cloudinary = require('../config/cloudinary');
const storage = require('../services/storageService');

/**
 * Upload controller
 *
 * The browser asks getSignature first. If the admin has Cloudinary selected it gets a signed-upload ticket
 * (direct browser -> Cloudinary upload, as before). If Local is selected it gets { provider: 'local' } and
 * sends the file to POST /upload/file instead, so the server can convert it to WebP and keep it in uploads/.
 */

exports.getSignature = async (req, res) => {
  try {
    const provider = await storage.getProvider();
    if (provider === 'local') {
      return res.status(200).json({ success: true, provider: 'local' });
    }

    const { folder = 'appzeto' } = req.query;
    const timestamp = Math.round(new Date().getTime() / 1000);

    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder },
      process.env.CLOUDINARY_API_SECRET
    );

    res.status(200).json({
      success: true,
      provider: 'cloudinary',
      signature,
      timestamp,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      folder
    });
  } catch (error) {
    console.error('Upload signature error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to generate upload signature',
      error: error.message
    });
  }
};

/**
 * POST /upload/file  (multipart, field "file", optional "folder")
 * Stores the file through the storage service and answers in the same shape Cloudinary's upload API used,
 * so existing frontend code that reads secure_url / duration keeps working.
 */
exports.uploadFile = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' });

    const isImage = req.file.mimetype.startsWith('image/');
    if (isImage && req.file.size > 15 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'Image is too large. Maximum size is 15MB.' });
    }

    const folder = String(req.body.folder || 'appzeto').replace(/[^A-Za-z0-9_/-]/g, '').slice(0, 80) || 'appzeto';
    const result = await storage.uploadFile(req.file.buffer, { folder });
    if (!result.success) return res.status(400).json({ success: false, message: result.error || 'Upload failed' });

    res.status(200).json({
      success: true,
      secure_url: result.secure_url,
      url: result.url,
      public_id: result.public_id,
      format: result.format,
      resource_type: result.resource_type,
      width: result.width,
      height: result.height,
      bytes: result.bytes,
      duration: null
    });
  } catch (error) {
    console.error('File upload error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload file', error: error.message });
  }
};
