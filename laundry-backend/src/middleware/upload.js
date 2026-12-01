const multer = require('multer');

const MAX_FILE_BYTES = 10 * 1024 * 1024;

// Files stay in memory until their content and the request have been checked.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 10, fieldSize: 1024 },
});

// A document can be sent with both of its sides at once.
const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 2, fields: 10, fieldSize: 1024 },
}).fields([
  { name: 'front', maxCount: 1 },
  { name: 'back', maxCount: 1 },
]);

// Offer forms send JSON-encoded arrays alongside an optional banner image.
const offerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 50, fieldSize: 256 * 1024 },
});

module.exports = { upload, documentUpload, offerUpload };
