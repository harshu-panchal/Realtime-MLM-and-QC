import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from './http.js';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/uploads/laundry');

/**
 * Laundry uploads live in the main app's upload folder, backend/public/uploads/laundry.
 * They include identity documents, so index.js blocks /uploads/laundry from the
 * static file server; the laundry routes serve them after checking the login.
 * LAUNDRY_UPLOAD_DIR overrides the folder (tests use a temporary one). Read on each
 * call, so a test can choose the folder before its first upload.
 */
const uploadRoot = () =>
  process.env.LAUNDRY_UPLOAD_DIR ? path.resolve(process.env.LAUNDRY_UPLOAD_DIR) : DEFAULT_ROOT;

const startsWith = (buffer, bytes, offset = 0) =>
  bytes.every((byte, i) => buffer[offset + i] === byte);

/** Detects the file type from its content; the client's mime type is not trusted. */
function detectExtension(buffer) {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp';
  }
  if (buffer.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  return null;
}

function checkFile(file, { allowPdf = false } = {}) {
  if (!file) throw new HttpError(400, 'Attach a file');
  const extension = detectExtension(file.buffer);
  if (!extension || (extension === 'pdf' && !allowPdf)) {
    throw new HttpError(400, allowPdf ? 'Upload a JPG, PNG, WEBP or PDF file' : 'Upload a JPG, PNG or WEBP photo');
  }
  return extension;
}

/** Writes the file under a random name and returns its path relative to the upload folder. */
async function saveFile(file, folder, options) {
  const extension = checkFile(file, options);
  const relativePath = path.posix.join(folder, `${crypto.randomUUID()}.${extension}`);
  const target = path.join(uploadRoot(), relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, file.buffer);
  return relativePath;
}

async function removeFile(relativePath) {
  if (!relativePath) return;
  await fs.rm(path.join(uploadRoot(), relativePath), { force: true });
}

export { uploadRoot, checkFile, saveFile, removeFile };
