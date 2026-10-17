const multer = require('multer');
const storage = require('../services/storageService');

// Multer storage engine that hands the bytes to the storage service: images become WebP, and the file lands
// in Cloudinary or the local uploads folder depending on the admin's Storage setting. Like the old
// multer-storage-cloudinary, it sets req.file.path to the final URL.
class UnifiedStorage {
  constructor(getOptions) {
    this.getOptions = getOptions;
  }

  _handleFile(req, file, cb) {
    const chunks = [];
    file.stream.on('data', (chunk) => chunks.push(chunk));
    file.stream.on('error', cb);
    file.stream.on('end', async () => {
      try {
        const options = this.getOptions ? this.getOptions(req, file) : {};
        const res = await storage.uploadFile(Buffer.concat(chunks), options);
        if (!res.success) return cb(new Error(res.error || 'Upload failed'));
        return cb(null, {
          path: res.url,
          secure_url: res.url,
          url: res.url,
          filename: res.public_id,
          public_id: res.public_id,
          size: res.bytes,
          width: res.width,
          height: res.height,
          mimetype: res.format === 'webp' ? 'image/webp' : file.mimetype
        });
      } catch (err) {
        return cb(err);
      }
    });
  }

  _removeFile(req, file, cb) {
    storage.deleteFile(file.public_id || file.filename).then(() => cb(null), () => cb(null));
  }
}

const createStorage = (getOptions) => new UnifiedStorage(getOptions);

const uploadStorage = createStorage((req, file) => ({
  folder: 'appzeto',
  public_id: file.originalname ? file.originalname.split('.')[0] : 'file'
}));

// Configure memory storage (backup/legacy)
const memoryStorage = multer.memoryStorage();

// File filter - images and PDF files
const imageFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf' || file.originalname?.toLowerCase().endsWith('.pdf')) {
    cb(null, true);
  } else {
    cb(new Error('Only image and PDF files are allowed!'), false);
  }
};

// File filter - images and documents
const documentFilter = (req, file, cb) => {
  const allowedMimes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ];

  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only images and PDF/DOC files are allowed!'), false);
  }
};

// Generic Image Upload - Expecting 'file' field
const uploadImage = multer({
  storage: uploadStorage,
  fileFilter: imageFilter,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  }
}).single('file');

// Profile photo upload (legacy/specific) - Expecting 'photo' field
const uploadProfilePhoto = multer({
  storage: uploadStorage,
  fileFilter: imageFilter,
  limits: {
    fileSize: 5 * 1024 * 1024
  }
}).single('photo');

// Document upload (multiple files)
const uploadDocuments = multer({
  storage: memoryStorage, // Keep memory for docs for now or update if needed
  fileFilter: documentFilter,
  limits: {
    fileSize: 5 * 1024 * 1024
  }
}).fields([
  { name: 'aadhar', maxCount: 1 },
  { name: 'pan', maxCount: 1 },
  { name: 'otherDocuments', maxCount: 5 }
]);

// Error handling middleware
const handleMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'File size too large. Maximum size is 5MB.'
      });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        success: false,
        message: 'Too many files uploaded.'
      });
    }
    return res.status(400).json({
      success: false,
      message: err.message
    });
  } else if (err) {
    return res.status(400).json({
      success: false,
      message: err.message
    });
  }
  next();
};

// Video file filter
const videoFilter = (req, file, cb) => {
  const allowedMimes = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-msvideo'];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only video files (mp4, webm, mov) are allowed!'), false);
  }
};

// Video upload using memory storage, then handed to the storage service
const videoMemoryUpload = multer({
  storage: memoryStorage,
  fileFilter: videoFilter,
  limits: {
    fileSize: 200 * 1024 * 1024 // 200MB limit for videos
  }
}).single('file');

// Middleware: store the video through the storage service (Cloudinary or the local uploads folder)
const uploadVideo = (req, res, next) => {
  videoMemoryUpload(req, res, async (err) => {
    if (err) return next(err);
    if (!req.file) return next();

    try {
      const result = await storage.uploadFile(req.file.buffer, { folder: 'appzeto/videos', public_id: 'welcome-video' });
      if (!result.success) throw new Error(result.error || 'Video upload failed');

      // Same fields multer-storage-cloudinary used to attach
      req.file.path = result.url;
      req.file.secure_url = result.url;
      req.file.public_id = result.public_id;
      next();
    } catch (uploadErr) {
      console.error('[uploadVideo] upload failed:', uploadErr);
      next(uploadErr);
    }
  });
};

module.exports = {
  uploadImage,
  uploadProfilePhoto,
  uploadDocuments,
  uploadVideo,
  createStorage,
  handleMulterError
};
