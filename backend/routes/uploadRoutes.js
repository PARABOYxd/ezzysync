const express = require('express');
const multer = require('multer');
const controller = require('../controllers/uploadController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max (PDFs up to 10MB, images enforced to 5MB below)
  },
  fileFilter: (req, file, cb) => {
    // Only allow images and PDFs
    if (!file.mimetype.startsWith('image/') && file.mimetype !== 'application/pdf') {
      return cb(new Error('Only image and PDF files are allowed!'), false);
    }
    cb(null, true);
  },
});

// Protect upload endpoint with auth so only logged-in agency users can upload
router.post('/', requireAuth, upload.single('file'), (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File is too large. Maximum allowed size is 10MB for PDFs and 5MB for images.' });
    }
    return res.status(400).json({ message: err.message });
  } else if (err) {
    return res.status(400).json({ message: err.message });
  }
  next();
}, (req, res, next) => {
  if (req.file && req.file.mimetype.startsWith('image/') && req.file.size > 5 * 1024 * 1024) {
    return res.status(400).json({ message: 'Image is too large. Maximum allowed image size is 5MB.' });
  }
  next();
}, controller.uploadFile);

module.exports = router;
