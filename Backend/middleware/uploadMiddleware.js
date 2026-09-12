const multer = require('multer');

const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinary = require('../config/cloudinary');

// Configure Cloudinary Storage with optimization
const cloudinaryStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    const isPdf = file.mimetype === 'application/pdf' || file.originalname?.toLowerCase().endsWith('.pdf');
    const name = file.originalname ? file.originalname.split('.')[0] : 'file';
    return {
      folder: 'appzeto',
      resource_type: isPdf ? 'auto' : 'image',
      allowed_formats: ['jpg', 'png', 'jpeg', 'webp', 'gif', 'pdf'],
      ...(isPdf ? {} : {
        transformation: [
          { quality: 'auto:good', fetch_format: 'auto' }
        ]
      }),
      public_id: `${name}-${Date.now()}`
    };
  }
});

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

// Generic Image Upload (Cloudinary) - Expecting 'file' field
const uploadImage = multer({
  storage: cloudinaryStorage,
  fileFilter: imageFilter,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  }
}).single('file');

// Profile photo upload (legacy/specific) - Expecting 'photo' field
const uploadProfilePhoto = multer({
  storage: cloudinaryStorage, // Updated to use Cloudinary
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

// Video upload using memory storage + Cloudinary stream (reliable for videos)
const videoMemoryUpload = multer({
  storage: memoryStorage,
  fileFilter: videoFilter,
  limits: {
    fileSize: 200 * 1024 * 1024 // 200MB limit for videos
  }
}).single('file');

// Middleware: upload video buffer to Cloudinary as resource_type: 'video'
const uploadVideo = (req, res, next) => {
  videoMemoryUpload(req, res, async (err) => {
    if (err) return next(err);
    if (!req.file) return next();

    try {
      const { Readable } = require('stream');
      const publicId = 'welcome-video';

      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'video',
            folder: 'appzeto/videos',
            public_id: publicId,
            overwrite: true,
            invalidate: true
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );

        const readable = new Readable();
        readable.push(req.file.buffer);
        readable.push(null);
        readable.pipe(uploadStream);
      });

      // Attach Cloudinary result to req.file like multer-storage-cloudinary does
      req.file.path = uploadResult.secure_url;
      req.file.secure_url = uploadResult.secure_url;
      req.file.public_id = uploadResult.public_id;
      console.log('[uploadVideo] Cloudinary result:', uploadResult.secure_url);
      next();
    } catch (uploadErr) {
      console.error('[uploadVideo] Cloudinary upload failed:', uploadErr);
      next(uploadErr);
    }
  });
};

module.exports = {
  uploadImage,
  uploadProfilePhoto,
  uploadDocuments,
  uploadVideo,
  handleMulterError
};
