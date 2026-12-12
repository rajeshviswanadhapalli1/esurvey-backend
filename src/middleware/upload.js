const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const ApiError = require('../utils/ApiError');

const uploadDir = path.join(process.cwd(), 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      callback(new ApiError(400, 'Only JPEG, PNG, and WebP images are allowed', 'UPLOAD_FAILED'));
      return;
    }
    callback(null, true);
  },
});

function detectImage(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png';
  if (buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

async function saveImage(file) {
  if (!file || !file.buffer) throw new ApiError(400, 'Image file is required', 'UPLOAD_FAILED');
  const extension = detectImage(file.buffer);
  if (!extension) throw new ApiError(400, 'The file is not a valid image', 'UPLOAD_FAILED');
  const filename = `${crypto.randomBytes(16).toString('hex')}.${extension}`;
  await fs.promises.writeFile(path.join(uploadDir, filename), file.buffer);
  return `/uploads/${filename}`;
}

async function removeUpload(relativePath) {
  if (!relativePath || !/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(relativePath)) return;
  await fs.promises.unlink(path.join(uploadDir, path.basename(relativePath))).catch(() => {});
}

module.exports = { upload, saveImage, removeUpload, uploadDir };
